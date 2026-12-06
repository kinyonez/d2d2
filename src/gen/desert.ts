import { Grid, bfsDistance, clearance } from '../core/grid';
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
 * Unclimbable linear dunes parallel to the prevailing wind split the map into bands; gaps in
 * them are the only way from band to band. Small barchans block sight and shelter the key parts.
 * Everything is written into one heightfield; the masks are thresholds on it.
 */

export interface DesertParams {
  width: number;
  depth: number;
  cell: number;
  /** Maximum deviation of the wind from the x axis, radians. */
  windTilt: number;
  linesMin: number;
  linesMax: number;
  ridgeMin: number;
  ridgeMax: number;
  /** Half-width of the gentle (windward) and steep (leeward) flank of a linear dune. */
  gentleWidth: number;
  steepWidth: number;
  gapHalf: number;
  gapRamp: number;
  barchanHeight: [number, number];
  barchanRadius: [number, number];
  /** Dune height above which a cell is not walkable / blocks the view. */
  walkLimit: number;
  sightLimit: number;
  perimeterWidth: number;
  perimeterHeight: number;
  /** Clear radius (m) needed around a free-standing door. */
  doorClearance: number;
}

export const DEFAULT_DESERT: DesertParams = {
  width: 110,
  depth: 90,
  cell: 0.5,
  windTilt: (8 * Math.PI) / 180,
  linesMin: 3,
  linesMax: 4,
  ridgeMin: 5,
  ridgeMax: 7.5,
  gentleWidth: 5,
  steepWidth: 2.5,
  gapHalf: 2.2,
  gapRamp: 3.5,
  barchanHeight: [2.0, 2.6],
  barchanRadius: [2.2, 3.0],
  walkLimit: 1.0,
  sightLimit: 1.8,
  perimeterWidth: 7,
  perimeterHeight: 9,
  doorClearance: 3,
};

export interface DesertExtra {
  /** Unit vector the wind blows towards. */
  wind: Vec2;
  /** Seed for the low-resolution dunes outside the stage. */
  farSeed: number;
}

interface Line {
  base: number;
  amp: number;
  noiseSeed: number;
  gaps: number[];
  /** Max height of each stretch between gaps (sorted gaps → gaps.length + 1 stretches). */
  heights: number[];
}

interface Barchan {
  c: Vec2;
  r: number;
  h: number;
  band: number;
}

