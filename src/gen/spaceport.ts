import { Grid, labelComponents } from '../core/grid';
import { Rng } from '../core/rng';
import { placeKeysInRooms } from './keys';
import { GenerationError } from './palace';
import { Ground, buildGraph, dirToAngle, type Portal, type Region, type StageLayout, type Vec2 } from './types';

/**
 * Space port generator: a station in orbit, made of round rooms joined by straight tubes.
 *
 * 1. Points are scattered at random, at least `spacing` apart.
 * 2. Points are joined by straight lines, 1–4 per point, none crossing: first the shortest lines
 *    that join everything (a spanning tree), then some of the next shortest at random. A line must
 *    keep clear of the other points' circles and of the other lines.
 * 3. Each point becomes a circle of floor, the circles never overlapping: a small one (fixed size,
 *    a little wider than a corridor) where corridors meet, or a large one (random size) for a
 *    waiting / departure / arrival hall. Dead ends become halls where there is room, or are cut off.
 * 4. A corridor runs along each line between the two circles.
 * 5. The hall rim is split in six: a wall sector (with a boarding gate) between each pair of window
 *    bays, turned to fit the corridor openings best. The entrance and the exit are gates in two
 *    halls far apart; the key parts lie in three random halls.
 *
 * Two styles: clean (a white, quiet, 1960s-film vision of space travel: large domed halls, long
 * glazing, sofas facing the windows) and dirty (a dark, cramped ship's interior, crowded with
 * cables and equipment, small portholes).
 */

export type SpaceportStyle = 'clean' | 'dirty';

export interface SpaceportParams {
  width: number;
  depth: number;
  /** Minimum distance between points. */
  spacing: number;
  corridorW: number;
  /** Radius of the small (junction) circles. */
  nodeR: number;
  /** Radius range of the halls. */
  hallR: [number, number];
  /** Minimum corridor length between two circles. */
  gap: number;
  /** Clear space between a corridor and anything it doesn't join. */
  clear: number;
  /** Extra width either side of a corridor opening in a hall rim (its frame). */
  frame: number;
  /** Share of points that start as halls. */
  hallShare: number;
  /** Chance of each extra (non-tree) line. */
  extraEdges: number;
  /** Hall rim: height of the upright part, and of the dome's crown. */
  wallH: number;
  dome: number;
  corridorH: number;
  /** Floor kept clear inside a hall rim and a corridor wall (coves, conduits). */
  inset: number;
  corridorInset: number;
  /** Boarding bridge length and the docked ship's size, outside the gates. */
  jetway: number;
  ship: number;
  doorH: number;
}

export const SPACEPORT_PARAMS: Record<SpaceportStyle, SpaceportParams> = {
  clean: {
    width: 180,
    depth: 130,
    spacing: 36,
    corridorW: 3.2,
    nodeR: 2.4,
    hallR: [14, 19],
    gap: 6,
    clear: 1.5,
    frame: 0.6,
    hallShare: 0.45,
    extraEdges: 0.45,
    wallH: 4.2,
    dome: 9,
    corridorH: 3.2,
    inset: 1.0,
    corridorInset: 0.45,
    jetway: 14,
    ship: 9,
    doorH: 2.6,
  },
  dirty: {
    width: 96,
    depth: 72,
    spacing: 17,
    corridorW: 1.8,
    nodeR: 1.4,
    hallR: [4.6, 6.4],
    gap: 3,
    clear: 0.8,
    frame: 0.3,
    hallShare: 0.5,
    extraEdges: 0.45,
    wallH: 2.5,
    dome: 3.1,
    corridorH: 2.3,
    inset: 0.45,
    corridorInset: 0.3,
    jetway: 5,
    ship: 5,
    doorH: 2.1,
  },
};

/** A run of a circle's rim, angles in radians (a0 < a1, a1 may pass 2π). */
export interface RimRun {
  a0: number;
  a1: number;
  kind: 'wall' | 'window' | 'open';
}

export interface Gate {
  /** Angle of the gate's centre on the rim. */
  angle: number;
  /** A boarding bridge and a docked ship outside. */
  jetway: boolean;
  role: 'gate' | 'entrance' | 'exit';
  number: number;
}

