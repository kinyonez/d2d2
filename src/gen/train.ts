import { Grid, labelComponents } from '../core/grid';
import { Rng } from '../core/rng';
import { placeKeysOnSpots, type KeySpot } from './keys';
import { GenerationError } from './palace';
import { Ground, buildGraph, dirToAngle, rectPoly, type Portal, type Rect, type Region, type StageLayout, type Vec2 } from './types';

/**
 * Train generator: a train of 7–12 cars coupled end to end, walked through from the first car to the
 * last. The cars run along +x; each one's end walls have a doorway on the centre line, joined to the
 * next car's by a short gangway. The entrance door is in the end wall of the first car, the exit in
 * the end wall of the last. Key parts lie in three different cars, one in each.
 *
 * Two styles:
 * - Orient Express (the Wagons-Lits cars of the 1920s–30s as they ran until 2009): first- and
 *   second-class sleeping cars (a side corridor, compartments with a sofa bed or bunks, a table under
 *   the window and a marquetry washstand), and one each of a dining car (a galley at one end, tables
 *   for four and for two), a bar car (a counter, a baby grand, tub chairs) and a lounge car
 *   (armchairs in facing pairs, a sofa, a writing desk). Outside: green forest and mountains.
 * - New York subway, 1980s: steel cars with long benches down both sides between four pairs of side
 *   doors, poles and straps, the motorman's cab in one corner, every surface sprayed with graffiti.
 *   Outside: the tunnel.
 *
 * Everything is laid out in whole decimetres (the grid's cell), in car-local coordinates: u along the
 * car from its first end wall (0..length), v across it from the north side wall (0..WIDTH).
 */

export type TrainStyle = 'orient' | 'subway';
export const TRAIN_STYLES: readonly TrainStyle[] = ['orient', 'subway'];

export type CarKind = 'sleeper1' | 'sleeper2' | 'dining' | 'bar' | 'lounge' | 'subway';

/** Interior width of a car (v), in decimetres. */
export const CAR_W = 28;
/** Cell size, metres (one decimetre). */
export const TRAIN_CELL = 0.1;
/** Side wall (one cell, z) and end wall (x) thickness, decimetres. */
const SIDE = 1;
const END = 2;
/** Gangway between two cars (x), and the doorway through the end walls (z), decimetres. */
const GANGWAY = 8;
const DOORWAY = 8;

export interface TrainParams {
  /** Car interior length, decimetres. */
  length: number;
  /** Height of the side walls up to the cornice, and of the roof at the centre line (metres). */
  sideHeight: number;
  roofHeight: number;
  cars: [number, number];
}

export const TRAIN_PARAMS: Record<TrainStyle, TrainParams> = {
  orient: { length: 190, sideHeight: 2.12, roofHeight: 2.62, cars: [7, 12] },
  subway: { length: 176, sideHeight: 2.02, roofHeight: 2.36, cars: [7, 12] },
};

/**
 * A piece of furniture or fitting in car-local decimetres: `h` is the height of its top (metres; what
 * a key part lies on), `face` the way its front looks. Blocking items keep the player off the floor
 * under them; `solid` ones (the toilet, the galley) are walls to the ceiling.
 */
export interface TrainItem {
  kind: string;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  h: number;
  face: 'u+' | 'u-' | 'v+' | 'v-';
  block: boolean;
  solid?: boolean;
  /** Variant: compartment number, mirrored layout, the colour pick… */
  n?: number;
}

