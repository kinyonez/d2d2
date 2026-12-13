import { Grid, bfsDistance, clearance, countComponents, labelComponents } from '../core/grid';
import { fbm1, fbm2 } from '../core/noise';
import { Rng, hashString } from '../core/rng';
import { GenerationError } from './palace';
import {
  Ground,
  KEY_PARTS,
  buildGraph,
  dirToAngle,
  rectPoly,
  type KeyMarker,
  type Portal,
  type Region,
  type StageLayout,
  type Vec2,
} from './types';

/**
 * Desert generator (design memo: 砂漠の生成).
 * Unclimbable linear dunes roughly parallel to the prevailing wind cover the whole map and split
 * it into bands; gaps in them are the only way from band to band. Barchans are dunes that never
 * grew into full lines: short ridges in the same direction, bent into crescents. They block sight
 * and shelter the key parts. The stage edge is an invisible wall; the dunes carry on beyond it.
 */

export interface DesertParams {
  width: number;
  depth: number;
  cell: number;
  /** Centre-to-centre distance between neighbouring lines. */
  spacing: [number, number];
  /** Max angle of a single line away from the wind direction, radians. */
  lineSkew: number;
  /** Sideways meander of a dune line (m, before fbm scaling) and its wavelength (m). */
  meander: [number, number];
  meanderLength: [number, number];
  /** Lines must stay at least this far apart (centre to centre) inside the map. */
  minSeparation: number;
  /** Lines crossing less than this much of the map are dropped. */
  minLineSpan: number;
  ridge: [number, number];
  /** Half-width of the gentle (windward) and steep (leeward) flank of a dune. */
  gentleWidth: number;
  steepWidth: number;
  gapHalf: number;
  /** Distance over which a line falls from full height to nothing at a gap or its end. */
  gapRamp: number;
  /** Crest height rises and falls along a line by up to this share, over this wavelength (m). */
  crestRhythm: number;
  crestLength: [number, number];
  barchanCount: [number, number];
  barchanHeight: [number, number];
  barchanLength: [number, number];
  /** How far the middle of the crescent bows out from its chord. */
  barchanBow: [number, number];
  /** Barchans are smaller, so their flanks are narrower than a line's. */
  barchanGentle: number;
  barchanSteep: number;
  /** Dune height above which a cell is not walkable / blocks the view. */
  walkLimit: number;
  sightLimit: number;
  /** Clear radius (m) needed around a free-standing door. */
  doorClearance: number;
  /** How far beyond the stage edge the drawn terrain extends. */
  renderMargin: number;
  /** Which desert this is (theme), and what stands in its most open place. */
  variant: 'desert' | 'namib';
  feature: 'oasis' | 'deadvlei';
  /** Low hummocks over the open sand (m). */
  hummock: number;
  /** Share of the nearby dune height carried out onto the flat as a soft apron at each dune's foot. */
  apron: number;
}

export const DEFAULT_DESERT: DesertParams = {
  width: 110,
  depth: 90,
  cell: 0.5,
  spacing: [22, 38],
  lineSkew: (7 * Math.PI) / 180,
  meander: [5, 9],
  meanderLength: [18, 36],
  minSeparation: 17,
  minLineSpan: 24,
  ridge: [5, 7.5],
  gentleWidth: 8,
  steepWidth: 4.5,
  gapHalf: 2.2,
  gapRamp: 10,
  crestRhythm: 0.3,
  crestLength: [16, 30],
  barchanCount: [8, 14],
  barchanHeight: [3, 4.5],
  barchanLength: [10, 22],
  barchanBow: [1.5, 6],
  barchanGentle: 6,
  barchanSteep: 3.5,
  walkLimit: 1.0,
  sightLimit: 1.8,
  doorClearance: 3,
  renderMargin: 40,
  variant: 'desert',
  feature: 'oasis',
  hummock: 0.35,
  apron: 0.28,
};

/**
 * The Namib: red sand, taller dunes with broad aprons, so less of it can be walked; a Deadvlei —
 * a white clay pan with dead camel-thorn trees — in its most open place.
 */
export const NAMIB_DESERT: Partial<DesertParams> = {
  width: 124,
  depth: 100,
  spacing: [30, 46],
  minSeparation: 22,
  ridge: [8, 12],
  gentleWidth: 12,
  steepWidth: 6.5,
  gapHalf: 2.6,
  gapRamp: 13,
  barchanHeight: [4.5, 6.5],
  barchanLength: [12, 24],
  barchanBow: [2, 7],
  barchanGentle: 7.5,
  barchanSteep: 4.5,
  variant: 'namib',
  feature: 'deadvlei',
  apron: 0.3,
};