export interface PortCircle {
  /** Region id. */
  id: number;
  c: Vec2;
  R: number;
  hall: boolean;
  /** Turn of the six-fold rim pattern (wall sectors centred on alpha + k·60°). */
  alpha: number;
  rim: RimRun[];
  /** Corridor openings: angle, half-angle of the bare opening. */
  openings: { angle: number; half: number; corridor: number }[];
  gates: Gate[];
  /** Furniture colour index for this hall. */
  palette: number;
}

export interface PortCorridor {
  /** Region id. */
  id: number;
  /** Circle indices at either end. */
  a: number;
  b: number;
  /** Centre line from circle a's centre to circle b's. */
  p0: Vec2;
  p1: Vec2;
  dir: Vec2;
  length: number;
  /** Along the line: where its side walls leave circle a and reach circle b. */
  t0: number;
  t1: number;
}

export type PortItemKind = 'counter' | 'kiosk' | 'seat' | 'table' | 'rack' | 'console' | 'core';

/** Furniture: a footprint w (across) × d (along `face`) centred on c; round ones use w as diameter. */
export interface PortItem {
  kind: PortItemKind;
  c: Vec2;
  face: Vec2;
  w: number;
  d: number;
  round?: boolean;
  circle: number;
}

export interface SpaceportExtra {
  style: SpaceportStyle;
  params: SpaceportParams;
  circles: PortCircle[];
  corridors: PortCorridor[];
  items: PortItem[];
  doorHeight: number;
}

const TAU = Math.PI * 2;
const SECTOR = TAU / 6;
/** Wall share of each sixth of the rim (windows take the rest). */
const WALL_SHARE = 0.3;

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
const len = (a: Vec2) => Math.hypot(a.x, a.z);
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
const polar = (c: Vec2, r: number, a: number): Vec2 => ({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r });
/** Smallest angle between two directions (radians, 0..π). */
const angleGap = (a: number, b: number) => {
  const d = Math.abs((((a - b) % TAU) + TAU) % TAU);
  return Math.min(d, TAU - d);
};

function pointSeg(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const l2 = ab.x * ab.x + ab.z * ab.z;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.z - a.z) * ab.z) / l2)) : 0;
  return Math.hypot(p.x - a.x - ab.x * t, p.z - a.z - ab.z * t);
}