const BARCHAN_ARC = (60 * Math.PI) / 180;
const BARCHAN_OUT = 1.8; // windward flank half-width
const BARCHAN_IN = 0.9; // leeward flank half-width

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

  // ---------- 1. wind
  const windRng = rng.fork('wind');
  const theta = (windRng.chance(0.5) ? 0 : Math.PI) + windRng.range(-p.windTilt, p.windTilt);
  const wind = { x: Math.cos(theta), z: Math.sin(theta) };
  const normal = { x: -wind.z, z: wind.x };
  const toU = (x: number, z: number) => (x - centre.x) * wind.x + (z - centre.z) * wind.z;
  const toV = (x: number, z: number) => (x - centre.x) * normal.x + (z - centre.z) * normal.z;
  const fromUV = (u: number, v: number): Vec2 => ({
    x: centre.x + u * wind.x + v * normal.x,
    z: centre.z + u * wind.z + v * normal.z,
  });
  const corners = [
    [0, 0],
    [W, 0],
    [0, D],
    [W, D],
  ];
  const uMin = Math.min(...corners.map(([x, z]) => toU(x, z)));
  const uMax = Math.max(...corners.map(([x, z]) => toU(x, z)));
  // Inner v range: what lies inside the rectangle across its whole length.
  const vHalf = Math.min(...corners.map(([x, z]) => Math.abs(toV(x, z))));
  const gentleSide = windRng.chance(0.5) ? 1 : -1;

  // ---------- 2–3. linear dunes and their gaps
  const lineRng = rng.fork('lines');
  const nLines = lineRng.int(p.linesMin, p.linesMax);
  const vLo = -vHalf + p.perimeterWidth;
  const vHi = vHalf - p.perimeterWidth;
  const spacing = (vHi - vLo) / (nLines + 1);
  // The usable u span (keep gaps away from the perimeter).
  const uUse0 = uMin + p.perimeterWidth + 8;
  const uUse1 = uMax - p.perimeterWidth - 8;
  const uLen = uUse1 - uUse0;
  const lines: Line[] = [];
  for (let i = 0; i < nLines; i++) {
    const base = vLo + spacing * (i + 1) + lineRng.range(-0.1, 0.1) * spacing;
    // Alternate the first gap between the two ends so the route snakes.
    const first = i % 2 === 0 ? uUse0 + lineRng.range(0.0, 0.3) * uLen : uUse1 - lineRng.range(0.0, 0.3) * uLen;
    const gaps = [first];
    const extra = lineRng.pick([0, 0, 1, 1, 2]);
    for (let k = 0; k < extra * 4 && gaps.length < 1 + extra; k++) {
      const g = lineRng.range(uUse0, uUse1);
      if (gaps.every((o) => Math.abs(o - g) > 2 * (p.gapHalf + p.gapRamp))) gaps.push(g);
    }
    gaps.sort((a, b) => a - b);
    lines.push({
      base,
      amp: spacing * 0.15,
      noiseSeed: lineRng.int(0, 0x7fffffff),
      gaps,
      heights: gaps.map(() => lineRng.range(p.ridgeMin, p.ridgeMax)).concat(lineRng.range(p.ridgeMin, p.ridgeMax)),
    });
  }
  // Swap so the first line's first gap alternates sides at random.
  if (lineRng.chance(0.5)) for (const l of lines) l.gaps = l.gaps.map((g) => uUse0 + uUse1 - g).sort((a, b) => a - b);

  const lineV = (l: Line, u: number) => l.base + l.amp * fbm1(l.noiseSeed, u / 28, 2);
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
    const along = smoothstep(p.gapHalf, p.gapHalf + p.gapRamp, nearest);
    return l.heights[seg] * along * prof;
  };
  /** Band index: number of line centres below v. */
  const bandOf = (u: number, v: number) => {
    let b = 0;
    for (const l of lines) if (v > lineV(l, u)) b++;
    return b;
  };

  const perimeter = (x: number, z: number) => {
    const e = Math.min(x, z, W - x, D - z);
    return p.perimeterHeight * smoothstep(0, 1, 1 - e / p.perimeterWidth);
  };

  // ---------- rasterise the dunes so far (needed to fit barchans)
  const cw = Math.round(W / p.cell);
  const ch = Math.round(D / p.cell);
  const dune = new Grid(cw, ch, p.cell, 0, 0, new Float32Array(cw * ch));
  const linearAt = (x: number, z: number) => {
    const u = toU(x, z);
    const v = toV(x, z);
    let h = perimeter(x, z);
    for (const l of lines) h = Math.max(h, lineHeight(l, u, v));
    return h;
  };
  for (let z = 0; z < ch; z++) for (let x = 0; x < cw; x++) dune.set(x, z, linearAt(dune.wx(x), dune.wz(z)));

  // ---------- 5. barchans
  const barRng = rng.fork('barchans');
  const barchans: Barchan[] = [];
  const nearGap = (u: number, band: number) => {
    for (const li of [band - 1, band]) {
      const l = lines[li];
      if (l && l.gaps.some((g) => Math.abs(g - u) < p.gapHalf + p.gapRamp + 6)) return true;
    }
    return false;
  };
  const duneAt = (pt: Vec2) => dune.get(dune.cx(pt.x), dune.cz(pt.z), 99);
  for (let band = 0; band <= nLines; band++) {
    const want = barRng.int(2, 3);
    for (let tries = 0; tries < 60 && barchans.filter((b) => b.band === band).length < want; tries++) {
      const u = barRng.range(uUse0, uUse1);
      if (nearGap(u, band)) continue;
      // Free interval across the band at this u.
      const vBelow = band === 0 ? vLo - spacing : lineV(lines[band - 1], u);
      const vAbove = band === nLines ? vHi + spacing : lineV(lines[band], u);
      const vMid = (vBelow + vAbove) / 2;
      if (duneAt(fromUV(u, vMid)) >= p.walkLimit) continue;
      let a = vMid;
      let b = vMid;
      while (a > vBelow && duneAt(fromUV(u, a - 0.25)) < p.walkLimit) a -= 0.25;
      while (b < vAbove && duneAt(fromUV(u, b + 0.25)) < p.walkLimit) b += 0.25;
      const r = barRng.range(p.barchanRadius[0], p.barchanRadius[1]);
      // Width across the band that the crescent blocks (the horns taper, so this is generous).
      const across = 2 * r * Math.sin(BARCHAN_ARC) + 2 * BARCHAN_IN;
      const passage = 3;
      if (b - a < across + passage + 1) continue;
      // Hug one side of the band so the other side stays open.
      const vc = barRng.chance(0.5) ? a + 0.5 + across / 2 : b - 0.5 - across / 2;
      // The arc's middle sits r upwind of its centre.
      const c = fromUV(u + r, vc);
      if (barchans.some((o) => Math.hypot(o.c.x - c.x, o.c.z - c.z) < 14)) continue;
      barchans.push({ c, r, h: barRng.range(p.barchanHeight[0], p.barchanHeight[1]), band });
    }
  }
  const barchanHeight = (bc: Barchan, x: number, z: number) => {
    const dx = x - bc.c.x;
    const dz = z - bc.c.z;
    const along = -(dx * wind.x + dz * wind.z); // towards upwind
    const side = dx * normal.x + dz * normal.z;
    const phi = Math.atan2(side, along);
    if (Math.abs(phi) > BARCHAN_ARC) return 0;
    const d = Math.hypot(dx, dz) - bc.r;
    const prof = bump(d, d >= 0 ? BARCHAN_OUT : BARCHAN_IN);
    const taper = Math.cos((Math.abs(phi) / BARCHAN_ARC) * (Math.PI / 2)) ** 0.6;
    return bc.h * prof * taper;
  };
  for (const bc of barchans) {
    const reach = bc.r + BARCHAN_OUT + 1;
    for (let z = dune.cz(bc.c.z - reach); z <= dune.cz(bc.c.z + reach); z++)
      for (let x = dune.cx(bc.c.x - reach); x <= dune.cx(bc.c.x + reach); x++) {
        if (!dune.inside(x, z)) continue;
        const h = barchanHeight(bc, dune.wx(x), dune.wz(z));
        if (h > dune.get(x, z)) dune.set(x, z, h);
      }
  }

  // ---------- 6–7. ground detail, masks
  const groundSeed = hashString('ground') ^ seed;
  const heightfield = dune.like(Float32Array);
  const walkable = dune.like(Uint8Array);
  const occluder = dune.like(Uint8Array);
  const ground = dune.like(Uint8Array);
  const regionMap = dune.like(Int16Array);
  regionMap.data.fill(-1);
  for (let z = 0; z < ch; z++)
    for (let x = 0; x < cw; x++) {
      const wx = dune.wx(x);
      const wz = dune.wz(z);
      const u = toU(wx, wz);
      const v = toV(wx, wz);
      const d = dune.get(x, z);
      // Broad swell plus faint ripples across the wind.
      const base = 0.35 * fbm2(groundSeed, wx / 16, wz / 16, 2) + 0.03 * Math.sin(u * 4.5 + 2 * fbm2(groundSeed + 7, wx / 5, wz / 5, 1));
      heightfield.set(x, z, base + d);
      const free = d < p.walkLimit;
      walkable.set(x, z, free ? 1 : 0);
      occluder.set(x, z, d > p.sightLimit ? 1 : 0);
      ground.set(x, z, free ? Ground.Sand : Ground.None);
      if (free) regionMap.set(x, z, bandOf(u, v));
    }

  // ---------- 8. placement
  const placeRng = rng.fork('place');
  const clear = clearance(walkable);
  const clearAt = (pt: Vec2) => clear[walkable.idx(walkable.cx(pt.x), walkable.cz(pt.z))] * p.cell;
  const bandAt = (pt: Vec2) => regionMap.get(regionMap.cx(pt.x), regionMap.cz(pt.z), -1);

  /** Free-standing door spots in a band, near one end of the u range. */
  const doorSpots = (band: number, uFrom: number, uTo: number) => {
    const out: Vec2[] = [];
    for (let z = 0; z < ch; z += 2)
      for (let x = 0; x < cw; x += 2) {
        const pt = { x: dune.wx(x), z: dune.wz(z) };
        const u = toU(pt.x, pt.z);
        if (u < uFrom || u > uTo) continue;
        if (bandAt(pt) !== band || clearAt(pt) < p.doorClearance) continue;
        out.push(pt);
      }
    return out;
  };
  const flip = placeRng.chance(0.5);
  const entranceBand = flip ? nLines : 0;
  const exitBand = flip ? 0 : nLines;
  const entranceAtLowU = placeRng.chance(0.5);
  const endSpan = 0.3 * (uMax - uMin);
  const entranceSpots = entranceAtLowU
    ? doorSpots(entranceBand, uMin, uMin + endSpan)
    : doorSpots(entranceBand, uMax - endSpan, uMax);
  if (entranceSpots.length === 0) throw new GenerationError('no entrance spot');
  const entrancePos = placeRng.pick(entranceSpots);
  // The entrance faces along the band, into the stage.
  const inward = entranceAtLowU ? wind : { x: -wind.x, z: -wind.z };
  const spawnPos = { x: entrancePos.x + inward.x * 2, z: entrancePos.z + inward.z * 2 };

  const fromSpawn = bfsDistance(walkable, walkable.cx(spawnPos.x), walkable.cz(spawnPos.z));
  const exitSpots = entranceAtLowU ? doorSpots(exitBand, uMax - endSpan, uMax) : doorSpots(exitBand, uMin, uMin + endSpan);
  let exitPos: Vec2 | null = null;
  let best = -1;
  for (const s of exitSpots) {
    const d = fromSpawn[walkable.idx(walkable.cx(s.x), walkable.cz(s.z))];
    if (d > best) (best = d), (exitPos = s);
  }
  if (!exitPos) throw new GenerationError('no exit spot');
  // The exit faces back along the band, towards where the player comes from.
  const exitFacing = { x: -inward.x, z: -inward.z };
  const exitApproach = { x: exitPos.x + exitFacing.x * 1.0, z: exitPos.z + exitFacing.z * 1.0 };

  // Key parts: in the lee pocket of barchans, each in a different band.
  const keyRng = rng.fork('keys');
  const byBand = new Map<number, Barchan[]>();
  for (const b of barchans) {
    const pocket = fromUV(toU(b.c.x, b.c.z) - b.r * 0.15, toV(b.c.x, b.c.z));
    if (!walkable.get(walkable.cx(pocket.x), walkable.cz(pocket.z))) continue;
    if (fromSpawn[walkable.idx(walkable.cx(pocket.x), walkable.cz(pocket.z))] < 0) continue;
    if (!byBand.has(b.band)) byBand.set(b.band, []);
    byBand.get(b.band)!.push({ ...b, c: pocket });
  }
  const bands = keyRng.shuffle([...byBand.keys()]);
  // Prefer bands other than the entrance band.
  bands.sort((a, b) => Number(a === entranceBand) - Number(b === entranceBand));
  if (bands.length < 3) throw new GenerationError('too few barchan bands');
  const parts = keyRng.shuffle([...KEY_PARTS]);
  const keys: KeyMarker[] = bands.slice(0, 3).map((band, i) => {
    const b = keyRng.pick(byBand.get(band)!);
    return { pos: b.c, angle: 0, part: parts[i], regionId: band };
  });

  // Free-standing doors block their own footprint.
  const blockDoor = (pos: Vec2, facing: Vec2) => {
    const side = { x: facing.z, z: -facing.x };
    for (let s = -1.3; s <= 1.3; s += 0.25)
      for (let t = -0.3; t <= 0.1; t += 0.2) {
        const x = pos.x + side.x * s + facing.x * t;
        const z = pos.z + side.z * s + facing.z * t;
        walkable.set(walkable.cx(x), walkable.cz(z), 0);
      }
  };
  blockDoor(entrancePos, inward);
  blockDoor(exitPos, exitFacing);

  // ---------- regions, portals
  const regions: Region[] = [];
  for (let b = 0; b <= nLines; b++) regions.push({ id: b, kind: 'sand', poly: rectPoly({ x0: 0, z0: 0, x1: W, z1: D }) });
  const portals: Portal[] = [];
  lines.forEach((l, i) => {
    for (const g of l.gaps) {
      const pos = fromUV(g, lineV(l, g));
      portals.push({ id: portals.length, kind: 'gap', a: i, b: i + 1, pos, normal: normal, width: p.gapHalf * 2, height: Infinity });
    }
  });
  portals.push({ id: portals.length, kind: 'entrance', a: -1, b: entranceBand, pos: entrancePos, normal: inward, width: 1.2, height: 2.4 });
  portals.push({ id: portals.length, kind: 'exit', a: exitBand, b: -1, pos: exitPos, normal: exitFacing, width: 1.2, height: 2.4 });

  return {
    theme: 'desert',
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
    extra: { wind, farSeed: hashString('far') ^ seed } satisfies DesertExtra,
  };
}