export interface DesertFeature {
  kind: 'oasis' | 'deadvlei';
  centre: Vec2;
  /** Outer radius of the feature. */
  radius: number;
  /** Pool radius (oasis) or clay pan radius (Deadvlei). */
  inner: number;
  /** Water surface (oasis) or pan floor (Deadvlei) height. */
  level: number;
  /** Palms (oasis) or dead trees (Deadvlei). */
  trees: Vec2[];
  /** Low bushes round the water (oasis). */
  bushes: Vec2[];
}

export interface DesertExtra {
  /** Unit vector the wind blows towards. */
  wind: Vec2;
  /** Seed for the low-resolution dunes beyond the drawn terrain. */
  farSeed: number;
  /** Height at 1 m resolution covering the stage plus renderMargin on every side (drawing only). */
  renderField: Grid<Float32Array>;
  variant: 'desert' | 'namib';
  feature: DesertFeature | null;
}

interface Line {
  base: number;
  slope: number;
  amp: number;
  /** fbm1 of the line's wobble, tabulated every TAB_STEP metres from tabStart. */
  wobble: Float32Array;
  /** fbm1 for the slow rise and fall of the crest along the line, tabulated the same way. */
  crest: Float32Array;
  gaps: number[];
  /** Max height of each stretch between gaps (gaps.length + 1 stretches). */
  heights: number[];
  /** u range of the line inside the map. */
  span: [number, number];
}

interface Barchan {
  /** Middle of the chord. */
  base: Vec2;
  /** Unit vector along the chord, and the unit vector it bows towards. */
  t: Vec2;
  n: Vec2;
  len: number;
  bow: number;
  h: number;
}

/**
 * Barchans and line dunes must not overlap: where one is solid (above walkLimit) the other must
 * still be below this height, which leaves a strip of walkable sand between them.
 */
const BODY_GAP = 0.3;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Rounded bump: 1 at d=0, 0 at |d|>=w. */
const bump = (d: number, w: number) => (Math.abs(d) >= w ? 0 : Math.cos((Math.PI / 2) * (Math.abs(d) / w)) ** 2);