/** A full-height wall inside a car (compartment partitions, the corridor wall), car-local decimetres. */
export interface TrainWall {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/** A doorway in an inner wall: an open sliding door, drawn by the builder. */
export interface TrainDoor {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** The compartment it opens into (the sleeping cars' numbers). */
  n: number;
}

export interface TrainCar {
  index: number;
  kind: CarKind;
  region: number;
  /** World x of u = 0 (metres). */
  x0: number;
  /** Interior length, decimetres. */
  length: number;
  items: TrainItem[];
  walls: TrainWall[];
  doors: TrainDoor[];
  /** Subway: side door centres (u, decimetres), the same on both sides. */
  sideDoors: number[];
  /** Car number painted on it (subway) or its Wagons-Lits number. */
  number: number;
  seed: number;
}

export interface TrainExtra {
  style: TrainStyle;
  params: TrainParams;
  cars: TrainCar[];
  /** World z of the north (v = 0) and south (v = CAR_W) inner wall faces. */
  z0: number;
  z1: number;
  /** World z of the centre line (gangway doorways). */
  zc: number;
  /** Gangways: world rectangles between the end walls. */
  gangways: Rect[];
  /** Sleeping cars: the side the corridor is on (always the south side, v 19..28). */
  corridorV: [number, number];
}

const d = (n: number) => n * TRAIN_CELL;

/** World point for car-local decimetres (u, v). */
export function carToWorld(extra: TrainExtra, car: TrainCar, u: number, v: number): Vec2 {
  return { x: car.x0 + d(u), z: extra.z0 + d(v) };
}

export function carRect(extra: TrainExtra, car: TrainCar, u0: number, u1: number, v0: number, v1: number): Rect {
  return { x0: car.x0 + d(Math.min(u0, u1)), x1: car.x0 + d(Math.max(u0, u1)), z0: extra.z0 + d(Math.min(v0, v1)), z1: extra.z0 + d(Math.max(v0, v1)) };
}

/** World direction for a local face. */
export function trainFace(face: TrainItem['face']): Vec2 {
  switch (face) {
    case 'u+':
      return { x: 1, z: 0 };
    case 'u-':
      return { x: -1, z: 0 };
    case 'v+':
      return { x: 0, z: 1 };
    default:
      return { x: 0, z: -1 };
  }
}

/** Where a key part may lie: [u, v] of the part, the top it lies on, [u, v] of the floor to stand on. */
type Spot = [number, number, number, number, number];

interface Furnished {
  items: TrainItem[];
  walls: TrainWall[];
  doors: TrainDoor[];
  spots: Spot[];
  sideDoors: number[];
}

// ---------------------------------------------------------------- Orient Express

/** First and second class compartment interior lengths (decimetres) and how many fit. */
const COMPARTMENT: Record<'sleeper1' | 'sleeper2', { len: number; n: number }> = {
  sleeper1: { len: 22, n: 6 },
  sleeper2: { len: 17, n: 8 },
};
/** Corridor wall of the sleeping cars, and the corridor. */
const CORRIDOR_WALL: [number, number] = [18, 19];
const VESTIBULE = 12;

function sleeper(kind: 'sleeper1' | 'sleeper2'): Furnished {
  const items: TrainItem[] = [];
  const walls: TrainWall[] = [];
  const doors: TrainDoor[] = [];
  const spots: Spot[] = [];
  const it = (k: string, u0: number, u1: number, v0: number, v1: number, h: number, face: TrainItem['face'], block = true, n?: number) =>
    items.push({ kind: k, u0: Math.min(u0, u1), u1: Math.max(u0, u1), v0, v1, h, face, block, ...(n !== undefined ? { n } : {}) });
  // Toilet at the first end, beside the vestibule, its door facing it.
  it('toilet', VESTIBULE, VESTIBULE + 10, 0, CORRIDOR_WALL[1], 2.2, 'u-', true);
  items[items.length - 1].solid = true;
  const { len, n } = COMPARTMENT[kind];
  let u = VESTIBULE + 10;
  const doorAt: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    walls.push({ u0: u, u1: u + 1, v0: 0, v1: CORRIDOR_WALL[0] });
    const a0 = u + 1;
    const mirror = k % 2 === 1;
    // Compartment-local a (0..len from the near partition, mirrored every other one so the doors pair up).
    const A = (a: number) => (mirror ? a0 + len - a : a0 + a);
    const box = (k2: string, a0_: number, a1_: number, v0: number, v1: number, h: number, face: 'a+' | 'a-' | 'v+' | 'v-', block = true) => {
      const f: TrainItem['face'] = face === 'a+' ? (mirror ? 'u-' : 'u+') : face === 'a-' ? (mirror ? 'u+' : 'u-') : face;
      it(k2, A(a0_), A(a1_), v0, v1, h, f, block, k * 2 + (mirror ? 1 : 0));
    };
    const spot = (a: number, v: number, on: number, sa: number, sv: number) => spots.push([A(a), v, on, A(sa), sv]);
    if (kind === 'sleeper1') {
      // Sofa (made up as a bed at night) along the partition, a table under the window, the
      // washstand cabinet in the far corner, an armchair beside it.
      box('sofa', 0, 7, 0, 18, 0.5, 'a+');
      box('table', 7, 13, 0, 4, 0.73, 'v+');
      box('washstand', 16, 22, 0, 6, 0.86, 'a-');
      box('armchair', 16, 22, 7, 13, 0.46, 'a-');
      box('rack', 0, 7, 0, 18, 1.95, 'a+', false);
      // Coat hooks on the far partition, clear of the armchair: where the passenger's things are.
      box('hooks', 21, 22, 13, 18, 1.8, 'a-', false);
      spot(3.5, 9.5, 0.5, 11.5, 9.5);
      spot(10, 2, 0.73, 11.5, 7.5);
      spot(19, 2.5, 0.86, 12.5, 8.5);
      spot(19, 10, 0.46, 12.5, 10.5);
      doorAt.push([A(8), A(16)]);
    } else {
      // Bunks along the partition, a fold-down table, a small washstand in the corner.
      box('bunks', 0, 7, 0, 18, 0.48, 'a+');
      box('table', 7, 12, 0, 4, 0.73, 'v+');
      box('washstand', 12, 17, 0, 5, 0.86, 'a-');
      box('hooks', 16, 17, 9, 17, 1.8, 'a-', false);
      spot(3.5, 9.5, 0.48, 11.5, 9.5);
      spot(9.5, 2, 0.73, 11.5, 7.5);
      spot(14.5, 2.5, 0.86, 12.5, 8.5);
      doorAt.push([A(8), A(16)]);
    }
    u = a0 + len;
  }
  walls.push({ u0: u, u1: u + 1, v0: 0, v1: CORRIDOR_WALL[0] });
  const end = u + 1;
  // Corridor wall with the compartment doorways cut out.
  const cuts = doorAt.map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as [number, number]).sort((p, q) => p[0] - q[0]);
  let w = VESTIBULE + 10;
  cuts.forEach(([a, b], k) => {
    if (a > w) walls.push({ u0: w, u1: a, v0: CORRIDOR_WALL[0], v1: CORRIDOR_WALL[1] });
    doors.push({ u0: a, u1: b, v0: CORRIDOR_WALL[0], v1: CORRIDOR_WALL[1], n: k + 1 });
    w = b;
  });
  if (end > w) walls.push({ u0: w, u1: end, v0: CORRIDOR_WALL[0], v1: CORRIDOR_WALL[1] });
  // The attendant's corner by the far vestibule: a cabinet with the samovar.
  it('samovar', end, end + 6, 0, 6, 0.9, 'v+');
  spots.push([end + 3, 3, 0.9, end + 3.5, 10.5]);
  // Fold-down seats along the corridor windows (drawn folded up, not blocking).
  for (let k = 0; k < n; k += 2) it('flapSeat', VESTIBULE + 14 + k * (len + 1), VESTIBULE + 18 + k * (len + 1), 27, 28, 0.5, 'v-', false);
  return { items, walls, doors, spots, sideDoors: [] };
}

