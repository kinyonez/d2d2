/**
 * Cat importer: the black cat's model (cat.ts) from a realistic cat mesh ("3d modelling my cat:
 * Fripouille", a full-bodied short-haired cat standing square).
 *
 *   npm run import:cat -- <model.gltf> [--tris 7000] [--smooth 8] [--static]
 *
 * 1. Static model: the body in its bind pose (the mesh's own vertices: the source's skeleton and
 *    node transforms disagree with it, see SOURCE), turned to face +z with the paws on y = 0, scaled
 *    to model units (ear tips at 0.41), welded and simplified. Textures, uvs, the source's eyes and
 *    whiskers are dropped (the game draws it black); eyes are made here, in the eye openings.
 * 2. Skeleton: joints placed on the model (JOINTS below, measured against it), an anatomical cat
 *    skeleton (spine, neck, head, ears, shoulder blades, three-segment legs, tail).
 * 3. Skin: every body vertex weighted to the bones of its region (limb, tail, head, trunk), by
 *    distance to the bone segments, then smoothed over the surface so joints bend smoothly.
 *
 * Written to public/cat/cat.glb (a skinned mesh; the game poses its bones) with
 * public/cat/cat-source.json for the credits (npm run credits). With --static, the unrigged mesh only (to measure joint positions on).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Document, NodeIO, type Node as GNode } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';

const OUT_DIR = 'public/cat';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const input = process.argv[2];
if (!input || input.startsWith('--')) {
  console.error('usage: npm run import:cat -- <model.gltf> [--tris 7000] [--smooth 8] [--static]');
  process.exit(1);
}
const targetTris = Number(arg('tris') ?? 7000);
const staticOnly = process.argv.includes('--static');
/** Smoothing passes of the skin weights over the mesh edges. */
const SMOOTH = Number(arg('smooth') ?? 8);
const srcPath = join(dirname(input), 'source.json');
const src = existsSync(srcPath) ? (JSON.parse(readFileSync(srcPath, 'utf8')) as Record<string, string>) : {};

type V3 = [number, number, number];

// ---------------------------------------------------------------- 1. static model

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);

/**
 * Source mesh space → model space (the cat facing +z, paws on y = 0, ear tips at y = 0.41, its legs
 * where the old model's stood: front toes z ≈ 0.166, hind z ≈ -0.176). The source is an FBX export
 * whose skinned pose and node transforms do not match the mesh (posing it through them twists the
 * legs), but the raw vertices are a clean bind pose, upside down; this was fitted to them once:
 * y flipped, turned about y, scaled and centred. Row-major 3 × 4.
 */
const SOURCE = [
  [0.000369038, 0, -0.000767945, -0.019407776],
  [0, -0.000852014, 0, 0.012959985],
  [-0.000767945, 0, -0.000369038, -0.032383751],
];

/** Model-space triangles of the meshes whose material name matches (raw vertices through SOURCE). */
function part(match: RegExp): { pos: number[]; idx: number[] } {
  const pos: number[] = [];
  const idx: number[] = [];
  const m = SOURCE;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4 || !match.test(prim.getMaterial()?.getName() ?? '')) continue;
      const p = prim.getAttribute('POSITION')!;
      const base = pos.length / 3;
      const v: number[] = [0, 0, 0];
      for (let i = 0; i < p.getCount(); i++) {
        p.getElement(i, v);
        pos.push(...m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2] + r[3]));
      }
      const ind = prim.getIndices();
      const n = ind ? ind.getCount() : p.getCount();
      // The source's triangles wind inwards: reversed.
      for (let i = 0; i < n; i += 3) {
        const at = (k: number) => base + (ind ? ind.getScalar(i + k) : i + k);
        idx.push(at(0), at(2), at(1));
      }
    }
  }
  return { pos, idx };
}

