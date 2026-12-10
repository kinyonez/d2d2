import { Grid, bfsDistance, labelComponents } from '../core/grid';
import { Rng } from '../core/rng';
import { GenerationError } from './palace';
import { Ground, KEY_PARTS, buildGraph, dirToAngle, rectPoly, type KeyMarker, type Portal, type Rect, type Region, type StageLayout, type Vec2 } from './types';

/**
 * Office generator: an open-plan floor of a 1990s American office.
 *
 * Aisles run in a grid; between them stand blocks of four square cubicles (2 × 2) divided by low
 * fabric partitions, a little below eye height. Each cubicle opens at its outer corner, towards the
 * aisle crossing there. The blocks of the first row stand against the north wall, so the vertical
 * aisles end on it: the entrance and the exit are doors at the ends of two of them, far apart. The
 * south side is a curtain wall of windows, with an aisle along it; aisles also run down the east
 * and west walls. Structural columns stand where the four cubicles of a block meet, on every other
 * block. The key parts lie on desks in three cubicles, below the partitions, so they are only seen
 * from the opening or from close by.
 *
 * Cubicles are furnished here in cubicle-local coordinates: u from the block centre towards the
 * aisle along x, v towards the aisle along z, both 0..CUBE. The desk is an L along the two
 * inner partitions; the free floor is the outer corner, where the opening is.
 */

export interface OfficeParams {
  /** Blocks along x (the long side) and z. */
  nx: [number, number];
  nz: [number, number];
  /** Aisle width between partition centre lines. */
  aisle: number;
  /** Aisle along the windows. */
  windowAisle: number;
  height: number;
  partition: number;
}

export const OFFICE_PARAMS: OfficeParams = { nx: [7, 9], nz: [3, 4], aisle: 1.8, windowAisle: 2.4, height: 2.75, partition: 1.45 };

/** Cubicle pitch (partition centre line to centre line). */
export const CUBE = 2.4;
/** Outer wall thickness. */
export const OFFICE_WALL = 0.3;
/** Opening at the outer corner: how far each outer partition stops short of the corner. */
export const OPENING = 0.95;
/** Desk depth and height. */
export const DESK_D = 0.7;
export const DESK_H = 0.72;
/** Partition thickness. */
export const PANEL_T = 0.06;
export const COLUMN = 0.56;

export type OfficeItemKind = 'desk' | 'pc' | 'chair' | 'phone' | 'bin' | 'wagon' | 'tray' | 'binders' | 'printer' | 'papers' | 'key';

/** Furniture in cubicle-local coordinates. */
export interface OfficeItem {
  kind: OfficeItemKind;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** The way its front looks: +u or +v (towards the free floor). */
  face: 'u' | 'v';
}

export interface Cubicle {
  region: number;
  /** World position of the inner corner (the block centre). */
  origin: Vec2;
  /** World direction of +u and +v (±1 along x and z). */
  su: number;
  sv: number;
  /** The v = CUBE side is the building's north wall (no partition, no opening there). */
  againstWall: boolean;
  items: OfficeItem[];
  seed: number;
}

export interface OfficeExtra {
  params: OfficeParams;
  cubicles: Cubicle[];
  /** Block rectangles (outer partition centre lines). */
  blocks: Rect[];
  /** Columns at block centres. */
  columns: Vec2[];
  /** Partition runs: centre lines, axis-aligned. */
  partitions: { a: Vec2; b: Vec2 }[];
  /** x of every vertical aisle's centre line, west to east. */
  aisles: number[];
  /** z of the inside face of the curtain wall. */
  windowZ: number;
  /** Palette: 0 = teal fabric and black trim, 1 = light grey with a mint band. */
  palette: number;
}

/** World point for cubicle-local (u, v). */
export function cubeToWorld(c: Cubicle, u: number, v: number): Vec2 {
  return { x: c.origin.x + c.su * u, z: c.origin.z + c.sv * v };
}

export function cubeRect(c: Cubicle, u0: number, u1: number, v0: number, v1: number): Rect {
  const a = cubeToWorld(c, u0, v0);
  const b = cubeToWorld(c, u1, v1);
  return { x0: Math.min(a.x, b.x), z0: Math.min(a.z, b.z), x1: Math.max(a.x, b.x), z1: Math.max(a.z, b.z) };
}

