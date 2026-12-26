import { Grid, labelComponents } from '../core/grid';
import { Rng } from '../core/rng';
import { GenerationError } from './palace';
import { placeKeysOnSpots } from './keys';
import { Ground, buildGraph, dirToAngle, rectPoly, type Portal, type Rect, type Region, type StageLayout, type Vec2 } from './types';

/**
 * Hotel generator: one floor of a hotel.
 *
 * A corridor splits the rectangle into equal top and bottom halves. From each outer edge, 1–4 lines
 * run square to the corridor (thick structural walls), and every area between them is cut into rooms
 * of one size; the lines sit where the even split puts them. Room doors alternate left and right
 * along the corridor, so they come in mirrored pairs; the exit door is at one end of the corridor,
 * the entrance at the other.
 *
 * Two styles: Tokyo (a 1990s business hotel: many narrow rooms, a unit bath by the door, a small
 * window) and Miami (a 1980s resort: fewer, larger rooms behind full-height terrace glazing).
 *
 * Rooms are furnished here, in room-local coordinates (u across the room from the door's side wall,
 * v from the corridor towards the window), so the furniture blocks the floor exactly as drawn.
 */

export type HotelStyle = 'tokyo' | 'miami';

export interface HotelParams {
  /** Room interior width × depth. */
  roomW: number;
  roomD: number;
  corridorW: number;
  /** Wall and ceiling height. */
  height: number;
  doorW: number;
  doorH: number;
  /** Rooms along the top half. */
  rooms: [number, number];
  /** Thick wall widths allowed for the lines. */
  thick: [number, number];
}

export const HOTEL_PARAMS: Record<HotelStyle, HotelParams> = {
  tokyo: { roomW: 3, roomD: 5.5, corridorW: 2, height: 2.7, doorW: 1, doorH: 2.1, rooms: [12, 14], thick: [1, 3] },
  miami: { roomW: 5.5, roomD: 8.5, corridorW: 3, height: 3.1, doorW: 1, doorH: 2.2, rooms: [8, 9], thick: [1.5, 3.5] },
};

/** A piece of furniture in room-local coordinates; `face` is the way its front looks. */
export interface HotelItem {
  kind: string;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  face: 'u+' | 'u-' | 'v+' | 'v-';
}

export interface HotelRoom {
  region: number;
  /** Place along its half of the corridor (0 at small x); the doors alternate by it. */
  index: number;
  /** Interior rectangle. */
  rect: Rect;
  /** Top half: the window is at small z, the corridor at large z. */
  top: boolean;
  /** u runs towards -x (the door is on the right seen from the corridor). */
  mirror: boolean;
  number: number;
  door: [number, number];
  /** Window along the outer wall: u range, sill and head heights. */
  window: { u0: number; u1: number; sill: number; head: number };
  items: HotelItem[];
  seed: number;
}

/** A recess in a thick wall, opening onto the corridor (vending machines, plants). */
export interface HotelNiche {
  rect: Rect;
  /** Into the corridor. */
  normal: Vec2;
  kind: 'vending' | 'plant';
}

/**
 * Miami only: two neighbouring rooms knocked into one suite, a maisonette. Its own frame is a room's
 * (u from the end with the door, v from the corridor), the furniture fixed in it (SUITE).
 */
export interface HotelSuite extends HotelRoom {
  /** Width across (two rooms and the wall between). */
  width: number;
  /** Depth from the corridor to the glass: the rooms' and the bay's out over the terrace. */
  depth: number;
}

export interface HotelExtra {
  style: HotelStyle;
  params: HotelParams;
  rooms: HotelRoom[];
  suite: HotelSuite | null;
  corridor: Rect;
  /** Thick walls (the lines), full room depth. */
  lines: Rect[];
  niches: HotelNiche[];
  /** Height of the wall standing on each blocked cell (0 = none). */
  wallHeight: Grid<Float32Array>;
  /** 1 = door opening (lintel from doorH up). */
  doorway: Grid<Uint8Array>;
  doorHeight: number;
  /** Bath blocks (Tokyo): solid boxes from the floor to the ceiling, with a door drawn on. */
  baths: Rect[];
}

const WALL = 0.5;