/** Merge vertices at the same position (uv seams), dropping degenerate triangles. */
function weld(g: { pos: number[]; idx: number[] }, eps = 1e-5) {
  const map = new Map<string, number>();
  const remap: number[] = [];
  const pos: number[] = [];
  for (let i = 0; i < g.pos.length / 3; i++) {
    const k = `${Math.round(g.pos[i * 3] / eps)},${Math.round(g.pos[i * 3 + 1] / eps)},${Math.round(g.pos[i * 3 + 2] / eps)}`;
    let j = map.get(k);
    if (j === undefined) {
      j = pos.length / 3;
      map.set(k, j);
      pos.push(g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]);
    }
    remap.push(j);
  }
  const idx: number[] = [];
  for (let t = 0; t < g.idx.length; t += 3) {
    const [a, b, c] = [remap[g.idx[t]], remap[g.idx[t + 1]], remap[g.idx[t + 2]]];
    if (a !== b && b !== c && a !== c) idx.push(a, b, c);
  }
  return { pos, idx };
}

/** Simplify to about `tris` triangles and drop unused vertices. */
async function reduce(g: { pos: number[]; idx: number[] }, tris: number) {
  await MeshoptSimplifier.ready;
  const positions = new Float32Array(g.pos);
  let indices = new Uint32Array(g.idx);
  for (const error of [0.005, 0.02, 0.05, 0.2]) {
    if (indices.length / 3 <= tris * 1.05) break;
    indices = new Uint32Array(MeshoptSimplifier.simplify(indices, positions, 3, Math.floor(tris) * 3, error, [])[0]);
  }
  const used = new Map<number, number>();
  const pos: number[] = [];
  const idx: number[] = [];
  for (const i of indices) {
    let j = used.get(i);
    if (j === undefined) {
      j = pos.length / 3;
      used.set(i, j);
      pos.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    }
    idx.push(j);
  }
  return { pos, idx };
}

