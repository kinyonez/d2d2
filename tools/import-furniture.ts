/**
 * Furniture importer: free models standing in for some of the palace pieces (palaceFurniture.ts
 * draws the rest itself). Same normalising as import-door.ts.
 *
 *   npm run import:furniture -- <model.gltf|.glb> --id <id> --kind <kind> [--style baroque|islamic]
 *        --height <m> [--front +z|-z|+x|-x] [--tris 3000] [--title ..] [--author ..] [--source <url>]
 *        [--license CC0|CC-BY-4.0|CC-BY-3.0] [--node <name>]
 *
 * The model is turned so its front faces +z, scaled to its real height, stood on y = 0 and centred
 * on its footprint; only base-colour textures are kept, shrunk to 128 px; polygons are reduced to
 * --tris. Writes public/furniture/<id>.glb and its entry in public/furniture/catalog.json.
 * Title, author, source and licence default to the source.json beside the model.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, getBounds, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import type { FurnitureCatalog, FurnitureEntry } from '../src/game/furnitureCatalog';

const LICENSES = ['CC0', 'CC-BY-3.0', 'CC-BY-4.0'];
const OUT_DIR = 'public/furniture';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const input = process.argv[2];
const id = arg('id');
const kind = arg('kind');
const height = Number(arg('height'));
if (!input || input.startsWith('--') || !id || !kind || !height) {
  console.error('usage: npm run import:furniture -- <model> --id <id> --kind <kind> --height <m> [options]');
  process.exit(1);
}
const sourceJson = join(dirname(input), 'source.json');
const src = existsSync(sourceJson) ? (JSON.parse(readFileSync(sourceJson, 'utf8')) as Record<string, string>) : {};
const license = arg('license') ?? src.license;
if (!license || !LICENSES.includes(license)) {
  console.error(`licence "${license}" not accepted (use one of ${LICENSES.join(', ')})`);
  process.exit(1);
}
const style = (arg('style') ?? 'baroque') as FurnitureEntry['style'];
const front = arg('front') ?? '+z';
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
  m.setEmissiveFactor([0, 0, 0]);
}

const scene = root.getDefaultScene() ?? root.listScenes()[0];
const only = arg('node');
if (only) {
  if (!root.listNodes().some((n) => n.getName() === only)) throw new Error(`no node named ${only}`);
  for (const n of scene.listChildren()) if (n.getName() !== only) n.dispose();
}
const wrapper = doc.createNode('furniture');
for (const child of scene.listChildren()) {
  scene.removeChild(child);
  wrapper.addChild(child);
}
scene.addChild(wrapper);
const yaw = { '+z': 0, '-z': Math.PI, '+x': -Math.PI / 2, '-x': Math.PI / 2 }[front];
if (yaw === undefined) throw new Error(`bad --front ${front}`);
wrapper.setRotation([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]);
let b = getBounds(scene);
const s = height / (b.max[1] - b.min[1]);
wrapper.setScale([s, s, s]);
b = getBounds(scene);
wrapper.setTranslation([-(b.min[0] + b.max[0]) / 2, -b.min[1], -(b.min[2] + b.max[2]) / 2]);
b = getBounds(scene);
const size = { width: +(b.max[0] - b.min[0]).toFixed(3), height: +(b.max[1] - b.min[1]).toFixed(3), depth: +(b.max[2] - b.min[2]).toFixed(3) };

const triangles = () =>
  root
    .listMeshes()
    .reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3, 0), 0);
const before = triangles();
await MeshoptSimplifier.ready;
await doc.transform(weld());
for (const error of [0.01, 0.03, 0.1, 0.3]) {
  if (triangles() <= targetTris * 1.1) break;
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: targetTris / triangles(), error }));
}
await doc.transform(textureCompress({ encoder: sharp, resize: [128, 128] }), dedup(), prune());
const after = triangles();

mkdirSync(OUT_DIR, { recursive: true });
const file = `${id}.glb`;
writeFileSync(join(OUT_DIR, file), await io.writeBinary(doc));

const entry: FurnitureEntry = {
  id,
  file,
  kind,
  style,
  size,
  title: arg('title') ?? src.title ?? id,
  author: arg('author') ?? src.author ?? 'unknown',
  source: arg('source') ?? src.source ?? '',
  license,
  triangles: Math.round(after),
};
const catalogPath = join(OUT_DIR, 'catalog.json');
const catalog: FurnitureCatalog = existsSync(catalogPath) ? JSON.parse(readFileSync(catalogPath, 'utf8')) : { furniture: [] };
catalog.furniture = [...catalog.furniture.filter((d) => d.id !== id), entry].sort((a, c) => a.id.localeCompare(c.id));
writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
console.log(`${id} (${kind}): ${Math.round(before)} → ${Math.round(after)} tris, ${size.width}×${size.height}×${size.depth} m, ${license}`);