function dining(L: number): Furnished {
  const items: TrainItem[] = [];
  const spots: Spot[] = [];
  const it = (k: string, u0: number, u1: number, v0: number, v1: number, h: number, face: TrainItem['face'], block = true, n?: number) =>
    items.push({ kind: k, u0, u1, v0, v1, h, face, block, ...(n !== undefined ? { n } : {}) });
  // The galley at the first end, with a corridor past it.
  const galley = VESTIBULE + 40;
  it('galley', VESTIBULE, galley, 0, CORRIDOR_WALL[1], 2.2, 'u+');
  items[0].solid = true;
  // A pantry space past the galley, where its corridor opens into the saloon aisle.
  const bays = Math.floor((L - VESTIBULE - galley - 10) / 18);
  const start = L - VESTIBULE - bays * 18;
  for (let b = 0; b < bays; b++) {
    const u0 = start + b * 18;
    // A table for four on the north side, for two on the south; chairs facing across each table.
    it('chair', u0, u0 + 5, 1, 9, 0.47, 'u+', true, b);
    it('diningTable', u0 + 5, u0 + 13, 0, 9, 0.76, 'v+', true, 4);
    it('chair', u0 + 13, u0 + 18, 1, 9, 0.47, 'u-', true, b);
    it('chair', u0, u0 + 5, 21, 27, 0.47, 'u+', true, b);
    it('diningTable', u0 + 5, u0 + 13, 21, 28, 0.76, 'v-', true, 2);
    it('chair', u0 + 13, u0 + 18, 21, 27, 0.47, 'u-', true, b);
    spots.push([u0 + 9, 7, 0.76, u0 + 9.5, 14.5], [u0 + 9, 23, 0.76, u0 + 9.5, 15.5]);
  }
  return { items, walls: [], doors: [], spots, sideDoors: [] };
}

