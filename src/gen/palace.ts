import { Grid, bfsDistance } from '../core/grid';
import { Rng } from '../core/rng';
import {
  Ground,
  KEY_PARTS,
  buildGraph,
  rectPoly,
  type KeyMarker,
  type Portal,
  type Rect,
  type Region,
  type StageLayout,
  type Vec2,
} from './types';

/**
 * Palace generator (design memo: 宮殿の生成).
 * Split a rectangle into rooms (BSP), turn part of the split lines into a corridor tree,
 * widen it, punch doors, then place the entrance at the root and the exit at the farthest leaf.
 */

export interface PalaceParams {
  width: number;
  depth: number;
  cell: number;
  minRoom: number;
  maxAspect: number;
  roomsMin: number;
  roomsMax: number;
  /** Probability that a room becomes an "inner room" reachable only through a neighbour. */
  innerRoomChance: number;
  /** Probability of an extra direct door between two adjacent rooms. */
  directDoorChance: number;
  doorWidth: number;
  doorHeight: number;
  corridorCeiling: number;
}

export const DEFAULT_PALACE: PalaceParams = {
  width: 60,
  depth: 40,
  cell: 0.5,
  minRoom: 7,
  maxAspect: 2.5,
  roomsMin: 18,
  roomsMax: 24,
  innerRoomChance: 0.12,
  directDoorChance: 0.15,
  doorWidth: 1.5,
  doorHeight: 2.4,
  corridorCeiling: 3.2,
};

export interface PalaceExtra {
  /** Height of the wall standing on each blocked cell (0 = no wall). */
  wallHeight: Grid<Float32Array>;
  /** 1 = carved door opening; a lintel spans doorHeight..wallHeight above it. */
  doorway: Grid<Uint8Array>;
  rooms: Rect[];
  corridors: Rect[];
  doorHeight: number;
}

export class GenerationError extends Error {}

interface Vertex {
  id: number;
  x: number;
  z: number;
  edges: number[];
  boundary: boolean;
}

interface Edge {
  id: number;
  a: number;
  b: number;
  horizontal: boolean;
  /** Fixed coordinate of the line (z for horizontal edges, x for vertical). */
  line: number;
  /** Span along the line. */
  lo: number;
  hi: number;
  /** Room on the negative side (smaller z / smaller x), -1 if outside. */
  neg: number;
  pos: number;
  boundary: boolean;
}

// ---------------------------------------------------------------- BSP

function splitRooms(p: PalaceParams, rng: Rng): Rect[] {
  const target = rng.int(p.roomsMin, p.roomsMax);
  const leaves: Rect[] = [{ x0: 0, z0: 0, x1: p.width, z1: p.depth }];
  const closed = new Set<Rect>();

  const trySplit = (r: Rect): [Rect, Rect] | null => {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    let vertical: boolean;
    if (w > d * 1.25) vertical = true;
    else if (d > w * 1.25) vertical = false;
    else vertical = rng.chance(0.5);
    for (const v of [vertical, !vertical]) {
      const len = v ? w : d;
      const other = v ? d : w;
      const lo = p.minRoom;
      const hi = len - p.minRoom;
      if (hi < lo) continue;
      const options: number[] = [];
      for (let s = Math.ceil(lo); s <= Math.floor(hi); s++) {
        const a = s;
        const b = len - s;
        const ok = (x: number) => x / other <= p.maxAspect && other / x <= p.maxAspect;
        if (ok(a) && ok(b)) options.push(s);
      }
      if (options.length === 0) continue;
      // Prefer splits nearer the middle but keep variety.
      options.sort((x, y) => Math.abs(x - len / 2) - Math.abs(y - len / 2));
      const s = options[Math.floor(Math.pow(rng.next(), 1.5) * options.length)];
      return v
        ? [
            { x0: r.x0, z0: r.z0, x1: r.x0 + s, z1: r.z1 },
            { x0: r.x0 + s, z0: r.z0, x1: r.x1, z1: r.z1 },
          ]
        : [
            { x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z0 + s },
            { x0: r.x0, z0: r.z0 + s, x1: r.x1, z1: r.z1 },
          ];
    }
    return null;
  };

  while (leaves.length < target) {
    const open = leaves.filter((l) => !closed.has(l));
    if (open.length === 0) break;
    // Largest leaves first, with some randomness so the layout isn't uniform.
    open.sort((a, b) => area(b) - area(a));
    const pickFrom = open.slice(0, Math.max(1, Math.ceil(open.length / 3)));
    const leaf = rng.pick(pickFrom);
    const res = trySplit(leaf);
    if (!res) {
      closed.add(leaf);
      continue;
    }
    leaves.splice(leaves.indexOf(leaf), 1, res[0], res[1]);
  }
  return leaves;
}