function cross(o: Vec2, a: Vec2, b: Vec2) {
  return (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
}

function segSeg(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(pointSeg(a, c, d), pointSeg(b, c, d), pointSeg(c, a, b), pointSeg(d, a, b));
}

interface Pt {
  c: Vec2;
  R: number;
  hall: boolean;
}

export function generateSpaceport(seed: number, style?: SpaceportStyle): StageLayout {
  const rng = new Rng(seed);
  const st: SpaceportStyle = style ?? rng.fork('style').pick(['clean', 'dirty'] as const);
  const p = SPACEPORT_PARAMS[st];
  const W = p.width;
  const D = p.depth;
  const h = p.corridorW / 2;

  // ---------- 1. points
  const prng = rng.fork('points');
  const margin = p.hallR[0] + 1.5;
  const pts: Pt[] = [];
  for (let tries = 0; tries < 4000; tries++) {
    const c = { x: prng.range(margin, W - margin), z: prng.range(margin, D - margin) };
    if (pts.every((q) => dist(q.c, c) >= p.spacing)) pts.push({ c, R: p.nodeR, hall: false });
  }

  // ---------- 3a. sizes: some points start as halls, each as large as its neighbours allow
  const toBounds = (c: Vec2) => Math.min(c.x, W - c.x, c.z, D - c.z) - 1;
  const srng = rng.fork('sizes');
  for (const q of pts) q.hall = srng.chance(p.hallShare);
  for (const q of pts) {
    if (!q.hall) continue;
    let maxR = Math.min(p.hallR[1], toBounds(q.c));
    for (const o of pts) if (o !== q) maxR = Math.min(maxR, dist(o.c, q.c) - (o.hall ? (o.R > p.nodeR ? o.R : p.hallR[0]) : p.nodeR) - p.gap);
    if (maxR < p.hallR[0]) {
      q.hall = false;
      continue;
    }
    q.R = srng.range(p.hallR[0], maxR);
  }

  // ---------- 2. lines
  const half = (i: number) => Math.asin(Math.min(1, (h + (pts[i].hall ? p.frame : 0)) / pts[i].R));
  const edges: [number, number][] = [];
  const deg = new Array(pts.length).fill(0);
  const dirAt = (i: number, j: number) => Math.atan2(pts[j].c.z - pts[i].c.z, pts[j].c.x - pts[i].c.x);
  const valid = (i: number, j: number): boolean => {
    if (deg[i] >= 4 || deg[j] >= 4) return false;
    const a = pts[i].c;
    const b = pts[j].c;
    if (dist(a, b) - pts[i].R - pts[j].R < p.gap) return false;
    for (let k = 0; k < pts.length; k++) if (k !== i && k !== j && pointSeg(pts[k].c, a, b) < pts[k].R + h + p.clear) return false;
    for (const [u, v] of edges) {
      const shared = u === i || u === j ? u : v === i || v === j ? v : -1;
      if (shared >= 0) {
        const other = shared === u ? v : u;
        const mine = shared === i ? j : i;
        if (other === mine) return false;
        if (angleGap(dirAt(shared, other), dirAt(shared, mine)) < 2 * half(shared) + 0.07) return false;
      } else if (segSeg(a, b, pts[u].c, pts[v].c) < 2 * h + p.clear) return false;
    }
    return true;
  };
  const cands: [number, number, number][] = [];
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) {
      const d = dist(pts[i].c, pts[j].c);
      if (d < p.spacing * 2.2) cands.push([i, j, d]);
    }
  cands.sort((x, y) => x[2] - y[2]);
  const parent = pts.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const addEdge = (i: number, j: number) => {
    edges.push([i, j]);
    deg[i]++;
    deg[j]++;
    parent[find(i)] = find(j);
  };
  for (const [i, j] of cands) if (find(i) !== find(j) && valid(i, j)) addEdge(i, j);
  const erng = rng.fork('edges');
  for (const [i, j] of cands) {
    if (edges.some(([u, v]) => (u === i && v === j) || (u === j && v === i))) continue;
    if (erng.chance(p.extraEdges) && valid(i, j)) addEdge(i, j);
  }

  // ---------- 3b. dead ends: a hall if there is room, otherwise cut off
  const alive = pts.map(() => true);
  const live = () => edges.filter(([u, v]) => alive[u] && alive[v]);
  for (let changed = true; changed; ) {
    changed = false;
    const es = live();
    const d = pts.map(() => 0);
    for (const [u, v] of es) d[u]++, d[v]++;
    for (let i = 0; i < pts.length; i++) {
      if (!alive[i]) continue;
      if (d[i] === 0) {
        alive[i] = false;
        changed = true;
        continue;
      }
      if (d[i] > 1 || pts[i].hall) continue;
      const q = pts[i];
      let maxR = Math.min(p.hallR[1], toBounds(q.c));
      for (let k = 0; k < pts.length; k++) if (k !== i && alive[k]) maxR = Math.min(maxR, dist(pts[k].c, q.c) - pts[k].R - p.gap);
      for (const [u, v] of es) if (u !== i && v !== i) maxR = Math.min(maxR, pointSeg(q.c, pts[u].c, pts[v].c) - h - p.clear);
      if (maxR >= p.hallR[0]) {
        q.hall = true;
        q.R = srng.range(p.hallR[0], maxR);
      } else alive[i] = false;
      changed = true;
    }
  }
  // Keep the largest connected group.
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  for (const [u, v] of live()) parent[find(u)] = find(v);
  const groups = new Map<number, number[]>();
  pts.forEach((_, i) => {
    if (!alive[i]) return;
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  });
  const keep = [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  const index = new Map<number, number>();
  keep.forEach((i, n) => index.set(i, n));
  const P = keep.map((i) => pts[i]);
  const E = live()
    .filter(([u, v]) => index.has(u) && index.has(v))
    .map(([u, v]) => [index.get(u)!, index.get(v)!] as [number, number]);
  const hallIdx = P.map((q, i) => (q.hall ? i : -1)).filter((i) => i >= 0);
  if (hallIdx.length < 5) throw new GenerationError('too few halls');

  // ---------- regions
  const regions: Region[] = [];
  const circles: PortCircle[] = P.map((q) => {
    const id = regions.length;
    const poly: Vec2[] = [];
    for (let k = 0; k < 32; k++) poly.push(polar(q.c, q.R, (-k / 32) * TAU));
    regions.push({ id, kind: q.hall ? 'room' : 'plaza', poly, ceiling: q.hall ? p.dome : p.corridorH });
    return { id, c: q.c, R: q.R, hall: q.hall, alpha: 0, rim: [], openings: [], gates: [], palette: 0 };
  });
  const corridors: PortCorridor[] = E.map(([a, b]) => {
    const id = regions.length;
    const p0 = P[a].c;
    const p1 = P[b].c;
    const length = dist(p0, p1);
    const dir = { x: (p1.x - p0.x) / length, z: (p1.z - p0.z) / length };
    const n = { x: -dir.z, z: dir.x };
    const t0 = Math.sqrt(P[a].R ** 2 - h * h);
    const t1 = length - Math.sqrt(P[b].R ** 2 - h * h);
    const at = (t: number, s: number) => ({ x: p0.x + dir.x * t + n.x * s, z: p0.z + dir.z * t + n.z * s });
    regions.push({ id, kind: 'corridor', poly: [at(t0, -h), at(t1, -h), at(t1, h), at(t0, h)], ceiling: p.corridorH });
    return { id, a, b, p0, p1, dir, length, t0, t1 };
  });
  corridors.forEach((e, k) => {
    circles[e.a].openings.push({ angle: Math.atan2(e.dir.z, e.dir.x), half: Math.asin(h / P[e.a].R), corridor: k });
    circles[e.b].openings.push({ angle: Math.atan2(-e.dir.z, -e.dir.x), half: Math.asin(h / P[e.b].R), corridor: k });
  });

  // ---------- 5. rims: six walls between six window bays, turned to fit the openings
  const frameHalf = (c: PortCircle, o: PortCircle['openings'][number]) => o.half + (c.hall ? Math.asin(Math.min(1, p.frame / c.R)) : 0);
  const STEPS = 720;
  const rimOf = (c: PortCircle, alpha: number): RimRun[] => {
    const kinds: RimRun['kind'][] = [];
    for (let s = 0; s < STEPS; s++) {
      const a = (s + 0.5) * (TAU / STEPS);
      // (The dirty style has no window bays: portholes are drawn on its walls.)
      let k: RimRun['kind'] = c.hall && st === 'clean' ? 'window' : 'wall';
      if (c.hall) {
        const inSector = (((a - alpha) % SECTOR) + SECTOR) % SECTOR;
        if (inSector < (SECTOR * WALL_SHARE) / 2 || inSector > SECTOR - (SECTOR * WALL_SHARE) / 2) k = 'wall';
      }
      for (const o of c.openings) {
        const g = angleGap(a, o.angle);
        if (g < o.half) k = 'open';
        else if (g < frameHalf(c, o) && k !== 'open') k = 'wall';
      }
      kinds.push(k);
    }
    // Slivers of window between walls become wall.
    const minWin = Math.round((4 / 360) * STEPS);
    const runs = toRuns(kinds);
    for (const r of runs) if (r.kind === 'window' && r.n < minWin) for (let s = r.s; s < r.s + r.n; s++) kinds[s % STEPS] = 'wall';
    return toRuns(kinds).map((r) => ({ a0: (r.s * TAU) / STEPS, a1: ((r.s + r.n) * TAU) / STEPS, kind: r.kind }));
  };
  const wallHalf = (SECTOR * WALL_SHARE) / 2;
  const gateFree = (c: PortCircle, angle: number) => c.openings.every((o) => angleGap(angle, o.angle) > frameHalf(c, o) + wallHalf + 0.02);
  const grng = rng.fork('gates');
  let gateNo = grng.int(1, 9) * 10;
  for (const c of circles) {
    if (!c.hall) {
      c.rim = rimOf(c, 0);
      continue;
    }
    // Turn: least wall added beyond the six sectors, then most free gates.
    let best = { cost: Infinity, alpha: 0 };
    for (let k = 0; k < 60; k++) {
      const alpha = (k / 60) * SECTOR;
      let extraWall = 0;
      for (const o of c.openings) {
        const f = frameHalf(c, o);
        for (let s = -f; s < f; s += 0.005) {
          const a = o.angle + s;
          const inSector = (((a - alpha) % SECTOR) + SECTOR) % SECTOR;
          if (!(inSector < wallHalf || inSector > SECTOR - wallHalf)) extraWall += 0.005;
        }
      }
      let free = 0;
      for (let g = 0; g < 6; g++) if (gateFree(c, alpha + g * SECTOR)) free++;
      const cost = extraWall - free * 0.01;
      if (cost < best.cost) best = { cost, alpha };
    }
    c.alpha = best.alpha;
    c.rim = rimOf(c, c.alpha);
    for (let g = 0; g < 6; g++) {
      const angle = c.alpha + g * SECTOR;
      if (!gateFree(c, angle)) continue;
      c.gates.push({ angle, jetway: jetwayClear(c, angle), role: 'gate', number: gateNo++ });
    }
    c.palette = grng.int(0, 7);
  }
  /** The boarding bridge and its ship keep clear of every other circle and corridor. */
  function jetwayClear(c: PortCircle, angle: number): boolean {
    const reach = p.jetway + p.ship * 2;
    for (let t = c.R + 0.5; t <= c.R + reach; t += 1) {
      const q = polar(c.c, t, angle);
      const r = t > c.R + p.jetway ? p.ship + 2 : 3;
      for (const o of circles) if (o !== c && dist(o.c, q) < o.R + r) return false;
      for (const e of corridors) if (pointSeg(q, e.p0, e.p1) < h + r) return false;
    }
    return true;
  }

  // ---------- entrance and exit: gates with bridges, in two halls far apart by corridor
  const gateHalls = circles.filter((c) => c.hall && c.gates.some((g) => g.jetway));
  if (gateHalls.length < 2) throw new GenerationError('no boarding gates');
  const pathLen = shortestPaths(circles, corridors);
  let pair: [PortCircle, PortCircle] | null = null;
  let far = -1;
  for (const a of gateHalls)
    for (const b of gateHalls) {
      if (a === b) continue;
      const d = pathLen[circles.indexOf(a)][circles.indexOf(b)];
      if (d > far) (far = d), (pair = [a, b]);
    }
  if (!pair) throw new GenerationError('no gate pair');
  const ends = rng.fork('ends');
  if (ends.chance(0.5)) pair.reverse();
  const [inHall, outHall] = pair;
  const pickGate = (c: PortCircle, role: Gate['role']) => {
    const g = ends.pick(c.gates.filter((x) => x.jetway));
    g.role = role;
    return g;
  };
  const inGate = pickGate(inHall, 'entrance');
  const outGate = pickGate(outHall, 'exit');

  // ---------- furniture
  const items: PortItem[] = [];
  const frng = rng.fork('furniture');
  for (let ci = 0; ci < circles.length; ci++) {
    const c = circles[ci];
    if (!c.hall) continue;
    if (st === 'clean') furnishClean(c, ci, p, items, frng);
    else furnishDirty(c, ci, p, items, frng);
  }

  // ---------- grids
  const cell = 0.5;
  const label = Grid.i16(Math.round(W / cell), Math.round(D / cell), cell);
  label.data.fill(-1);
  const walkable = label.like(Uint8Array);
  const cellsNear = (c: Vec2, r: number, fn: (x: number, z: number, q: Vec2) => void) => {
    for (let z = Math.max(0, label.cz(c.z - r)); z <= Math.min(label.h - 1, label.cz(c.z + r)); z++)
      for (let x = Math.max(0, label.cx(c.x - r)); x <= Math.min(label.w - 1, label.cx(c.x + r)); x++) fn(x, z, { x: label.wx(x), z: label.wz(z) });
  };
  for (const c of circles) {
    const inset = c.hall ? p.inset : p.corridorInset;
    cellsNear(c.c, c.R, (x, z, q) => {
      const d = dist(q, c.c);
      if (d < c.R) label.set(x, z, c.id);
      if (d <= c.R - inset) walkable.set(x, z, 1);
    });
  }
  for (const e of corridors) {
    const n = { x: -e.dir.z, z: e.dir.x };
    const mid = { x: (e.p0.x + e.p1.x) / 2, z: (e.p0.z + e.p1.z) / 2 };
    cellsNear(mid, e.length / 2 + h, (x, z, q) => {
      const r = sub(q, e.p0);
      const t = r.x * e.dir.x + r.z * e.dir.z;
      const s = Math.abs(r.x * n.x + r.z * n.z);
      if (t < 0 || t > e.length || s > h) return;
      if (label.get(x, z) < 0) label.set(x, z, e.id);
      if (s <= h - p.corridorInset) walkable.set(x, z, 1);
    });
  }
  // Furniture blocks the floor.
  for (const it of items) {
    const right = { x: -it.face.z, z: it.face.x };
    const pad = 0.15;
    cellsNear(it.c, Math.max(it.w, it.d) / 2 + 1, (x, z, q) => {
      const r = sub(q, it.c);
      const inside = it.round
        ? len(r) <= it.w / 2 + pad
        : Math.abs(r.x * right.x + r.z * right.z) <= it.w / 2 + pad && Math.abs(r.x * it.face.x + r.z * it.face.z) <= it.d / 2 + pad;
      if (inside) walkable.set(x, z, 0);
    });
  }
  // Bits of floor shut in by furniture (inside a ring of benches, behind a row) are not floor; any
  // larger split fails.
  const comps = labelComponents(walkable);
  const main = comps.sizes.indexOf(Math.max(...comps.sizes));
  for (let i = 0; i < walkable.data.length; i++) {
    const k = comps.labels[i];
    if (k < 0 || k === main) continue;
    if (comps.sizes[k] > 60) throw new GenerationError('spaceport floor split');
    walkable.data[i] = 0;
  }
  const occluder = label.like(Uint8Array);
  const ground = label.like(Uint8Array);
  for (let i = 0; i < label.data.length; i++) {
    occluder.data[i] = label.data[i] < 0 ? 1 : 0;
    ground.data[i] = walkable.data[i] ? (st === 'dirty' ? Ground.Bridge : Ground.StoneFloor) : Ground.None;
  }

  // ---------- portals
  const portals: Portal[] = [];
  for (const e of corridors) {
    const ca = circles[e.a];
    const cb = circles[e.b];
    portals.push({ id: portals.length, kind: 'opening', a: ca.id, b: e.id, pos: polar(ca.c, ca.R, Math.atan2(e.dir.z, e.dir.x)), normal: e.dir, width: p.corridorW, height: p.corridorH });
    portals.push({ id: portals.length, kind: 'opening', a: e.id, b: cb.id, pos: polar(cb.c, cb.R, Math.atan2(-e.dir.z, -e.dir.x)), normal: e.dir, width: p.corridorW, height: p.corridorH });
  }
  // Doors stand on the gate panel, in front of the rim.
  const panelR = (c: PortCircle) => c.R - p.inset - 0.05;
  const inward = (g: Gate): Vec2 => ({ x: -Math.cos(g.angle), z: -Math.sin(g.angle) });
  const entrancePos = polar(inHall.c, panelR(inHall), inGate.angle);
  const inDir = inward(inGate);
  const spawnPos = { x: entrancePos.x + inDir.x * 1.6, z: entrancePos.z + inDir.z * 1.6 };
  const exitPos = polar(outHall.c, panelR(outHall), outGate.angle);
  const outDir = inward(outGate);
  const exitApproach = { x: exitPos.x + outDir.x * 0.75, z: exitPos.z + outDir.z * 0.75 };
  portals.push({ id: portals.length, kind: 'entrance', a: -1, b: inHall.id, pos: entrancePos, normal: inDir, width: 1.5, height: p.doorH });
  portals.push({ id: portals.length, kind: 'exit', a: outHall.id, b: -1, pos: exitPos, normal: { x: -outDir.x, z: -outDir.z }, width: 1.5, height: p.doorH });

  // ---------- key parts: three random halls
  const gateSpots = circles.flatMap((c) => c.gates.map((g) => ({ p: polar(c.c, panelR(c), g.angle), r: 2.2 })));
  const keys = placeKeysInRooms(walkable, label, circles.filter((c) => c.hall).map((c) => c.id), spawnPos, rng.fork('keys'), [
    ...gateSpots,
    { p: spawnPos, r: 3 },
    { p: exitApproach, r: 3 },
  ]);

  return {
    theme: 'spaceport',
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
      spawn: { pos: spawnPos, angle: dirToAngle(inDir) },
      entrance: { pos: entrancePos, angle: dirToAngle(inDir) },
      exit: { pos: exitPos, angle: dirToAngle(outDir) },
      exitApproach,
      keys,
    },
    extra: { style: st, params: p, circles, corridors, items, doorHeight: p.doorH } satisfies SpaceportExtra as unknown as Record<string, unknown>,
  };
}

