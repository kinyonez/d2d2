import * as THREE from 'three';
import type { Courtyard, CourtyardStyle } from '../gen/courtyard';
import type { Rect, Vec2 } from '../gen/types';
import { mergeAll } from './geom';
import { decal, makeTexture, type Ps1Texture, type TextureKind } from './ps1';

/**
 * Courtyard 3D for the palace-plan stages, in each stage's manner:
 * - palace: an arcade of Tuscan columns and round arches, a parterre of clipped hedges and flowers,
 *   a tiered fountain in a round basin, citrus in terracotta pots;
 * - islamic: slender marble columns under pointed arches with carved stucco spandrels and a green
 *   tiled eave, a long reflecting pool with small fountains, myrtle hedges, orange trees;
 * - museum: square pilotis under a thin white canopy, a flush reflecting pool, trees in concrete
 *   planters on concrete paving.
 */

interface Look {
  column: number;
  columnTex: TextureKind;
  spandrel: number;
  spandrelTex: TextureKind;
  roof: number;
  eave: number;
  paving: number;
  pavingTex: TextureKind;
  rim: number;
  hedge: number;
  planter: number;
}

const LOOKS: Record<CourtyardStyle, Look> = {
  palace: { column: 0xebe0c6, columnTex: 'limestone', spandrel: 0xefe3c8, spandrelTex: 'plaster', roof: 0xe9dcc0, eave: 0xe2d4b4, paving: 0xd8cfbf, pavingTex: 'cobble', rim: 0xe6dcc4, hedge: 0x3d6b32, planter: 0xb0603a },
  islamic: { column: 0xf2eee6, columnTex: 'paint', spandrel: 0xefe3c8, spandrelTex: 'arabesque', roof: 0x5a3a24, eave: 0x2f6b4a, paving: 0xf0ece2, pavingTex: 'slabs', rim: 0xf2eee6, hedge: 0x2f5a2a, planter: 0xd9c7a8 },
  museum: { column: 0x2e3034, columnTex: 'concrete', spandrel: 0xf2f2f0, spandrelTex: 'paint', roof: 0xf2f2f0, eave: 0xf6f6f4, paving: 0xbdbab4, pavingTex: 'concrete', rim: 0xc9c6c0, hedge: 0x4a7a3a, planter: 0xc9c6c0 },
};

