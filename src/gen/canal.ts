import { Grid, bfsDistance, clearance, labelComponents, reachableFor } from '../core/grid';
import { fbm1 } from '../core/noise';
import * as P from '../core/poly';
import { Rng } from '../core/rng';
import { GenerationError } from './palace';
import {
  Ground,
  KEY_PARTS,
  buildGraph,
  dirToAngle,
  type KeyMarker,
  type Portal,
  type PortalKind,
  type Region,
  type RegionKind,
  type StageLayout,
  type Vec2,
} from './types';

/**
 * Canal city generator (design memo: 水路都市の生成). Canals and plazas go down first, then each
 * block of land between the canals is cut into streets and buildings by recursive splits.
 * Canals wander; the cuts run a few degrees off square, so the streets sprawl. Canals can't be
 * crossed, so the bridges (a spanning tree over the street networks, plus a few for detours)
 * decide the connectivity.
 *
 * Shapes are polygons (drawn as they are); masks are those polygons rasterised to 0.5 m cells.
 */

export interface CanalParams {
  width: number;
  depth: number;
  cell: number;
  canalCount: [number, number];
  canalWidth: [number, number];
  /** Sideways wander of a canal (m) and its wavelength (m). */
  canalMeander: [number, number];
  canalMeanderLength: [number, number];
  /** Canals keep at least this far from a parallel map edge. */
  canalEdgeGap: number;
  /** Land between parallel canals, and every block, is at least this wide. */
  minBlock: number;
  plazaCount: [number, number];
  plazaSize: [number, number];
  /** Buildings between a plaza and any street or block edge. */
  plazaRing: number;
  roadWidth: [number, number];
  /** A piece stops splitting once its longer side is under this (random per piece). */
  leafSize: [number, number];
  /** Buildings beside a street are at least this deep. */
  minBuilding: number;
  /**
   * A lot narrower than this (twice its inradius) is closed up with its neighbour across the
   * street that makes it, or given to the street if that would cut the streets apart.
   */
  minLotWidth: number;
  /** Only a street at most this wide is closed up to join a lot to its neighbour. */
  mergeGap: number;
  /** Cuts run up to this far (radians) off square to the block's grid. */
  cutJitter: number;
  /** Chance a block gets a quay street along a canal (else buildings stand in the water). */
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
  /** Jiangnan towns stay low: at most this many floors, and this share of houses one floor lower. */
  chineseFloors: number;
  chineseLowShare: number;
  /**
   * Venice and the Levant: share of the building pairs facing each other across a street that are
   * joined over it (a sottoportego / sabat), the street running on through the passage beneath.
   */
  passageShare: number;
  /** Height of a passage's soffit. */
  passageHeight: number;
  /** Building outlines are rasterised this much wider, so collision keeps the eye out of walls. */
  wallGrow: number;
}

export const DEFAULT_CANAL: CanalParams = {
  width: 96,
  depth: 78,
  cell: 0.5,
  canalCount: [2, 4],
  canalWidth: [5, 8],
  canalMeander: [3, 9],
  canalMeanderLength: [35, 70],
  canalEdgeGap: 14,
  minBlock: 12,
  plazaCount: [3, 4],
  plazaSize: [8, 12],
  plazaRing: 2.5,
  roadWidth: [1.6, 2.6],
  leafSize: [6, 11],
  minBuilding: 3,
  minLotWidth: 2.5,
  mergeGap: 3.2,
  cutJitter: (12 * Math.PI) / 180,
  quayChance: 0.5,
  quayWidth: [2.5, 3.5],
  perimeter: [4, 7],
  alleyWidth: [1.6, 2.2],
  alleyMax: 14,
  plazaOpenings: [2, 3],
  bridgeWidth: [3, 4],
  extraBridges: [1, 3],
  bridgeCut: 14,
  floorHeight: 3.2,
  floors: [2, 4],
  waterDepth: 1.2,
  wallGrow: 0.15,
  chineseFloors: 2,
  chineseLowShare: 0.25,
  passageShare: 0.2,
  passageHeight: 3.0,
};

export type CanalStyle = 'venice' | 'chinese' | 'levant';
export const CANAL_STYLES: readonly CanalStyle[] = ['venice', 'chinese', 'levant'];

export interface CanalLine {
  /** Centre line, carried on past the map edge where the canal runs out. */
  pts: Vec2[];
  width: number;
}

export interface CanalBridge {
  centre: Vec2;
  /** Unit direction of travel across the canal. */
  dir: Vec2;
  halfLength: number;
  halfWidth: number;
}

export interface CanalPlaza {
  centre: Vec2;
  half: number;
  /** Rotation of the square: its first side's normal is (cos angle, sin angle). */
  angle: number;
}

/**
 * A building outline extruded from `base` (0 = the street) to `height`. A passage over a street has
 * a base above head height and is not in the collision masks; `tint` names the building whose colour
 * it and its partner across the street take, so the three read as one house.
 */
export interface CanalBuilding {
  poly: P.Polygon;
  height: number;
  base?: number;
  tint?: number;
}

export interface CanalExtra {
  /** One style per stage (様式の割り当て). */
  style: CanalStyle;
  canals: CanalLine[];
  buildings: CanalBuilding[];
  bridges: CanalBridge[];
  plazas: CanalPlaza[];
  /** Building height per cell (debug images). */
  buildingHeight: Grid<Float32Array>;
  waterDepth: number;
}

interface Canal extends CanalLine {
  /** Main direction is along x. */
  horizontal: boolean;
}

type Building = CanalBuilding;

interface Plaza extends CanalPlaza {
  poly: P.Polygon;
  block: number;
}

/** Canals run on this far past the map edge (drawn only). */
const OUT = 40;
/** The player's collision radius (0.3 m), with a margin: what a street must let through. */
const PASS_RADIUS = 0.35;
/** Walkable pieces smaller than this many cells are slivers, not streets. */
const MIN_PIECE = 40;