function toRuns(kinds: RimRun['kind'][]): { s: number; n: number; kind: RimRun['kind'] }[] {
  const N = kinds.length;
  // Start at a change of kind, so no run wraps unseen.
  let start = 0;
  while (start < N && kinds[start] === kinds[(start + N - 1) % N]) start++;
  if (start === N) return [{ s: 0, n: N, kind: kinds[0] }];
  const runs: { s: number; n: number; kind: RimRun['kind'] }[] = [];
  for (let i = 0; i < N; i++) {
    const s = (start + i) % N;
    const last = runs[runs.length - 1];
    if (last && last.kind === kinds[s]) last.n++;
    else runs.push({ s: start + i, n: 1, kind: kinds[s] });
  }
  return runs;
}

/** Path length between circle centres through the corridors (Floyd–Warshall; few circles). */
function shortestPaths(circles: PortCircle[], corridors: PortCorridor[]): number[][] {
  const n = circles.length;
  const d = circles.map((_, i) => circles.map((__, j) => (i === j ? 0 : Infinity)));
  for (const e of corridors) d[e.a][e.b] = d[e.b][e.a] = e.length;
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (d[i][k] + d[k][j] < d[i][j]) d[i][j] = d[i][k] + d[k][j];
  return d;
}

/** Angles to keep furniture off: corridor openings and gates, with their half-widths in metres. */
function aisles(c: PortCircle, p: SpaceportParams): { angle: number; halfW: number }[] {
  return [...c.openings.map((o) => ({ angle: o.angle, halfW: p.corridorW / 2 + 0.8 })), ...c.gates.map((g) => ({ angle: g.angle, halfW: 2.2 }))];
}