const body0 = weld(part(/^SHD_frip$/));
/** Centre of the left eye opening (+x; the right one mirrored), measured on the model. */
const EYE: V3 = [0.0222, 0.341, 0.2875];
const eyes0 = ellipsoid(EYE, [0.0095, 0.0085, 0.0095], 10, 14);
const pupils0 = ellipsoid([EYE[0] + 0.001, EYE[1], EYE[2] + 0.0088], [0.0022, 0.0068, 0.0016], 6, 10);
// The source's tail is thick and has too few rings to bend; cut it off behind the rump and loft
// a slender tail in its place (tailTube below).
const TAIL_CUT = -0.213;
/** The new tail: segments round its rings, and the height of its axis. */
const TAIL_RING = 10;
const TAIL_Y = 0.283;
/** The tail leaves the rump between y ≈ 0.25 and 0.31; the thighs behind the cut are below that. */
const TAIL_CUT_ABOVE = 0.252;
/** Depth of the fur added over the source (a little: it is already full-bodied). */
const FUR_DEPTH = 0.002;
{
  const idx: number[] = [];
  for (let t = 0; t < body0.idx.length; t += 3) {
    const zs = [0, 1, 2].map((k) => body0.pos[body0.idx[t + k] * 3 + 2]);
    const ys = [0, 1, 2].map((k) => body0.pos[body0.idx[t + k] * 3 + 1]);
    // Only the tail: high up just behind the rump, lower further back as it droops (the heels reach
    // back to z ≈ -0.225 below y = 0.13 and must keep their backs).
    const z = (zs[0] + zs[1] + zs[2]) / 3;
    const y = (ys[0] + ys[1] + ys[2]) / 3;
    const tail = (z <= TAIL_CUT && y > TAIL_CUT_ABOVE) || (Math.min(...zs) < -0.226 && y > 0.16) || z < -0.3;
    if (!tail) idx.push(body0.idx[t], body0.idx[t + 1], body0.idx[t + 2]);
  }
  body0.idx = idx;
}
const body = await reduce(body0, targetTris);
/** The open loop the tail cut leaves on the rump (body vertex indices). */
let stump: number[] = [];
/** The first vertex of the new tail. */
let tailFrom = 0;
{
  // The stump the cut leaves.
  const count = new Map<string, number>();
  const dir: [number, number][] = [];
  for (let t = 0; t < body.idx.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = body.idx[t + k];
      const b = body.idx[t + ((k + 1) % 3)];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      count.set(key, (count.get(key) ?? 0) + 1);
      dir.push([a, b]);
    }
  // Every open edge is the cut's (the source is closed): walked into a loop, joined to the tail.
  const next = new Map<number, number>();
  for (const [a, b] of dir) if (count.get(a < b ? `${a}_${b}` : `${b}_${a}`) === 1) next.set(b, a);
  const loop: number[] = [];
  for (let v = next.keys().next().value; v !== undefined && !loop.includes(v); v = next.get(v)) loop.push(v);
  if (loop.length !== next.size) throw new Error(`the tail cut left ${next.size} open edges, not one loop`);
  stump = loop;
}
{
  // Fur everywhere but round the eyes.
  inflate(body, FUR_DEPTH, EYE);
}
{
  // The tail, its root a little behind the stump, joined to it so the root bends with the tail.
  let back = 0;
  for (const v of stump) back = Math.min(back, body.pos[v * 3 + 2]);
  tailFrom = body.pos.length / 3;
  const ring = tailFrom;
  append(body, tailTube(back - 0.012));
  stitch(body, stump, ring);
  // The fur must come out closed and facing out.
  const n = new Map<string, number>();
  let vol = 0;
  for (let t = 0; t < body.idx.length; t += 3) {
    const [i, j, k] = [body.idx[t], body.idx[t + 1], body.idx[t + 2]];
    for (const [a, b] of [[i, j], [j, k], [k, i]]) n.set(a < b ? `${a}_${b}` : `${b}_${a}`, (n.get(a < b ? `${a}_${b}` : `${b}_${a}`) ?? 0) + 1);
    const [p, q, r] = [i, j, k].map((v) => body.pos.slice(v * 3, v * 3 + 3));
    vol += (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
  }
  const open = [...n.values()].filter((c) => c !== 2).length;
  // Consistently wound: every edge used once each way.
  const directed = new Set<string>();
  let twisted = 0;
  for (let t = 0; t < body.idx.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const key = `${body.idx[t + e]}_${body.idx[t + ((e + 1) % 3)]}`;
      if (directed.has(key)) twisted++;
      directed.add(key);
    }
  console.log(`fur: ${open} open or shared edges, ${twisted} wound the wrong way, volume ${vol.toFixed(5)}`);
}
const eyes = eyes0;
const pupils = pupils0;
console.log(`body ${body0.idx.length / 3} → ${body.idx.length / 3} tris (${body.pos.length / 3} verts); eyes ${eyes.idx.length / 3}, pupils ${pupils.idx.length / 3}`);

// ---------------------------------------------------------------- 2. skeleton

/**
 * Joint positions in model units, measured on the static model (side and front views with a grid,
 * npm run import:cat -- ... --static, then debug/catref.html). Left side (+x); right is mirrored.
 */
interface JointDef {
  name: string;
  parent: string | null;
  at: V3;
}
const JOINTS: JointDef[] = JSON.parse(readFileSync(join('tools', 'cat-joints.json'), 'utf8'));
// The eyes get a joint each at their centre (closing them is scaling it).
JOINTS.push({ name: 'eyeL', parent: 'head', at: EYE });
const out = new Document();
out.createBuffer();
const scene = out.createScene('cat');
const rootNode = out.createNode('cat');
scene.addChild(rootNode);

const fur = out.createMaterial('fur').setBaseColorFactor([0.1, 0.1, 0.13, 1]).setRoughnessFactor(0.9);
const eyeMat = out.createMaterial('eye').setBaseColorFactor([0.78, 0.85, 0.31, 1]);
const pupilMat = out.createMaterial('pupil').setBaseColorFactor([0.02, 0.02, 0.02, 1]);

function primitive(g: { pos: number[]; idx: number[] }, mat: ReturnType<Document['createMaterial']>) {
  const prim = out
    .createPrimitive()
    .setAttribute('POSITION', out.createAccessor().setType('VEC3').setArray(new Float32Array(g.pos)))
    .setIndices(out.createAccessor().setType('SCALAR').setArray(new Uint32Array(g.idx)))
    .setMaterial(mat);
  return prim;
}

if (staticOnly) {
  const mesh = out.createMesh('cat').addPrimitive(primitive(body, fur)).addPrimitive(primitive(eyes, eyeMat)).addPrimitive(primitive(pupils, pupilMat));
  rootNode.setMesh(mesh);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, 'cat-static.glb'), await io.writeBinary(out));
  console.log(`→ ${join(OUT_DIR, 'cat-static.glb')}`);
  process.exit(0);
}