interface HalfPlan {
  n: number;
  /** Rooms per area. */
  areas: number[];
  thick: number;
}

/** World point for room-local (u, v). */
export function roomToWorld(r: HotelRoom, u: number, v: number): Vec2 {
  return { x: r.mirror ? r.rect.x1 - u : r.rect.x0 + u, z: r.top ? r.rect.z1 - v : r.rect.z0 + v };
}

/** World direction for a local face. */
export function faceToWorld(r: HotelRoom, face: HotelItem['face']): Vec2 {
  const su = r.mirror ? -1 : 1;
  const sv = r.top ? -1 : 1;
  switch (face) {
    case 'u+':
      return { x: su, z: 0 };
    case 'u-':
      return { x: -su, z: 0 };
    case 'v+':
      return { x: 0, z: sv };
    default:
      return { x: 0, z: -sv };
  }
}

export function localRect(r: HotelRoom, u0: number, u1: number, v0: number, v1: number): Rect {
  const a = roomToWorld(r, u0, v0);
  const b = roomToWorld(r, u1, v1);
  return { x0: Math.min(a.x, b.x), z0: Math.min(a.z, b.z), x1: Math.max(a.x, b.x), z1: Math.max(a.z, b.z) };
}

function halfWidth(p: HotelParams, h: HalfPlan): number {
  const lines = h.areas.length - 1;
  return 2 * WALL + h.n * p.roomW + (h.n - 1 - lines) * WALL + lines * h.thick;
}

/** Split n rooms into `parts` areas of at least `min` each, at random. */
function composition(n: number, parts: number, rng: Rng): number[] {
  const min = n >= parts * 2 ? 2 : 1;
  const out = new Array(parts).fill(min);
  for (let left = n - parts * min; left > 0; left--) out[rng.int(0, parts - 1)]++;
  return out;
}

function planHalves(p: HotelParams, rng: Rng): { top: HalfPlan; bottom: HalfPlan; W: number } {
  const n = rng.int(p.rooms[0], p.rooms[1]);
  const lines = rng.int(1, Math.min(4, Math.floor(n / 2) - 1));
  const thicks: number[] = [];
  for (let t = p.thick[0]; t <= p.thick[1]; t += 0.5) thicks.push(t);
  const top: HalfPlan = { n, areas: composition(n, lines + 1, rng), thick: rng.pick(thicks) };
  const W = halfWidth(p, top);
  // The bottom half: any room count and line count whose lines can be thickened to fill the same width.
  const options: { n: number; lines: number; thick: number }[] = [];
  for (let n2 = n - 2; n2 <= n + 2; n2++)
    for (let l2 = 1; l2 <= Math.min(4, n2 - 1); l2++) {
      const rest = W - 2 * WALL - n2 * p.roomW - (n2 - 1 - l2) * WALL;
      const t = rest / l2;
      if (t < p.thick[0] - 1e-6 || t > p.thick[1] + 1e-6 || Math.abs(t * 2 - Math.round(t * 2)) > 1e-6) continue;
      options.push({ n: n2, lines: l2, thick: t });
    }
  if (!options.length) throw new GenerationError('hotel halves do not match');
  // Prefer a different rhythm from the top.
  const differ = options.filter((o) => o.n !== n || o.thick !== top.thick);
  const b = rng.pick(differ.length ? differ : options);
  const bottom: HalfPlan = { n: b.n, areas: composition(b.n, b.lines + 1, rng), thick: b.thick };
  if (Math.abs(halfWidth(p, bottom) - W) > 1e-6) throw new GenerationError('hotel half width mismatch');
  return { top, bottom, W };
}

// ---------------------------------------------------------------- furniture