function furnishClean(c: PortCircle, ci: number, p: SpaceportParams, items: PortItem[], rng: Rng) {
  const ais = aisles(c, p);
  const blockedAt = (a: number, r: number, extra: number) => ais.some((x) => angleGap(a, x.angle) * r < x.halfW + extra);
  const fits = (q: Vec2, r: number) => items.every((it) => it.circle !== ci || dist(it.c, q) > r + Math.max(it.w, it.d) / 2 + 0.8);
  // The information counter in the middle, kiosks round it.
  items.push({ kind: 'counter', c: c.c, face: { x: 0, z: 1 }, w: 4.4, d: 4.4, round: true, circle: ci });
  const nk = rng.int(4, 6);
  const k0 = rng.range(0, TAU);
  for (let k = 0; k < nk; k++) {
    const a = k0 + (k / nk) * TAU;
    const q = polar(c.c, 4.4, a);
    items.push({ kind: 'kiosk', c: q, face: { x: Math.cos(a), z: Math.sin(a) }, w: 0.7, d: 0.5, circle: ci });
  }
  // Two rows of curved benches facing each window bay, following the rim, broken for ways through.
  const r1 = c.R - p.inset - 1.6;
  const r2 = r1 - 1.9;
  for (const run of c.rim) {
    if (run.kind !== 'window') continue;
    [r1, r2].forEach((r, row) => {
      const m = 0.9 / r;
      const a0 = run.a0 + m;
      const a1 = run.a1 - m;
      const piece = 4.6 / r;
      const gap = 1.4 / r;
      // The back row's breaks fall between the front row's.
      let a = a0 + (row ? (piece + gap) / 2 - gap : 0);
      if (a < a0) a = a0;
      while (a < a1 - 1 / r) {
        const b = Math.min(a1, a + piece);
        if (!ais.some((x) => angleGap((a + b) / 2, x.angle) * r < x.halfW + 1.5)) bench(items, ci, c.c, r, a, b, false);
        a = b + gap;
      }
    });
  }
  // Lounges between the counter and the window rows: benches curved round a low table, facing in
  // (a ring of two or three petals), or an S whose two lobes face in turn.
  const groups = rng.int(2, 4);
  for (let g = 0, tries = 0; g < groups && tries < 60; tries++) {
    const a = rng.range(0, TAU);
    const rr = rng.range(1.4, 1.8);
    const s = rng.chance(0.4);
    // (An S lies along the rim, so it is no deeper than a ring, only longer.)
    const deep = rr + 0.8;
    const reach = s ? 2 * rr + 0.8 : deep;
    const r = rng.range(5.2 + deep, Math.max(5.4 + deep, r2 - 1.1 - deep));
    if (blockedAt(a, r, reach)) continue;
    const q = polar(c.c, r, a);
    if (!fits(q, reach)) continue;
    const phi = s ? a + Math.PI / 2 : rng.range(0, TAU);
    if (s) {
      const e = { x: Math.cos(phi), z: Math.sin(phi) };
      const A = { x: q.x - e.x * rr, z: q.z - e.z * rr };
      const B = { x: q.x + e.x * rr, z: q.z + e.z * rr };
      bench(items, ci, A, rr, phi - Math.PI, phi, true);
      // The second lobe bends the other way: it runs round B on the opposite side.
      bench(items, ci, B, rr, phi, phi + Math.PI, true);
      for (const t of [A, B]) items.push({ kind: 'table', c: t, face: e, w: 0.8, d: 0.8, round: true, circle: ci });
    } else {
      const k = rng.int(2, 3);
      const gapA = 1.3 / rr;
      for (let i = 0; i < k; i++) {
        const b0 = phi + (i / k) * TAU + gapA / 2;
        bench(items, ci, q, rr, b0, b0 + TAU / k - gapA, true);
      }
      items.push({ kind: 'table', c: q, face: { x: 1, z: 0 }, w: 0.9, d: 0.9, round: true, circle: ci });
    }
    g++;
  }
}