// Mirror the left joints to the right.
const joints: JointDef[] = [];
for (const j of JOINTS) {
  joints.push(j);
  if (j.name.endsWith('L'))
    joints.push({ name: j.name.slice(0, -1) + 'R', parent: j.parent?.endsWith('L') ? j.parent.slice(0, -1) + 'R' : j.parent, at: [-j.at[0], j.at[1], j.at[2]] });
}
const byName = new Map(joints.map((j) => [j.name, j]));
const nodes = new Map<string, GNode>();
for (const j of joints) {
  const p = j.parent ? byName.get(j.parent)!.at : ([0, 0, 0] as V3);
  const n = out.createNode(j.name).setTranslation([j.at[0] - p[0], j.at[1] - p[1], j.at[2] - p[2]]);
  nodes.set(j.name, n);
  (j.parent ? nodes.get(j.parent)! : rootNode).addChild(n);
}

// ---------------------------------------------------------------- 3. skin

const weights = skinWeights(body.pos, body.idx, joints, tailFrom);
const N = body.pos.length / 3;
const jIdx = new Uint16Array(N * 4);
const jW = new Float32Array(N * 4);
for (let v = 0; v < N; v++) {
  const top = [...weights[v].entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  top.forEach(([j, w], k) => {
    jIdx[v * 4 + k] = j;
    jW[v * 4 + k] = w / sum;
  });
}
const eyeIdx = [joints.findIndex((j) => j.name === 'eyeL'), joints.findIndex((j) => j.name === 'eyeR')];
/** Eyes and pupils: wholly on the eye joint of their side. */
const rigid = (g: { pos: number[] }) => {
  const n = g.pos.length / 3;
  const ji = new Uint16Array(n * 4);
  const jw = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    ji[v * 4] = g.pos[v * 3] > 0 ? eyeIdx[0] : eyeIdx[1];
    jw[v * 4] = 1;
  }
  return [ji, jw] as const;
};
const mesh = out.createMesh('cat');
const add = (g: { pos: number[]; idx: number[] }, mat: ReturnType<Document['createMaterial']>, ji: Uint16Array<ArrayBuffer>, jw: Float32Array<ArrayBuffer>) =>
  mesh.addPrimitive(
    primitive(g, mat)
      .setAttribute('JOINTS_0', out.createAccessor().setType('VEC4').setArray(ji))
      .setAttribute('WEIGHTS_0', out.createAccessor().setType('VEC4').setArray(jw)),
  );
add(body, fur, jIdx, jW);
add(eyes, eyeMat, ...rigid(eyes));
add(pupils, pupilMat, ...rigid(pupils));
// Inverse bind matrices: the joints are only translated (world position `at`).
const ibm = new Float32Array(joints.length * 16);
joints.forEach((j, i) => {
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -j.at[0], -j.at[1], -j.at[2], 1], i * 16);
});
const skin = out
  .createSkin('cat')
  .setSkeleton(nodes.get(joints[0].name)!)
  .setInverseBindMatrices(out.createAccessor().setType('MAT4').setArray(ibm));
for (const j of joints) skin.addJoint(nodes.get(j.name)!);
const skinned = out.createNode('fur').setMesh(mesh).setSkin(skin);
rootNode.addChild(skinned);

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'cat.glb'), await io.writeBinary(out));
writeFileSync(
  join(OUT_DIR, 'cat-source.json'),
  JSON.stringify({ title: src.title, author: src.author, source: src.source, license: src.license, triangles: body.idx.length / 3 }, null, 2) + '\n',
);
console.log(`→ ${join(OUT_DIR, 'cat.glb')}: ${joints.length} joints`);

// ---------------------------------------------------------------- skinning

/**
 * Weights per vertex (joint index → weight). Each vertex picks a region by the nearest bone
 * segment among the bones allowed for it (left limbs only on the left, the tail only behind the
 * pelvis...), gets weights from its distance to that region's bone segments, and the weights are
 * then smoothed over the mesh's edges so they blend across joints.
 */