function furnish(style: HotelStyle, p: HotelParams): { items: HotelItem[]; block: [number, number, number, number][]; bath?: [number, number, number, number] } {
  const W = p.roomW;
  const D = p.roomD;
  if (style === 'tokyo') {
    return {
      // Unit bath beside the entry: a solid block with its door on the hallway side.
      bath: [1.5, W, 0, 2],
      items: [
        { kind: 'bathDoor', u0: 1.5, u1: 1.5, v0: 0.35, v1: 1.15, face: 'u-' },
        { kind: 'closet', u0: 0, u1: 0.04, v0: 1.05, v1: 1.95, face: 'u+' },
        { kind: 'headboard', u0: 1.9, u1: W, v0: 2, v1: 2.3, face: 'v+' },
        { kind: 'bed', u0: 1.9, u1: W, v0: 2.3, v1: 4.3, face: 'v+' },
        { kind: 'desk', u0: 0, u1: 0.55, v0: 2.2, v1: 3.9, face: 'u+' },
        { kind: 'chair', u0: 0.6, u1: 1.05, v0: 2.8, v1: 3.3, face: 'u-' },
        { kind: 'aircon', u0: 0.9, u1: 2.1, v0: D - 0.22, v1: D, face: 'v-' },
      ],
      block: [
        [2, W, 2, 4.5],
        [0, 0.5, 2, 4],
        [0.5, 1, 2.5, 3.5],
      ],
    };
  }
  return {
    bath: [3, W, 0, 2.5],
    items: [
      { kind: 'bathDoor', u0: 3, u1: 3, v0: 0.6, v1: 1.6, face: 'u-' },
      { kind: 'console', u0: 0, u1: 0.45, v0: 1, v1: 2.2, face: 'u+' },
      { kind: 'bed', u0: 3.4, u1: W, v0: 3, v1: 5.1, face: 'u-' },
      { kind: 'nightstand', u0: 5, u1: W, v0: 2.5, v1: 2.95, face: 'u-' },
      { kind: 'nightstand', u0: 5, u1: W, v0: 5.15, v1: 5.6, face: 'u-' },
      { kind: 'tv', u0: 0, u1: 0.5, v0: 3.3, v1: 4.7, face: 'u+' },
      { kind: 'sofa', u0: 0, u1: 0.95, v0: 6, v1: 8, face: 'u+' },
      { kind: 'glassTable', u0: 1.45, u1: 2.45, v0: 6.5, v1: 7.5, face: 'u-' },
      { kind: 'armchair', u0: 3, u1: 3.85, v0: 6.6, v1: 7.45, face: 'u-' },
      { kind: 'floorLamp', u0: 0.05, u1: 0.45, v0: 5.5, v1: 5.9, face: 'u+' },
      { kind: 'plant', u0: 0, u1: 0.6, v0: D - 0.6, v1: D, face: 'v-' },
      { kind: 'plant', u0: W - 0.6, u1: W, v0: D - 0.6, v1: D, face: 'v-' },
    ],
    block: [
      [0, 0.5, 1, 2],
      [3.5, W, 2.5, 5.5],
      [0, 0.5, 3, 5],
      [0, 1, 5.5, 8],
      [1.5, 2.5, 6.5, 7.5],
      [3, 4, 6.5, 7.5],
      [0, 0.5, D - 0.5, D],
      [W - 0.5, W, D - 0.5, D],
    ],
  };
}

/**
 * Where a key part may lie in a room, in room-local coordinates (hotelBuilder draws the pieces):
 * [u, v] of the part, the height of the top it lies on, [u, v] of the floor beside it to stand on.
 * (Standing points keep off the 0.5 m cell lines, so they fall in the same cell mirrored or not.)
 */
const KEY_SPOTS: Record<HotelStyle, [number, number, number, number, number][]> = {
  tokyo: [
    // On the bed (top 0.55), from the gangway beside it or its foot.
    [2.45, 3.15, 0.55, 1.45, 3.15],
    [2.5, 4.1, 0.55, 1.45, 4.1],
    [2.5, 4.1, 0.55, 2.55, 4.95],
    // On the desk (0.74), between the lamp and the TV, from past the chair.
    [0.28, 3.05, 0.74, 1.45, 3.05],
  ],
  miami: [
    // On the bed (0.6), clear of the throw and the pillows.
    [4.3, 3.6, 0.6, 3.2, 3.6],
    [4.3, 4.55, 0.6, 3.2, 4.55],
    // On the console (0.82), either side of the vase.
    [0.22, 1.2, 0.82, 0.95, 1.2],
    [0.22, 2.0, 0.82, 0.95, 2.0],
    // On the glass coffee table (0.43).
    [1.95, 7.0, 0.43, 1.95, 6.05],
    [1.95, 7.0, 0.43, 1.95, 7.95],
  ],
};