/**
 * A curved bench round centre `o` at radius r from angle a0 to a1 (radians), as short straight
 * seat blocks laid edge to edge; sitters face the centre (`inward`) or away from it.
 */
function bench(items: PortItem[], ci: number, o: Vec2, r: number, a0: number, a1: number, inward: boolean) {
  const d = 0.75;
  const n = Math.max(1, Math.ceil(((a1 - a0) * r) / 0.55));
  const step = (a1 - a0) / n;
  for (let k = 0; k < n; k++) {
    const a = a0 + (k + 0.5) * step;
    const out = { x: Math.cos(a), z: Math.sin(a) };
    // Wide enough at the outer edge that neighbours meet.
    const w = Math.abs(step) * (r + d / 2) + 0.02;
    items.push({ kind: 'seat', c: polar(o, r, a), face: inward ? { x: -out.x, z: -out.z } : out, w, d, circle: ci });
  }
}

function furnishDirty(c: PortCircle, ci: number, p: SpaceportParams, items: PortItem[], rng: Rng) {
  const ais = aisles(c, p);
  // Racks of equipment round the wall, broken at the corridors and the airlocks.
  const rr = c.R - p.inset - 0.4;
  const step = 1.15 / rr;
  for (let a = rng.range(0, step); a < TAU; a += step) {
    if (ais.some((x) => angleGap(a, x.angle) * rr < x.halfW + 0.3)) continue;
    if (!rng.chance(0.75)) continue;
    items.push({ kind: rng.chance(0.3) ? 'console' : 'rack', c: polar(c.c, rr, a), face: { x: -Math.cos(a), z: -Math.sin(a) }, w: 1.0, d: 0.7, circle: ci });
  }
  // A machine core in the middle.
  items.push({ kind: 'core', c: c.c, face: { x: 0, z: 1 }, w: 1.2, d: 1.2, round: true, circle: ci });
}