function skinWeights(pos: number[], idx: number[], js: JointDef[], tailFrom: number): Map<number, number>[] {
  const n = pos.length / 3;
  // Bone segments: from a joint to each child (a leaf joint gets a short stub along its parent's direction).
  interface Seg {
    joint: number;
    a: V3;
    b: V3;
    region: string;
  }
  const segs: Seg[] = [];
  js.forEach((j, i) => {
    const kids = js.filter((k) => k.parent === j.name);
    const region = regionOf(j.name);
    if (region === null) return;
    const targets = kids.filter((k) => regionOf(k.name) === region && !k.name.startsWith('ear'));
    if (targets.length === 0) {
      const p = j.parent ? byName.get(j.parent)!.at : j.at;
      const d: V3 = [j.at[0] - p[0], j.at[1] - p[1], j.at[2] - p[2]];
      const len = Math.hypot(...d) || 1;
      const stub = j.name.startsWith('toe') ? 0.025 : j.name === 'head' ? 0.05 : j.name.startsWith('ear') ? 0.035 : 0.04;
      segs.push({ joint: i, a: j.at, b: [j.at[0] + (d[0] / len) * stub, j.at[1] + (d[1] / len) * stub, j.at[2] + (d[2] / len) * stub], region });
    } else for (const k of targets) segs.push({ joint: i, a: j.at, b: k.at, region });
  });
  const P = (v: number): V3 => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
  const dist = (p: V3, s: Seg) => {
    const ab: V3 = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]];
    const ap: V3 = [p[0] - s.a[0], p[1] - s.a[1], p[2] - s.a[2]];
    const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1)));
    return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
  };
  /**
   * Distance to a bone segment as the region choice sees it: limbs are kept off the belly and chest
   * near the midline (the flank fold would otherwise follow the knee and tear the belly), and off
   * the flanks between them.
   */
  const elbowZ = byName.get('radiusL')!.at[2];
  const kneeZ = byName.get('tibiaL')!.at[2];
  const pick = (p: V3, s: Seg) => {
    const fore = s.region.startsWith('fore');
    const hind = s.region.startsWith('hind');
    if (!fore && !hind) return dist(p, s);
    // The flank behind the elbow and in front of the knee belongs to the trunk: the full body's
    // sides would otherwise follow the upper limbs and fold in when the legs tuck under.
    const flank = fore ? Math.max(0, elbowZ - 0.01 - p[2]) : Math.max(0, p[2] - kneeZ - 0.015);
    return dist(p, s) + Math.max(0, 0.04 - Math.abs(p[0])) * 2.5 + flank * 1.5;
  };
  const allowed = (p: V3, s: Seg, v: number) => {
    // Only the new tail goes with the tail bones; the rump stays on the trunk (the smoothing below
    // blends the join), or it would turn with the tail and tear open round its root.
    if (s.region === 'tail' && v < tailFrom) return false;
    const side = s.region.endsWith('L') ? 1 : s.region.endsWith('R') ? -1 : 0;
    if (side && p[0] * side < -0.004) return false;
    return true;
  };
  const w: Map<number, number>[] = [];
  for (let v = 0; v < n; v++) {
    const p = P(v);
    let best: Seg | null = null;
    let bd = Infinity;
    for (const s of segs) {
      if (!allowed(p, s, v)) continue;
      const d = pick(p, s);
      if (d < bd) (bd = d), (best = s);
    }
    const m = new Map<number, number>();
    // Within the region: inverse-distance weights over its bones (near bones dominate).
    for (const s of segs) {
      if (s.region !== best!.region || !allowed(p, s, v)) continue;
      const d = pick(p, s);
      const x = 1 / Math.max(1e-4, d - bd + 0.004) ** 3;
      m.set(s.joint, Math.max(m.get(s.joint) ?? 0, x));
    }
    const sum = [...m.values()].reduce((a, b) => a + b, 0);
    for (const [k, x] of m) m.set(k, x / sum);
    w.push(m);
  }
  // Smooth over the mesh edges.
  const nb: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < idx.length; t += 3)
    for (let e = 0; e < 3; e++) {
      nb[idx[t + e]].add(idx[t + ((e + 1) % 3)]);
      nb[idx[t + ((e + 1) % 3)]].add(idx[t + e]);
    }
  let cur = w;
  for (let it = 0; it < SMOOTH; it++) {
    cur = cur.map((m, v) => {
      const o = new Map<number, number>();
      for (const [k, x] of m) o.set(k, x * 0.5);
      const k = 0.5 / Math.max(1, nb[v].size);
      for (const u of nb[v]) for (const [j, x] of cur[u]) o.set(j, (o.get(j) ?? 0) + x * k);
      return o;
    });
  }
  return cur;
}