export function buildCourtyard(c: Courtyard, style: CourtyardStyle, wallHeight: number, group: THREE.Group, track: <T extends { dispose(): void }>(x: T) => T, seed: number): void {
  const look = LOOKS[style];
  const tex = (kind: TextureKind, k: number) => track(makeTexture(kind, seed + k));
  const mat = (color: number, t?: Ps1Texture, opts: THREE.MeshLambertMaterialParameters = {}) => {
    const m = track(new THREE.MeshLambertMaterial({ color, ...opts }));
    if (t) m.userData.ps1 = t;
    return m;
  };
  const add = (geos: THREE.BufferGeometry[], m: THREE.Material) => {
    const g = mergeAll(geos);
    if (g) group.add(new THREE.Mesh(track(g), m));
  };
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

  const { floor, walk } = c;
  const line: Rect = { x0: floor.x0 + walk, z0: floor.z0 + walk, x1: floor.x1 - walk, z1: floor.z1 - walk };
  const roof = Math.min(c.roof, wallHeight - 0.6);
  const colHalf = style === 'islamic' ? 0.12 : style === 'museum' ? 0.13 : 0.2;

  // ---------- columns
  const columns: THREE.BufferGeometry[] = [];
  const capitals: THREE.BufferGeometry[] = [];
  for (const p of c.columns) {
    if (style === 'palace') {
      columns.push(box(p.x - 0.3, 0, p.z - 0.3, p.x + 0.3, 0.25, p.z + 0.3));
      columns.push(new THREE.CylinderGeometry(0.17, 0.2, roof, 10).translate(p.x, roof / 2, p.z));
    } else if (style === 'islamic') {
      columns.push(new THREE.CylinderGeometry(0.11, 0.12, roof, 8).translate(p.x, roof / 2, p.z));
      capitals.push(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 8).translate(p.x, 0.12, p.z));
    } else columns.push(box(p.x - 0.11, 0, p.z - 0.11, p.x + 0.11, roof, p.z + 0.11));
  }

  // ---------- arches between neighbouring columns (none on the museum's pilotis)
  const spandrels: THREE.BufferGeometry[] = [];
  const n = c.columns.length;
  const bays: [Vec2, Vec2, number][] = [];
  for (let i = 0; i < n && style !== 'museum'; i++) {
    const a = c.columns[i];
    const b = c.columns[(i + 1) % n];
    const collinear = Math.abs(a.x - b.x) < 1e-3 || Math.abs(a.z - b.z) < 1e-3;
    const s = Math.hypot(b.x - a.x, b.z - a.z);
    if (collinear && s >= 0.8 && s <= 6) bays.push([a, b, s]);
  }
  const riseOf = (s: number) => (s / 2 - colHalf) * (style === 'islamic' ? 1.25 : 1);
  // One springing line for the whole arcade, set by the ordinary (narrowest) bay so its crown
  // clears the roof beam; a wider bay (a column left out before a door) gets a flatter arch under
  // the same beam, never one that rises through it.
  const minSpan = bays.length ? Math.min(...bays.map((x) => x[2])) : 0;
  const spring = Math.max(1.8, roof - 0.25 - riseOf(minSpan));
  for (const [a, b, s] of bays) {
    const r = s / 2 - colHalf;
    const rise = Math.min(riseOf(s), roof - 0.2 - spring);
    const top = roof;
    const shape = new THREE.Shape();
    shape.moveTo(-s / 2, top);
    shape.lineTo(-s / 2, spring);
    shape.lineTo(-r, spring);
    for (const [x, y] of archCurve(r, rise, style === 'islamic', 14)) shape.lineTo(x, spring + y);
    shape.lineTo(s / 2, spring);
    shape.lineTo(s / 2, top);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.36, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, -0.18);
    // Shape x along a→b, extrusion across.
    const dx = (b.x - a.x) / s;
    const dz = (b.z - a.z) / s;
    const m = new THREE.Matrix4().set(dx, 0, -dz, (a.x + b.x) / 2, 0, 1, 0, 0, dz, 0, dx, (a.z + b.z) / 2, 0, 0, 0, 1);
    g.applyMatrix4(m);
    spandrels.push(g);
    if (style === 'palace') {
      // Capitals at the springing.
      for (const p of [a, b]) capitals.push(box(p.x - 0.28, spring - 0.22, p.z - 0.28, p.x + 0.28, spring, p.z + 0.28));
    }
  }
  if (style === 'islamic') for (const p of c.columns) capitals.push(box(p.x - 0.18, spring - 0.3, p.z - 0.18, p.x + 0.18, spring, p.z + 0.18));

  // ---------- the covered walk's roof: a slab from the walls to just past the columns
  const slab: THREE.BufferGeometry[] = [];
  const o = 0.35;
  const t0 = roof;
  const t1 = roof + 0.35;
  slab.push(box(floor.x0, t0, floor.z0, floor.x1, t1, line.z0 + o));
  slab.push(box(floor.x0, t0, line.z1 - o, floor.x1, t1, floor.z1));
  slab.push(box(floor.x0, t0, line.z0 + o, line.x0 + o, t1, line.z1 - o));
  slab.push(box(line.x1 - o, t0, line.z0 + o, floor.x1, t1, line.z1 - o));
  // Eave or fascia on the courtyard side.
  const eave: THREE.BufferGeometry[] = [];
  const e0 = { x0: line.x0 + o, z0: line.z0 + o, x1: line.x1 - o, z1: line.z1 - o };
  if (style === 'islamic') {
    // A green glazed-tile eave overhanging the courtyard all round.
    eave.push(box(e0.x0 - 0.45, t1, e0.z0 - 0.45, e0.x1 + 0.45, t1 + 0.12, e0.z0 + 0.3));
    eave.push(box(e0.x0 - 0.45, t1, e0.z1 - 0.3, e0.x1 + 0.45, t1 + 0.12, e0.z1 + 0.45));
    eave.push(box(e0.x0 - 0.45, t1, e0.z0 + 0.3, e0.x0 + 0.3, t1 + 0.12, e0.z1 - 0.3));
    eave.push(box(e0.x1 - 0.3, t1, e0.z0 + 0.3, e0.x1 + 0.45, t1 + 0.12, e0.z1 - 0.3));
  } else {
    const h = style === 'museum' ? 0.08 : 0.3;
    eave.push(box(e0.x0 - 0.1, t1 - h, e0.z0 - 0.1, e0.x1 + 0.1, t1 + 0.05, e0.z0 + 0.1));
    eave.push(box(e0.x0 - 0.1, t1 - h, e0.z1 - 0.1, e0.x1 + 0.1, t1 + 0.05, e0.z1 + 0.1));
    eave.push(box(e0.x0 - 0.1, t1 - h, e0.z0, e0.x0 + 0.1, t1 + 0.05, e0.z1));
    eave.push(box(e0.x1 - 0.1, t1 - h, e0.z0, e0.x1 + 0.1, t1 + 0.05, e0.z1));
  }

  // ---------- paving in the open middle
  // Laid round a rectangular pool (not over it: the paving is biased forward against flicker, so it
  // would cover low water).
  const tile = (x0: number, z0: number, x1: number, z1: number) =>
    x1 - x0 > 0.01 && z1 - z0 > 0.01 ? [new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0.02, (z0 + z1) / 2)] : [];
  const hole = !c.round && c.pool.x1 - c.pool.x0 > 0.2 ? c.pool : null;
  const pavingParts = hole
    ? [
        ...tile(line.x0, line.z0, line.x1, hole.z0),
        ...tile(line.x0, hole.z1, line.x1, line.z1),
        ...tile(line.x0, hole.z0, hole.x0, hole.z1),
        ...tile(hole.x1, hole.z0, line.x1, hole.z1),
      ]
    : tile(line.x0, line.z0, line.x1, line.z1);
  const paving = mergeAll(pavingParts)!;

  // ---------- water
  const rim: THREE.BufferGeometry[] = [];
  const water: THREE.BufferGeometry[] = [];
  const p = c.pool;
  const pcx = (p.x0 + p.x1) / 2;
  const pcz = (p.z0 + p.z1) / 2;
  if (p.x1 - p.x0 > 0.2) {
    if (c.round) {
      const r = (p.x1 - p.x0) / 2;
      // Hollow basins, the water standing in them below the rim: on a solid top it would lie almost
      // in the same plane as the stone and flicker.
      rim.push(...turned([[r + 0.08, 0], [r, 0.5], [r - 0.15, 0.5], [r - 0.15, 0.3]], 20, pcx, pcz));
      water.push(new THREE.CircleGeometry(r - 0.13, 20).rotateX(-Math.PI / 2).translate(pcx, 0.44, pcz));
      // Tiered fountain in the middle.
      rim.push(new THREE.CylinderGeometry(0.18, 0.26, 1.3, 10).translate(pcx, 0.65, pcz));
      rim.push(...turned([[0.15, 1.2], [0.3, 1.2], [0.75, 1.46], [0.65, 1.46], [0.65, 1.4]], 16, pcx, pcz));
      water.push(new THREE.CircleGeometry(0.66, 16).rotateX(-Math.PI / 2).translate(pcx, 1.425, pcz));
      rim.push(new THREE.CylinderGeometry(0.08, 0.12, 0.6, 8).translate(pcx, 1.7, pcz));
      rim.push(new THREE.SphereGeometry(0.14, 8, 6).translate(pcx, 2.05, pcz));
    } else {
      const lip = style === 'museum' ? 0.08 : 0.25;
      const h = style === 'museum' ? 0.12 : 0.3;
      rim.push(box(p.x0 - lip, 0, p.z0 - lip, p.x1 + lip, h, p.z0));
      rim.push(box(p.x0 - lip, 0, p.z1, p.x1 + lip, h, p.z1 + lip));
      rim.push(box(p.x0 - lip, 0, p.z0, p.x0, h, p.z1));
      rim.push(box(p.x1, 0, p.z0, p.x1 + lip, h, p.z1));
      water.push(new THREE.PlaneGeometry(p.x1 - p.x0, p.z1 - p.z0).rotateX(-Math.PI / 2).translate(pcx, h - 0.04, pcz));
      if (style === 'islamic') {
        // A low round fountain at each end of the pool.
        const longX = p.x1 - p.x0 >= p.z1 - p.z0;
        for (const sgn of [-1, 1]) {
          const fx = longX ? pcx + sgn * ((p.x1 - p.x0) / 2 - 0.6) : pcx;
          const fz = longX ? pcz : pcz + sgn * ((p.z1 - p.z0) / 2 - 0.6);
          rim.push(new THREE.CylinderGeometry(0.4, 0.45, 0.45, 12).translate(fx, 0.22, fz));
          rim.push(new THREE.CylinderGeometry(0.06, 0.1, 0.35, 6).translate(fx, 0.6, fz));
        }
      }
    }
  }

  // ---------- planting
  const hedges: THREE.BufferGeometry[] = [];
  const soil: THREE.BufferGeometry[] = [];
  const planters: THREE.BufferGeometry[] = [];
  const flowers: THREE.BufferGeometry[][] = [[], [], []];
  const trunks: THREE.BufferGeometry[] = [];
  const crowns: THREE.BufferGeometry[] = [];
  const fruit: THREE.BufferGeometry[] = [];
  const isTree = (r: Rect) => c.trees.some((t) => t.x > r.x0 && t.x < r.x1 && t.z > r.z0 && t.z < r.z1);
  let fi = 0;
  for (const r of c.beds) {
    if (isTree(r)) {
      planters.push(box(r.x0, 0, r.z0, r.x1, 0.5, r.z1));
      soil.push(box(r.x0 + 0.08, 0.5, r.z0 + 0.08, r.x1 - 0.08, 0.52, r.z1 - 0.08));
      continue;
    }
    if (style === 'palace') {
      // Parterre: a clipped box border, soil, clumps of flowers.
      const b = 0.25;
      hedges.push(box(r.x0, 0, r.z0, r.x1, 0.45, r.z0 + b), box(r.x0, 0, r.z1 - b, r.x1, 0.45, r.z1));
      hedges.push(box(r.x0, 0, r.z0 + b, r.x0 + b, 0.45, r.z1 - b), box(r.x1 - b, 0, r.z0 + b, r.x1, 0.45, r.z1 - b));
      soil.push(box(r.x0 + b, 0, r.z0 + b, r.x1 - b, 0.12, r.z1 - b));
      for (let x = r.x0 + b + 0.3; x < r.x1 - b - 0.2; x += 0.5)
        for (let z = r.z0 + b + 0.3; z < r.z1 - b - 0.2; z += 0.5) flowers[fi++ % 3].push(new THREE.IcosahedronGeometry(0.13, 0).translate(x, 0.22, z));
    } else hedges.push(box(r.x0, 0, r.z0, r.x1, style === 'islamic' ? 0.9 : 0.6, r.z1));
  }
  for (const t of c.trees) {
    const pot = style === 'palace';
    if (pot) planters.push(new THREE.CylinderGeometry(0.32, 0.24, 0.55, 10).translate(t.x, 0.27, t.z));
    const base = pot ? 0.55 : 0.5;
    const h = pot ? 0.9 : style === 'islamic' ? 1.6 : 2.4;
    trunks.push(new THREE.CylinderGeometry(0.06, 0.09, h, 6).translate(t.x, base + h / 2, t.z));
    const cr = pot ? 0.45 : style === 'islamic' ? 0.85 : 1.1;
    crowns.push(new THREE.IcosahedronGeometry(cr, 0).translate(t.x, base + h + cr * 0.6, t.z));
    crowns.push(new THREE.IcosahedronGeometry(cr * 0.7, 0).translate(t.x + cr * 0.4, base + h + cr * 0.2, t.z - cr * 0.3));
    if (style !== 'museum')
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        fruit.push(new THREE.IcosahedronGeometry(0.07, 0).translate(t.x + Math.cos(a) * cr * 0.85, base + h + cr * 0.4 + (k % 2) * 0.2, t.z + Math.sin(a) * cr * 0.85));
      }
  }

  const leaf = tex('stone', 11);
  add(columns, mat(look.column, { map: tex(look.columnTex, 12), size: 1.2 }));
  add(capitals, mat(style === 'islamic' ? 0xe8dcc0 : look.column, { map: tex('limestone', 13), size: 1 }));
  add(spandrels, mat(look.spandrel, { map: tex(look.spandrelTex, 14), size: 1.2 }, { side: THREE.DoubleSide }));
  add(slab, mat(look.roof, { map: tex(style === 'islamic' ? 'wood' : 'plaster', 15), size: 1.5 }, { side: THREE.DoubleSide }));
  add(eave, mat(look.eave, { map: tex(style === 'islamic' ? 'rooftiles' : 'plaster', 16), size: 1 }, { side: THREE.DoubleSide }));
  const pave = new THREE.Mesh(track(paving), decal(mat(look.paving, { map: tex(look.pavingTex, 17), size: style === 'museum' ? 4 : 2 }), 2));
  group.add(pave);
  add(rim, mat(look.rim, { map: tex('limestone', 18), size: 1.5 }));
  add(water, mat(0x4f93a8, { map: tex('water', 19), size: 3, flow: [0.02, 0.03] }));
  add(hedges, mat(look.hedge, { map: leaf, size: 0.6 }));
  add(soil, mat(0x5a3f2a));
  add(planters, mat(look.planter, { map: tex(style === 'museum' ? 'concrete' : 'limestone', 20), size: 1 }));
  [0xc8283c, 0xf2d04a, 0xf4f0f0].forEach((col, i) => add(flowers[i], mat(col)));
  add(trunks, mat(0x5a4030));
  add(crowns, mat(style === 'museum' ? 0x5c8a3e : 0x3e6b34, { map: leaf, size: 0.5 }, { flatShading: true }));
  add(fruit, mat(0xf08a1c));
}