function bar(L: number): Furnished {
  const items: TrainItem[] = [];
  const spots: Spot[] = [];
  const it = (k: string, u0: number, u1: number, v0: number, v1: number, h: number, face: TrainItem['face'], block = true, n?: number) =>
    items.push({ kind: k, u0, u1, v0, v1, h, face, block, ...(n !== undefined ? { n } : {}) });
  // Counter along the north side with the bottles behind it, stools in front.
  const cEnd = VESTIBULE + 38;
  it('backBar', VESTIBULE, cEnd, 0, 4, 1.0, 'v+');
  it('barFloor', VESTIBULE, cEnd, 4, 9, 0, 'v+');
  it('counter', VESTIBULE, cEnd, 9, 14, 1.08, 'v+');
  for (let s = 0; s < 5; s++) {
    const c = VESTIBULE + 8 + s * 7;
    it('stool', c - 2, c + 2, 15, 19, 0.74, 'v-');
    if (s < 4) spots.push([c + 3.5, 12.5, 1.08, c + 3.5, 22.5]);
  }
  // The baby grand, its keyboard towards the counter, and its bench.
  const p0 = cEnd + 6;
  it('pianoBench', cEnd + 1, p0 - 1, 3, 11, 0.5, 'u-');
  it('piano', p0, p0 + 20, 0, 15, 1.0, 'u-');
  spots.push([p0 + 12, 11, 1.0, p0 + 12.5, 19.5]);
  // Tub chairs either side of small round tables, both sides of the aisle.
  const g0 = p0 + 26;
  const groups = Math.floor((L - VESTIBULE - g0) / 24);
  for (let g = 0; g < groups; g++) {
    const u0 = g0 + g * 24;
    for (const [v0, v1, face] of [
      [0, 8, 'v+'],
      [20, 28, 'v-'],
    ] as const) {
      it('tubChair', u0 + 1, u0 + 8, v0, v1, 0.45, 'u+');
      it('roundTable', u0 + 9, u0 + 15, v0 + 1, v1 - 1, 0.62, face);
      it('tubChair', u0 + 16, u0 + 23, v0, v1, 0.45, 'u-');
      const vt = (v0 + v1) / 2;
      const sv = face === 'v+' ? 11.5 : 16.5;
      spots.push([u0 + 12, vt, 0.62, u0 + 12.5, sv], [u0 + 4.5, vt, 0.45, u0 + 4.5, sv]);
    }
  }
  return { items, walls: [], doors: [], spots, sideDoors: [] };
}

function lounge(L: number, rng: Rng): Furnished {
  const items: TrainItem[] = [];
  const spots: Spot[] = [];
  const it = (k: string, u0: number, u1: number, v0: number, v1: number, h: number, face: TrainItem['face'], block = true, n?: number) =>
    items.push({ kind: k, u0, u1, v0, v1, h, face, block, ...(n !== undefined ? { n } : {}) });
  const bays = 6;
  const sofaBay = rng.int(1, bays - 2);
  const b0 = VESTIBULE + 2;
  for (let b = 0; b < bays; b++) {
    const u0 = b0 + b * 24;
    for (const north of [true, false]) {
      const [v0, v1] = north ? [0, 8] : [20, 28];
      const face = north ? 'v+' : 'v-';
      const sv = north ? 12.5 : 15.5;
      if (north && b === sofaBay) {
        // A sofa against the wall, a low table in front of it.
        it('sofa', u0 + 1, u0 + 23, 0, 8, 0.45, 'v+');
        it('coffeeTable', u0 + 8, u0 + 16, 8, 12, 0.45, 'v+');
        spots.push([u0 + 5, 4.5, 0.45, u0 + 4.5, 15.5], [u0 + 12, 10, 0.45, u0 + 12.5, 15.5], [u0 + 19, 4.5, 0.45, u0 + 19.5, 15.5]);
        continue;
      }
      it('armchair', u0 + 1, u0 + 8, v0, v1, 0.46, 'u+');
      it('coffeeTable', u0 + 9, u0 + 15, north ? v0 + 1 : v0 + 2, north ? v1 - 2 : v1 - 1, 0.5, face);
      it('armchair', u0 + 16, u0 + 23, v0, v1, 0.46, 'u-');
      const vt = north ? 3.5 : 24.5;
      spots.push([u0 + 12, vt, 0.5, u0 + 12.5, sv], [u0 + 4.5, (v0 + v1) / 2, 0.46, u0 + 4.5, sv]);
    }
  }
  // A writing desk and a palm at the far end.
  const e = b0 + bays * 24;
  it('desk', e + 4, L - VESTIBULE - 1, 0, 6, 0.76, 'v+');
  spots.push([e + 9, 3, 0.76, e + 9.5, 10.5]);
  it('palm', L - VESTIBULE - 6, L - VESTIBULE, 22, 28, 0.6, 'v-');
  return { items, walls: [], doors: [], spots, sideDoors: [] };
}