/** `style` forces the style (it changes the plan: building heights, passages); else the seed picks it. */
export function generateCanal(seed: number, params: Partial<CanalParams> = {}, forceStyle?: CanalStyle): StageLayout {
  const p: CanalParams = { ...DEFAULT_CANAL, ...params };
  const rng = new Rng(seed);
  const W = p.width;
  const D = p.depth;
  const cell = p.cell;
  const gw = Math.round(W / cell);
  const gh = Math.round(D / cell);
  const picked = rng.fork('style').pick(CANAL_STYLES);
  const style = forceStyle && CANAL_STYLES.includes(forceStyle) ? forceStyle : picked;
  const inMap = (x: number, z: number) => x >= 0 && z >= 0 && x <= W && z <= D;
  const distToLine = (pts: Vec2[], x: number, z: number) => {
    let best = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) best = Math.min(best, P.segDist2(x, z, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z));
    return Math.sqrt(best);
  };

  // ---------- canals: 2–4 wandering strips, edge to edge or ending in a T on another canal
  const canalRng = rng.fork('canals');
  const canals: Canal[] = [];
  /** Lateral position of a canal at a coordinate along its main axis. */
  const lateralAt = (c: Canal, a: number) => {
    const key = (v: Vec2) => (c.horizontal ? v.x : v.z);
    const lat = (v: Vec2) => (c.horizontal ? v.z : v.x);
    for (let i = 0; i + 1 < c.pts.length; i++) {
      const k0 = key(c.pts[i]);
      const k1 = key(c.pts[i + 1]);
      if ((a - k0) * (a - k1) <= 0 && k0 !== k1) return lat(c.pts[i]) + ((a - k0) / (k1 - k0)) * (lat(c.pts[i + 1]) - lat(c.pts[i]));
    }
    return null;
  };
  const water = Grid.u8(gw, gh, cell);
  const waterOf = new Int16Array(gw * gh);
  const paintWater = (list: Canal[]) => {
    water.data.fill(0);
    waterOf.fill(-1);
    list.forEach((c, ci) => {
      const xs = c.pts.map((v) => v.x);
      const zs = c.pts.map((v) => v.z);
      const r = c.width / 2;
      const x0 = Math.max(0, water.cx(Math.min(...xs) - r));
      const x1 = Math.min(gw - 1, water.cx(Math.max(...xs) + r));
      const z0 = Math.max(0, water.cz(Math.min(...zs) - r));
      const z1 = Math.min(gh - 1, water.cz(Math.max(...zs) + r));
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++) {
          const i = water.idx(x, z);
          if (water.data[i]) continue;
          if (distToLine(c.pts, water.wx(x), water.wz(z)) <= r) (water.data[i] = 1), (waterOf[i] = ci);
        }
    });
  };
  /** Every piece of land is a proper block: big, and wide somewhere. */
  const landOk = () => {
    const land = water.like(Uint8Array);
    for (let i = 0; i < land.data.length; i++) land.data[i] = water.data[i] ? 0 : 1;
    const { labels, sizes } = labelComponents(land);
    const clr = clearance(land);
    const widest = sizes.map(() => 0);
    for (let i = 0; i < labels.length; i++) if (labels[i] >= 0) widest[labels[i]] = Math.max(widest[labels[i]], clr[i]);
    return sizes.every((s, l) => s * cell * cell >= 150 && widest[l] * cell >= p.minBlock / 2);
  };
  const wantCanals = canalRng.int(p.canalCount[0], p.canalCount[1]);
  for (let t = 0; t < 200 && canals.length < wantCanals; t++) {
    const horizontal = canalRng.chance(0.5);
    const width = canalRng.range(p.canalWidth[0], p.canalWidth[1]);
    const across = horizontal ? D : W;
    const along = horizontal ? W : D;
    const amp = canalRng.range(p.canalMeander[0], p.canalMeander[1]) * 1.6;
    const len = canalRng.range(p.canalMeanderLength[0], p.canalMeanderLength[1]);
    const noiseSeed = canalRng.int(0, 0x7fffffff);
    const lo = p.canalEdgeGap + width / 2;
    const hi = across - p.canalEdgeGap - width / 2;
    const base = canalRng.range(lo, hi);
    const drift = canalRng.range(-0.12, 0.12);
    let a0 = -OUT;
    let a1 = along + OUT;
    let target: Canal | null = null;
    const perp = canals.filter((c) => c.horizontal !== horizontal);
    if (perp.length > 0 && canalRng.chance(0.5)) {
      // T: from a map edge to the centre line of a perpendicular canal.
      target = canalRng.pick(perp);
      const at = lateralAt(target, base);
      if (at === null) continue;
      if (canalRng.chance(0.5)) a1 = at;
      else a0 = at;
    }
    const pts: Vec2[] = [];
    const steps = Math.ceil((a1 - a0) / 3);
    let ok = true;
    for (let k = 0; k <= steps; k++) {
      const a = a0 + ((a1 - a0) * k) / steps;
      // A T end meets its canal square on: the wander fades out over the last stretch.
      const fade = target ? Math.min(1, (a0 === -OUT ? a1 - a : a - a0) / 15) : 1;
      const l = base + drift * (a - along / 2) + amp * fade * fbm1(noiseSeed, a / len, 2);
      const v = horizontal ? { x: a, z: l } : { x: l, z: a };
      if (inMap(v.x, v.z) && (l < lo || l > hi)) ok = false;
      pts.push(v);
    }
    if (!ok) continue;
    if (target) {
      // Snap the end onto the target's centre line.
      const v = pts[a0 === -OUT ? pts.length - 1 : 0];
      const on = lateralAt(target, horizontal ? v.z : v.x);
      if (on === null) continue;
      if (horizontal) v.x = on;
      else v.z = on;
    }
    // Parallel canals keep a block of land between them.
    const tooClose = canals.some((o) => {
      if (o.horizontal !== horizontal) return false;
      const need = (o.width + width) / 2 + p.minBlock;
      return pts.some((v) => inMap(v.x, v.z) && distToLine(o.pts, v.x, v.z) < need);
    });
    if (tooClose) continue;
    const c: Canal = { pts, width, horizontal };
    paintWater([...canals, c]);
    if (landOk()) canals.push(c);
  }
  if (canals.length < 2) throw new GenerationError('too few canals');
  paintWater(canals);

  const canalPolys = canals.map((c) => P.bufferPolyline(c.pts, c.width));
  const canalUnion = P.union(canalPolys[0], ...canalPolys.slice(1));
  const land = P.difference(P.rect(0, 0, W, D), canalUnion);

  // ---------- perimeter row, blocks, quays
  const blockRng = rng.fork('blocks');
  const q = (v: number) => Math.round(v / cell) * cell;
  const per = [0, 1, 2, 3].map(() => q(blockRng.range(p.perimeter[0], p.perimeter[1]))); // N S W E
  const inner = { x0: per[2], z0: per[0], x1: W - per[3], z1: D - per[1] };
  const innerRect = P.rect(inner.x0, inner.z0, inner.x1, inner.z1);

  const heightRng = rng.fork('heights');
  const buildingHeight = () =>
    style === 'chinese'
      ? (heightRng.chance(p.chineseLowShare) ? p.chineseFloors - 1 : p.chineseFloors) * p.floorHeight + Math.round(heightRng.range(0, 1) * 2) / 4
      : heightRng.int(p.floors[0], p.floors[1]) * p.floorHeight + Math.round(heightRng.range(0, 1) * 4) / 4;
  let buildings: Building[] = [];
  const addBuilding = (mp: P.MultiPolygon) => {
    const h = buildingHeight();
    for (const poly of mp) if (Math.abs(P.ringArea(poly[0])) >= 2) buildings.push({ poly, height: h });
  };
  // Perimeter lots, cut across the edge.
  const lots = (x0: number, z0: number, x1: number, z1: number, alongX: boolean) => {
    const a0 = alongX ? x0 : z0;
    const a1 = alongX ? x1 : z1;
    for (let a = a0; a < a1 - 1e-6; ) {
      const b = Math.min(a1, a + heightRng.range(6, 12));
      addBuilding(P.difference(alongX ? P.rect(a, z0, b, z1) : P.rect(x0, a, x1, b), canalUnion));
      a = b;
    }
  };
  lots(0, 0, W, inner.z0, true);
  lots(0, inner.z1, W, D, true);
  lots(0, inner.z0, inner.x0, inner.z1, false);
  lots(inner.x1, inner.z0, W, inner.z1, false);

  interface Block {
    poly: P.Polygon;
    inner: P.MultiPolygon;
    angle: number;
  }
  const blocks: Block[] = land.map((poly) => {
    const bi = P.intersection(poly, innerRect);
    const near = canals.filter((c) => poly[0].some(([x, z]) => distToLine(c.pts, x, z) < c.width / 2 + 0.6));
    const zones = near
      .filter(() => blockRng.chance(p.quayChance))
      .map((c) => P.bufferPolyline(c.pts, c.width + 2 * blockRng.range(p.quayWidth[0], p.quayWidth[1])));
    return {
      poly,
      inner: bi.length && zones.length ? P.difference(bi, ...zones) : bi,
      angle: blockRng.range(-1, 1) * (6 * Math.PI) / 180,
    };
  });

  // ---------- plazas: 3–4 squares, biggest blocks first, clear of canals and edges
  const plazaRng = rng.fork('plazas');
  const wantPlazas = plazaRng.int(p.plazaCount[0], p.plazaCount[1]);
  const order = blocks
    .map((b, i) => ({ b, i, a: P.area(b.inner) }))
    .filter((o) => o.a > 0)
    .sort((x, y) => y.a - x.a);
  const plazas: Plaza[] = [];
  const square = (cx: number, cz: number, half: number, angle: number) => P.orientedRect(cx, cz, Math.cos(angle), Math.sin(angle), half, half);
  for (let k = 0; plazas.length < wantPlazas && order.length && k < order.length * 3; k++) {
    const { b, i } = order[k % order.length];
    const half = plazaRng.range(p.plazaSize[0], p.plazaSize[1]) / 2;
    const bb = P.bounds(b.inner);
    for (let t = 0; t < 30; t++) {
      const cx = plazaRng.range(bb.x0, bb.x1);
      const cz = plazaRng.range(bb.z0, bb.z1);
      if (P.area(P.difference(square(cx, cz, half + p.plazaRing, b.angle), b.inner)) > 0.01) continue;
      const gap = 2 * p.plazaRing + p.roadWidth[1];
      if (plazas.some((o) => Math.hypot(o.centre.x - cx, o.centre.z - cz) < (o.half + half) * Math.SQRT2 + gap)) continue;
      plazas.push({ centre: { x: cx, z: cz }, half, angle: b.angle, poly: square(cx, cz, half, b.angle), block: i });
      break;
    }
  }
  if (plazas.length < 3) throw new GenerationError('too few plazas');

  // ---------- streets: recursive cuts a few degrees off square
  const roadRng = rng.fork('roads');
  blocks.forEach((b, bi) => {
    const own = plazas.filter((pl) => pl.block === bi);
    const u = { x: Math.cos(b.angle), z: Math.sin(b.angle) };
    const v = { x: -u.z, z: u.x };
    const leaf = (piece: P.Polygon) => {
      const pl = own.find((o) => P.pointInPolygon(piece, o.centre.x, o.centre.z));
      addBuilding(pl ? P.difference(piece, pl.poly) : [piece]);
    };
    const split = (piece: P.Polygon, depth: number) => {
      const [ulo, uhi] = P.project([piece], u.x, u.z);
      const [vlo, vhi] = P.project([piece], v.x, v.z);
      const eu = uhi - ulo;
      const ev = vhi - vlo;
      if (depth > 24 || Math.max(eu, ev) < roadRng.range(p.leafSize[0], p.leafSize[1])) return leaf(piece);
      const rw = roadRng.range(p.roadWidth[0], p.roadWidth[1]);
      const inside = own.filter((o) => P.pointInPolygon(piece, o.centre.x, o.centre.z));
      for (const axis of eu >= ev ? [u, v] : [v, u]) {
        const j = roadRng.range(-p.cutJitter, p.cutJitter);
        const n = { x: axis.x * Math.cos(j) - axis.z * Math.sin(j), z: axis.x * Math.sin(j) + axis.z * Math.cos(j) };
        const [lo, hi] = P.project([piece], n.x, n.z);
        const cands: number[] = [];
        for (let s = lo + p.minBuilding; s <= hi - p.minBuilding - rw; s += cell) {
          const hit = inside.some((o) => {
            const [a, c] = P.project(square(o.centre.x, o.centre.z, o.half + p.plazaRing, o.angle), n.x, n.z);
            return s < c && s + rw > a;
          });
          if (!hit) cands.push(s);
        }
        if (!cands.length) continue;
        const target = lo + (hi - lo) * roadRng.range(0.3, 0.7);
        const s = cands.reduce((a, c) => (Math.abs(c - target) < Math.abs(a - target) ? c : a));
        const t = { x: -n.z, z: n.x };
        const [tlo, thi] = P.project([piece], t.x, t.z);
        const mid = (tlo + thi) / 2;
        const off = s + rw / 2;
        const strip = P.orientedRect(n.x * off + t.x * mid, n.z * off + t.z * mid, n.x, n.z, rw / 2, (thi - tlo) / 2 + 5);
        for (const child of P.difference(piece, strip)) split(child, depth + 1);
        return;
      }
      leaf(piece);
    };
    for (const piece of b.inner) split(piece, 0);
  });

  // ---------- rasterise
  const heights = new Grid(gw, gh, cell, 0, 0, new Float32Array(gw * gh));
  const walk = Grid.u8(gw, gh, cell);
  const bridgeCells = Grid.u8(gw, gh, cell);
  const raster = () => {
    heights.data.fill(0);
    for (const bd of buildings)
      P.rasterize(
        heights,
        bd.poly,
        (i) => {
          if (heights.data[i] < bd.height) heights.data[i] = bd.height;
        },
        p.wallGrow,
      );
    for (let i = 0; i < walk.data.length; i++) walk.data[i] = bridgeCells.data[i] || (!water.data[i] && !heights.data[i]) ? 1 : 0;
  };
  raster();
  /** Remove a strip from every building it touches. */
  const carve = (strip: P.Polygon) => {
    const sb = P.bounds(strip);
    buildings = buildings.flatMap((bd) => {
      const bb = P.bounds(bd.poly);
      if (bb.x0 > sb.x1 || bb.x1 < sb.x0 || bb.z0 > sb.z1 || bb.z1 < sb.z0) return [bd];
      return P.difference(bd.poly, strip)
        .filter((poly) => Math.abs(P.ringArea(poly[0])) >= 2)
        .map((poly) => ({ poly, height: bd.height }));
    });
  };
  const cellAt = (x: number, z: number) => (x >= 0 && z >= 0 && x < W && z < D ? walk.idx(walk.cx(x), walk.cz(z)) : -1);

  /**
   * March a strip of width w from `from` along unit `dir` until it meets walkable cells (which
   * `accept` must take); returns the distance, or -1 on water, the map edge, a refused cell or nothing.
   */
  const march = (from: Vec2, dir: Vec2, w: number, max: number, accept: (i: number) => boolean, skip?: (i: number) => boolean, waterGrace = 0) => {
    const t = { x: -dir.z, z: dir.x };
    for (let d = 0; d <= max; d += cell / 2) {
      let hit = false;
      for (let o = -w / 2; o <= w / 2 + 1e-6; o += 0.4) {
        const i = cellAt(from.x + dir.x * d + t.x * o, from.z + dir.z * d + t.z * o);
        if (i < 0) return -1;
        if (water.data[i] && !bridgeCells.data[i]) {
          // Near a bridge footing on a curving bank, a corner of the strip may still be over water.
          if (d < waterGrace) continue;
          return -1;
        }
        if (skip?.(i)) continue;
        if (walk.data[i]) {
          if (!accept(i)) return -1;
          hit = true;
        }
      }
      if (hit) return d;
    }
    return -1;
  };

  // ---------- plaza openings: only 2–3 streets reach a plaza; buildings close the rest
  const alleyRng = rng.fork('alleys');
  const openings: { plaza: number; pos: Vec2; dir: Vec2; width: number }[] = [];
  plazas.forEach((pl, k) => {
    const want = alleyRng.int(p.plazaOpenings[0], p.plazaOpenings[1]);
    const aw = alleyRng.range(p.alleyWidth[0], p.alleyWidth[1]);
    const u = { x: Math.cos(pl.angle), z: Math.sin(pl.angle) };
    const sides = [u, { x: -u.x, z: -u.z }, { x: -u.z, z: u.x }, { x: u.z, z: -u.x }];
    const mask = new Set<number>();
    P.rasterize(walk, pl.poly, (i) => mask.add(i));
    const inPlaza = (i: number) => mask.has(i);
    let made = 0;
    for (const n of alleyRng.shuffle(sides)) {
      if (made >= want) break;
      const t = { x: -n.z, z: n.x };
      let best: { d: number; o: number } | null = null;
      for (let o = -pl.half + 1 + aw / 2; o <= pl.half - 1 - aw / 2; o += cell) {
        const from = { x: pl.centre.x + n.x * pl.half + t.x * o, z: pl.centre.z + n.z * pl.half + t.z * o };
        const d = march(from, n, aw, p.alleyMax, () => true, inPlaza);
        if (d > 0.4 && (!best || d < best.d)) best = { d, o };
      }
      if (!best) continue;
      const len = best.d + 0.6;
      const edge = { x: pl.centre.x + n.x * pl.half + t.x * best.o, z: pl.centre.z + n.z * pl.half + t.z * best.o };
      carve(P.orientedRect(edge.x + n.x * (len / 2 - 0.3), edge.z + n.z * (len / 2 - 0.3), n.x, n.z, len / 2, aw / 2));
      openings.push({ plaza: k, pos: edge, dir: n, width: aw });
      made++;
    }
    if (made === 0) throw new GenerationError('closed plaza');
  });
  raster();

  // Join street pieces a block's cuts left apart (e.g. a quay no street reaches).
  const blockMap = Grid.i16(gw, gh, cell);
  blockMap.data.fill(-1);
  blocks.forEach((b, bi) => P.rasterize(blockMap, b.poly, (i) => (blockMap.data[i] = bi)));
  for (let guard = 0; guard < 16; guard++) {
    const { labels, sizes } = labelComponents(walk);
    const largest = new Map<number, number>();
    for (let i = 0; i < labels.length; i++) {
      if (labels[i] < 0 || blockMap.data[i] < 0) continue;
      const cur = largest.get(blockMap.data[i]);
      if (cur === undefined || sizes[labels[i]] > sizes[cur]) largest.set(blockMap.data[i], labels[i]);
    }
    const tried = new Set<number>();
    let best: { from: Vec2; dir: Vec2; d: number } | null = null;
    for (let i = 0; i < labels.length && !best; i++) {
      const l = labels[i];
      const b = blockMap.data[i];
      if (l < 0 || b < 0 || tried.has(l) || sizes[l] < MIN_PIECE || largest.get(b) === l) continue;
      tried.add(l);
      // Straight alleys from this piece's cells along the block's grid.
      const ang = blocks[b].angle;
      const u = { x: Math.cos(ang), z: Math.sin(ang) };
      const dirs = [u, { x: -u.x, z: -u.z }, { x: -u.z, z: u.x }, { x: u.z, z: -u.x }];
      for (let j = i; j < labels.length; j += 3) {
        if (labels[j] !== l) continue;
        const from = { x: walk.wx(j % gw), z: walk.wz(Math.floor(j / gw)) };
        for (const dir of dirs) {
          const d = march(from, dir, p.alleyWidth[0], p.alleyMax, (k) => labels[k] !== l && blockMap.data[k] === b, (k) => labels[k] === l);
          if (d > 0 && (!best || d < best.d)) best = { from, dir, d };
        }
      }
    }
    if (!best) break;
    const len = best.d + 0.6;
    carve(P.orientedRect(best.from.x + (best.dir.x * len) / 2, best.from.z + (best.dir.z * len) / 2, best.dir.x, best.dir.z, len / 2 + 0.3, p.alleyWidth[0] / 2));
    raster();
  }

  // ---------- bridges: spanning tree over the street networks, plus a few for detours
  const bridgeRng = rng.fork('bridges');
  const { labels: comp, sizes: compSizes } = labelComponents(walk);
  interface Cand {
    a: number;
    b: number;
    bridge: CanalBridge;
    cuts: P.Polygon[];
    canal: number;
    at: number;
    /** How open the worse landing is (share of the bridge width that meets street). */
    quality: number;
    weight: number;
  }
  const cands: Cand[] = [];
  /** Share of a row across the bridge (width w, centred on p, at right angles to dir) that is street. */
  const openRow = (p: Vec2, dir: Vec2, w: number) => {
    const t = { x: -dir.z, z: dir.x };
    let open = 0;
    let all = 0;
    for (let o = -w / 2; o <= w / 2 + 1e-6; o += 0.25) {
      const k = cellAt(p.x + t.x * o, p.z + t.z * o);
      all++;
      if (k >= 0 && walk.data[k] && !water.data[k]) open++;
    }
    return open / all;
  };
  canals.forEach((c, ci) => {
    const bw = bridgeRng.range(p.bridgeWidth[0], p.bridgeWidth[1]);
    // Room for the parapets as well as the deck.
    const clear = bw + 0.8;
    // Slide along the canal in half-metre steps, so a bridge can sit exactly where both banks open.
    let arc = 0;
    for (let i = 0; i + 1 < c.pts.length; i++) {
      const a = c.pts[i];
      const b = c.pts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const T = { x: (b.x - a.x) / segLen, z: (b.z - a.z) / segLen };
      const N = { x: -T.z, z: T.x };
      for (let u = 0; u < segLen; u += 0.5) {
        const m = { x: a.x + T.x * u, z: a.z + T.z * u };
        const at = arc + u;
        if (m.x < 4 || m.z < 4 || m.x > W - 4 || m.z > D - 4) continue;
        // Keep clear of crossings and T junctions.
        if (canals.some((o, oi) => oi !== ci && distToLine(o.pts, m.x, m.z) < (o.width + c.width) / 2 + bw + 2)) continue;
        const bank = (sgn: number) => {
          for (let d = 0; d < c.width; d += 0.25) {
            const k = cellAt(m.x + N.x * d * sgn, m.z + N.z * d * sgn);
            if (k < 0) return -1;
            if (!water.data[k]) return d;
          }
          return -1;
        };
        const dA = bank(-1);
        const dB = bank(1);
        if (dA < 0 || dB < 0) continue;
        /**
         * Where the bridge meets the streets on one bank: march out to the first street, then on
         * until the whole width is open (so the landing isn't half blocked by a corner of a building).
         */
        const reach = (sgn: number, d0: number) => {
          const from = { x: m.x + N.x * d0 * sgn, z: m.z + N.z * d0 * sgn };
          const dir = { x: N.x * sgn, z: N.z * sgn };
          const d = march(from, dir, clear, p.bridgeCut, () => true, undefined, clear / 2 + 0.5);
          if (d < 0) return null;
          let end = d;
          let q = 0;
          for (let dd = d; dd <= d + 2.5; dd += 0.25) {
            const row = { x: from.x + dir.x * dd, z: from.z + dir.z * dd };
            const ahead = { x: row.x + dir.x * 0.75, z: row.z + dir.z * 0.75 };
            q = Math.min(openRow(row, dir, bw), openRow(ahead, dir, bw));
            end = dd;
            if (q >= 0.95) break;
          }
          if (q < 0.6) return null;
          const t = { x: -dir.z, z: dir.x };
          let k = -1;
          for (let o = -bw / 2; o <= bw / 2 + 1e-6 && k < 0; o += 0.4) {
            const kk = cellAt(from.x + dir.x * (end + 0.5) + t.x * o, from.z + dir.z * (end + 0.5) + t.z * o);
            if (kk >= 0 && walk.data[kk] && comp[kk] >= 0) k = kk;
          }
          if (k < 0) return null;
          const len = end + 0.5;
          const cut = len > 0.6 ? P.orientedRect(from.x + dir.x * (len / 2 - 0.3), from.z + dir.z * (len / 2 - 0.3), dir.x, dir.z, len / 2 + 0.3, clear / 2) : null;
          return { d: end, q, comp: comp[k], cut };
        };
        const ra = reach(-1, dA);
        const rb = reach(1, dB);
        if (!ra || !rb || ra.comp === rb.comp) continue;
        const straight = ra.d < 0.3 && rb.d < 0.3;
        cands.push({
          a: ra.comp,
          b: rb.comp,
          bridge: {
            centre: { x: m.x + (N.x * (dB - dA)) / 2, z: m.z + (N.z * (dB - dA)) / 2 },
            dir: N,
            halfLength: (dA + dB) / 2 + 0.4,
            halfWidth: bw / 2,
          },
          cuts: [ra.cut, rb.cut].filter((x): x is P.Polygon => !!x),
          canal: ci,
          at,
          quality: Math.min(ra.q, rb.q),
          // Open landings first, then short cuts, with a little randomness among equals.
          weight: bridgeRng.next() * 0.4 + (1 - Math.min(ra.q, rb.q)) * 3 + (straight ? 0 : 0.3) + (ra.d + rb.d) * 0.12,
        });
      }
      arc += segLen;
    }
  });
  cands.sort((x, y) => x.weight - y.weight);
  const parent = compSizes.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const chosen: Cand[] = [];
  const farFrom = (c: Cand, min: number) => chosen.every((o) => o.canal !== c.canal || Math.abs(o.at - c.at) >= min);
  for (const c of cands) {
    const fa = find(c.a);
    const fb = find(c.b);
    if (fa === fb || !farFrom(c, 8)) continue;
    parent[fa] = fb;
    chosen.push(c);
  }
  const big = compSizes.map((s, i) => (s >= MIN_PIECE ? i : -1)).filter((i) => i >= 0);
  if (new Set(big.map(find)).size > 1) throw new GenerationError('unbridged streets');
  const wantExtra = bridgeRng.int(p.extraBridges[0], p.extraBridges[1]);
  let added = 0;
  for (const c of bridgeRng.shuffle(cands.filter((x) => !chosen.includes(x) && x.quality >= 0.95))) {
    if (added >= wantExtra) break;
    if (farFrom(c, 16)) chosen.push(c), added++;
  }
  const bridges = chosen.map((c) => c.bridge);
  for (const c of chosen) c.cuts.forEach(carve);
  for (const br of bridges)
    P.rasterize(bridgeCells, P.orientedRect(br.centre.x, br.centre.z, br.dir.x, br.dir.z, br.halfLength, br.halfWidth - 0.05), (i) => (bridgeCells.data[i] = 1));
  raster();
  // Every landing must be open across the deck, or the stage is regenerated.
  for (const br of bridges)
    for (const sgn of [-1, 1]) {
      const dir = { x: br.dir.x * sgn, z: br.dir.z * sgn };
      const p0 = { x: br.centre.x + dir.x * (br.halfLength + 0.4), z: br.centre.z + dir.z * (br.halfLength + 0.4) };
      if (openRow(p0, dir, br.halfWidth * 2 - 0.4) < 0.8) throw new GenerationError('blocked bridge landing');
    }

  // ---------- thin lots: a lot narrower than minLotWidth is joined to the house across the street
  // that cuts it (the street between them built over) or to a house it touches; failing that, or
  // if that would cut the streets apart, it is given to the street. Then the houses are final.
  {
    const decks = bridges.map((br) => P.orientedRect(br.centre.x, br.centre.z, br.dir.x, br.dir.z, br.halfLength + 0.5, br.halfWidth + 0.5));
    const keep = [...canalUnion, ...plazas.map((pl) => pl.poly), ...decks];
    /** Street the player can't get to (closed off, or only through a gap too narrow to pass). */
    let shut = Infinity;
    /**
     * The streets still join up: one street network, every plaza on it, every landing open, and no
     * more street shut off from the player than before (a street narrowed to a slit counts).
     */
    const sound = (opened?: P.Polygon) => {
      raster();
      const { labels, sizes } = labelComponents(walk);
      const main = sizes.indexOf(Math.max(...sizes));
      if (sizes.some((sz, l) => l !== main && sz >= MIN_PIECE)) return false;
      const reach = reachableFor(walk, PASS_RADIUS, plazas[0].centre, 5);
      // An opened lot must become street people reach, not a closed-off gap between walls (its
      // own narrow corners aside: they don't count as street shut off).
      const own = new Set<number>();
      if (opened) {
        let reached = 0;
        P.rasterize(walk, opened, (i) => {
          if (water.data[i] || !walk.data[i]) return;
          own.add(i);
          if (labels[i] === main && reach[i]) reached++;
        });
        if (reached * 2 < own.size) return false;
      }
      let now = 0;
      let corners = 0;
      for (let i = 0; i < walk.data.length; i++) {
        if (!walk.data[i] || reach[i]) continue;
        if (own.has(i)) corners++;
        else now++;
      }
      if (now > shut) return false;
      for (const pl of plazas) {
        let all = 0;
        let reached = 0;
        P.rasterize(walk, pl.poly, (i) => {
          if (!walk.data[i]) return;
          all++;
          if (labels[i] === main && reach[i]) reached++;
        });
        if (reached * 2 < all) return false;
      }
      const ok = bridges.every((br) =>
        [-1, 1].every((sgn) => {
          const dir = { x: br.dir.x * sgn, z: br.dir.z * sgn };
          const p0 = { x: br.centre.x + dir.x * (br.halfLength + 0.4), z: br.centre.z + dir.z * (br.halfLength + 0.4) };
          return openRow(p0, dir, br.halfWidth * 2 - 0.4) >= 0.8 && reach[cellAt(p0.x, p0.z)] === 1;
        }),
      );
      if (ok) shut = now + corners;
      return ok;
    };
    // A plan already unsound here (it is thrown away below) is left as it is.
    const before = sound();
    const widths = new WeakMap<P.Polygon, number>();
    const widthOf = (poly: P.Polygon) => widths.get(poly) ?? widths.set(poly, lotWidth(poly)).get(poly)!;
    /** Thin lots that can be neither joined nor opened (they would leave a pocket of street). */
    const stuck = new Set<P.Polygon>();
    for (let guard = 0; guard < 200; guard++) {
      const k = before ? buildings.findIndex((bd) => !bd.base && !stuck.has(bd.poly) && widthOf(bd.poly) < p.minLotWidth) : -1;
      if (k < 0) break;
      const thin = buildings[k];
      const saved = buildings;
      let joined = false;
      for (const join of mergeLot(thin, saved, p.mergeGap, keep)) {
        buildings = saved.filter((_, i) => i !== k && i !== join.with);
        buildings.push({ poly: join.poly, height: Math.max(thin.height, saved[join.with].height) });
        if ((joined = sound())) break;
      }
      if (joined) continue;
      // No neighbour to join, or closing the street would cut the streets apart: the lot opens up,
      // if that leaves no pocket of street nobody can reach.
      buildings = saved.filter((_, i) => i !== k);
      if (!sound(thin.poly)) {
        buildings = saved;
        stuck.add(thin.poly);
      }
    }
    raster();
  }

  // Small pockets nobody can reach (slivers between walls and water) are closed off.
  {
    const { labels, sizes } = labelComponents(walk);
    const main = sizes.indexOf(Math.max(...sizes));
    for (let i = 0; i < labels.length; i++) {
      if (labels[i] < 0 || labels[i] === main) continue;
      if (sizes[labels[i]] >= MIN_PIECE) throw new GenerationError('unreachable streets');
      walk.data[i] = 0;
    }
  }

  // ---------- regions, ground, occluder
  const regions: Region[] = [];
  const portals: Portal[] = [];
  const addRegion = (kind: RegionKind, poly: Vec2[]) => {
    const id = regions.length;
    regions.push({ id, kind, poly });
    return id;
  };
  const addPortal = (kind: PortalKind, a: number, b: number, pos: Vec2, normal: Vec2, width: number) => {
    portals.push({ id: portals.length, kind, a, b, pos, normal, width, height: 3 });
  };
  const ringOf = (poly: P.Polygon) => poly[0].slice(0, -1).map(([x, z]) => ({ x, z }));
  const deckOf = (br: CanalBridge) => P.orientedRect(br.centre.x, br.centre.z, br.dir.x, br.dir.z, br.halfLength, br.halfWidth);
  const canalIds = canalPolys.map((cp) => addRegion('canal', ringOf(cp[0])));
  const streetIds = blocks.map((b) => addRegion('street', ringOf(b.poly)));
  const plazaIds = plazas.map((pl) => addRegion('plaza', ringOf(pl.poly)));
  const bridgeIds = bridges.map((br) => addRegion('street', ringOf(deckOf(br))));
  const regionMap = Grid.i16(gw, gh, cell);
  const ground = Grid.u8(gw, gh, cell);
  const occluder = Grid.u8(gw, gh, cell);
  for (let i = 0; i < regionMap.data.length; i++) {
    occluder.data[i] = heights.data[i] > 0 ? 1 : 0;
    if (bridgeCells.data[i]) ground.data[i] = Ground.Bridge;
    else if (water.data[i]) ground.data[i] = Ground.Water;
    else ground.data[i] = walk.data[i] ? Ground.Cobble : Ground.None;
    regionMap.data[i] = water.data[i] ? canalIds[waterOf[i]] : blockMap.data[i] >= 0 ? streetIds[blockMap.data[i]] : -1;
  }
  plazas.forEach((pl, k) => P.rasterize(regionMap, pl.poly, (i) => (regionMap.data[i] = plazaIds[k])));
  bridges.forEach((br, k) => P.rasterize(regionMap, deckOf(br), (i) => (regionMap.data[i] = bridgeIds[k])));
  const regionAt = (v: Vec2) => regionMap.get(regionMap.cx(v.x), regionMap.cz(v.z), -1);
  for (const o of openings) addPortal('opening', plazaIds[o.plaza], regionAt({ x: o.pos.x + o.dir.x, z: o.pos.z + o.dir.z }), o.pos, o.dir, o.width);
  bridges.forEach((br, k) => {
    const a = { x: br.centre.x - br.dir.x * br.halfLength, z: br.centre.z - br.dir.z * br.halfLength };
    const b = { x: br.centre.x + br.dir.x * br.halfLength, z: br.centre.z + br.dir.z * br.halfLength };
    addPortal('bridge', regionAt(a), bridgeIds[k], a, br.dir, br.halfWidth * 2);
    addPortal('bridge', bridgeIds[k], regionAt(b), b, br.dir, br.halfWidth * 2);
  });

  // ---------- entrance and exit: the pair of dead ends against the perimeter row farthest apart
  interface DeadEnd {
    face: Vec2;
    /** From the street into the wall. */
    dir: Vec2;
    width: number;
  }
  const ends: DeadEnd[] = [];
  /** Runs of street cells along a wall line: `fixed` is the row/column just inside it. */
  const scan = (fixed: number, horizontalWall: boolean, outward: number) => {
    const n = horizontalWall ? gw : gh;
    const inCell = (k: number) => (horizontalWall ? walk.idx(k, fixed) : walk.idx(fixed, k));
    const outCell = (k: number) => (horizontalWall ? walk.idx(k, fixed + outward) : walk.idx(fixed + outward, k));
    const line = (outward < 0 ? fixed : fixed + 1) * cell;
    let start = -1;
    for (let k = 0; k <= n; k++) {
      const on = k < n && walk.data[inCell(k)] && heights.data[outCell(k)] > 0;
      if (on && start < 0) start = k;
      if (!on && start >= 0) {
        const len = (k - start) * cell;
        if (len >= 1.4 && len <= 4.5) {
          const mid = ((start + k) / 2) * cell;
          ends.push({
            face: horizontalWall ? { x: mid, z: line } : { x: line, z: mid },
            dir: horizontalWall ? { x: 0, z: outward } : { x: outward, z: 0 },
            width: len,
          });
        }
        start = -1;
      }
    }
  };
  scan(Math.round(inner.z0 / cell), true, -1);
  scan(Math.round(inner.z1 / cell) - 1, true, 1);
  scan(Math.round(inner.x0 / cell), false, -1);
  scan(Math.round(inner.x1 / cell) - 1, false, 1);
  const at = (v: Vec2) => walk.get(walk.cx(v.x), walk.cz(v.z));
  const approachOf = (e: DeadEnd) => ({ x: e.face.x - e.dir.x * 0.75, z: e.face.z - e.dir.z * 0.75 });
  const spawnOf = (e: DeadEnd) => ({ x: e.face.x - e.dir.x * 1.5, z: e.face.z - e.dir.z * 1.5 });
  const usable = ends.filter((e) => at(approachOf(e)) && at(spawnOf(e)));
  if (usable.length < 2) throw new GenerationError('too few dead ends');
  const dists = usable.map((e) => {
    const a = approachOf(e);
    return bfsDistance(walk, walk.cx(a.x), walk.cz(a.z));
  });
  let pair: [number, number] = [0, 1];
  let pairD = -1;
  for (let i = 0; i < usable.length; i++)
    for (let j = i + 1; j < usable.length; j++) {
      const a = approachOf(usable[j]);
      const d = dists[i][walk.idx(walk.cx(a.x), walk.cz(a.z))];
      if (d > pairD) (pairD = d), (pair = [i, j]);
    }
  const placeRng = rng.fork('place');
  if (placeRng.chance(0.5)) pair = [pair[1], pair[0]];
  const ent = usable[pair[0]];
  const exit = usable[pair[1]];
  const inward = { x: -ent.dir.x, z: -ent.dir.z };
  addPortal('entrance', -1, regionAt(approachOf(ent)), ent.face, inward, ent.width);
  addPortal('exit', regionAt(approachOf(exit)), -1, exit.face, exit.dir, exit.width);

  // ---------- key parts: the middle of three different plazas
  const pickedPlazas = placeRng.shuffle(plazas.map((_, i) => i)).slice(0, 3);
  const parts = placeRng.shuffle([...KEY_PARTS]);
  const keys: KeyMarker[] = pickedPlazas.map((i, n) => ({ pos: { ...plazas[i].centre }, angle: 0, part: parts[n], regionId: plazaIds[i] }));

  // ---------- passages: join some houses facing each other across a street (Venice, Levant)
  if (style !== 'chinese') {
    const avoid = [ent.face, exit.face, spawnOf(ent), approachOf(exit), ...keys.map((k) => k.pos)];
    addPassages(buildings, heights, { walk, water, bridgeCells }, plazas, avoid, p, rng.fork('passages'));
  }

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
      spawn: { pos: spawnOf(ent), angle: dirToAngle(inward) },
      entrance: { pos: ent.face, angle: dirToAngle(inward) },
      exit: { pos: exit.face, angle: dirToAngle({ x: -exit.dir.x, z: -exit.dir.z }) },
      exitApproach: approachOf(exit),
      keys,
    },
    extra: {
      style,
      canals: canals.map((c) => ({ pts: c.pts, width: c.width })),
      buildings,
      bridges,
      plazas: plazas.map(({ centre, half, angle }) => ({ centre, half, angle })),
      buildingHeight: heights,
      waterDepth: p.waterDepth,
    } satisfies CanalExtra,
  };
}

