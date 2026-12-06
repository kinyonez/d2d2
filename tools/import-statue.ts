/**
 * Statue importer: museum scans of famous sculptures, reduced to low-poly white-marble replicas for
 * the palace rooms (same idea as import-door.ts).
 *
 *   npm run import:statue -- <model.gltf|.glb> --id <id> [--kind figure|bust|reclining] [--tris 3000]
 *        [--turn 0|90|180|270] [--upright x|-x|z|-z] [--title ..] [--license CC0|CC-BY-4.0]
 *
 * Textures, colours and UVs are dropped (the game draws them in marble); the model is stood on y = 0,
 * centred, scaled (figures 2 m tall, busts 0.75 m, reclining figures 2 m long), simplified, and
 * written to public/statues/<id>.glb with an entry in public/statues/catalog.json.
 * Title, author, source and licence default to the source.json beside the model.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, getBounds, join as joinPrims, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

export interface StatueEntry {
  id: string;
  file: string;
  kind: 'figure' | 'bust' | 'reclining';
  /** Size after normalising (m). */
  size: { width: number; height: number; depth: number };
  title: string;
  author: string;
  source: string;
  license: string;
  triangles: number;
}

const LICENSES = ['CC0', 'CC-BY-3.0', 'CC-BY-4.0'];
const OUT_DIR = 'public/statues';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const input = process.argv[2];
const id = arg('id');
if (!input || input.startsWith('--') || !id) {
  console.error('usage: npm run import:statue -- <model> --id <id> [options]');
  process.exit(1);
}
const srcPath = join(dirname(input), 'source.json');
const src = existsSync(srcPath) ? (JSON.parse(readFileSync(srcPath, 'utf8')) as Record<string, string>) : {};
const license = arg('license') ?? src.license;
if (!license || !LICENSES.includes(license)) {
  console.error(`licence "${license}" not accepted`);
  process.exit(1);
}
const title = arg('title') ?? src.title ?? id;
const targetTris = Number(arg('tris') ?? 3000);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();

// Geometry only: no textures, no per-vertex colour or uv.
for (const t of root.listTextures()) t.dispose();
for (const mesh of root.listMeshes())
  for (const prim of mesh.listPrimitives()) {
    // Normals too: without them vertices weld across seams and simplify cleanly (the game recomputes them).
    for (const sem of prim.listSemantics()) if (sem !== 'POSITION') prim.setAttribute(sem, null);
    if (prim.getMode() !== 4) prim.dispose(); // triangles only
  }

const scene = root.getDefaultScene() ?? root.listScenes()[0];
const wrapper = doc.createNode('statue');
for (const child of scene.listChildren()) {
  scene.removeChild(child);
  wrapper.addChild(child);
}
scene.addChild(wrapper);
// Optional fix for scans lying down (a quarter turn about x or z), then a turn about y for the front.
const turn = (Number(arg('turn') ?? 0) * Math.PI) / 180;
const qy: [number, number, number, number] = [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)];
const up = arg('upright');
const h = Math.SQRT1_2;
const qu: [number, number, number, number] = up === 'x' ? [h, 0, 0, h] : up === '-x' ? [-h, 0, 0, h] : up === 'z' ? [0, 0, h, h] : up === '-z' ? [0, 0, -h, h] : [0, 0, 0, 1];
// q = qy * qu
const q: [number, number, number, number] = [
  qy[3] * qu[0] + qy[0] * qu[3] + qy[1] * qu[2] - qy[2] * qu[1],
  qy[3] * qu[1] - qy[0] * qu[2] + qy[1] * qu[3] + qy[2] * qu[0],
  qy[3] * qu[2] + qy[0] * qu[1] - qy[1] * qu[0] + qy[2] * qu[3],
  qy[3] * qu[3] - qy[0] * qu[0] - qy[1] * qu[1] - qy[2] * qu[2],
];
wrapper.setRotation(q);
let b = getBounds(scene);
const raw = { w: b.max[0] - b.min[0], h: b.max[1] - b.min[1], d: b.max[2] - b.min[2] };
const lower = title.toLowerCase();
const kind = (arg('kind') as StatueEntry['kind']) ?? (/\b(head|bust)\b/.test(lower) ? 'bust' : Math.max(raw.w, raw.d) > raw.h * 1.25 ? 'reclining' : 'figure');
const s = kind === 'bust' ? 0.75 / raw.h : kind === 'reclining' ? 2.0 / Math.max(raw.w, raw.d) : 2.0 / raw.h;
wrapper.setScale([s, s, s]);
b = getBounds(scene);
wrapper.setTranslation([-(b.min[0] + b.max[0]) / 2, -b.min[1], -(b.min[2] + b.max[2]) / 2]);

// Bake into one mesh and simplify.
await doc.transform(flatten(), joinPrims(), weld());
const triangles = () =>
  root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3, 0), 0);
const before = triangles();
await MeshoptSimplifier.ready;
for (const error of [0.01, 0.03, 0.1, 0.3]) {
  if (triangles() <= targetTris * 1.1) break;
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: targetTris / triangles(), error }));
}
await doc.transform(dedup(), prune());
const after = triangles();
b = getBounds(scene);

mkdirSync(OUT_DIR, { recursive: true });
const file = `${id}.glb`;
writeFileSync(join(OUT_DIR, file), await io.writeBinary(doc));
const entry: StatueEntry = {
  id,
  file,
  kind,
  size: { width: +(b.max[0] - b.min[0]).toFixed(3), height: +(b.max[1] - b.min[1]).toFixed(3), depth: +(b.max[2] - b.min[2]).toFixed(3) },
  title,
  author: arg('author') ?? src.author ?? 'unknown',
  source: arg('source') ?? src.source ?? '',
  license,
  triangles: Math.round(after),
};
const catPath = join(OUT_DIR, 'catalog.json');
const catalog: { statues: StatueEntry[] } = existsSync(catPath) ? JSON.parse(readFileSync(catPath, 'utf8')) : { statues: [] };
catalog.statues = [...catalog.statues.filter((x) => x.id !== id), entry].sort((x, y) => x.id.localeCompare(y.id));
writeFileSync(catPath, JSON.stringify(catalog, null, 2) + '\n');
console.log(`${id}: ${kind}, ${Math.round(before)} → ${Math.round(after)} tris, ${entry.size.width}×${entry.size.height}×${entry.size.depth} m, ${license} — ${title}`);