function area(r: Rect): number {
  return (r.x1 - r.x0) * (r.z1 - r.z0);
}

// ---------------------------------------------------------------- split-line graph

function buildSplitGraph(rooms: Rect[], W: number, D: number): { vertices: Vertex[]; edges: Edge[] } {
  const vertices: Vertex[] = [];
  const vkey = new Map<string, number>();
  const vertex = (x: number, z: number): number => {
    const k = `${x},${z}`;
    let id = vkey.get(k);
    if (id === undefined) {
      id = vertices.length;
      vertices.push({ id, x, z, edges: [], boundary: x === 0 || z === 0 || x === W || z === D });
      vkey.set(k, id);
    }
    return id;
  };
  for (const r of rooms) {
    vertex(r.x0, r.z0);
    vertex(r.x1, r.z0);
    vertex(r.x0, r.z1);
    vertex(r.x1, r.z1);
  }

  const edges: Edge[] = [];
  const ekey = new Map<string, number>();

  const addSide = (room: number, horizontal: boolean, line: number, lo: number, hi: number, side: 'neg' | 'pos') => {
    // Vertices lying on this side, sorted along it.
    const on = vertices
      .filter((v) => (horizontal ? v.z === line && v.x >= lo && v.x <= hi : v.x === line && v.z >= lo && v.z <= hi))
      .map((v) => (horizontal ? v.x : v.z))
      .sort((a, b) => a - b);
    for (let i = 0; i + 1 < on.length; i++) {
      const a = on[i];
      const b = on[i + 1];
      const k = `${horizontal ? 'h' : 'v'}${line}:${a}-${b}`;
      let id = ekey.get(k);
      if (id === undefined) {
        id = edges.length;
        const va = horizontal ? vertex(a, line) : vertex(line, a);
        const vb = horizontal ? vertex(b, line) : vertex(line, b);
        edges.push({ id, a: va, b: vb, horizontal, line, lo: a, hi: b, neg: -1, pos: -1, boundary: false });
        ekey.set(k, id);
        vertices[va].edges.push(id);
        vertices[vb].edges.push(id);
      }
      edges[id][side] = room;
    }
  };

  rooms.forEach((r, i) => {
    addSide(i, true, r.z0, r.x0, r.x1, 'pos'); // room lies on +z side of its top edge
    addSide(i, true, r.z1, r.x0, r.x1, 'neg');
    addSide(i, false, r.x0, r.z0, r.z1, 'pos');
    addSide(i, false, r.x1, r.z0, r.z1, 'neg');
  });
  for (const e of edges) e.boundary = e.neg < 0 || e.pos < 0;
  return { vertices, edges };
}

// ---------------------------------------------------------------- corridor tree