/** How wide a lot is: twice the radius of the largest circle inside it (20 cm steps). */
export function lotWidth(poly: P.Polygon): number {
  const b = P.bounds(poly);
  let best = 0;
  for (let x = b.x0 + 0.1; x < b.x1; x += 0.2)
    for (let z = b.z0 + 0.1; z < b.z1; z += 0.2) if (P.pointInPolygon(poly, x, z)) best = Math.max(best, P.edgeDist2(poly, x, z));
  return 2 * Math.sqrt(best);
}

/**
 * The ways to join the lot `thin` to a neighbour, best first: the houses it touches (longest
 * shared side first, the seam between them filled), then those facing it across its narrow way
 * (the normal of its own edges it is shortest along) over a street at most `gap` wide, nearest
 * first, the street between them built over as far as they face each other. Never over `keep`
 * (water, plazas, bridge landings) or a third house.
 */
function mergeLot(thin: Building, buildings: Building[], gap: number, keep: P.Polygon[]): { poly: P.Polygon; with: number }[] {
  const ring = thin.poly[0];
  let n = { x: 1, z: 0 };
  let narrow = Infinity;
  for (let i = 0; i + 1 < ring.length; i++) {
    const dx = ring[i + 1][0] - ring[i][0];
    const dz = ring[i + 1][1] - ring[i][1];
    const l = Math.hypot(dx, dz);
    if (l < 0.3) continue;
    const m = { x: -dz / l, z: dx / l };
    const [lo, hi] = P.project([thin.poly], m.x, m.z);
    if (hi - lo < narrow) (narrow = hi - lo), (n = m);
  }
  const t = { x: -n.z, z: n.x };
  const [tlo, thi] = P.project([thin.poly], t.x, t.z);
  const [nlo, nhi] = P.project([thin.poly], n.x, n.z);
  const cands: { with: number; fill: P.Polygon | null; d: number }[] = [];
  buildings.forEach((bd, i) => {
    if (bd === thin || bd.base) return;
    const d = polyDistance(thin.poly, bd.poly);
    if (d > gap) return;
    // A house it touches joins as it is, first the one along the longest shared side.
    if (d < 0.05) {
      const contact = contactLength(thin.poly, bd.poly);
      if (contact > 0.5) cands.push({ with: i, fill: null, d: -contact });
      return;
    }
    const [blo, bhi] = P.project([bd.poly], t.x, t.z);
    const a = Math.max(tlo, blo);
    const c = Math.min(thi, bhi);
    // Facing each other along most of the thin lot.
    if (c - a < Math.min(thi - tlo, 2) * 0.6) return;
    // Which way it lies, and a fill from the thin lot's middle across the street into it.
    const [mlo, mhi] = P.project([bd.poly], n.x, n.z);
    const side = mlo + mhi > nlo + nhi ? 1 : -1;
    const n0 = side > 0 ? (nlo + nhi) / 2 : Math.min(mhi, nlo) - 1.2;
    const n1 = side > 0 ? Math.max(mlo, nhi) + 1.2 : (nlo + nhi) / 2;
    const tm = (a + c) / 2;
    const nm = (n0 + n1) / 2;
    const fill = P.orientedRect(t.x * tm + n.x * nm, t.z * tm + n.z * nm, t.x, t.z, (c - a) / 2, (n1 - n0) / 2);
    // Nor over a third house.
    if (buildings.some((o, k) => k !== i && o !== thin && P.area(P.intersection(fill, o.poly)) > 0.05)) return;
    cands.push({ with: i, fill, d });
  });
  const out: { poly: P.Polygon; with: number }[] = [];
  for (const { with: j, fill } of cands.sort((x, y) => x.d - y.d)) {
    // Touching, the outlines may still be a hair apart: then the seam between them is filled in
    // (only then: it pokes a little past their ends, into the street).
    let joined = fill ? P.difference(P.union(thin.poly, buildings[j].poly, fill), ...keep) : P.union(thin.poly, buildings[j].poly);
    if (!fill && joined.length !== 1) {
      const seam = P.intersection(P.bufferPolyline(ring.map(([x, z]) => ({ x, z })), 0.2), P.bufferPolyline(buildings[j].poly[0].map(([x, z]) => ({ x, z })), 0.2));
      joined = P.difference(P.union(thin.poly, buildings[j].poly, seam), ...keep);
    }
    if (joined.length === 1) out.push({ poly: joined[0], with: j });
  }
  return out;
}