export function generateDesert(seed: number, params: Partial<DesertParams> = {}): StageLayout {
  const p: DesertParams = { ...DEFAULT_DESERT, ...params };
  const rng = new Rng(seed);
  const W = p.width;
  const D = p.depth;
  const centre = { x: W / 2, z: D / 2 };

  // ---------- 1. wind: any direction
  const windRng = rng.fork('wind');
  const theta = windRng.range(0, Math.PI * 2);
  const wind = { x: Math.cos(theta), z: Math.sin(theta) };
  const normal = { x: -wind.z, z: wind.x };
  const toU = (x: number, z: number) => (x - centre.x) * wind.x + (z - centre.z) * wind.z;
  const toV = (x: number, z: number) => (x - centre.x) * normal.x + (z - centre.z) * normal.z;
  const fromUV = (u: number, v: number): Vec2 => ({
    x: centre.x + u * wind.x + v * normal.x,
    z: centre.z + u * wind.z + v * normal.z,
  });
  const inMap = (pt: Vec2) => pt.x >= 0 && pt.z >= 0 && pt.x <= W && pt.z <= D;
  const corners = [
    [0, 0],
    [W, 0],
    [0, D],
    [W, D],
  ];
  const uMin = Math.min(...corners.map(([x, z]) => toU(x, z)));
  const uMax = Math.max(...corners.map(([x, z]) => toU(x, z)));
  const vMin = Math.min(...corners.map(([x, z]) => toV(x, z)));
  const vMax = Math.max(...corners.map(([x, z]) => toV(x, z)));
  // Which side of a dune is the gentle one; barchans bow towards it too.
  const gentleSide = windRng.chance(0.5) ? 1 : -1;

  // ---------- 2–3. linear dunes across the whole map, and their gaps
  const lineRng = rng.fork('lines');
  // The wobble is smooth over tens of metres, so a table every half metre is plenty.
  const TAB_STEP = 0.5;
  const tabStart = uMin - p.renderMargin * 1.5 - 2;
  const tabLen = Math.ceil((uMax - uMin + p.renderMargin * 3 + 4) / TAB_STEP) + 2;
  const wobbleTable = (seed: number, wavelength: number) => {
    const t = new Float32Array(tabLen);
    for (let k = 0; k < tabLen; k++) t[k] = fbm1(seed, (tabStart + k * TAB_STEP) / wavelength, 3);
    return t;
  };
  const sampleTable = (t: Float32Array, u: number) => {
    const f = Math.max(0, Math.min(tabLen - 1.001, (u - tabStart) / TAB_STEP));
    const k = Math.floor(f);
    return t[k] + (t[k + 1] - t[k]) * (f - k);
  };
  const lineV = (l: Line, u: number) => l.base + l.slope * u + l.amp * sampleTable(l.wobble, u);
  // Its own stream, so the crest rhythm doesn't move the lines themselves.
  const crestRng = rng.fork('crest');
  const spanOf = (l: Line): [number, number] | null => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let u = uMin; u <= uMax; u += 1)
      if (inMap(fromUV(u, lineV(l, u)))) (lo = Math.min(lo, u)), (hi = Math.max(hi, u));
    return hi >= lo ? [lo, hi] : null;
  };
  // Lines are laid across the map and on past it into the drawn margin. Those that cross enough
  // of the map are real (they split it into bands); the rest are decoration beyond the edge.
  const lines: Line[] = [];
  const decor: Line[] = [];
  const M = p.renderMargin;
  let prev: Line | undefined;
  let v = vMin - M + lineRng.range(0, 1) * p.spacing[0];
  while (v < vMax + M) {
    const line: Line = {
      base: v,
      slope: Math.tan(lineRng.range(-p.lineSkew, p.lineSkew)),
      amp: lineRng.range(p.meander[0], p.meander[1]),
      wobble: wobbleTable(lineRng.int(0, 0x7fffffff), lineRng.range(p.meanderLength[0], p.meanderLength[1])),
      crest: wobbleTable(crestRng.int(0, 0x7fffffff), crestRng.range(p.crestLength[0], p.crestLength[1])),
      gaps: [],
      heights: [],
      span: [0, 0],
    };
    v += lineRng.range(p.spacing[0], p.spacing[1]);
    const tooClose = () => {
      if (!prev) return false;
      for (let u = uMin - M; u <= uMax + M; u += 1) if (lineV(line, u) - lineV(prev, u) < p.minSeparation) return true;
      return false;
    };
    // Keep clear of the previous line: match its angle, then calm the meander, then give up.
    if (tooClose()) line.slope = prev!.slope;
    for (let k = 0; k < 3 && tooClose(); k++) line.amp *= 0.6;
    if (tooClose()) continue;
    prev = line;
    const span = spanOf(line);
    if (span && span[1] - span[0] >= p.minLineSpan) {
      line.span = span;
      lines.push(line);
    } else {
      // Decoration: a few random gaps, plus one wherever it clips a corner of the map, so it never
      // walls a corner off.
      const gaps = [uMin - M, 0, 0].slice(0, lineRng.int(1, 3)).map(() => lineRng.range(uMin - M, uMax + M));
      if (span) gaps.push((span[0] + span[1]) / 2);
      line.gaps = gaps.sort((a2, b2) => a2 - b2);
      line.heights = [...line.gaps, 0].map(() => lineRng.range(p.ridge[0], p.ridge[1]));
      decor.push(line);
    }
  }
  if (lines.length < 2) throw new GenerationError('too few dune lines');

  const clearOfGap = p.gapHalf + p.gapRamp;
  lines.forEach((l, i) => {
    const [s0, s1] = l.span;
    const len = s1 - s0;
    // Alternate the first gap between the two ends so the route snakes.
    const atStart = i % 2 === 0;
    const first = atStart ? s0 + clearOfGap + lineRng.range(0, 0.3) * len : s1 - clearOfGap - lineRng.range(0, 0.3) * len;
    l.gaps = [first];
    const extra = lineRng.pick([0, 0, 1, 1, 2]);
    for (let k = 0; k < extra * 4 && l.gaps.length < 1 + extra; k++) {
      const g = lineRng.range(s0 + clearOfGap, s1 - clearOfGap);
      if (l.gaps.every((o) => Math.abs(o - g) > 2 * clearOfGap + 4)) l.gaps.push(g);
    }
    l.gaps.sort((a, b) => a - b);
    l.heights = [...l.gaps, 0].map(() => lineRng.range(p.ridge[0], p.ridge[1]));
  });

  const nLines = lines.length;
  const lineHeight = (l: Line, u: number, v: number) => {
    const d = v - lineV(l, u);
    const prof = bump(d, d * gentleSide >= 0 ? p.gentleWidth : p.steepWidth);
    if (prof === 0) return 0;
    let nearest = Infinity;
    let seg = 0;
    for (let k = 0; k < l.gaps.length; k++) {
      nearest = Math.min(nearest, Math.abs(u - l.gaps[k]));
      if (u > l.gaps[k]) seg = k + 1;
    }
    // Slow rise and fall of the crest; a long, soft fall towards gaps and line ends.
    const rhythm = 1 + p.crestRhythm * 1.6 * sampleTable(l.crest, u);
    const t = Math.min(1, Math.max(0, (nearest - p.gapHalf) / p.gapRamp));
    const taper = t * t * t * (t * (6 * t - 15) + 10);
    return l.heights[seg] * rhythm * taper * prof;
  };
  /** Band index: number of line centres below v. */
  const bandOf = (u: number, v: number) => {
    let b = 0;
    for (const l of lines) if (v > lineV(l, u)) b++;
    return b;
  };
  const allLines = [...lines, ...decor];
  const linesAt = (x: number, z: number) => {
    const u = toU(x, z);
    const v = toV(x, z);
    let h = 0;
    for (const l of allLines) h = Math.max(h, lineHeight(l, u, v));
    return h;
  };

  // ---------- 5. barchans: short line fragments bent into crescents
  const barchanHeight = (b: Barchan, x: number, z: number) => {
    const dx = x - b.base.x;
    const dz = z - b.base.z;
    const s = (dx * b.t.x + dz * b.t.z) / (b.len / 2);
    if (Math.abs(s) >= 1) return 0;
    const across = dx * b.n.x + dz * b.n.z;
    const crest = b.bow * (1 - s * s);
    const slope = (-4 * b.bow * s) / b.len; // d(crest)/d(along)
    const d = (across - crest) / Math.sqrt(1 + slope * slope);
    // The bowed-out side is the gentle one, as on the lines; the pocket side is steep.
    const prof = bump(d, d >= 0 ? p.barchanGentle : p.barchanSteep);
    return b.h * Math.sqrt(1 - s * s) * prof;
  };
  const barchanReach = (b: Barchan) => b.len / 2 + b.bow + p.barchanGentle;

  const cw = Math.round(W / p.cell);
  const ch = Math.round(D / p.cell);
  const dune = new Grid(cw, ch, p.cell, 0, 0, new Float32Array(cw * ch));
  for (let z = 0; z < ch; z++) for (let x = 0; x < cw; x++) dune.set(x, z, linesAt(dune.wx(x), dune.wz(z)));
  /** Line dunes only, before any barchan is added. */
  const lineField = dune.data.slice();
  const walkable = dune.like(Uint8Array);
  const isEdge = (x: number, z: number) => x === 0 || z === 0 || x === cw - 1 || z === ch - 1;
  const refreshWalk = (x0 = 0, z0 = 0, x1 = cw - 1, z1 = ch - 1) => {
    for (let z = Math.max(0, z0); z <= Math.min(ch - 1, z1); z++)
      for (let x = Math.max(0, x0); x <= Math.min(cw - 1, x1); x++)
        walkable.set(x, z, !isEdge(x, z) && dune.get(x, z) < p.walkLimit ? 1 : 0);
  };
  refreshWalk();
  const components = countComponents(walkable);

  const barRng = rng.fork('barchans');
  const barchans: Barchan[] = [];
  const nearGap = (u: number, band: number) =>
    [band - 1, band].some((li) => lines[li]?.gaps.some((g) => Math.abs(g - u) < clearOfGap + 8));
  const lineDir = (l: Line, u: number) => {
    const dv = (lineV(l, u + 1) - lineV(l, u - 1)) / 2;
    const k = Math.hypot(1, dv);
    return { x: (wind.x + normal.x * dv) / k, z: (wind.z + normal.z * dv) / k };
  };
  const want = barRng.int(p.barchanCount[0], p.barchanCount[1]);
  for (let tries = 0; tries < want * 60 && barchans.length < want; tries++) {
    const x = barRng.range(4, W - 4);
    const z = barRng.range(4, D - 4);
    if (!walkable.get(walkable.cx(x), walkable.cz(z))) continue;
    const u = toU(x, z);
    const vv = toV(x, z);
    const band = bandOf(u, vv);
    if (nearGap(u, band)) continue;
    // Lie along the nearer bounding line, bowing towards the same side as every other crescent.
    const below = lines[band - 1];
    const above = lines[band];
    const ref = !below ? above : !above ? below : Math.abs(lineV(above, u) - vv) < Math.abs(lineV(below, u) - vv) ? above : below;
    const t = lineDir(ref, u);
    const n = { x: -t.z * gentleSide, z: t.x * gentleSide };
    const b: Barchan = {
      base: { x, z },
      t,
      n,
      len: barRng.range(p.barchanLength[0], p.barchanLength[1]),
      bow: barRng.range(p.barchanBow[0], p.barchanBow[1]),
      h: barRng.range(p.barchanHeight[0], p.barchanHeight[1]),
    };
    if (barchans.some((o) => Math.hypot(o.base.x - x, o.base.z - z) < (o.len + b.len) / 2 + 6)) continue;
    // Rasterise, then keep it only if it stands clear of the line dunes (walkable sand between
    // their solid bodies) and the walkable sand stays in one piece.
    const r = barchanReach(b);
    const [x0, x1, z0, z1] = [dune.cx(x - r), dune.cx(x + r), dune.cz(z - r), dune.cz(z + r)];
    const heights: [number, number][] = [];
    let touches = false;
    for (let cz = Math.max(0, z0); cz <= Math.min(ch - 1, z1) && !touches; cz++)
      for (let cx = Math.max(0, x0); cx <= Math.min(cw - 1, x1); cx++) {
        const h = barchanHeight(b, dune.wx(cx), dune.wz(cz));
        if (h <= 0) continue;
        const i = dune.idx(cx, cz);
        const line = lineField[i];
        if ((h >= p.walkLimit && line >= BODY_GAP) || (line >= p.walkLimit && h >= BODY_GAP)) {
          touches = true;
          break;
        }
        heights.push([i, h]);
      }
    if (touches) continue;
    const saved: [number, number][] = [];
    for (const [i, h] of heights) if (h > dune.data[i]) saved.push([i, dune.data[i]]), (dune.data[i] = h);
    refreshWalk(x0, z0, x1, z1);
    if (countComponents(walkable) > components) {
      for (const [i, h] of saved) dune.data[i] = h;
      refreshWalk(x0, z0, x1, z1);
      continue;
    }
    barchans.push(b);
  }

  // ---------- 6–7. ground detail, masks
  const groundSeed = hashString('ground') ^ seed;
  // Open sand: broad swells, low hummocks and fine wind ripples.
  const baseAt = (x: number, z: number) =>
    0.35 * fbm2(groundSeed, x / 16, z / 16, 2) +
    p.hummock * fbm2(groundSeed + 13, x / 6, z / 6, 2) +
    0.03 * Math.sin(toU(x, z) * 4.5 + 2 * fbm2(groundSeed + 7, x / 5, z / 5, 1));
  const heightfield = dune.like(Float32Array);
  const occluder = dune.like(Uint8Array);
  const ground = dune.like(Uint8Array);
  const regionMap = dune.like(Int16Array);
  regionMap.data.fill(-1);
  for (let z = 0; z < ch; z++)
    for (let x = 0; x < cw; x++) {
      const wx = dune.wx(x);
      const wz = dune.wz(z);
      const d = dune.get(x, z);
      heightfield.set(x, z, baseAt(wx, wz) + d);
      occluder.set(x, z, d > p.sightLimit ? 1 : 0);
      const free = walkable.get(x, z);
      ground.set(x, z, free ? Ground.Sand : Ground.None);
      if (free) regionMap.set(x, z, bandOf(toU(wx, wz), toV(wx, wz)));
    }

  // ---------- 8. placement
  const placeRng = rng.fork('place');
  const clear = clearance(walkable);
  const clearAt = (pt: Vec2) => clear[walkable.idx(walkable.cx(pt.x), walkable.cz(pt.z))] * p.cell;
  const bandAt = (pt: Vec2) => regionMap.get(regionMap.cx(pt.x), regionMap.cz(pt.z), -1);
  /** Free-standing door spots in a band, sorted along the wind. */
  const doorSpots = (band: number) => {
    const out: Vec2[] = [];
    for (let z = 0; z < ch; z += 2)
      for (let x = 0; x < cw; x += 2) {
        const pt = { x: dune.wx(x), z: dune.wz(z) };
        if (bandAt(pt) === band && clearAt(pt) >= p.doorClearance) out.push(pt);
      }
    return out.sort((a, b) => toU(a.x, a.z) - toU(b.x, b.z));
  };
  // Entrance and exit: the outermost bands with room for a door, at opposite ends of the wind axis.
  const order = Array.from({ length: nLines + 1 }, (_, i) => i);
  if (placeRng.chance(0.5)) order.reverse();
  const entranceBand = order.find((b) => doorSpots(b).length > 0);
  const exitBand = [...order].reverse().find((b) => doorSpots(b).length > 0);
  if (entranceBand === undefined || exitBand === undefined || entranceBand === exitBand) throw new GenerationError('no door bands');
  const entranceAtLowU = placeRng.chance(0.5);
  const third = <T,>(list: T[], low: boolean) => {
    const n = Math.max(1, Math.ceil(list.length * 0.3));
    return low ? list.slice(0, n) : list.slice(-n);
  };
  const entrancePos = placeRng.pick(third(doorSpots(entranceBand), entranceAtLowU));
  const inward = entranceAtLowU ? wind : { x: -wind.x, z: -wind.z };
  const spawnPos = { x: entrancePos.x + inward.x * 2, z: entrancePos.z + inward.z * 2 };

  const fromSpawn = bfsDistance(walkable, walkable.cx(spawnPos.x), walkable.cz(spawnPos.z));
  let exitPos: Vec2 | null = null;
  let best = -1;
  for (const s of third(doorSpots(exitBand), !entranceAtLowU)) {
    const d = fromSpawn[walkable.idx(walkable.cx(s.x), walkable.cz(s.z))];
    if (d > best) (best = d), (exitPos = s);
  }
  if (!exitPos) throw new GenerationError('no exit spot');
  const exitFacing = { x: -inward.x, z: -inward.z };
  const exitApproach = { x: exitPos.x + exitFacing.x * 1.0, z: exitPos.z + exitFacing.z * 1.0 };

  // Key parts: in the pocket of a crescent, each in a different band; deeper crescents first.
  const keyRng = rng.fork('keys');
  const byBand = new Map<number, Vec2[]>();
  for (const b of [...barchans].sort((a, c) => c.bow - a.bow)) {
    const depth = b.bow - p.barchanSteep - 1.0;
    const pocket = { x: b.base.x + b.n.x * depth, z: b.base.z + b.n.z * depth };
    const i = walkable.idx(walkable.cx(pocket.x), walkable.cz(pocket.z));
    if (!inMap(pocket) || !walkable.data[i] || fromSpawn[i] < 0) continue;
    const band = bandAt(pocket);
    if (!byBand.has(band)) byBand.set(band, []);
    byBand.get(band)!.push(pocket);
  }
  const bands = keyRng.shuffle([...byBand.keys()]);
  bands.sort((a, b) => Number(a === entranceBand) - Number(b === entranceBand));
  if (bands.length < 3) throw new GenerationError('too few barchan bands');
  const parts = keyRng.shuffle([...KEY_PARTS]);
  const keys: KeyMarker[] = bands.slice(0, 3).map((band, i) => {
    const list = byBand.get(band)!;
    // Mostly the deepest pocket in the band, sometimes another.
    const pos = keyRng.chance(0.7) ? list[0] : keyRng.pick(list);
    // Lying on the sand itself, no stand.
    return { pos, on: 0, angle: 0, part: parts[i], regionId: band };
  });

  // Free-standing doors block their own footprint.
  const blockDoor = (pos: Vec2, facing: Vec2) => {
    const side = { x: facing.z, z: -facing.x };
    for (let s = -1.3; s <= 1.3; s += 0.25)
      for (let t = -0.3; t <= 0.1; t += 0.2)
        walkable.set(walkable.cx(pos.x + side.x * s + facing.x * t), walkable.cz(pos.z + side.z * s + facing.z * t), 0);
  };
  blockDoor(entrancePos, inward);
  blockDoor(exitPos, exitFacing);

  // ---------- the most open place: an oasis, or a Deadvlei
  const feature = placeFeature();
  function placeFeature(): DesertFeature | null {
    const fRng = rng.fork('feature');
    const clr = clearance(walkable);
    const avoid: Vec2[] = [spawnPos, entrancePos, exitPos!, exitApproach, ...keys.map((k) => k.pos)];
    const want = p.feature === 'deadvlei' ? 7 : 6;
    let best: { pt: Vec2; c: number } | null = null;
    for (let z = 0; z < ch; z += 2)
      for (let x = 0; x < cw; x += 2) {
        const c = clr[walkable.idx(x, z)] * p.cell;
        if (c < 4 || (best && c <= best.c)) continue;
        const pt = { x: dune.wx(x), z: dune.wz(z) };
        if (avoid.some((a) => Math.hypot(a.x - pt.x, a.z - pt.z) < Math.min(c, want) + 3)) continue;
        best = { pt, c };
      }
    if (!best) return null;
    const R = Math.min(best.c - 0.5, p.feature === 'deadvlei' ? 12 : 8);
    const { pt: centre } = best;
    const cellsWithin = (cx: number, cz: number, r: number) => {
      const out: number[] = [];
      for (let z = walkable.cz(cz - r); z <= walkable.cz(cz + r); z++)
        for (let x = walkable.cx(cx - r); x <= walkable.cx(cx + r); x++)
          if (walkable.inside(x, z) && Math.hypot(walkable.wx(x) - cx, walkable.wz(z) - cz) <= r) out.push(walkable.idx(x, z));
      return out;
    };
    /** Block a footprint if the open sand stays in one piece. */
    const block = (cells: number[]) => {
      const was = cells.map((i) => walkable.data[i]);
      for (const i of cells) walkable.data[i] = 0;
      if (labelComponents(walkable).sizes.length <= 1) return true;
      cells.forEach((i, k) => (walkable.data[i] = was[k]));
      return false;
    };
    const ring = (n: number, r0: number, r1: number, minGap: number) => {
      const out: Vec2[] = [];
      for (let t = 0; t < n * 8 && out.length < n; t++) {
        const a = fRng.range(0, Math.PI * 2);
        const r = fRng.range(r0, r1);
        const q = { x: centre.x + Math.cos(a) * r, z: centre.z + Math.sin(a) * r };
        if (out.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < minGap)) continue;
        out.push(q);
      }
      return out;
    };
    if (p.feature === 'oasis') {
      const inner = Math.max(2, Math.min(3.5, R * 0.45));
      if (!block(cellsWithin(centre.x, centre.z, inner))) return null;
      for (const i of cellsWithin(centre.x, centre.z, inner)) ground.data[i] = Ground.Water;
      const trees = ring(fRng.int(5, 9), inner + 1.0, R - 0.5, 1.6).filter((q) => block(cellsWithin(q.x, q.z, 0.3)));
      const bushes = ring(fRng.int(10, 16), inner + 0.3, inner + 1.6, 0.9).filter((q) => block(cellsWithin(q.x, q.z, 0.35)));
      return { kind: 'oasis', centre, radius: R, inner, level: 0, trees, bushes };
    }
    const trees = ring(fRng.int(6, 11), 1.5, R - 1.5, 2.6).filter((q) => block(cellsWithin(q.x, q.z, 0.35)));
    for (const i of cellsWithin(centre.x, centre.z, R)) if (walkable.data[i]) ground.data[i] = Ground.Clay;
    return { kind: 'deadvlei', centre, radius: R, inner: R, level: 0, trees, bushes: [] };
  }

  // ---------- terrain for drawing: the same dunes carried on past the invisible edge
  const rw = W + 2 * M;
  const rd = D + 2 * M;
  const renderField = new Grid(rw, rd, 1, -M, -M, new Float32Array(rw * rd));
  for (let z = 0; z < rd; z++)
    for (let x = 0; x < rw; x++) {
      const wx = renderField.wx(x);
      const wz = renderField.wz(z);
      let h: number;
      if (wx > 0 && wz > 0 && wx < W && wz < D) h = dune.get(dune.cx(wx), dune.cz(wz));
      else {
        h = linesAt(wx, wz);
        for (const b of barchans)
          if (Math.hypot(wx - b.base.x, wz - b.base.z) < barchanReach(b)) h = Math.max(h, barchanHeight(b, wx, wz));
        // Fade out towards the rim of the drawn area, where the far dunes take over.
        const rim = Math.min(wx + M, wz + M, W + M - wx, D + M - wz);
        h *= smoothstep(0, 15, rim);
      }
      renderField.set(x, z, h);
    }
  // A soft apron: the dunes' height, spread wide and shallow, eases each dune's foot into the flat.
  const spread = blur(renderField, 6, 3);
  for (let i = 0; i < renderField.data.length; i++) {
    const x = i % rw;
    const z = (i - x) / rw;
    const h = renderField.data[i];
    renderField.data[i] = baseAt(renderField.wx(x), renderField.wz(z)) + Math.max(h, h + p.apron * spread[i] * (1 - smoothstep(0, 2.5, h)));
  }
  // The feature: a hollow of water ringed by sand, or a dead-flat clay pan.
  if (feature) {
    const { centre, radius, inner } = feature;
    const sample = (r: number) => {
      let sum = 0;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        sum += renderField.get(renderField.cx(centre.x + Math.cos(a) * r), renderField.cz(centre.z + Math.sin(a) * r));
      }
      return sum / 16;
    };
    feature.level = feature.kind === 'oasis' ? sample(inner + 0.5) - 0.35 : Math.min(sample(radius * 0.5), sample(radius * 0.9)) - 0.25;
    for (let z = renderField.cz(centre.z - radius - 3); z <= renderField.cz(centre.z + radius + 3); z++)
      for (let x = renderField.cx(centre.x - radius - 3); x <= renderField.cx(centre.x + radius + 3); x++) {
        if (!renderField.inside(x, z)) continue;
        const d = Math.hypot(renderField.wx(x) - centre.x, renderField.wz(z) - centre.z);
        const i = renderField.idx(x, z);
        if (feature.kind === 'oasis') {
          // A bowl under the water, the bank sloping gently down to it.
          if (d < inner) renderField.data[i] = feature.level - 0.6 * (1 - d / inner);
          else if (d < inner + 2) renderField.data[i] = feature.level + 0.15 + (renderField.data[i] - feature.level - 0.15) * smoothstep(inner, inner + 2, d);
        } else {
          const w = 1 - smoothstep(radius * 0.85, radius + 2, d);
          renderField.data[i] += (feature.level - renderField.data[i]) * w;
        }
      }
  }
  // The walking-height field in the layout follows the drawn terrain.
  for (let z = 0; z < ch; z++)
    for (let x = 0; x < cw; x++) heightfield.set(x, z, sampleField(renderField, heightfield.wx(x), heightfield.wz(z)));

  // ---------- regions, portals
  const regions: Region[] = [];
  for (let b = 0; b <= nLines; b++) regions.push({ id: b, kind: 'sand', poly: rectPoly({ x0: 0, z0: 0, x1: W, z1: D }) });
  const portals: Portal[] = [];
  lines.forEach((l, i) => {
    for (const g of l.gaps) {
      const pos = fromUV(g, lineV(l, g));
      portals.push({ id: portals.length, kind: 'gap', a: i, b: i + 1, pos, normal, width: p.gapHalf * 2, height: Infinity });
    }
  });
  portals.push({ id: portals.length, kind: 'entrance', a: -1, b: entranceBand, pos: entrancePos, normal: inward, width: 1.2, height: 2.4 });
  portals.push({ id: portals.length, kind: 'exit', a: exitBand, b: -1, pos: exitPos, normal: exitFacing, width: 1.2, height: 2.4 });

  return {
    theme: p.variant,
    seed,
    bounds: { x0: 0, z0: 0, x1: W, z1: D },
    regions,
    portals,
    graph: buildGraph(portals),
    walkable,
    occluder,
    regionMap,
    ground,
    heightfield,
    markers: {
      spawn: { pos: spawnPos, angle: dirToAngle(inward) },
      entrance: { pos: entrancePos, angle: dirToAngle(inward) },
      exit: { pos: exitPos, angle: dirToAngle(exitFacing) },
      exitApproach,
      keys,
    },
    extra: { wind, farSeed: hashString('far') ^ seed, renderField, variant: p.variant, feature } satisfies DesertExtra,
  };
}