function growCorridorTree(
  vertices: Vertex[],
  edges: Edge[],
  required: Set<number>,
  canCover: (e: Edge, room: number) => boolean,
  root: number,
  rng: Rng,
): Set<number> {
  const inTree = new Set<number>([root]);
  const tree = new Set<number>();
  const covered = new Set<number>();

  const roomsOf = (e: Edge) => [e.neg, e.pos].filter((r) => r >= 0 && required.has(r) && canCover(e, r));
  const gain = (e: Edge) => roomsOf(e).filter((r) => !covered.has(r)).length;
  const other = (e: Edge, v: number) => (e.a === v ? e.b : e.a);
  const addEdge = (e: Edge) => {
    tree.add(e.id);
    inTree.add(e.a);
    inTree.add(e.b);
    for (const r of roomsOf(e)) covered.add(r);
  };
  const frontier = () => {
    const out: Edge[] = [];
    for (const v of inTree)
      for (const eid of vertices[v].edges) {
        const e = edges[eid];
        if (!e.boundary && !tree.has(eid) && !inTree.has(other(e, v))) out.push(e);
      }
    return out;
  };

  let guard = 0;
  while (covered.size < required.size && guard++ < 10000) {
    const fr = frontier();
    if (fr.length === 0) break;
    let best = 0;
    for (const e of fr) best = Math.max(best, gain(e));
    if (best > 0) {
      addEdge(rng.pick(fr.filter((e) => gain(e) === best)));
      continue;
    }
    // No frontier edge reaches a new room: walk the shortest route (Dijkstra by length)
    // through non-tree vertices to the nearest edge that would.
    const dist = new Map<number, number>();
    const prev = new Map<number, number>(); // vertex -> edge used to reach it
    const pq: [number, number][] = [];
    for (const v of inTree) {
      dist.set(v, 0);
      pq.push([0, v]);
    }
    let target: Edge | null = null;
    let targetFrom = -1;
    while (pq.length) {
      pq.sort((a, b) => a[0] - b[0]);
      const [d, v] = pq.shift()!;
      if (d > (dist.get(v) ?? Infinity)) continue;
      const opts = rng.shuffle([...vertices[v].edges]);
      for (const eid of opts) {
        const e = edges[eid];
        if (e.boundary || tree.has(eid)) continue;
        const u = other(e, v);
        if (inTree.has(u)) continue;
        if (gain(e) > 0) {
          target = e;
          targetFrom = v;
          break;
        }
        const nd = d + (e.hi - e.lo);
        if (nd < (dist.get(u) ?? Infinity)) {
          dist.set(u, nd);
          prev.set(u, eid);
          pq.push([nd, u]);
        }
      }
      if (target) break;
    }
    if (!target) break; // remaining rooms cannot be covered without a cycle
    const path: Edge[] = [target];
    let v = targetFrom;
    while (!inTree.has(v)) {
      const e = edges[prev.get(v)!];
      path.push(e);
      v = other(e, v);
    }
    for (const e of path.reverse()) addEdge(e);
  }

  // Prune leaf edges whose removal keeps every covered room covered.
  const coverCount = new Map<number, number>();
  for (const eid of tree) for (const r of roomsOf(edges[eid])) coverCount.set(r, (coverCount.get(r) ?? 0) + 1);
  const degree = (v: number) => vertices[v].edges.filter((e) => tree.has(e)).length;
  let changed = true;
  while (changed) {
    changed = false;
    for (const eid of rng.shuffle([...tree])) {
      const e = edges[eid];
      const leafEnd = [e.a, e.b].find((v) => v !== root && degree(v) === 1);
      if (leafEnd === undefined) continue;
      const rs = roomsOf(e);
      if (rs.every((r) => (coverCount.get(r) ?? 0) > 1)) {
        tree.delete(eid);
        for (const r of rs) coverCount.set(r, coverCount.get(r)! - 1);
        changed = true;
      }
    }
  }
  return tree;
}

// ---------------------------------------------------------------- main