/** Skinning region of a joint (null: carries no skin). */
function regionOf(name: string): string | null {
  if (name === 'root' || name.startsWith('eye')) return null;
  const m = name.match(/^(scapula|humerus|radius|carpus|toeF|femur|tibia|tarsus|toeH)([LR])$/);
  if (m) return (/^(scapula|humerus|radius|carpus|toeF)$/.test(m[1]) ? 'fore' : 'hind') + m[2];
  if (name.startsWith('tail')) return 'tail';
  if (name.startsWith('ear')) return 'head';
  if (name === 'head') return 'head';
  return 'trunk';
}


// ---------------------------------------------------------------- fur, tail

/** Short fur over the hairless source: every vertex pushed out along its normal (not the ears). */
function inflate(g: { pos: number[]; idx: number[] }, d: number, eyeC: number[]) {
  const n = new Float32Array(g.pos.length);
  for (let t = 0; t < g.idx.length; t += 3) {
    const [a, b, c] = [g.idx[t], g.idx[t + 1], g.idx[t + 2]];
    const P = (i: number) => [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]];
    const [pa, pb, pc] = [P(a), P(b), P(c)];
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) n[i * 3 + k] += f[k];
  }
  for (let i = 0; i < g.pos.length / 3; i++) {
    const l = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1;
    // Ears stay thin (nothing above the crown), and the lids round the eyes stay where they are.
    const eye = Math.hypot(Math.abs(g.pos[i * 3]) - eyeC[0], g.pos[i * 3 + 1] - eyeC[1], g.pos[i * 3 + 2] - eyeC[2]);
    const k = d * (1 - Math.max(0, Math.min(1, (g.pos[i * 3 + 1] - 0.37) / 0.01))) * Math.max(0, Math.min(1, (eye - 0.014) / 0.012));
    for (let c = 0; c < 3; c++) g.pos[i * 3 + c] += (n[i * 3 + c] / l) * k;
  }
}

/**
 * A closed ellipsoid round `c` with semi-axes `r`, both eyes' worth: one at c, one mirrored to -x
 * (the right eye is the left one mirrored, wound the other way round to face out).
 */
function ellipsoid(c: V3, r: V3, rings: number, segs: number): { pos: number[]; idx: number[] } {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= rings; i++) {
      const th = (i / rings) * Math.PI;
      for (let k = 0; k < segs; k++) {
        const ph = (k / segs) * Math.PI * 2;
        pos.push(side * (c[0] + r[0] * Math.sin(th) * Math.cos(ph)), c[1] + r[1] * Math.cos(th), c[2] + r[2] * Math.sin(th) * Math.sin(ph));
      }
    }
    for (let i = 0; i < rings; i++)
      for (let k = 0; k < segs; k++) {
        const a = base + i * segs + k;
        const b = base + i * segs + ((k + 1) % segs);
        const c2 = a + segs;
        const d = b + segs;
        if (side > 0) idx.push(a, b, c2, b, d, c2);
        else idx.push(a, c2, b, b, c2, d);
      }
  }
  return { pos, idx };
}

function append(g: { pos: number[]; idx: number[] }, h: { pos: number[]; idx: number[] }) {
  const base = g.pos.length / 3;
  g.pos.push(...h.pos);
  for (const i of h.idx) g.idx.push(base + i);
}

