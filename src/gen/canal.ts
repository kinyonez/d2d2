import { Grid, bfsDistance, labelComponents } from '../core/grid';
import { Rng } from '../core/rng';
import { GenerationError } from './palace';
import {
  Ground,
  KEY_PARTS,
  buildGraph,
  dirToAngle,
  rectPoly,
  type KeyMarker,
  type Portal,
  type PortalKind,
  type Rect,
  type Region,
  type RegionKind,
  type StageLayout,
  type Vec2,
} from './types';

/**
 * Canal city generator (design memo: 水路都市の生成). Canals and plazas go down first, then each
 * block of land between the canals is cut into streets and buildings by recursive splitting.
 * Canals can't be crossed, so the bridges (a spanning tree over the street networks of the blocks,
 * plus a few extra for detours) decide the connectivity.
 *
 * Everything is axis-aligned and snapped to the 0.5 m cell grid, so masks are exact.
 */

export interface CanalParams {
  width: number;
  depth: number;
  cell: number;
  canalCount: [number, number];
  canalWidth: [number, number];
  /** Canals keep at least this far from a parallel map edge. */
  canalEdgeGap: number;
  /** Every block of land between canals and map edges is at least this big on each side. */
  minBlock: number;
  plazaCount: [number, number];
  plazaSize: [number, number];
  /** Buildings between a plaza and any street or block edge. */
  plazaRing: number;
  roadWidth: [number, number];
  /** A piece of a block stops splitting once its longer side is under this (random per piece). */
  leafSize: [number, number];
  /** Buildings beside a street are at least this deep. */
  minBuilding: number;
  /** Chance a canal-side block edge gets a quay street (else buildings stand in the water). */
  quayChance: number;
  quayWidth: [number, number];
  /** Depth of the building row along the map edge. */
  perimeter: [number, number];
  alleyWidth: [number, number];
  alleyMax: number;
  plazaOpenings: [number, number];
  bridgeWidth: [number, number];
  extraBridges: [number, number];
  /** A bridge may cut a street this deep through the buildings on a bank to reach the streets. */
  bridgeCut: number;
  floorHeight: number;
  floors: [number, number];
  /** Water surface below street level. */
  waterDepth: number;
}

export const DEFAULT_CANAL: CanalParams = {
  width: 96,
  depth: 78,
  cell: 0.5,
  canalCount: [2, 4],
  canalWidth: [5, 8],
  canalEdgeGap: 14,
  minBlock: 13,
  plazaCount: [3, 4],
  plazaSize: [8, 13],
  plazaRing: 3,
  roadWidth: [2, 4],
  leafSize: [9, 16],
  minBuilding: 4,
  quayChance: 0.5,
  quayWidth: [2.5, 3.5],
  perimeter: [4, 7],
  alleyWidth: [2, 2.5],
  alleyMax: 16,
  plazaOpenings: [2, 3],
  bridgeWidth: [3, 4.5],
  extraBridges: [1, 3],
  bridgeCut: 16,
  floorHeight: 3.2,
  floors: [2, 4],
  waterDepth: 1.2,
};

export type CanalStyle = 'venice' | 'chinese' | 'levant';
export const CANAL_STYLES: readonly CanalStyle[] = ['venice', 'chinese', 'levant'];

export interface CanalBridge {
  rect: Rect;
  /** Travel direction is along x (the bridge spans a canal that runs along z). */
  alongX: boolean;
}

export interface CanalExtra {
  /** One style per stage (様式の割り当て); the gray box draws them all alike for now. */
  style: CanalStyle;
  /** Building height per cell, 0 where there is no building. */
  buildingHeight: Grid<Float32Array>;
  canals: Rect[];
  bridges: CanalBridge[];
  plazas: Rect[];
  waterDepth: number;
}

interface Canal {
  rect: Rect;
  /** Runs along x. */
  horizontal: boolean;
}

/** Block sides in the order N (z0), S (z1), W (x0), E (x1). */
type SideKind = 'edge' | 'quay' | 'water';

interface Block {
  rect: Rect;
  sides: SideKind[];
  inner: Rect;
  innerOk: boolean;
}

interface DeadEnd {
  face: Vec2;
  /** Direction from the street into the wall. */
  dir: Vec2;
  width: number;
}