// ---------------------------------------------------------------- suite

/**
 * The suite, in its own frame (11.5 × 12 m). It reaches `bay` metres past the building's face, over
 * the terrace, as a two-storey glass bay (the old outer wall is gone). Along the corridor a loft (the
 * bedroom) stands over the bathroom and closets; it covers the depth up to `loftV`, from `loftU`
 * across to the far wall, and its edge (a planter along the glass balustrade, half a metre) is not
 * walkable. The entry hall beside it and everything towards the glass is two storeys high: a sunken
 * conversation pit (a curved sofa round a table, steps down on the window side), a jacuzzi set in a
 * stepped stone deck in the corner by the glass, and a spiral stair up to the loft.
 *
 * The stair turns 270° round a newel at `stair`: it starts on the side facing the living room (α = 0,
 * pointing −u), climbs past the window side and the far wall and lands on the loft edge (α = 270°,
 * pointing −v). The quarter between the landing and the start (−u, −v) holds a palm; walkable cells
 * stand in a 3 × 3 m square round the newel, its corners cut, inside a half-metre ring of blocked
 * cells with one gap at the foot (`entry`) and one at the top onto the loft.
 *
 * The pit (round, at `pit`): its window half steps down (rim to `step`, then the floor), its back half
 * is the sofa, built against the pit wall. Down there the floor is `pit.depth` below the room's.
 */
export const SUITE = {
  width: 11.5,
  bay: 3.5,
  door: [0.5, 1.5] as [number, number],
  loftU: 2.5,
  loftV: 3.5,
  /** Railing planters: the edge row and the side column of the loft. */
  edge: 0.5,
  stair: { u: 9.5, v: 5.0, r: 1.5 },
  /** Stair angles (degrees from −u towards +v): floor up to `a0`, risers to `a1`, loft level after. */
  a0: 30,
  a1: 240,
  steps: 14,
  window: { u0: 0.5, u1: 11.0 },
  pit: { u: 5.5, v: 8.0, r: 2.5, step: 2.0, seat: 1.55, table: 0.55, depth: 0.4 },
  /** Jacuzzi deck: a quarter round the corner of the side wall and the glass (u 0, v depth). */
  spa: { r: 3.25, step: 2.75, top: 0.45, tub: { u: 1.2, v: 10.8, r: 1.0 } },
};

/** Stair height (0…H) at angle `a` degrees round the newel. */
export function suiteStairHeight(a: number, H: number): number {
  const t = (a - SUITE.a0) / (SUITE.a1 - SUITE.a0);
  return H * Math.max(0, Math.min(1, t));
}

/** Angle in degrees (0…360) of a suite-local point round the newel, as suiteStairHeight takes it. */
export function suiteStairAngle(u: number, v: number): number {
  const a = (Math.atan2(v - SUITE.stair.v, -(u - SUITE.stair.u)) * 180) / Math.PI;
  return a < 0 ? a + 360 : a;
}

/**
 * Floor of the pit at a suite-local point, 0 outside it. On the window half: the step, then the
 * floor; on the back half (the sofa, not walkable) the change sits inside the sofa, where nobody stands.
 */
export function suitePitHeight(u: number, v: number): number {
  const p = SUITE.pit;
  const r = Math.hypot(u - p.u, v - p.v);
  if (r >= p.r) return 0;
  if (v < p.v) return r < (p.step + p.r) / 2 - 0.25 ? -p.depth : 0;
  return r < p.step ? -p.depth : -p.depth / 2;
}

/** Suite-local point for a world point. */
export function worldToRoom(r: HotelRoom, x: number, z: number): { u: number; v: number } {
  return { u: r.mirror ? r.rect.x1 - x : x - r.rect.x0, v: r.top ? r.rect.z1 - z : z - r.rect.z0 };
}

/** Floor height in the suite (the loft, the stair, the pit), 0 elsewhere. */
export function hotelGroundAt(extra: HotelExtra, x: number, z: number): number {
  const s = extra.suite;
  if (!s || x < s.rect.x0 || x > s.rect.x1 || z < s.rect.z0 || z > s.rect.z1) return 0;
  const H = extra.params.height;
  const { u, v } = worldToRoom(s, x, z);
  const st = SUITE.stair;
  if (Math.abs(u - st.u) <= st.r && Math.abs(v - st.v) <= st.r) return suiteStairHeight(suiteStairAngle(u, v), H);
  if (u >= SUITE.loftU && v <= SUITE.loftV) return H;
  return suitePitHeight(u, v);
}