/** How much of a's outline runs along b's (20 cm samples within 5 cm). */
function contactLength(a: P.Polygon, b: P.Polygon): number {
  const r = a[0];
  let len = 0;
  for (let i = 0; i + 1 < r.length; i++) {
    const l = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]);
    const steps = Math.max(1, Math.round(l / 0.2));
    for (let k = 0; k < steps; k++) {
      const f = (k + 0.5) / steps;
      if (P.edgeDist2(b, r[i][0] + (r[i + 1][0] - r[i][0]) * f, r[i][1] + (r[i + 1][1] - r[i][1]) * f) < 0.0025) len += l / steps;
    }
  }
  return len;
}

/** Distance between two outlines (0 where they touch or overlap). */
function polyDistance(a: P.Polygon, b: P.Polygon): number {
  let d2 = Infinity;
  for (const [x, z] of a[0]) {
    if (P.pointInPolygon(b, x, z)) return 0;
    d2 = Math.min(d2, P.edgeDist2(b, x, z));
  }
  for (const [x, z] of b[0]) {
    if (P.pointInPolygon(a, x, z)) return 0;
    d2 = Math.min(d2, P.edgeDist2(a, x, z));
  }
  return Math.sqrt(d2);
}

/**
 * Sottoporteghi: for building pairs that face each other across a street (one wall's whole middle
 * looks straight across at the same house, at most a street's width away), join about
 * `passageShare` of them with a block over the street from `passageHeight` up. The pair takes one
 * height and one colour; the street stays open beneath, so the masks don't change.
 */