export function generatePalace(seed: number, params: Partial<PalaceParams> = {}): StageLayout {
  const p: PalaceParams = { ...DEFAULT_PALACE, ...params };
  const rng = new Rng(seed);
  const W = p.width;
  const D = p.depth;
  const corridorW = rng.pick([2, 3]);
  const half = corridorW / 2;

  const rooms = splitRooms(p, rng.fork('bsp'));
  const { vertices, edges } = buildSplitGraph(rooms, W, D);

  // A door on an edge needs clear wall beyond the crossing corridors at both ends.
  const doorSpan = (e: Edge) => e.hi - e.lo - 2 * half - p.doorWidth - 1;
  const canCover = (e: Edge) => doorSpan(e) >= 0;

  // Inner rooms (奥の間) are left out of the corridor tree.
  const treeRng = rng.fork('tree');
  const inner = new Set<number>();
  rooms.forEach((_, i) => {
    if (treeRng.chance(p.innerRoomChance)) inner.add(i);
  });
  const required = new Set(rooms.map((_, i) => i).filter((i) => !inner.has(i)));

  const rootCandidates = vertices.filter(
    (v) => v.boundary && v.edges.some((e) => !edges[e].boundary) && !isCorner(v, W, D),
  );
  if (rootCandidates.length === 0) throw new GenerationError('no root candidate');
  const root = treeRng.pick(rootCandidates).id;
  const tree = growCorridorTree(vertices, edges, required, canCover, root, treeRng);
  const treeEdges = [...tree].map((id) => edges[id]);

  // ---------- rasterise
  const cw = Math.round(W / p.cell);
  const ch = Math.round(D / p.cell);
  const label = Grid.i16(cw, ch, p.cell);
  label.data.fill(-1);
  const regions: Region[] = [];
  const ceilings: number[] = [];
  rooms.forEach((r, i) => {
    const a = area(r);
    const ceil = a > 120 ? 7 : a > 70 ? 6 : 5;
    regions.push({ id: i, kind: 'room', poly: rectPoly(r), ceiling: ceil });
    ceilings.push(ceil);
    label.fillRect(r.x0, r.z0, r.x1, r.z1, i);
  });
  const corridorRects: Rect[] = [];
  const corridorOfEdge = new Map<number, number>();
  for (const e of treeEdges) {
    const r: Rect = e.horizontal
      ? { x0: e.lo - half, z0: e.line - half, x1: e.hi + half, z1: e.line + half }
      : { x0: e.line - half, z0: e.lo - half, x1: e.line + half, z1: e.hi + half };
    const clipped: Rect = { x0: Math.max(0, r.x0), z0: Math.max(0, r.z0), x1: Math.min(W, r.x1), z1: Math.min(D, r.z1) };
    const id = regions.length;
    regions.push({ id, kind: 'corridor', poly: rectPoly(clipped), ceiling: p.corridorCeiling });
    ceilings.push(p.corridorCeiling);
    corridorRects.push(clipped);
    corridorOfEdge.set(e.id, id);
    label.fillRect(clipped.x0, clipped.z0, clipped.x1, clipped.z1, id);
  }
  const isCorridor = (id: number) => id >= rooms.length;

  // Walls: room cells bordering a different region, and every cell on the stage edge.
  const wallHeight = label.like(Float32Array);
  for (let z = 0; z < ch; z++)
    for (let x = 0; x < cw; x++) {
      const l = label.get(x, z, -1);
      const edge = x === 0 || z === 0 || x === cw - 1 || z === ch - 1;
      let wall = edge;
      if (!wall && l >= 0 && !isCorridor(l)) {
        wall =
          label.get(x - 1, z) !== l || label.get(x + 1, z) !== l || label.get(x, z - 1) !== l || label.get(x, z + 1) !== l;
      }
      if (wall) wallHeight.set(x, z, l >= 0 ? ceilings[l] : 7);
    }

  // ---------- doors
  const doorway = label.like(Uint8Array);
  const portals: Portal[] = [];
  const doorRng = rng.fork('doors');
  const carve = (e: Edge, offset: number, along: number) => {
    // Clear the wall cells across the line at `line + offset`, centred on `along`.
    const c = e.line + offset;
    const hw = p.doorWidth / 2;
    const [x0, z0, x1, z1] = e.horizontal
      ? [along - hw, c - 0.6, along + hw, c + 0.6]
      : [c - 0.6, along - hw, c + 0.6, along + hw];
    const a = label.cx(x0 + 0.01),
      b = label.cx(x1 - 0.01),
      cc = label.cz(z0 + 0.01),
      d = label.cz(z1 - 0.01);
    for (let z = cc; z <= d; z++)
      for (let x = a; x <= b; x++)
        if (wallHeight.inside(x, z) && wallHeight.get(x, z) > 0 && x > 0 && z > 0 && x < cw - 1 && z < ch - 1) {
          doorway.set(x, z, 1);
        }
  };
  const doorAlong = (e: Edge) => {
    const lo = e.lo + half + p.doorWidth / 2 + 0.5;
    const hi = e.hi - half - p.doorWidth / 2 - 0.5;
    return Math.round(doorRng.range(lo, hi) * 2) / 2;
  };
  const addPortal = (kind: Portal['kind'], a: number, b: number, pos: Vec2, normal: Vec2) =>
    portals.push({ id: portals.length, kind, a, b, pos, normal, width: p.doorWidth, height: p.doorHeight });

  const connected = new Set<number>();
  // Room ↔ corridor: one door per covered (non-inner) room.
  rooms.forEach((_, ri) => {
    if (inner.has(ri)) return;
    const options = treeEdges.filter((e) => (e.neg === ri || e.pos === ri) && canCover(e));
    if (options.length === 0) return;
    const e = doorRng.pick(options);
    const side = e.pos === ri ? 1 : -1;
    const along = doorAlong(e);
    carve(e, side * half, along);
    const pos = e.horizontal ? { x: along, z: e.line + side * half } : { x: e.line + side * half, z: along };
    const normal = e.horizontal ? { x: 0, z: side } : { x: side, z: 0 };
    addPortal('door', corridorOfEdge.get(e.id)!, ri, pos, normal);
    connected.add(ri);
  });

  // Room ↔ room: shared non-corridor walls.
  const pairEdges = new Map<string, Edge[]>();
  for (const e of edges) {
    if (e.boundary || tree.has(e.id) || !canCover(e)) continue;
    const k = `${Math.min(e.neg, e.pos)}-${Math.max(e.neg, e.pos)}`;
    if (!pairEdges.has(k)) pairEdges.set(k, []);
    pairEdges.get(k)!.push(e);
  }
  const roomDoor = (e: Edge) => {
    const along = doorAlong(e);
    carve(e, 0, along);
    const pos = e.horizontal ? { x: along, z: e.line } : { x: e.line, z: along };
    addPortal('door', e.neg, e.pos, pos, e.horizontal ? { x: 0, z: 1 } : { x: 1, z: 0 });
  };
  // Inner rooms and rooms the tree couldn't reach get a door to an already connected neighbour.
  let progress = true;
  while (progress) {
    progress = false;
    for (let ri = 0; ri < rooms.length; ri++) {
      if (connected.has(ri)) continue;
      const opts: Edge[] = [];
      for (const [, es] of pairEdges) for (const e of es) if ((e.neg === ri && connected.has(e.pos)) || (e.pos === ri && connected.has(e.neg))) opts.push(e);
      if (opts.length === 0) continue;
      const e = doorRng.pick(opts);
      roomDoor(e);
      pairEdges.delete(`${Math.min(e.neg, e.pos)}-${Math.max(e.neg, e.pos)}`);
      connected.add(ri);
      progress = true;
    }
  }
  if (connected.size < rooms.length) throw new GenerationError('unreachable room');
  for (const [, es] of pairEdges) if (doorRng.chance(p.directDoorChance)) roomDoor(doorRng.pick(es));

  // Corridor ↔ corridor openings (for the region graph only; no geometry).
  for (const v of vertices) {
    const es = v.edges.filter((e) => tree.has(e));
    for (let i = 1; i < es.length; i++)
      addPortal('opening', corridorOfEdge.get(es[0])!, corridorOfEdge.get(es[i])!, { x: v.x, z: v.z }, { x: 0, z: 0 });
  }

  // ---------- masks
  const walkable = label.like(Uint8Array);
  const occluder = label.like(Uint8Array);
  const ground = label.like(Uint8Array);
  for (let i = 0; i < walkable.data.length; i++) {
    const blocked = wallHeight.data[i] > 0 && !doorway.data[i];
    walkable.data[i] = blocked ? 0 : 1;
    occluder.data[i] = blocked ? 1 : 0;
    ground.data[i] = blocked ? Ground.None : Ground.StoneFloor;
  }

  // ---------- entrance / exit
  const rv = vertices[root];
  const rootEdge = edges[rv.edges.find((e) => tree.has(e))!];
  if (!rootEdge) throw new GenerationError('root has no corridor');
  const inward = inwardDir(rv, W, D);
  // Inner face of the outer wall (the edge cell row is wall).
  const entrancePos = { x: rv.x + inward.x * p.cell, z: rv.z + inward.z * p.cell };
  const spawnPos = { x: rv.x + inward.x * (p.cell + 1.5), z: rv.z + inward.z * (p.cell + 1.5) };
  const entranceRegion = corridorOfEdge.get(rootEdge.id)!;
  addPortal('entrance', -1, entranceRegion, { x: rv.x + inward.x * p.cell, z: rv.z + inward.z * p.cell }, inward);

  const spawnDist = bfsDistance(walkable, walkable.cx(spawnPos.x), walkable.cz(spawnPos.z));
  let bestLeaf: { pos: Vec2; dir: Vec2; approach: Vec2; d: number; region: number } | null = null;
  for (const v of vertices) {
    if (v.id === root) continue;
    const es = v.edges.filter((e) => tree.has(e));
    if (es.length !== 1) continue;
    const e = edges[es[0]];
    const o = vertices[e.a === v.id ? e.b : e.a];
    const dir = { x: Math.sign(v.x - o.x), z: Math.sign(v.z - o.z) };
    // March from just behind the vertex (off the centre line, which sits on a cell boundary)
    // along the corridor direction until the dead-end wall.
    const perp = { x: dir.z, z: dir.x };
    let cx = walkable.cx(v.x - dir.x * 0.25 + perp.x * 0.25);
    let cz = walkable.cz(v.z - dir.z * 0.25 + perp.z * 0.25);
    let steps = 0;
    while (walkable.get(cx, cz) && steps++ < 20) {
      cx += dir.x;
      cz += dir.z;
    }
    // Wall face between the last walkable cell and this blocked cell.
    const face = {
      x: dir.x === 0 ? v.x : walkable.ox + (dir.x > 0 ? cx : cx + 1) * p.cell,
      z: dir.z === 0 ? v.z : walkable.oz + (dir.z > 0 ? cz : cz + 1) * p.cell,
    };
    const approach = { x: face.x - dir.x * 0.75, z: face.z - dir.z * 0.75 };
    const d = spawnDist[walkable.idx(walkable.cx(approach.x), walkable.cz(approach.z))];
    if (d < 0) continue;
    if (!bestLeaf || d > bestLeaf.d) bestLeaf = { pos: face, dir, approach, d, region: corridorOfEdge.get(e.id)! };
  }
  if (!bestLeaf) throw new GenerationError('no exit leaf');
  addPortal('exit', bestLeaf.region, -1, bestLeaf.pos, bestLeaf.dir);

  // ---------- key parts: one room from each of the near / middle / far thirds
  const keyRng = rng.fork('keys');
  const roomCentres = rooms.map((r, i) => {
    let c = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
    // Nudge to the nearest walkable cell of the room (the corridor may have eaten the middle).
    if (!walkable.get(walkable.cx(c.x), walkable.cz(c.z)) || label.get(walkable.cx(c.x), walkable.cz(c.z)) !== i) {
      c = nearestCellOf(label, walkable, i, c) ?? c;
    }
    return { i, c, d: spawnDist[walkable.idx(walkable.cx(c.x), walkable.cz(c.z))] };
  });
  const reachable = roomCentres.filter((r) => r.d >= 0).sort((a, b) => a.d - b.d);
  if (reachable.length < 3) throw new GenerationError('too few rooms');
  const third = reachable.length / 3;
  const parts = keyRng.shuffle([...KEY_PARTS]);
  const keys: KeyMarker[] = [0, 1, 2].map((g) => {
    const group = reachable.slice(Math.floor(g * third), Math.floor((g + 1) * third));
    const r = keyRng.pick(group);
    return { pos: r.c, angle: 0, part: parts[g], regionId: r.i };
  });

  return {
    theme: 'palace',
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
      spawn: { pos: spawnPos, angle: dirToAngle(inward) },
      entrance: { pos: entrancePos, angle: dirToAngle(inward) },
      exit: { pos: bestLeaf.pos, angle: dirToAngle({ x: -bestLeaf.dir.x, z: -bestLeaf.dir.z }) },
      exitApproach: bestLeaf.approach,
      keys,
    },
    extra: {
      wallHeight,
      doorway,
      rooms,
      corridors: corridorRects,
      doorHeight: p.doorHeight,
    } satisfies PalaceExtra,
  };
}