export function generateCanal(seed: number, params: Partial<CanalParams> = {}): StageLayout {
  const p: CanalParams = { ...DEFAULT_CANAL, ...params };
  const rng = new Rng(seed);
  const W = p.width;
  const D = p.depth;
  const cell = p.cell;
  const q = (v: number) => Math.round(v / cell) * cell;
  const gw = Math.round(W / cell);
  const gh = Math.round(D / cell);
  const style = rng.fork('style').pick(CANAL_STYLES);

  // ---------- canals: 2–4 straight strips, edge to edge or ending in a T on another canal
  const canalRng = rng.fork('canals');
  const canals: Canal[] = [];
  const canalMask = Grid.u8(gw, gh, cell);
  const paintCanals = (list: Canal[]) => {
    canalMask.data.fill(0);
    for (const c of list) canalMask.fillRect(c.rect.x0, c.rect.z0, c.rect.x1, c.rect.z1, 1);
  };
  const blocksOf = (): { rects: Rect[]; labels: Int32Array } | null => {
    const land = canalMask.like(Uint8Array);
    for (let i = 0; i < land.data.length; i++) land.data[i] = canalMask.data[i] ? 0 : 1;
    const { labels, sizes } = labelComponents(land);
    const rects = sizes.map(() => ({ x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity }));
    for (let i = 0; i < labels.length; i++) {
      const l = labels[i];
      if (l < 0) continue;
      const x = i % gw;
      const z = (i - x) / gw;
      const r = rects[l];
      if (x < r.x0) r.x0 = x;
      if (z < r.z0) r.z0 = z;
      if (x + 1 > r.x1) r.x1 = x + 1;
      if (z + 1 > r.z1) r.z1 = z + 1;
    }
    for (let l = 0; l < rects.length; l++) {
      const r = rects[l];
      // Rectangular, and big enough on both sides.
      if ((r.x1 - r.x0) * (r.z1 - r.z0) !== sizes[l]) return null;
      if (Math.min(r.x1 - r.x0, r.z1 - r.z0) * cell < p.minBlock) return null;
    }
    return { rects: rects.map((r) => ({ x0: r.x0 * cell, z0: r.z0 * cell, x1: r.x1 * cell, z1: r.z1 * cell })), labels };
  };
  const wantCanals = canalRng.int(p.canalCount[0], p.canalCount[1]);
  for (let t = 0; t < 200 && canals.length < wantCanals; t++) {
    const horizontal = canalRng.chance(0.5);
    const w = q(canalRng.range(p.canalWidth[0], p.canalWidth[1]));
    const across = horizontal ? D : W;
    const along = horizontal ? W : D;
    const pos = q(canalRng.range(p.canalEdgeGap, across - p.canalEdgeGap - w));
    let a0 = 0;
    let a1 = along;
    const perp = canals.filter((c) => c.horizontal !== horizontal);
    if (canals.length > 0 && perp.length > 0 && canalRng.chance(0.5)) {
      // T: from a map edge to the near bank of a perpendicular canal.
      const o = canalRng.pick(perp);
      const [lo, hi] = horizontal ? [o.rect.x0, o.rect.x1] : [o.rect.z0, o.rect.z1];
      if (canalRng.chance(0.5)) a1 = lo;
      else a0 = hi;
    }
    const rect = horizontal ? { x0: a0, x1: a1, z0: pos, z1: pos + w } : { x0: pos, x1: pos + w, z0: a0, z1: a1 };
    const c = { rect, horizontal };
    // Parallel canals never touch or merge (that would just make one wide canal).
    const overlapGap = (a: Rect, b: Rect) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.z0 - b.z1, b.z0 - a.z1);
    if (canals.some((o) => o.horizontal === horizontal && overlapGap(o.rect, rect) < p.minBlock)) continue;
    paintCanals([...canals, c]);
    if (blocksOf()) canals.push(c);
  }
  if (canals.length < 2) throw new GenerationError('too few canals');
  paintCanals(canals);
  const blockData = blocksOf()!;

  // ---------- blocks: sides, quays, perimeter rows, and the inner rectangle the streets divide
  const quayRng = rng.fork('quays');
  const blocks: Block[] = blockData.rects.map((rect) => {
    const onEdge = [rect.z0 <= 0, rect.z1 >= D, rect.x0 <= 0, rect.x1 >= W];
    const sides: SideKind[] = onEdge.map((e) => (e ? 'edge' : quayRng.chance(p.quayChance) ? 'quay' : 'water'));
    const m = sides.map((s) =>
      s === 'edge' ? q(quayRng.range(p.perimeter[0], p.perimeter[1])) : s === 'quay' ? q(quayRng.range(p.quayWidth[0], p.quayWidth[1])) : 0,
    );
    const inner = { x0: rect.x0 + m[2], x1: rect.x1 - m[3], z0: rect.z0 + m[0], z1: rect.z1 - m[1] };
    const innerOk = inner.x1 - inner.x0 >= 4 && inner.z1 - inner.z0 >= 4;
    return { rect, sides, inner, innerOk };
  });

  // ---------- cell grids
  const walk = Grid.u8(gw, gh, cell);
  const heights = new Grid(gw, gh, cell, 0, 0, new Float32Array(gw * gh));
  const regionMap = Grid.i16(gw, gh, cell);
  regionMap.data.fill(-1);
  const ground = Grid.u8(gw, gh, cell);
  const regions: Region[] = [];
  const portals: Portal[] = [];
  const addRegion = (kind: RegionKind, r: Rect) => {
    const id = regions.length;
    regions.push({ id, kind, poly: rectPoly(r) });
    return id;
  };
  const addPortal = (kind: PortalKind, a: number, b: number, pos: Vec2, normal: Vec2, width: number) => {
    portals.push({ id: portals.length, kind, a, b, pos, normal, width, height: 3 });
  };
  for (const c of canals) {
    const id = addRegion('canal', c.rect);
    regionMap.fillRect(c.rect.x0, c.rect.z0, c.rect.x1, c.rect.z1, id);
  }
  for (let i = 0; i < canalMask.data.length; i++) if (canalMask.data[i]) ground.data[i] = Ground.Water;

  // Buildings everywhere on land to start with: lots of random size and 2–4 floors.
  const heightRng = rng.fork('heights');
  const buildingHeight = () => heightRng.int(p.floors[0], p.floors[1]) * p.floorHeight + q(heightRng.range(0, 1));
  const cuts = (lo: number, hi: number, min: number, max: number) => {
    const out = [lo];
    let v = lo;
    while (hi - v > max) {
      v = q(v + heightRng.range(min, max));
      if (hi - v < min) break;
      out.push(v);
    }
    out.push(hi);
    return out;
  };
  const fillBuildings = (r: Rect, min: number, max: number, rows = true) => {
    const xs = r.x1 - r.x0 >= r.z1 - r.z0 || rows ? cuts(r.x0, r.x1, min, max) : [r.x0, r.x1];
    const zs = r.z1 - r.z0 > r.x1 - r.x0 || rows ? cuts(r.z0, r.z1, min, max) : [r.z0, r.z1];
    for (let i = 0; i + 1 < xs.length; i++)
      for (let j = 0; j + 1 < zs.length; j++) heights.fillRect(xs[i], zs[j], xs[i + 1], zs[j + 1], buildingHeight());
  };
  for (const b of blocks) fillBuildings(b.rect, 6, 12);

  const open = (r: Rect, kind: RegionKind, g: Ground) => {
    const id = addRegion(kind, r);
    walk.fillRect(r.x0, r.z0, r.x1, r.z1, 1);
    heights.fillRect(r.x0, r.z0, r.x1, r.z1, 0);
    regionMap.fillRect(r.x0, r.z0, r.x1, r.z1, id);
    ground.fillRect(r.x0, r.z0, r.x1, r.z1, g);
    return id;
  };

  // ---------- plazas: 3–4 squares, biggest blocks first, clear of the canals
  const plazaRng = rng.fork('plazas');
  const wantPlazas = plazaRng.int(p.plazaCount[0], p.plazaCount[1]);
  const maxRoad = p.roadWidth[1];
  const order = blocks
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => b.innerOk)
    .sort((a, c) => area(c.b.inner) - area(a.b.inner));
  const plazas: { rect: Rect; block: number }[] = [];
  for (let k = 0; plazas.length < wantPlazas && k < order.length * 3; k++) {
    const { b, i } = order[k % order.length];
    const s = q(plazaRng.range(p.plazaSize[0], p.plazaSize[1]));
    const ring = p.plazaRing;
    const I = b.inner;
    if (I.x1 - I.x0 < s + 2 * ring || I.z1 - I.z0 < s + 2 * ring) continue;
    for (let t = 0; t < 30; t++) {
      const x0 = q(plazaRng.range(I.x0 + ring, I.x1 - ring - s));
      const z0 = q(plazaRng.range(I.z0 + ring, I.z1 - ring - s));
      const r = { x0, z0, x1: x0 + s, z1: z0 + s };
      const gap = 2 * ring + maxRoad;
      if (plazas.some((o) => o.rect.x0 < r.x1 + gap && o.rect.x1 > r.x0 - gap && o.rect.z0 < r.z1 + gap && o.rect.z1 > r.z0 - gap)) continue;
      plazas.push({ rect: r, block: i });
      break;
    }
  }
  if (plazas.length < 3) throw new GenerationError('too few plazas');

  // ---------- street grid: recursive splits of each block's inner rectangle
  const roadRng = rng.fork('roads');
  const deadEnds: DeadEnd[] = [];
  const streetRects: Rect[] = [];
  blocks.forEach((b, bi) => {
    const I = b.inner;
    const S = b.sides;
    // Quays along canal sides; they run on to the block corner where the next side is canal too.
    const quay = (side: number, r: Rect) => {
      streetRects.push(r);
      // Ends against the perimeter row are dead ends.
      if (side < 2) {
        const mid = (r.z0 + r.z1) / 2;
        if (S[2] === 'edge') deadEnds.push({ face: { x: r.x0, z: mid }, dir: { x: -1, z: 0 }, width: r.z1 - r.z0 });
        if (S[3] === 'edge') deadEnds.push({ face: { x: r.x1, z: mid }, dir: { x: 1, z: 0 }, width: r.z1 - r.z0 });
      } else {
        const mid = (r.x0 + r.x1) / 2;
        if (S[0] === 'edge') deadEnds.push({ face: { x: mid, z: r.z0 }, dir: { x: 0, z: -1 }, width: r.x1 - r.x0 });
        if (S[1] === 'edge') deadEnds.push({ face: { x: mid, z: r.z1 }, dir: { x: 0, z: 1 }, width: r.x1 - r.x0 });
      }
    };
    const xa = S[2] === 'edge' ? I.x0 : b.rect.x0;
    const xb = S[3] === 'edge' ? I.x1 : b.rect.x1;
    const za = S[0] === 'edge' ? I.z0 : b.rect.z0;
    const zb = S[1] === 'edge' ? I.z1 : b.rect.z1;
    if (S[0] === 'quay') quay(0, { x0: xa, x1: xb, z0: b.rect.z0, z1: I.z0 });
    if (S[1] === 'quay') quay(1, { x0: xa, x1: xb, z0: I.z1, z1: b.rect.z1 });
    if (S[2] === 'quay') quay(2, { x0: b.rect.x0, x1: I.x0, z0: za, z1: zb });
    if (S[3] === 'quay') quay(3, { x0: I.x1, x1: b.rect.x1, z0: za, z1: zb });
    if (!b.innerOk) return;

    const own = plazas.filter((pl) => pl.block === bi).map((pl) => pl.rect);
    const leaves: Rect[] = [];
    const split = (piece: Rect) => {
      const pw = piece.x1 - piece.x0;
      const pd = piece.z1 - piece.z0;
      if (Math.max(pw, pd) < roadRng.range(p.leafSize[0], p.leafSize[1])) return void leaves.push(piece);
      const rw = q(roadRng.range(p.roadWidth[0], p.roadWidth[1]));
      // acrossX: the cut is a street running along z at x = s.
      for (const acrossX of pw >= pd ? [true, false] : [false, true]) {
        const lo = (acrossX ? piece.x0 : piece.z0) + p.minBuilding;
        const hi = (acrossX ? piece.x1 : piece.z1) - p.minBuilding - rw;
        const cands: number[] = [];
        for (let s = q(lo); s <= hi + 1e-6; s += cell) {
          const hit = own.some((P) => {
            const [plo, phi, olo, ohi, qlo, qhi] = acrossX
              ? [P.x0, P.x1, P.z0, P.z1, piece.z0, piece.z1]
              : [P.z0, P.z1, P.x0, P.x1, piece.x0, piece.x1];
            if (ohi <= qlo || olo >= qhi) return false;
            return s - p.plazaRing < phi && s + rw + p.plazaRing > plo;
          });
          if (!hit) cands.push(q(s));
        }
        if (!cands.length) continue;
        const target = lo + (hi - lo) * roadRng.range(0.3, 0.7);
        const s = cands.reduce((a, c) => (Math.abs(c - target) < Math.abs(a - target) ? c : a));
        const road = acrossX ? { x0: s, x1: s + rw, z0: piece.z0, z1: piece.z1 } : { x0: piece.x0, x1: piece.x1, z0: s, z1: s + rw };
        streetRects.push(road);
        // A street reaching the perimeter row is a dead end against its wall.
        if (acrossX) {
          if (piece.z0 === I.z0 && S[0] === 'edge') deadEnds.push({ face: { x: s + rw / 2, z: I.z0 }, dir: { x: 0, z: -1 }, width: rw });
          if (piece.z1 === I.z1 && S[1] === 'edge') deadEnds.push({ face: { x: s + rw / 2, z: I.z1 }, dir: { x: 0, z: 1 }, width: rw });
          split({ ...piece, x1: s });
          split({ ...piece, x0: s + rw });
        } else {
          if (piece.x0 === I.x0 && S[2] === 'edge') deadEnds.push({ face: { x: I.x0, z: s + rw / 2 }, dir: { x: -1, z: 0 }, width: rw });
          if (piece.x1 === I.x1 && S[3] === 'edge') deadEnds.push({ face: { x: I.x1, z: s + rw / 2 }, dir: { x: 1, z: 0 }, width: rw });
          split({ ...piece, z1: s });
          split({ ...piece, z0: s + rw });
        }
        return;
      }
      leaves.push(piece);
    };
    split(I);
    // Leaves without a plaza become a row of buildings of their own heights.
    for (const leaf of leaves) if (!own.some((P) => P.x0 >= leaf.x0 && P.x1 <= leaf.x1 && P.z0 >= leaf.z0 && P.z1 <= leaf.z1)) fillBuildings(leaf, 5, 10, false);
  });
  for (const r of streetRects) open(r, 'street', Ground.Cobble);
  const plazaIds = plazas.map((pl) => open(pl.rect, 'plaza', Ground.Cobble));

  // ---------- alleys: straight cuts through buildings from a rectangle's side to another street
  const alleyRng = rng.fork('alleys');
  /** March outward from side (0 N, 1 S, 2 W, 3 E) of r, a strip [off, off+aw) wide. */
  const alleyFrom = (r: Rect, side: number, off: number, aw: number, accept: (i: number) => boolean): { rect: Rect; len: number } | null => {
    const horizontalSide = side < 2;
    const c0 = horizontalSide ? walk.cx(off + 0.01) : walk.cz(off + 0.01);
    const c1 = horizontalSide ? walk.cx(off + aw - 0.01) : walk.cz(off + aw - 0.01);
    const step = side === 0 || side === 2 ? -1 : 1;
    let k = side === 0 ? walk.cz(r.z0) - 1 : side === 1 ? walk.cz(r.z1 - 0.01) + 1 : side === 2 ? walk.cx(r.x0) - 1 : walk.cx(r.x1 - 0.01) + 1;
    for (let n = 0; n * cell <= p.alleyMax; n++, k += step) {
      let hits = 0;
      for (let c = c0; c <= c1; c++) {
        const [x, z] = horizontalSide ? [c, k] : [k, c];
        if (!walk.inside(x, z) || canalMask.get(x, z)) return null;
        if (walk.get(x, z)) {
          if (!accept(walk.idx(x, z))) return null;
          hits++;
        }
      }
      // A street met side-on counts too: the cut still joins it.
      if (hits > 0) {
        if (n === 0) return null;
        const a = off;
        const bnd = (horizontalSide ? walk.oz : walk.ox) + (step < 0 ? k + 1 : k) * cell;
        const edge = side === 0 ? r.z0 : side === 1 ? r.z1 : side === 2 ? r.x0 : r.x1;
        const [lo, hi] = step < 0 ? [bnd, edge] : [edge, bnd];
        const rect = horizontalSide ? { x0: a, x1: a + aw, z0: lo, z1: hi } : { x0: lo, x1: hi, z0: a, z1: a + aw };
        return { rect, len: n * cell + (hits < c1 - c0 + 1 ? 1 : 0) };
      }
    }
    return null;
  };
  const bestAlley = (r: Rect, side: number, accept: (i: number) => boolean) => {
    const aw = q(alleyRng.range(p.alleyWidth[0], p.alleyWidth[1]));
    const [lo, hi] = side < 2 ? [r.x0, r.x1] : [r.z0, r.z1];
    let best: { rect: Rect; len: number } | null = null;
    const offs: number[] = [];
    for (let o = lo + 1; o + aw <= hi - 1 + 1e-6; o += cell) offs.push(q(o));
    for (const o of alleyRng.shuffle(offs)) {
      const a = alleyFrom(r, side, o, aw, accept);
      if (a && (!best || a.len < best.len)) best = a;
    }
    return best;
  };

  // Plaza openings: only 2–3 of the streets around a plaza reach it; buildings close the rest.
  plazas.forEach((pl, k) => {
    const want = alleyRng.int(p.plazaOpenings[0], p.plazaOpenings[1]);
    let made = 0;
    for (const side of alleyRng.shuffle([0, 1, 2, 3])) {
      if (made >= want) break;
      const a = bestAlley(pl.rect, side, (i) => regionMap.data[i] !== plazaIds[k]);
      if (!a) continue;
      const id = open(a.rect, 'street', Ground.Cobble);
      addPortal('opening', plazaIds[k], id, centre(a.rect), sideNormal(side), side < 2 ? a.rect.x1 - a.rect.x0 : a.rect.z1 - a.rect.z0);
      made++;
    }
    if (made === 0) throw new GenerationError('closed plaza');
  });

  // Join street pieces a block's split left apart (e.g. a quay no street reaches).
  const openRects = () => regions.filter((r) => r.kind === 'street' || r.kind === 'plaza').map((r) => polyRect(r.poly));
  for (let guard = 0; guard < 12; guard++) {
    const { labels, sizes } = labelComponents(walk);
    const blockOfCell = blockData.labels;
    // Largest component per block.
    const largest = new Map<number, number>();
    for (let i = 0; i < labels.length; i++) {
      if (labels[i] < 0) continue;
      const b = blockOfCell[i];
      const cur = largest.get(b);
      if (cur === undefined || sizes[labels[i]] > sizes[cur]) largest.set(b, labels[i]);
    }
    let joined = false;
    for (const r of openRects()) {
      const i0 = walk.idx(walk.cx(r.x0 + 0.01), walk.cz(r.z0 + 0.01));
      const comp = labels[i0];
      const b = blockOfCell[i0];
      if (comp < 0 || largest.get(b) === comp) continue;
      let best: { rect: Rect; len: number } | null = null;
      for (const side of [0, 1, 2, 3]) {
        const a = bestAlley(r, side, (i) => labels[i] !== comp && blockOfCell[i] === b);
        if (a && (!best || a.len < best.len)) best = a;
      }
      if (!best) continue;
      open(best.rect, 'street', Ground.Cobble);
      joined = true;
      break;
    }
    if (!joined) break;
  }

  // ---------- bridges: spanning tree over the street networks, plus a few for detours
  const bridgeRng = rng.fork('bridges');
  const { labels: comp, sizes: compSizes } = labelComponents(walk);
  interface Cand {
    a: number;
    b: number;
    rect: Rect;
    /** Streets cut through bank-side buildings to reach the bridge. */
    cuts: Rect[];
    alongX: boolean;
    canal: number;
    at: number;
    weight: number;
  }
  const cands: Cand[] = [];
  canals.forEach((c, ci) => {
    const r = c.rect;
    const bw = q(bridgeRng.range(p.bridgeWidth[0], p.bridgeWidth[1]));
    // The bridge runs across the canal: along z for a horizontal canal.
    const [lo, hi] = c.horizontal ? [r.x0, r.x1] : [r.z0, r.z1];
    for (let s = lo; s + bw <= hi + 1e-6; s += cell) {
      const c0 = Math.round(s / cell);
      const c1 = Math.round((s + bw) / cell) - 1;
      const bankA = c.horizontal ? walk.cz(r.z0) - 1 : walk.cx(r.x0) - 1;
      const bankB = c.horizontal ? walk.cz(r.z1 - 0.01) + 1 : walk.cx(r.x1 - 0.01) + 1;
      const at = (k: number, cc: number) => (c.horizontal ? walk.idx(cc, k) : walk.idx(k, cc));
      const limit = c.horizontal ? gh : gw;
      let ok = bankA >= 0 && bankB < limit;
      // Every cell under the deck must be this canal's water (not a crossing).
      for (let k = bankA + 1; ok && k < bankB; k++) for (let cc = c0; ok && cc <= c1; cc++) ok = !!canalMask.data[at(k, cc)];
      if (!ok) continue;
      /** Rows of building to cut through from the bank to a street (0 = street on the bank), -1 if none. */
      const reach = (k: number, dir: number) => {
        for (let n = 0; n * cell <= p.bridgeCut; n++) {
          const kk = k + dir * n;
          if (kk < 0 || kk >= limit) return -1;
          let w = 0;
          for (let cc = c0; cc <= c1; cc++) {
            const i = at(kk, cc);
            if (canalMask.data[i]) return -1;
            if (walk.data[i]) w++;
          }
          // Any street cell in the row joins the cut (it may meet a street side-on).
          if (w > 0) return n;
        }
        return -1;
      };
      const cutA = reach(bankA, -1);
      const cutB = reach(bankB, 1);
      if (cutA < 0 || cutB < 0) continue;
      const compIn = (k: number) => {
        for (let cc = c0; cc <= c1; cc++) if (comp[at(k, cc)] >= 0) return comp[at(k, cc)];
        return -1;
      };
      const a = compIn(bankA - cutA);
      const b = compIn(bankB + cutB);
      // Prefer bridges that carry a street on across (walkable well back from both banks).
      const depth = (k: number, dir: number) => {
        let n = 0;
        while (n < 10) {
          const kk = k + dir * (n + 1);
          if (kk < 0 || kk >= limit) break;
          let all = true;
          for (let cc = c0; all && cc <= c1; cc++) all = !!walk.data[at(kk, cc)];
          if (!all) break;
          n++;
        }
        return n;
      };
      const straight = cutA === 0 && cutB === 0 && Math.min(depth(bankA, -1), depth(bankB, 1)) >= 8;
      // Approach cuts through the buildings on either bank, if any.
      const span = (k0: number, k1: number): Rect | null => {
        if (k1 < k0) return null;
        const [lo2, hi2] = [k0 * cell, (k1 + 1) * cell];
        return c.horizontal ? { x0: s, x1: s + bw, z0: lo2, z1: hi2 } : { x0: lo2, x1: hi2, z0: s, z1: s + bw };
      };
      const cuts2 = [span(bankA - cutA + 1, bankA), span(bankB, bankB + cutB - 1)].filter((x): x is Rect => !!x);
      const rect = c.horizontal ? { x0: s, x1: s + bw, z0: r.z0, z1: r.z1 } : { x0: r.x0, x1: r.x1, z0: s, z1: s + bw };
      const weight = bridgeRng.next() + (straight ? 0 : 1) + (cutA + cutB) * cell * 0.25;
      cands.push({ a, b, rect, cuts: cuts2, alongX: !c.horizontal, canal: ci, at: s + bw / 2, weight });
    }
  });
  cands.sort((x, y) => x.weight - y.weight);
  const parent = compSizes.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const bridges: Cand[] = [];
  const farFromBridges = (c: Cand, min: number) => bridges.every((o) => o.canal !== c.canal || Math.abs(o.at - c.at) >= min);
  for (const c of cands) {
    const fa = find(c.a);
    const fb = find(c.b);
    if (fa === fb || !farFromBridges(c, 8)) continue;
    parent[fa] = fb;
    bridges.push(c);
  }
  const roots = new Set(compSizes.map((_, i) => find(i)));
  if (roots.size > 1) {
    const big = find(compSizes.indexOf(Math.max(...compSizes)));
    throw new GenerationError('unbridged streets ' + compSizes.filter((_, i) => find(i) !== big).map((n) => n * cell * cell).join(','));
  }
  const extra = bridgeRng.int(p.extraBridges[0], p.extraBridges[1]);
  for (const c of bridgeRng.shuffle(cands.filter((c) => !bridges.includes(c)))) {
    if (bridges.length >= compSizes.length - 1 + extra) break;
    if (farFromBridges(c, 16)) bridges.push(c);
  }
  for (const br of bridges) {
    for (const cut of br.cuts) open(cut, 'street', Ground.Cobble);
    const r = br.rect;
    const bankA = br.alongX ? { x: r.x0 - cell / 2, z: (r.z0 + r.z1) / 2 } : { x: (r.x0 + r.x1) / 2, z: r.z0 - cell / 2 };
    const bankB = br.alongX ? { x: r.x1 + cell / 2, z: (r.z0 + r.z1) / 2 } : { x: (r.x0 + r.x1) / 2, z: r.z1 + cell / 2 };
    const ra = regionMap.get(regionMap.cx(bankA.x), regionMap.cz(bankA.z));
    const rb = regionMap.get(regionMap.cx(bankB.x), regionMap.cz(bankB.z));
    const id = open(r, 'street', Ground.Bridge);
    const normal = br.alongX ? { x: 1, z: 0 } : { x: 0, z: 1 };
    const width = br.alongX ? r.z1 - r.z0 : r.x1 - r.x0;
    addPortal('bridge', ra, id, bankA, normal, width);
    addPortal('bridge', id, rb, bankB, normal, width);
  }

  // ---------- masks
  const occluder = walk.like(Uint8Array);
  for (let i = 0; i < occluder.data.length; i++) {
    if (heights.data[i] > 0) occluder.data[i] = 1;
    if (!walk.data[i] && !canalMask.data[i]) ground.data[i] = Ground.None;
  }

  // ---------- entrance and exit: the pair of dead ends farthest apart
  const ends = deadEnds.filter((e) => {
    const ax = e.face.x - e.dir.x * 0.75;
    const az = e.face.z - e.dir.z * 0.75;
    const bx = e.face.x + e.dir.x * 0.25;
    const bz = e.face.z + e.dir.z * 0.25;
    return walk.get(walk.cx(ax), walk.cz(az)) && heights.get(walk.cx(bx), walk.cz(bz)) > 0;
  });
  if (ends.length < 2) throw new GenerationError('too few dead ends');
  const approachOf = (e: DeadEnd) => ({ x: e.face.x - e.dir.x * 0.75, z: e.face.z - e.dir.z * 0.75 });
  const dists = ends.map((e) => {
    const a = approachOf(e);
    return bfsDistance(walk, walk.cx(a.x), walk.cz(a.z));
  });
  let pair: [number, number] = [0, 1];
  let pairD = -1;
  for (let i = 0; i < ends.length; i++)
    for (let j = i + 1; j < ends.length; j++) {
      const a = approachOf(ends[j]);
      const d = dists[i][walk.idx(walk.cx(a.x), walk.cz(a.z))];
      if (d > pairD) (pairD = d), (pair = [i, j]);
    }
  const placeRng = rng.fork('place');
  if (placeRng.chance(0.5)) pair = [pair[1], pair[0]];
  const ent = ends[pair[0]];
  const exit = ends[pair[1]];
  const inward = { x: -ent.dir.x, z: -ent.dir.z };
  const regionAt = (v: Vec2) => regionMap.get(regionMap.cx(v.x), regionMap.cz(v.z));
  addPortal('entrance', -1, regionAt(approachOf(ent)), ent.face, inward, ent.width);
  addPortal('exit', regionAt(approachOf(exit)), -1, exit.face, exit.dir, exit.width);

  // ---------- key parts: the middle of three different plazas
  const chosen = placeRng.shuffle(plazas.map((_, i) => i)).slice(0, 3);
  const parts = placeRng.shuffle([...KEY_PARTS]);
  const keys: KeyMarker[] = chosen.map((i, n) => ({ pos: centre(plazas[i].rect), angle: 0, part: parts[n], regionId: plazaIds[i] }));

  return {
    theme: 'canal',
    seed,
    bounds: { x0: 0, z0: 0, x1: W, z1: D },
    regions,
    portals,
    graph: buildGraph(portals),
    walkable: walk,
    occluder,
    regionMap,
    ground,
    markers: {
      spawn: { pos: { x: ent.face.x + inward.x * 1.5, z: ent.face.z + inward.z * 1.5 }, angle: dirToAngle(inward) },
      entrance: { pos: ent.face, angle: dirToAngle(inward) },
      exit: { pos: exit.face, angle: dirToAngle({ x: -exit.dir.x, z: -exit.dir.z }) },
      exitApproach: approachOf(exit),
      keys,
    },
    extra: {
      style,
      buildingHeight: heights,
      canals: canals.map((c) => c.rect),
      bridges: bridges.map((b) => ({ rect: b.rect, alongX: b.alongX })),
      plazas: plazas.map((pl) => pl.rect),
      waterDepth: p.waterDepth,
    } satisfies CanalExtra,
  };
}

function area(r: Rect): number {
  return (r.x1 - r.x0) * (r.z1 - r.z0);
}

function centre(r: Rect): Vec2 {
  return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
}

function sideNormal(side: number): Vec2 {
  return [
    { x: 0, z: -1 },
    { x: 0, z: 1 },
    { x: -1, z: 0 },
    { x: 1, z: 0 },
  ][side];
}

function polyRect(poly: Vec2[]): Rect {
  const xs = poly.map((v) => v.x);
  const zs = poly.map((v) => v.z);
  return { x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs) };
}