function addPassages(
  buildings: Building[],
  heights: Grid<Float32Array>,
  masks: { walk: Grid<Uint8Array>; water: Grid<Uint8Array>; bridgeCells: Grid<Uint8Array> },
  plazas: { poly: P.Polygon }[],
  avoid: Vec2[],
  p: CanalParams,
  rng: Rng,
): void {
  const { walk, water, bridgeCells } = masks;
  const boxes = buildings.map((b) => P.bounds(b.poly));
  const buildingAt = (x: number, z: number) => {
    for (let i = 0; i < buildings.length; i++) {
      const b = boxes[i];
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      if (P.pointInPolygon(buildings[i].poly, x, z)) return i;
    }
    return -1;
  };
  const street = (x: number, z: number) => {
    const cx = walk.cx(x);
    const cz = walk.cz(z);
    if (!walk.inside(cx, cz)) return false;
    const i = walk.idx(cx, cz);
    return walk.data[i] === 1 && !water.data[i] && !bridgeCells.data[i] && !plazas.some((pl) => P.pointInPolygon(pl.poly, x, z));
  };
  interface Cand {
    a: number;
    b: number;
    poly: P.Polygon;
  }
  const cands: Cand[] = [];
  const seen = new Set<string>();
  buildings.forEach((bd, a) => {
    if (bd.base) return;
    const ring = bd.poly[0];
    for (let e = 0; e + 1 < ring.length; e++) {
      const P0 = { x: ring[e][0], z: ring[e][1] };
      const P1 = { x: ring[e + 1][0], z: ring[e + 1][1] };
      const len = Math.hypot(P1.x - P0.x, P1.z - P0.z);
      if (len < 3) continue;
      const t = { x: (P1.x - P0.x) / len, z: (P1.z - P0.z) / len };
      let n = { x: -t.z, z: t.x };
      const mid = { x: (P0.x + P1.x) / 2, z: (P0.z + P1.z) / 2 };
      if (P.pointInPolygon(bd.poly, mid.x + n.x * 0.05, mid.z + n.z * 0.05)) n = { x: -n.x, z: -n.z };
      // Across the street from points along the wall, keeping off its corners: the longest run of
      // points that see open street and then the same house.
      let other = -1;
      let hits: { s: number; gap: number }[] = [];
      let run: { s: number; gap: number }[] = [];
      let runOther = -1;
      for (let s = 0.6; s <= len - 0.6 + 1e-6; s += 0.5) {
        const o = { x: P0.x + t.x * s, z: P0.z + t.z * s };
        let gap = -1;
        let bi = -1;
        for (let d = 0.3; d <= 3.4; d += 0.1) {
          const x = o.x + n.x * d;
          const z = o.z + n.z * d;
          if (street(x, z)) continue;
          if (d > 0.35) {
            bi = buildingAt(x + n.x * 0.2, z + n.z * 0.2);
            if (bi >= 0 && bi !== a && !buildings[bi].base) gap = d;
          }
          break;
        }
        if (gap >= 0 && (run.length === 0 || bi === runOther)) {
          run.push({ s, gap });
          runOther = bi;
          continue;
        }
        if (run.length > hits.length) (hits = run), (other = runOther);
        run = gap >= 0 ? [{ s, gap }] : [];
        runOther = gap >= 0 ? bi : -1;
      }
      if (run.length > hits.length) (hits = run), (other = runOther);
      if (hits.length < 6 || other < 0) continue;
      const gaps = hits.map((h) => h.gap);
      if (Math.max(...gaps) - Math.min(...gaps) > 0.6 || Math.min(...gaps) < 1.2) continue;
      const key = a < other ? `${a}-${other}` : `${other}-${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // A stretch 2.5–6 m long out of the run, over to just inside the far house.
      const s0 = hits[0].s - 0.25;
      const s1 = hits[hits.length - 1].s + 0.25;
      const span = Math.min(s1 - s0, rng.range(2.5, 6));
      const c = rng.range(s0 + span / 2, s1 - span / 2);
      const g0 = gapAt(hits, c - span / 2) + 0.35;
      const g1 = gapAt(hits, c + span / 2) + 0.35;
      const q0 = { x: P0.x + t.x * (c - span / 2), z: P0.z + t.z * (c - span / 2) };
      const q1 = { x: P0.x + t.x * (c + span / 2), z: P0.z + t.z * (c + span / 2) };
      const quad: P.Ring = [
        [q0.x - n.x * 0.05, q0.z - n.z * 0.05],
        [q1.x - n.x * 0.05, q1.z - n.z * 0.05],
        [q1.x + n.x * g1, q1.z + n.z * g1],
        [q0.x + n.x * g0, q0.z + n.z * g0],
      ];
      quad.push(quad[0]);
      if (avoid.some((v) => P.segDist2(v.x, v.z, (q0.x + q1.x) / 2, (q0.z + q1.z) / 2, (q0.x + q1.x) / 2 + n.x * g0, (q0.z + q1.z) / 2 + n.z * g0) < 25)) continue;
      cands.push({ a, b: other, poly: [quad] });
    }
  });
  function gapAt(hits: { s: number; gap: number }[], s: number) {
    return hits.reduce((best, h) => (Math.abs(h.s - s) < Math.abs(best.s - s) ? h : best)).gap;
  }

  const used = new Set<number>();
  const want = Math.round(cands.length * p.passageShare);
  let made = 0;
  for (const c of rng.shuffle(cands)) {
    if (made >= Math.max(cands.length ? 1 : 0, want)) break;
    if (used.has(c.a) || used.has(c.b)) continue;
    used.add(c.a);
    used.add(c.b);
    const A = buildings[c.a];
    const B = buildings[c.b];
    const h = Math.max(A.height, B.height, p.passageHeight + 2 * p.floorHeight - 0.2);
    A.height = h;
    B.height = h;
    B.tint = c.a;
    for (const bd of [A, B]) P.rasterize(heights, bd.poly, (i) => (heights.data[i] = Math.max(heights.data[i], h)), p.wallGrow);
    buildings.push({ poly: c.poly, height: h, base: p.passageHeight, tint: c.a });
    made++;
  }
}