/** What blocks the suite's floor, in its frame: [u0, u1, v0, v1] (the pit and the deck are round: below). */
const SUITE_BLOCK: [number, number, number, number][] = [
  // Entry hall: console.
  [0, 0.5, 1, 2.5],
  // Loft edge: planters along the balustrade (the gap onto the stair's landing at u 9.5–10.5).
  [2.5, 9.5, 3, 3.5],
  [10.5, 11.5, 3, 3.5],
  [2.5, 3, 0, 3],
  // Loft: a tall palm in the corner, nightstands and bed, a fan palm past them, the TV dresser on the end wall.
  [3, 4, 0, 1],
  [9.5, 10.5, 0, 1],
  [5, 8, 0, 0.5],
  [5.5, 7.5, 0.5, 2],
  [11, 11.5, 0, 2.5],
  // Bar along the loft's front face, a fan palm at its end.
  [3.5, 6.5, 3.5, 4],
  [2.5, 3.5, 3.5, 4],
  // Two tub chairs and a side table against the wall under the print, a palm short of it, a floor lamp past it.
  [0, 1.5, 5.5, 7.5],
  [0, 1, 3.5, 5],
  [0, 1, 7.5, 8.5],
  // The far wall: a low shelf under a second print; floor lamps by the chaises and on the loft.
  [11, 11.5, 8, 10],
  [10.5, 11.5, 10.5, 11],
  [10.5, 11.5, 2.5, 3],
  [3, 3.5, 2.5, 3],
  // By the glass past the pit: two chaises and a table, palms in the corners.
  [8.5, 10.5, 10, 12],
  [7.5, 8.5, 11, 12],
  [10.5, 11.5, 11, 12],
  [10.5, 11.5, 7, 8],
];

/** Key spots in the suite (as KEY_SPOTS; `on` is above the floor under it: the loft's, the pit's). */
const SUITE_KEY_SPOTS: [number, number, number, number, number][] = [
  [6.5, 1.25, 0.62, 6.5, 2.3],
  [6.0, 1.0, 0.62, 6.5, 2.3],
  [5.5, 8.0, 0.4, 5.5, 9.2],
  [5.7, 7.85, 0.4, 6.7, 8.3],
  [4.4, 3.75, 1.06, 4.4, 4.3],
  [5.8, 3.75, 1.06, 5.8, 4.3],
  [0.22, 1.75, 0.82, 0.95, 1.75],
];

// ---------------------------------------------------------------- main