export function generateOffice(seed: number, p: OfficeParams = OFFICE_PARAMS): StageLayout {
  const rng = new Rng(seed);
  const nx = rng.int(p.nx[0], p.nx[1]);
  const nz = rng.int(p.nz[0], p.nz[1]);
  const B = 2 * CUBE;
  const W = 2 * OFFICE_WALL + p.aisle + nx * (B + p.aisle);
  const windowZ = OFFICE_WALL + nz * B + (nz - 1) * p.aisle + p.windowAisle;
  const D = windowZ + OFFICE_WALL;
  const cell = 0.1;
  const gw = Math.round(W / cell);
  const gh = Math.round(D / cell);

  const label = Grid.i16(gw, gh, cell);
  label.data.fill(-1);
  const regions: Region[] = [];
  const portals: Portal[] = [];
  const cubicles: Cubicle[] = [];
  const blocks: Rect[] = [];
  const columns: Vec2[] = [];
  const partitions: { a: Vec2; b: Vec2 }[] = [];
  const aisles: number[] = [];

  // Aisles: one region over the whole open floor; cubicles are painted over it.
  const aisleId = 0;
  regions.push({ id: aisleId, kind: 'corridor', poly: rectPoly({ x0: OFFICE_WALL, z0: OFFICE_WALL, x1: W - OFFICE_WALL, z1: windowZ }), ceiling: p.height });
  label.fillRect(OFFICE_WALL, OFFICE_WALL, W - OFFICE_WALL, windowZ, aisleId);
  for (let i = 0; i <= nx; i++) aisles.push(OFFICE_WALL + p.aisle / 2 + i * (B + p.aisle));

  const cubeRng = rng.fork('cubicles');
  const blocked = Grid.u8(gw, gh, cell);
  const block = (r: Rect) => blocked.fillRect(r.x0, r.z0, r.x1, r.z1, 1);
  const T = PANEL_T / 2 + 0.02;
  const wallRun = (a: Vec2, b: Vec2) => {
    if (Math.hypot(b.x - a.x, b.z - a.z) < 0.05) return;
    partitions.push({ a, b });
    block({ x0: Math.min(a.x, b.x) - T, z0: Math.min(a.z, b.z) - T, x1: Math.max(a.x, b.x) + T, z1: Math.max(a.z, b.z) + T });
  };

  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x0 = OFFICE_WALL + p.aisle + i * (B + p.aisle);
      const z0 = OFFICE_WALL + j * (B + p.aisle);
      const rect = { x0, z0, x1: x0 + B, z1: z0 + B };
      blocks.push(rect);
      const cx = x0 + CUBE;
      const cz = z0 + CUBE;
      // The cross through the block centre.
      wallRun({ x: x0, z: cz }, { x: x0 + B, z: cz });
      wallRun({ x: cx, z: j === 0 ? OFFICE_WALL : z0 }, { x: cx, z: z0 + B });
      // Columns on every other block, on a regular grid.
      if (i % 2 === 1 && j % 2 === (nz > 3 ? 1 : 0)) {
        columns.push({ x: cx, z: cz });
        block({ x0: cx - COLUMN / 2, z0: cz - COLUMN / 2, x1: cx + COLUMN / 2, z1: cz + COLUMN / 2 });
      }
      for (const su of [-1, 1])
        for (const sv of [-1, 1]) {
          const againstWall = j === 0 && sv === -1;
          const c: Cubicle = { region: regions.length, origin: { x: cx, z: cz }, su, sv, againstWall, items: [], seed: cubeRng.int(0, 0x7fffffff) };
          // Outer partitions, stopping short of the outer corner.
          const at = (u: number, v: number) => cubeToWorld(c, u, v);
          wallRun(at(CUBE, 0), at(CUBE, CUBE - OPENING));
          if (!againstWall) wallRun(at(0, CUBE), at(CUBE - OPENING, CUBE));
          const r = cubeRect(c, 0, CUBE, 0, CUBE);
          regions.push({ id: c.region, kind: 'room', poly: rectPoly(r), ceiling: p.height });
          label.fillRect(r.x0, r.z0, r.x1, r.z1, c.region);
          furnish(c, cubeRng);
          for (const it of c.items) if (it.kind === 'desk' || it.kind === 'chair') block(cubeRect(c, it.u0, it.u1, it.v0, it.v1));
          const o = at(CUBE - OPENING / 2, againstWall ? CUBE - OPENING / 2 : CUBE - OPENING / 2);
          portals.push({ id: portals.length, kind: 'opening', a: aisleId, b: c.region, pos: o, normal: { x: su, z: sv }, width: OPENING * Math.SQRT2, height: p.partition });
          cubicles.push(c);
        }
    }

  // ---------- masks
  const walkable = label.like(Uint8Array);
  const occluder = label.like(Uint8Array);
  const ground = label.like(Uint8Array);
  const colBlock = label.like(Uint8Array);
  for (const c of columns) colBlock.fillRect(c.x - COLUMN / 2, c.z - COLUMN / 2, c.x + COLUMN / 2, c.z + COLUMN / 2, 1);
  for (let i = 0; i < walkable.data.length; i++) {
    const wall = label.data[i] < 0;
    const free = !wall && !blocked.data[i];
    walkable.data[i] = free ? 1 : 0;
    // Partitions are below the eye: only the walls and columns hide anything.
    occluder.data[i] = wall || colBlock.data[i] ? 1 : 0;
    ground.data[i] = free ? Ground.Carpet : Ground.None;
  }
  if (labelComponents(walkable).sizes.filter((s) => s > 20).length !== 1) throw new GenerationError('office floor split');

  // ---------- entrance and exit: doors at the north ends of two vertical aisles, far apart
  const endRng = rng.fork('ends');
  const diag = Math.hypot(W, D);
  const doorAt = (k: number) => ({
    face: { x: aisles[k], z: OFFICE_WALL },
    approach: { x: aisles[k], z: OFFICE_WALL + 0.75 },
    spawn: { x: aisles[k], z: OFFICE_WALL + 1.5 },
  });
  const pairs: [number, number][] = [];
  for (const a of [0, 1]) for (const b of [nx - 1, nx]) pairs.push([a, b]);
  let pair: [number, number] | null = null;
  for (const [a, b] of endRng.shuffle(pairs)) {
    const s = doorAt(a).spawn;
    const d = bfsDistance(walkable, walkable.cx(s.x), walkable.cz(s.z));
    const e = doorAt(b).approach;
    const steps = d[walkable.idx(walkable.cx(e.x), walkable.cz(e.z))];
    if (steps >= 0 && steps * cell >= diag * 0.84) {
      pair = [a, b];
      break;
    }
  }
  if (!pair) throw new GenerationError('office doors too close');
  if (endRng.chance(0.5)) pair = [pair[1], pair[0]];
  const ent = doorAt(pair[0]);
  const ext = doorAt(pair[1]);
  const south = { x: 0, z: 1 };
  portals.push({ id: portals.length, kind: 'entrance', a: -1, b: aisleId, pos: ent.face, normal: south, width: p.aisle, height: 2.2 });
  portals.push({ id: portals.length, kind: 'exit', a: aisleId, b: -1, pos: ext.face, normal: { x: 0, z: -1 }, width: p.aisle, height: 2.2 });

  // ---------- key parts: on the desks of three cubicles, apart from each other and the doors
  const keyRng = rng.fork('keys');
  const fromSpawn = bfsDistance(walkable, walkable.cx(ent.spawn.x), walkable.cz(ent.spawn.z));
  const standOf = (c: Cubicle) => {
    const k = c.items.find((it) => it.kind === 'key')!;
    // The key sits on the desk; the player picks it up standing in front of it.
    const along = k.u0 < DESK_D ? { u: DESK_D + 0.35, v: (k.v0 + k.v1) / 2 } : { u: (k.u0 + k.u1) / 2, v: DESK_D + 0.35 };
    return { stand: cubeToWorld(c, along.u, along.v), show: cubeToWorld(c, (k.u0 + k.u1) / 2, (k.v0 + k.v1) / 2) };
  };
  const usable = cubicles.filter((c) => {
    const { stand } = standOf(c);
    const i = walkable.idx(walkable.cx(stand.x), walkable.cz(stand.z));
    if (fromSpawn[i] < 0 || fromSpawn[i] * cell < 8) return false;
    return Math.hypot(stand.x - ext.approach.x, stand.z - ext.approach.z) > 5;
  });
  let keys: KeyMarker[] | null = null;
  for (let attempt = 0; attempt < 80 && !keys; attempt++) {
    const picked = keyRng.shuffle([...usable]).slice(0, 3);
    if (picked.length < 3) break;
    const spots = picked.map(standOf);
    let ok = true;
    for (let a = 0; a < 3 && ok; a++) {
      const d = bfsDistance(walkable, walkable.cx(spots[a].stand.x), walkable.cz(spots[a].stand.z));
      for (let b = a + 1; b < 3 && ok; b++) {
        const steps = d[walkable.idx(walkable.cx(spots[b].stand.x), walkable.cz(spots[b].stand.z))];
        if (steps < 0 || steps * cell < 14) ok = false;
      }
    }
    if (!ok) continue;
    const parts = keyRng.shuffle([...KEY_PARTS]);
    keys = picked.map((c, n) => ({ pos: spots[n].stand, show: spots[n].show, y: DESK_H + 0.16, angle: 0, part: parts[n], regionId: c.region }));
  }
  if (!keys) throw new GenerationError('office keys too close');
  // Cubicles without a key keep a stack of papers where the key would lie.
  const withKey = new Set(keys.map((k) => k.regionId));
  for (const c of cubicles) for (const it of c.items) if (it.kind === 'key' && !withKey.has(c.region)) it.kind = 'papers';

  return {
    theme: 'office',
    seed,
    bounds: { x0: 0, z0: 0, x1: W, z1: D },
    regions,
    portals,
    graph: buildGraph(portals),
    walkable,
    occluder,
    regionMap: label,
    ground,
    markers: {
      spawn: { pos: ent.spawn, angle: dirToAngle(south) },
      entrance: { pos: ent.face, angle: dirToAngle(south) },
      exit: { pos: ext.face, angle: dirToAngle(south) },
      exitApproach: ext.approach,
      keys,
    },
    extra: { params: p, cubicles, blocks, columns, partitions, aisles, windowZ, palette: rng.fork('palette').int(0, 1) } satisfies OfficeExtra as unknown as Record<string, unknown>,
  };
}