/** Separable box blur, repeated (a cheap wide Gaussian). */
function blur(g: Grid<Float32Array>, radius: number, passes: number): Float32Array {
  const a = Float32Array.from(g.data);
  const b = new Float32Array(a.length);
  const { w, h } = g;
  const n = 2 * radius + 1;
  for (let pass = 0; pass < passes; pass++) {
    for (let z = 0; z < h; z++) {
      let sum = 0;
      for (let x = -radius; x <= radius; x++) sum += a[z * w + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[z * w + x] = sum / n;
        sum += a[z * w + Math.min(w - 1, x + radius + 1)] - a[z * w + Math.max(0, x - radius)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let z = -radius; z <= radius; z++) sum += b[Math.min(h - 1, Math.max(0, z)) * w + x];
      for (let z = 0; z < h; z++) {
        a[z * w + x] = sum / n;
        sum += b[Math.min(h - 1, z + radius + 1) * w + x] - b[Math.max(0, z - radius) * w + x];
      }
    }
  }
  return a;
}

/** Bilinear sample of a field in world coordinates (clamped to its extent). */
function sampleField(g: Grid<Float32Array>, x: number, z: number): number {
  const fx = Math.max(0, Math.min(g.w - 1.001, (x - g.ox) / g.cell - 0.5));
  const fz = Math.max(0, Math.min(g.h - 1.001, (z - g.oz) / g.cell - 0.5));
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const tx = fx - x0;
  const tz = fz - z0;
  const v = (xx: number, zz: number) => g.data[zz * g.w + xx];
  return (v(x0, z0) * (1 - tx) + v(x0 + 1, z0) * tx) * (1 - tz) + (v(x0, z0 + 1) * (1 - tx) + v(x0 + 1, z0 + 1) * tx) * tz;
}