// ---------------------------------------------------------------- New York subway

/** Side door centres of a 60-foot car (decimetres from the first end wall), and the door width. */
export const SUBWAY_DOORS = [22, 66, 110, 154];
export const SUBWAY_DOOR_W = 13;
const BENCH = 5;

function subway(L: number, cabAtStart: boolean, cabNorth: boolean): Furnished {
  const items: TrainItem[] = [];
  const spots: Spot[] = [];
  const it = (k: string, u0: number, u1: number, v0: number, v1: number, h: number, face: TrainItem['face'], block = true, n?: number) =>
    items.push({ kind: k, u0, u1, v0, v1, h, face, block, ...(n !== undefined ? { n } : {}) });
  // The motorman's cab in one corner (a steel booth with a door), full height.
  const cab: [number, number, number, number] = [cabAtStart ? 0 : L - 9, cabAtStart ? 9 : L, cabNorth ? 0 : CAR_W - 9, cabNorth ? 9 : CAR_W];
  it('cab', cab[0], cab[1], cab[2], cab[3], 2.0, cabAtStart ? 'u+' : 'u-');
  items[0].solid = true;
  // Benches along both walls between the door pairs; a pole at each end of a bench and down the aisle.
  const edges = [0, ...SUBWAY_DOORS.flatMap((c) => [c - SUBWAY_DOOR_W / 2, c + SUBWAY_DOOR_W / 2]), L];
  for (let s = 0; s < edges.length; s += 2) {
    const a = edges[s] + (s === 0 ? 2 : 3);
    const b = edges[s + 1] - (s + 1 === edges.length - 1 ? 2 : 3);
    for (const north of [true, false]) {
      let u0 = a;
      let u1 = b;
      // Short of the cab.
      if (north === cabNorth) {
        if (cabAtStart && u0 < cab[1]) u0 = cab[1] + 1;
        if (!cabAtStart && u1 > cab[0]) u1 = cab[0] - 1;
      }
      if (u1 - u0 < 6) continue;
      const [v0, v1] = north ? [0, BENCH] : [CAR_W - BENCH, CAR_W];
      it('bench', Math.round(u0), Math.round(u1), v0, v1, 0.43, north ? 'v+' : 'v-', true, north ? 0 : 1);
      // Key spots along the seat, from the aisle in front.
      const seat = north ? 2.5 : CAR_W - 2.5;
      const stand = north ? 8.5 : CAR_W - 8.5;
      for (let u = Math.ceil(u0) + 3; u <= u1 - 3; u += 6) spots.push([u, seat, 0.43, u + 0.5, stand]);
    }
  }
  // Poles: centre of every door pair, in the aisle.
  for (const c of SUBWAY_DOORS) it('pole', c, c + 1, 13, 14, 2.3, 'v+');
  return { items, walls: [], doors: [], spots, sideDoors: SUBWAY_DOORS };
}

// ---------------------------------------------------------------- main

function orientOrder(n: number, rng: Rng): CarKind[] {
  const kinds = new Array<CarKind>(n);
  // The dining, bar and lounge cars somewhere in the middle of the train (never at either end)…
  const middle = rng.shuffle(Array.from({ length: n - 2 }, (_, i) => i + 1)).slice(0, 3);
  rng.shuffle(['dining', 'bar', 'lounge'] as CarKind[]).forEach((k, j) => (kinds[middle[j]] = k));
  // …sleeping cars of either class in the rest, at least one of each.
  const rest = rng.shuffle(Array.from({ length: n }, (_, i) => i).filter((i) => !kinds[i]));
  rest.forEach((i, j) => (kinds[i] = j === 0 ? 'sleeper1' : j === 1 ? 'sleeper2' : rng.chance(0.5) ? 'sleeper1' : 'sleeper2'));
  return kinds;
}

