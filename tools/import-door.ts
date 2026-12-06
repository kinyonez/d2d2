/**
 * Door asset importer (design memo: アセット方針 / ドア — 取り込み時の正規化).
 *
 *   npm run import:door -- <model.glb|.gltf> --id <id> [--front auto|auto-|+z|-z|+x|-x] [--height auto|2.4]
 *        [--opening 1.2x2.1] [--open single|double|sliding] [--tags a,b] [--tris 3000]
 *        [--title ..] [--author ..] [--source <url>] [--license CC0|CC-BY-4.0|CC-BY-3.0]
 *        [--node <name>]   keep only this node (for files holding several variants)
 *
 * Title, author, source and licence default to a source.json next to the model (written by the
 * fetch tools). The importer:
 *   - turns the model so its front faces +z, scales it to the real height (if given), and moves the
 *     origin to the middle of the threshold;
 *   - keeps only base-colour textures, shrunk to at most 128 px; reduces polygons to --tris;
 *   - writes public/doors/<id>.glb and adds/updates the entry in public/doors/catalog.json.
 * Only CC0 and CC BY are accepted (ND/NC/SA would bind the game; see ライセンスの扱い).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, getBounds, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import type { DoorCatalog, DoorEntry } from '../src/game/doorCatalog';

const LICENSES = ['CC0', 'CC-BY-3.0', 'CC-BY-4.0'];
const OUT_DIR = 'public/doors';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const input = process.argv[2];
const id = arg('id');
if (!input || input.startsWith('--') || !id) {
  console.error('usage: npm run import:door -- <model> --id <id> [options]');
  process.exit(1);
}
const sourceJson = join(dirname(input), 'source.json');
const src = existsSync(sourceJson) ? (JSON.parse(readFileSync(sourceJson, 'utf8')) as Record<string, string>) : {};
const license = arg('license') ?? src.license;
if (!license || !LICENSES.includes(license)) {
  console.error(`licence "${license}" not accepted (use one of ${LICENSES.join(', ')})`);
  process.exit(1);
}
const front = arg('front') ?? 'auto';
const open = (arg('open') ?? 'single') as DoorEntry['open'];
const targetTris = Number(arg('tris') ?? 3000);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();

// Base colour only: the game lights with Lambert and draws through the PS1 filter.
for (const m of root.listMaterials()) {
  m.setNormalTexture(null);
  m.setOcclusionTexture(null);
  m.setMetallicRoughnessTexture(null);
  m.setEmissiveTexture(null);
}

// Wrap the scene in one node that carries the normalising transform.
const scene = root.getDefaultScene() ?? root.listScenes()[0];
const only = arg('node');
if (only) {
  if (!root.listNodes().some((n) => n.getName() === only)) throw new Error(`no node named ${only}`);
  for (const n of scene.listChildren()) if (n.getName() !== only) n.dispose();
}
const wrapper = doc.createNode('door');
for (const child of scene.listChildren()) {
  scene.removeChild(child);
  wrapper.addChild(child);
}
scene.addChild(wrapper);
// "auto": the door's thin horizontal axis is its normal; turn it onto z.
const b0 = getBounds(scene);
const auto = b0.max[0] - b0.min[0] < b0.max[2] - b0.min[2] ? '+x' : '+z';
const yaw = { '+z': 0, '-z': Math.PI, '+x': -Math.PI / 2, '-x': Math.PI / 2 }[front === 'auto' ? auto : front === 'auto-' ? (auto === '+x' ? '-x' : '-z') : front];
if (yaw === undefined) throw new Error(`bad --front ${front}`);
wrapper.setRotation([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]);
let b = getBounds(scene);
const rawHeight = b.max[1] - b.min[1];
// "auto" height keeps plausible real sizes and fixes the rest (unit mix-ups are common).
const heightArg = arg('height') ?? 'auto';
const height = heightArg === 'auto' ? (rawHeight >= 1.9 && rawHeight <= 3.6 ? rawHeight : open === 'double' ? 2.5 : 2.2) : Number(heightArg);
void b0;
const s = height / (b.max[1] - b.min[1]);
wrapper.setScale([s, s, s]);
b = getBounds(scene);
wrapper.setTranslation([-(b.min[0] + b.max[0]) / 2, -b.min[1], -(b.min[2] + b.max[2]) / 2]);
b = getBounds(scene);
const outer = { width: b.max[0] - b.min[0], height: b.max[1] - b.min[1], depth: b.max[2] - b.min[2] };

// Fewer polygons, small textures.
const triangles = () =>
  root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3, 0), 0);
const before = triangles();
await MeshoptSimplifier.ready;
await doc.transform(weld());
// Loosen the error bound until the target is met (detailed scans need it).
for (const error of [0.01, 0.03, 0.1, 0.3]) {
  if (triangles() <= targetTris * 1.1) break;
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: targetTris / triangles(), error }));
}
await doc.transform(textureCompress({ encoder: sharp, resize: [128, 128] }), dedup(), prune());
const after = triangles();

mkdirSync(OUT_DIR, { recursive: true });
const file = `${id}.glb`;
writeFileSync(join(OUT_DIR, file), await io.writeBinary(doc));

// Opening: given, or estimated from the outer size (frame about a tenth on each side).
const [ow, oh] = (arg('opening') ?? '').split('x').map(Number);
const entry: DoorEntry = {
  id,
  file,
  width: ow || +(outer.width * 0.8).toFixed(2),
  height: oh || +(outer.height * 0.9).toFixed(2),
  outer: { width: +outer.width.toFixed(3), height: +outer.height.toFixed(3), depth: +outer.depth.toFixed(3) },
  open,
  tags: (arg('tags') ?? '').split(',').filter(Boolean),
  title: arg('title') ?? src.title ?? id,
  author: arg('author') ?? src.author ?? 'unknown',
  source: arg('source') ?? src.source ?? '',
  license,
  triangles: Math.round(after),
};
const catalogPath = join(OUT_DIR, 'catalog.json');
const catalog: DoorCatalog = existsSync(catalogPath) ? JSON.parse(readFileSync(catalogPath, 'utf8')) : { doors: [] };
catalog.doors = [...catalog.doors.filter((d) => d.id !== id), entry].sort((a, c) => a.id.localeCompare(c.id));
writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
console.log(
  `${id}: ${Math.round(before)} → ${Math.round(after)} tris, outer ${outer.width.toFixed(2)}×${outer.height.toFixed(2)}×${outer.depth.toFixed(2)} m, ` +
    `opening ${entry.width}×${entry.height} m, ${license}`,
);