function isCorner(v: Vertex, W: number, D: number): boolean {
  return (v.x === 0 || v.x === W) && (v.z === 0 || v.z === D);
}

function inwardDir(v: Vertex, W: number, D: number): Vec2 {
  if (v.x === 0) return { x: 1, z: 0 };
  if (v.x === W) return { x: -1, z: 0 };
  if (v.z === 0) return { x: 0, z: 1 };
  if (v.z === D) return { x: 0, z: -1 };
  throw new GenerationError('root not on boundary');
}

/** Yaw for a facing direction; 0 = north (-z), increasing clockwise seen from above. */
export function dirToAngle(d: Vec2): number {
  return Math.atan2(d.x, -d.z);
}

function nearestCellOf(label: Grid<Int16Array>, walkable: Grid<Uint8Array>, id: number, c: Vec2): Vec2 | null {
  let best: Vec2 | null = null;
  let bd = Infinity;
  for (let z = 0; z < label.h; z++)
    for (let x = 0; x < label.w; x++) {
      if (label.get(x, z) !== id || !walkable.get(x, z)) continue;
      const wx = label.wx(x);
      const wz = label.wz(z);
      const d = (wx - c.x) ** 2 + (wz - c.z) ** 2;
      if (d < bd) (bd = d), (best = { x: wx, z: wz });
    }
  return best;
}