/** A surface of revolution about (x, z) through the (radius, y) points, outside first, flat between them. */
function turned(profile: [number, number][], segments: number, x: number, z: number): THREE.BufferGeometry[] {
  return profile.slice(1).map((b, i) => new THREE.LatheGeometry([new THREE.Vector2(...profile[i]), new THREE.Vector2(...b)], segments).translate(x, 0, z));
}

/**
 * Arch intrados from the left springing (-r, 0) to the right (r, 0): a semicircle (an ellipse when
 * the rise is not r), or a pointed arch of two arcs of radius (r² + h²) / 2r meeting at the crown (0, h).
 */
export function archCurve(r: number, rise: number, pointed: boolean, steps: number): [number, number][] {
  const out: [number, number][] = [];
  if (!pointed) {
    for (let k = 0; k <= steps; k++) {
      const a = Math.PI - (k / steps) * Math.PI;
      out.push([r * Math.cos(a), rise * Math.sin(a)]);
    }
    return out;
  }
  // Two arcs through a crown lower than r would bulge above it: draw a taller arch and squash it.
  if (rise < r * 1.1) return archCurve(r, r * 1.25, true, steps).map(([x, y]) => [x, (y * rise) / (r * 1.25)]);
  const R = (r * r + rise * rise) / (2 * r);
  const cx = -r + R; // centre of the left arc
  const end = Math.atan2(rise, -cx);
  const half = Math.ceil(steps / 2);
  for (let k = 0; k <= half; k++) {
    const a = Math.PI + (end - Math.PI) * (k / half);
    out.push([cx + R * Math.cos(a), R * Math.sin(a)]);
  }
  for (let k = half - 1; k >= 0; k--) {
    const [x, y] = out[k];
    out.push([-x, y]);
  }
  return out;
}