export function generateTrain(seed: number, style?: TrainStyle): StageLayout {
  const rng = new Rng(seed);
  const st: TrainStyle = style ?? rng.fork('style').pick(TRAIN_STYLES);
  const p = TRAIN_PARAMS[st];
  const n = rng.int(p.cars[0], p.cars[1]);
  const kinds = st === 'orient' ? orientOrder(n, rng.fork('order')) : new Array<CarKind>(n).fill('subway');
  const L = p.length;
  const pitch = L + 2 * END + GANGWAY;
  const gw = END + n * L + (n - 1) * (2 * END + GANGWAY) + END;
  const gh = SIDE + CAR_W + SIDE;
  const cell = TRAIN_CELL;
  const label = Grid.i16(gw, gh, cell);
  label.data.fill(-1);
  const walkable = label.like(Uint8Array);
  const occluder = label.like(Uint8Array);
  const ground = label.like(Uint8Array);
  const regions: Region[] = [];
  const portals: Portal[] = [];
  const cars: TrainCar[] = [];
  const gangways: Rect[] = [];
  const z0 = d(SIDE);
  const z1 = d(SIDE + CAR_W);
  const zc = d(SIDE + CAR_W / 2);
  const extra: TrainExtra = { style: st, params: p, cars, z0, z1, zc, gangways, corridorV: [CORRIDOR_WALL[1], CAR_W] };
  const carRng = rng.fork('cars');
  const firstNumber = st === 'orient' ? carRng.int(3300, 4100) : carRng.int(6000, 9400);
  // Cell-exact fills (integers in decimetres).
  const fill = (g: Grid<Uint8Array> | Grid<Int16Array>, x0: number, x1: number, y0: number, y1: number, v: number) => {
    for (let z = Math.max(0, y0); z < Math.min(gh, y1); z++) for (let x = Math.max(0, x0); x < Math.min(gw, x1); x++) g.data[z * gw + x] = v;
  };
  const floor = st === 'orient' ? Ground.Carpet : Ground.StoneFloor;
  const keySpots: KeySpot[] = [];

  for (let i = 0; i < n; i++) {
    const cx0 = END + i * pitch; // grid x of u = 0
    const region = regions.length;
    const car: TrainCar = {
      index: i,
      kind: kinds[i],
      region,
      x0: d(cx0),
      length: L,
      items: [],
      walls: [],
      doors: [],
      sideDoors: [],
      number: st === 'orient' ? firstNumber + carRng.int(0, 60) * 7 + i : firstNumber + i * 3 + carRng.int(0, 2),
      seed: carRng.int(0, 0x7fffffff),
    };
    const cr = new Rng(car.seed);
    const f =
      kinds[i] === 'sleeper1' || kinds[i] === 'sleeper2'
        ? sleeper(kinds[i] as 'sleeper1')
        : kinds[i] === 'dining'
          ? dining(L)
          : kinds[i] === 'bar'
            ? bar(L)
            : kinds[i] === 'lounge'
              ? lounge(L, cr)
              : subway(L, cr.chance(0.5), cr.chance(0.5));
    car.items = f.items;
    car.walls = f.walls;
    car.doors = f.doors;
    car.sideDoors = f.sideDoors;
    cars.push(car);
    const rect = carRect(extra, car, 0, L, 0, CAR_W);
    regions.push({ id: region, kind: 'room', poly: rectPoly(rect), ceiling: p.roofHeight });
    fill(label, cx0, cx0 + L, SIDE, SIDE + CAR_W, region);
    fill(walkable, cx0, cx0 + L, SIDE, SIDE + CAR_W, 1);
    fill(ground, cx0, cx0 + L, SIDE, SIDE + CAR_W, floor);
    for (const w of f.walls) {
      fill(walkable, cx0 + w.u0, cx0 + w.u1, SIDE + w.v0, SIDE + w.v1, 0);
      fill(occluder, cx0 + w.u0, cx0 + w.u1, SIDE + w.v0, SIDE + w.v1, 1);
    }
    for (const it of f.items) {
      if (!it.block) continue;
      fill(walkable, cx0 + it.u0, cx0 + it.u1, SIDE + it.v0, SIDE + it.v1, 0);
      if (it.solid) fill(occluder, cx0 + it.u0, cx0 + it.u1, SIDE + it.v0, SIDE + it.v1, 1);
    }
    // Key spots of this car, in world space.
    keySpots.push(
      ...f.spots.map(([su, sv, on, pu, pv]) => ({
      region,
      show: carToWorld(extra, car, su, sv),
      on,
        pos: carToWorld(extra, car, pu, pv),
      })),
    );
  }

  // Walls: everything outside the car interiors, except the gangways and their doorways.
  const dz0 = SIDE + CAR_W / 2 - DOORWAY / 2;
  for (let i = 0; i + 1 < n; i++) {
    const gx0 = END + i * pitch + L; // the end wall of car i
    const gx1 = gx0 + 2 * END + GANGWAY;
    const region = regions.length;
    const rect = { x0: d(gx0), x1: d(gx1), z0: d(dz0), z1: d(dz0 + DOORWAY) };
    gangways.push({ x0: d(gx0 + END), x1: d(gx1 - END), z0: rect.z0, z1: rect.z1 });
    regions.push({ id: region, kind: 'corridor', poly: rectPoly(rect), ceiling: 2.1 });
    fill(label, gx0, gx1, dz0, dz0 + DOORWAY, region);
    fill(walkable, gx0, gx1, dz0, dz0 + DOORWAY, 1);
    fill(ground, gx0, gx1, dz0, dz0 + DOORWAY, Ground.StoneFloor);
    const normal = { x: 1, z: 0 };
    portals.push({ id: portals.length, kind: 'opening', a: cars[i].region, b: region, pos: { x: d(gx0), z: zc }, normal, width: d(DOORWAY), height: 2 });
    portals.push({ id: portals.length, kind: 'opening', a: region, b: cars[i + 1].region, pos: { x: d(gx1), z: zc }, normal, width: d(DOORWAY), height: 2 });
  }
  for (let i = 0; i < walkable.data.length; i++) {
    if (label.data[i] < 0) occluder.data[i] = 1;
    if (!walkable.data[i]) ground.data[i] = Ground.None;
  }
  // Slivers of floor shut in by the furniture (under a chair, behind a table) are not floor.
  const comps = labelComponents(walkable);
  const main = comps.sizes.indexOf(Math.max(...comps.sizes));
  for (let i = 0; i < walkable.data.length; i++)
    if (walkable.data[i] && comps.labels[i] !== main) {
      walkable.data[i] = 0;
      ground.data[i] = Ground.None;
    }
  if (comps.sizes[main] < walkable.data.length * 0.3) throw new GenerationError('train floor split');

  // Entrance in the first car's end wall, exit in the last car's.
  const W = d(gw);
  const inward = { x: 1, z: 0 };
  const entrancePos = { x: d(END), z: zc };
  // The first Orient Express car is a sleeping car, the toilet straight ahead of its door: the player
  // starts beside the door, in line with the side corridor, looking down it.
  const spawnPos = { x: d(END) + 1.05, z: st === 'orient' ? z0 + d((CORRIDOR_WALL[1] + CAR_W) / 2) : zc };
  const exitPos = { x: W - d(END), z: zc };
  const exitApproach = { x: W - d(END) - 0.75, z: zc };
  portals.push({ id: portals.length, kind: 'entrance', a: -1, b: cars[0].region, pos: entrancePos, normal: inward, width: 1.2, height: 2.1 });
  portals.push({ id: portals.length, kind: 'exit', a: cars[n - 1].region, b: -1, pos: exitPos, normal: inward, width: 1.2, height: 2.1 });

  // Key parts: one in each of three different cars, on a seat, a bed, a table or a counter.
  const keys = placeKeysOnSpots(walkable, keySpots, spawnPos, rng.fork('keys'), [
    { p: spawnPos, r: 3 },
    { p: exitApproach, r: 3 },
  ]);

  return {
    theme: 'train',
    seed,
    bounds: { x0: 0, z0: 0, x1: W, z1: d(gh) },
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
      exit: { pos: exitPos, angle: dirToAngle({ x: -1, z: 0 }) },
      exitApproach,
      keys,
    },
    extra: extra as unknown as Record<string, unknown>,
  };
}