/** A tapering tube from inside the rump straight back (the bind pose), with a rounded tip. */
/**
 * A tapering tube from the rump straight back (the bind pose), with a rounded tip and its root ring
 * left open, to be stitched to the stump (stitch below). Its tip stays at z ≈ -0.49.
 */
function tailTube(start: number): { pos: number[]; idx: number[] } {
  const len = 0.49 + start;
  const y0 = TAIL_Y;
  const n = TAIL_RING;
  const rings = 24;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1);
    // Slender (as before), widening at the root into the full-bodied rump's stump.
    const root = Math.max(0, 1 - t / 0.3) ** 2;
    const r = (0.016 - 0.007 * t + 0.01 * root) * (i === rings - 1 ? 0.5 : i === rings - 2 ? 0.85 : 1);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      pos.push(Math.cos(a) * r, y0 + Math.sin(a) * r * 0.95, start - t * len);
    }
  }
  for (let i = 0; i + 1 < rings; i++)
    for (let k = 0; k < n; k++) {
      const a = i * n + k;
      const b = i * n + ((k + 1) % n);
      const c = (i + 1) * n + k;
      const d = (i + 1) * n + ((k + 1) % n);
      // Outward-facing (counter-clockwise seen from outside, the tube running along -z).
      idx.push(a, c, b, b, c, d);
    }
  const tip = pos.length / 3;
  pos.push(0, y0, start - len - 0.004);
  for (let k = 0; k < n; k++) idx.push((rings - 1) * n + ((k + 1) % n), (rings - 1) * n + k, tip);
  return { pos, idx };
}

/**
 * Join the stump's open loop to the tail's root ring (vertex `ring` onwards, TAIL_RING of them) with
 * a band of triangles, both walked round the tail's axis by angle.
 */
function stitch(g: { pos: number[]; idx: number[] }, loop: number[], ring: number) {
  const ang = (i: number) => {
    const a = Math.atan2(g.pos[i * 3 + 1] - TAIL_Y, g.pos[i * 3]);
    return a < 0 ? a + Math.PI * 2 : a;
  };
  // The stump's loop in its own order (it need not be star-shaped round the axis), turned to run
  // anticlockwise and to start at its smallest angle, like the ring.
  let area = 0;
  for (let k = 0; k < loop.length; k++) {
    const [p, q] = [loop[k], loop[(k + 1) % loop.length]];
    area += g.pos[p * 3] * (g.pos[q * 3 + 1] - TAIL_Y) - g.pos[q * 3] * (g.pos[p * 3 + 1] - TAIL_Y);
  }
  const ordered = area < 0 ? [...loop].reverse() : [...loop];
  const first = ordered.reduce((m, v, k) => (ang(v) < ang(ordered[m]) ? k : m), 0);
  const A = [...ordered.slice(first), ...ordered.slice(0, first)];
  const B = Array.from({ length: TAIL_RING }, (_, k) => ring + k);
  // The loop runs against its triangles' edges, so a band triangle taking a loop edge in the loop's
  // direction faces the same way as the surface it joins; reversed above, every triangle is flipped.
  const flip = area < 0;
  const tri = (a: number, b: number, c: number) => (flip ? g.idx.push(b, a, c) : g.idx.push(a, b, c));
  // Angles along A, unwrapped so they keep rising.
  const angA: number[] = [];
  for (const v of A) {
    let x = ang(v);
    while (angA.length && x < angA[angA.length - 1] - Math.PI) x += Math.PI * 2;
    angA.push(x);
  }
  const angB = B.map(ang);
  // Zip the two rings, always advancing the one whose next vertex comes first.
  let i = 0;
  let j = 0;
  while (i < A.length || j < B.length) {
    const ai = A[i % A.length];
    const bj = B[j % B.length];
    const na = i < A.length ? (i + 1 < A.length ? angA[i + 1] : angA[0] + Math.PI * 2) : Infinity;
    const nb = j < B.length ? (j + 1 < B.length ? angB[j + 1] : angB[0] + Math.PI * 2) : Infinity;
    if (na <= nb) {
      tri(ai, A[(i + 1) % A.length], bj);
      i++;
    } else {
      tri(ai, B[(j + 1) % B.length], bj);
      j++;
    }
  }
}