/**
 * The furniture of one cubicle: an L-shaped desk on the inner partitions, the PC (beige CRT on a
 * desktop case) and the chair in front of it, a phone, an overhead bin of binders over the other
 * wing, a pedestal (side wagon) under the desk, a letter tray, and the spot where a key part may lie.
 */
function furnish(c: Cubicle, rng: Rng) {
  const it = (kind: OfficeItemKind, u0: number, u1: number, v0: number, v1: number, face: 'u' | 'v') => c.items.push({ kind, u0, u1, v0, v1, face });
  const e = PANEL_T / 2 + 0.01;
  const far = CUBE - e;
  // Which wing carries the PC: along the u = 0 partition (A) or the v = 0 one (B); mirror u and v.
  const pcOnA = rng.chance(0.5);
  // Items on wing A look along +a, those on wing B along +b.
  const L = (kind: OfficeItemKind, a0: number, a1: number, b0: number, b1: number, front: 'a' | 'b') =>
    pcOnA ? it(kind, a0, a1, b0, b1, front === 'a' ? 'u' : 'v') : it(kind, b0, b1, a0, a1, front === 'a' ? 'v' : 'u');
  // Desk: wing A along u = 0 (full length), wing B along v = 0 from wing A out.
  L('desk', e, e + DESK_D, e, far, 'a');
  L('desk', e + DESK_D, far, e, e + DESK_D, 'b');
  // PC on wing A, the chair in front of it.
  const pv = rng.range(0.85, 1.15);
  L('pc', e + 0.05, e + 0.5, pv - 0.22, pv + 0.22, 'a');
  L('chair', e + DESK_D + 0.08, e + DESK_D + 0.6, pv - 0.26, pv + 0.26, 'a');
  // Phone and maybe a laser printer on wing B; the bin of binders above it.
  L('phone', 1.0, 1.22, e + 0.1, e + 0.32, 'b');
  if (rng.chance(0.3)) L('printer', 1.3, 1.72, e + 0.08, e + 0.5, 'b');
  L('bin', 0.85, far - 0.05, e, e + 0.36, 'b');
  // The side wagon under the far end of wing B, a letter tray at the far end of wing A.
  L('wagon', far - 0.5, far - 0.05, e + 0.05, e + 0.6, 'b');
  L('tray', e + 0.08, e + 0.4, far - 0.42, far - 0.1, 'a');
  // The key spot: on the front half of one wing, away from the PC, the chair and the rest.
  // Binders standing on the other wing.
  const keyOnA = rng.chance(0.5);
  if (keyOnA) L('key', e + DESK_D - 0.45, e + DESK_D - 0.15, 1.5, 1.8, 'a');
  else L('key', 1.85, 2.15, e + DESK_D - 0.45, e + DESK_D - 0.15, 'b');
  if (rng.chance(0.6)) {
    if (keyOnA) L('binders', 1.85, 2.1, e + 0.05, e + 0.3, 'b');
    else L('binders', e + 0.05, e + 0.25, 1.5, 1.75, 'a');
  }
}