export function generateHotel(seed: number, style?: HotelStyle): StageLayout {
  const rng = new Rng(seed);
  const st: HotelStyle = style ?? rng.fork('style').pick(['tokyo', 'miami'] as const);
  const p = HOTEL_PARAMS[st];
  const { top, bottom, W } = planHalves(p, rng.fork('plan'));
  const D = 4 * WALL + 2 * p.roomD + p.corridorW;
  const cell = 0.5;
  const cw = Math.round(W / cell);

  // Miami: one pair of neighbouring rooms in one area (the first of them on an even place, so both
  // doors sit at the ends of the pair) becomes the suite.
  let suitePick: { top: boolean; k: number } | null = null;
  if (st === 'miami') {
    const options: { top: boolean; k: number }[] = [];
    for (const [h, isTop] of [
      [top, true],
      [bottom, false],
    ] as const) {
      let k = 0;
      for (const count of h.areas) {
        for (let i = 0; i + 1 < count; i++) if ((k + i) % 2 === 0) options.push({ top: isTop, k: k + i });
        k += count;
      }
    }
    if (options.length) suitePick = rng.fork('suite').pick(options);
  }
  // The grid reaches past the building on the suite's side, for its bay.
  const bay = suitePick ? SUITE.bay : 0;
  const ch = Math.round((D + bay) / cell);
  const label = Grid.i16(cw, ch, cell, 0, suitePick?.top ? -bay : 0);
  label.data.fill(-1);
  const regions: Region[] = [];
  const portals: Portal[] = [];
  const rooms: HotelRoom[] = [];
  const lines: Rect[] = [];
  const niches: HotelNiche[] = [];
  const baths: Rect[] = [];

  const corridor: Rect = { x0: WALL, z0: 2 * WALL + p.roomD, x1: W - WALL, z1: 2 * WALL + p.roomD + p.corridorW };
  const furniture = furnish(st, p);
  const roomRng = rng.fork('rooms');
  // Tokyo: an upper floor over the street; Miami: a low floor, so the pool shows past the terrace.
  const floorNo = st === 'tokyo' ? roomRng.int(5, 15) : roomRng.int(2, 4);

  let suite: HotelSuite | null = null;
  const numberOf = (isTop: boolean, k: number) => floorNo * 100 + (isTop ? 1 + k : 51 + k);

  const layHalf = (h: HalfPlan, isTop: boolean) => {
    const z0 = isTop ? WALL : corridor.z1 + WALL;
    const z1 = z0 + p.roomD;
    let x = WALL;
    let k = 0;
    h.areas.forEach((count, a) => {
      for (let i = 0; i < count; i++) {
        if (i > 0) x += WALL;
        const isSuite = suitePick?.top === isTop && suitePick.k === k;
        const w = isSuite ? 2 * p.roomW + WALL : p.roomW;
        // The suite goes on out through the outer wall, over the terrace.
        const rect = { x0: x, z0: isSuite && isTop ? z0 - SUITE.bay : z0, x1: x + w, z1: isSuite && !isTop ? z1 + SUITE.bay : z1 };
        const id = regions.length;
        regions.push({ id, kind: 'room', poly: rectPoly(rect), ceiling: isSuite ? 2 * p.height : p.height });
        label.fillRect(rect.x0, rect.z0, rect.x1, rect.z1, id);
        if (isSuite) {
          // Keep one of the two doors, at either end.
          const right = roomRng.fork('suite').chance(0.5);
          suite = {
            region: id,
            index: right ? k + 1 : k,
            rect,
            top: isTop,
            mirror: right,
            number: numberOf(isTop, right ? k + 1 : k),
            door: SUITE.door,
            window: { u0: SUITE.window.u0, u1: SUITE.window.u1, sill: 0, head: 2 * p.height - 0.35 },
            items: [],
            seed: roomRng.int(0, 0x7fffffff),
            width: w,
            depth: p.roomD + SUITE.bay,
          };
          x += w;
          k += 2;
          i++;
          continue;
        }
        // Doors alternate along the corridor: left, right, left…
        const mirror = k % 2 === 1;
        const door: [number, number] = st === 'tokyo' ? [0, p.doorW] : [0.5, 0.5 + p.doorW];
        const win = st === 'tokyo' ? { u0: 1, u1: 2, sill: 0.85, head: 1.95 } : { u0: 0.5, u1: p.roomW - 0.5, sill: 0, head: 2.6 };
        rooms.push({
          region: id,
          index: k,
          rect,
          top: isTop,
          mirror,
          number: numberOf(isTop, k),
          door,
          window: win,
          items: furniture.items,
          seed: roomRng.int(0, 0x7fffffff),
        });
        x += p.roomW;
        k++;
      }
      if (a < h.areas.length - 1) {
        lines.push({ x0: x, z0, x1: x + h.thick, z1 });
        x += h.thick;
      }
    });
  };
  layHalf(top, true);
  layHalf(bottom, false);
  const corridorId = regions.length;
  regions.push({ id: corridorId, kind: 'corridor', poly: rectPoly(corridor), ceiling: p.height });
  label.fillRect(corridor.x0, corridor.z0, corridor.x1, corridor.z1, corridorId);

  // Walls: every cell no region claims, in the building; past it only the walls round the suite's bay.
  const wallHeight = label.like(Float32Array);
  const ring = suite ? (suite as HotelSuite).rect : null;
  for (let cz = 0; cz < label.h; cz++)
    for (let cx = 0; cx < label.w; cx++) {
      const i = label.idx(cx, cz);
      if (label.data[i] >= 0) continue;
      const z = label.wz(cz);
      const x = label.wx(cx);
      const inBuilding = z > 0 && z < D;
      const bayWall = ring && x > ring.x0 - WALL && x < ring.x1 + WALL && z > ring.z0 - WALL && z < ring.z1 + WALL;
      if (inBuilding || bayWall) wallHeight.data[i] = p.height;
    }
  const doorway = label.like(Uint8Array);

  const theSuite = suite as HotelSuite | null;
  const doorRooms: HotelRoom[] = theSuite ? [...rooms, theSuite] : rooms;
  // Room doors through the corridor wall.
  for (const r of doorRooms) {
    const a = roomToWorld(r, r.door[0], 0);
    const b = roomToWorld(r, r.door[1], 0);
    const x0 = Math.min(a.x, b.x);
    const x1 = Math.max(a.x, b.x);
    const wz0 = r.top ? r.rect.z1 : r.rect.z0 - WALL;
    doorway.fillRect(x0, wz0, x1, wz0 + WALL, 1);
    const normal = { x: 0, z: r.top ? -1 : 1 };
    portals.push({ id: portals.length, kind: 'door', a: corridorId, b: r.region, pos: { x: (x0 + x1) / 2, z: r.top ? r.rect.z1 : r.rect.z0 }, normal, width: p.doorW, height: p.doorH });
  }

  // Niches in the thicker lines, opening onto the corridor.
  const nicheRng = rng.fork('niches');
  for (const l of lines) {
    const inner = l.x1 - l.x0 - 2 * WALL;
    if (inner < 1 || !nicheRng.chance(st === 'tokyo' ? 0.8 : 0.9)) continue;
    const isTop = l.z1 <= corridor.z0;
    const depth = 1.5;
    const rect = isTop ? { x0: l.x0 + WALL, z0: corridor.z0 - depth, x1: l.x1 - WALL, z1: corridor.z0 } : { x0: l.x0 + WALL, z0: corridor.z1, x1: l.x1 - WALL, z1: corridor.z1 + depth };
    niches.push({ rect, normal: { x: 0, z: isTop ? 1 : -1 }, kind: st === 'tokyo' ? 'vending' : 'plant' });
    // The niche itself is open (no wall drawn), but the machine or planter in it blocks the floor.
    for (let z = label.cz(rect.z0 + 0.01); z <= label.cz(rect.z1 - 0.01); z++)
      for (let x = label.cx(rect.x0 + 0.01); x <= label.cx(rect.x1 - 0.01); x++) wallHeight.set(x, z, 0);
  }

  // ---------- masks
  const walkable = label.like(Uint8Array);
  const occluder = label.like(Uint8Array);
  const ground = label.like(Uint8Array);
  for (let i = 0; i < walkable.data.length; i++) {
    const inNiche = label.data[i] < 0 && wallHeight.data[i] === 0;
    const blocked = (wallHeight.data[i] > 0 && !doorway.data[i]) || inNiche;
    walkable.data[i] = blocked ? 0 : 1;
    occluder.data[i] = wallHeight.data[i] > 0 && !doorway.data[i] ? 1 : 0;
    ground.data[i] = blocked ? Ground.None : Ground.Carpet;
  }

  // Furniture blocks the floor; the bath is a solid block (wall to the ceiling).
  for (const r of rooms) {
    const blockLocal = (u0: number, u1: number, v0: number, v1: number) => {
      const w = localRect(r, u0, u1, v0, v1);
      walkable.fillRect(w.x0, w.z0, w.x1, w.z1, 0);
    };
    for (const [u0, u1, v0, v1] of furniture.block) blockLocal(u0, u1, v0, v1);
    if (furniture.bath) {
      const [u0, u1, v0, v1] = furniture.bath;
      const w = localRect(r, u0, u1, v0, v1);
      baths.push(w);
      blockLocal(u0, u1, v0, v1);
      occluder.fillRect(w.x0, w.z0, w.x1, w.z1, 1);
      ground.fillRect(w.x0, w.z0, w.x1, w.z1, Ground.None);
    }
  }
  if (theSuite) {
    const blockLocal = (u0: number, u1: number, v0: number, v1: number) => {
      const w = localRect(theSuite, u0, u1, v0, v1);
      walkable.fillRect(w.x0, w.z0, w.x1, w.z1, 0);
    };
    for (const [u0, u1, v0, v1] of SUITE_BLOCK) blockLocal(u0, u1, v0, v1);
    // The pit's sofa (its back half), its table; the jacuzzi deck.
    const pit = SUITE.pit;
    const spa = SUITE.spa;
    for (let cu = 0; cu < theSuite.width - 1e-6; cu += cell)
      for (let cv = SUITE.loftV; cv < theSuite.depth - 1e-6; cv += cell) {
        const u = cu + cell / 2;
        const v = cv + cell / 2;
        const r = Math.hypot(u - pit.u, v - pit.v);
        const sofa = v < pit.v && r > pit.seat - 0.1 && r < pit.r;
        const table = r < pit.table + 0.2;
        const deck = Math.hypot(u, v - theSuite.depth) < spa.r + 0.15;
        if (sofa || table || deck) blockLocal(cu, cu + cell, cv, cv + cell);
      }
    // The stair: newel, cut corners and the palm's quarter blocked, a ring round it but for the foot
    // and the landing.
    const st = SUITE.stair;
    for (let cu = st.u - 2; cu < st.u + 2 - 1e-6; cu += cell)
      for (let cv = st.v - 2; cv < st.v + 2 - 1e-6; cv += cell) {
        const du = cu + cell / 2 - st.u;
        const dv = cv + cell / 2 - st.v;
        const m = Math.max(Math.abs(du), Math.abs(dv));
        let block: boolean;
        if (m > st.r) block = !(du < -st.r && dv > 0 && dv < 1) && !(dv < -st.r && du > 0 && du < 1);
        else block = m < 0.5 || (Math.abs(du) > 1 && Math.abs(dv) > 1) || (du < 0 && dv < 0);
        if (block) blockLocal(cu, cu + cell, cv, cv + cell);
      }
  }
  for (let i = 0; i < walkable.data.length; i++) if (!walkable.data[i]) ground.data[i] = Ground.None;
  if (labelComponents(walkable).sizes.length !== 1) throw new GenerationError('hotel floor split');

  // ---------- entrance at one end of the corridor, exit at the other
  const flip = rng.fork('ends').chance(0.5);
  const zc = (corridor.z0 + corridor.z1) / 2;
  const inward = { x: flip ? -1 : 1, z: 0 };
  const startX = flip ? W - WALL : WALL;
  const endX = flip ? WALL : W - WALL;
  const entrancePos = { x: startX, z: zc };
  const spawnPos = { x: startX + inward.x * 1.5, z: zc };
  portals.push({ id: portals.length, kind: 'entrance', a: -1, b: corridorId, pos: entrancePos, normal: inward, width: 1.5, height: p.doorH });
  const exitPos = { x: endX, z: zc };
  const exitApproach = { x: endX - inward.x * 0.75, z: zc };
  portals.push({ id: portals.length, kind: 'exit', a: corridorId, b: -1, pos: exitPos, normal: inward, width: 1.5, height: p.doorH });

  // ---------- key parts: on the bed, the desk or a table of three random rooms
  const spotsOf = (r: HotelRoom, list: [number, number, number, number, number][]) =>
    list.map(([su, sv, on, pu, pv]) => ({ region: r.region, show: roomToWorld(r, su, sv), on, pos: roomToWorld(r, pu, pv) }));
  const spots = [...rooms.flatMap((r) => spotsOf(r, KEY_SPOTS[st])), ...(theSuite ? spotsOf(theSuite, SUITE_KEY_SPOTS) : [])];
  const keys = placeKeysOnSpots(walkable, spots, spawnPos, rng.fork('keys'), [
    ...portals.filter((q) => q.kind === 'door').map((q) => ({ p: q.pos, r: 1.1 })),
    { p: spawnPos, r: 3 },
    { p: exitApproach, r: 3 },
  ]);

  return {
    theme: 'hotel',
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
      exit: { pos: exitPos, angle: dirToAngle({ x: -inward.x, z: 0 }) },
      exitApproach,
      keys,
    },
    extra: { style: st, params: p, rooms, suite: theSuite, corridor, lines, niches, wallHeight, doorway, doorHeight: p.doorH, baths } satisfies HotelExtra as unknown as Record<string, unknown>,
  };
}
