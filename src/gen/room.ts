import { Grid } from '../core/grid';
import { Ground, buildGraph, dirToAngle, type Portal, type Rect, type Region, type StageLayout, type Vec2 } from './types';

/**
 * The room at the end of normal mode: a one-room flat, laid out from a draw.io floor plan (no
 * longer in the repo; its coordinates are copied here, in draw.io units). Not generated: the same
 * room every run. The player comes in at the front door (玄関), walks down the hall into the
 * living room, and the ending starts in front of the desk, whose display shows this game.
 *
 * Drawing units become metres at SCALE (the bed's 184 units are about 2.1 m); x stays x, the
 * drawing's y (down the page) becomes z, so the page's top is north. The walls are the drawn lines'
 * inner faces: everything outside the two floor polygons is wall, storage or outdoors.
 */

export const SCALE = 0.0115;
const OX = 140;
const OY = 120;
const CELL = 0.05;
export const ROOM_HEIGHT = 2.4;
export const DOOR_HEAD = 2.0;
/** The player is narrower here: the gaps round the bed and the sofa are under half a metre. */
export const ROOM_PLAYER_RADIUS = 0.17;

/** Drawing units → world metres. */
export const wx = (x: number) => (x - OX) * SCALE;
export const wz = (y: number) => (y - OY) * SCALE;
/**
 * The hall's north wall. The drawing has it at y = 270 (a 0.69 m hall); it is moved north into
 * the bathroom, with the kitchen wall beside it, so the hall is 0.92 m wide.
 */
const HN = 250;
const HALL_MID = (HN + 330) / 2;
const P = (x: number, y: number): Vec2 => ({ x: wx(x), z: wz(y) });
const R = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0: wx(x0), z0: wz(y0), x1: wx(x1), z1: wz(y1) });

/** Floor outlines (drawing units). */
const HALL: [number, number][] = [
  [160, HN],
  [160, 330],
  [380, 330],
  [380, HN],
];
const LIVING: [number, number][] = [
  [380, HN],
  [380, 410],
  [160, 410],
  [160, 600],
  [230, 600],
  [230, 650],
  [280, 650],
  [280, 690],
  [380, 690],
  [380, 650],
  [390, 650],
  [390, 690],
  [550, 690],
  [550, 630],
  [600, 630],
  [600, 210],
  [500, 210],
  [500, HN],
];

export type OpeningKind = 'glass' | 'window' | 'bathDoor';

/** A gap or a fitting along a wall: from t0 to t1 along the wall, in drawing units. */
export interface WallOpening {
  kind: OpeningKind;
  t0: number;
  t1: number;
  /** Window sill and head (glass from the sill to the head; default: floor to ceiling). */
  sill?: number;
  head?: number;
  /** Grey curtains drawn shut, or white lace over the glass (the outside shows through). */
  curtain?: 'drape' | 'lace';
}

/** A straight wall face. `out` points from the room into the wall. */
export interface RoomWall {
  a: Vec2;
  b: Vec2;
  out: Vec2;
  openings: { kind: OpeningKind; a: number; b: number; sill?: number; head?: number; curtain?: 'drape' | 'lace' }[];
}

export type RoomItemKind =
  | 'cupboard'
  | 'fridge'
  | 'counter'
  | 'sink'
  | 'stove'
  | 'lowShelf'
  | 'plantTall'
  | 'plantRubber'
  | 'plantYucca'
  | 'sofaBack'
  | 'sofaSeat'
  | 'sofaArm'
  | 'sofaTable'
  | 'bedFrame'
  | 'headboard'
  | 'mattress'
  | 'duvet'
  | 'pillow'
  | 'bookcase'
  | 'desk'
  | 'keyboard'
  | 'speaker'
  | 'display'
  | 'chairSeat'
  | 'chairBack'
  | 'closet'
  | 'cabinet'
  | 'shoeCabinet'
  | 'displayShelf'
  | 'genkan';

export interface RoomItem {
  kind: RoomItemKind;
  rect: Rect;
  /** Which way its front looks. */
  face: Vec2;
  /** Turn about its centre, radians clockwise seen from above (the angled displays). */
  turn?: number;
  /** Blocks the floor. */
  solid: boolean;
}

export interface RoomExtra {
  height: number;
  doorHead: number;
  halls: { hall: Rect; genkan: Rect };
  walls: RoomWall[];
  items: RoomItem[];
  /** Floor outline of the living room and the hall (world). */
  floors: Vec2[][];
  /** Veranda outside the glass door. */
  veranda: Rect;
  /** Between the hall and the living room: a door frame, the leaf swung open. */
  innerDoor: { a: Vec2; b: Vec2 };
  /** Where the ending starts: in front of the desk chair. */
  endZone: Rect;
  /** The display the ending zooms into (the left one), centre at screen height. */
  screen: { pos: Vec2; face: Vec2; width: number };
}

const N = { x: 0, z: -1 };
const S = { x: 0, z: 1 };
const E = { x: 1, z: 0 };
const W = { x: -1, z: 0 };

/** Rotate a facing by `deg` clockwise seen from above (draw.io's rotation). */
function turned(face: Vec2, deg: number): Vec2 {
  const a = (deg * Math.PI) / 180;
  return { x: face.x * Math.cos(a) - face.z * Math.sin(a), z: face.x * Math.sin(a) + face.z * Math.cos(a) };
}

function item(kind: RoomItemKind, x0: number, y0: number, x1: number, y1: number, face: Vec2, solid = true, turn?: number): RoomItem {
  return { kind, rect: R(x0, y0, x1, y1), face: turn ? turned(face, turn) : face, turn: turn ? (turn * Math.PI) / 180 : undefined, solid };
}

/** The furniture, as drawn. */
function furniture(): RoomItem[] {
  return [
    // Kitchen.
    item('cupboard', 565, 210.58, 595, 279, W),
    item('fridge', 504, 216.37, 560.33, 273.21, S),
    item('counter', 463.67, 330, 600, 380, N),
    item('sink', 480, 340, 524.5, 370, N, false),
    item('stove', 542.83, 340, 587.33, 370, N, false),
    item('lowShelf', 470, 380, 550, 410, S),
    // Plants by the windows.
    item('plantTall', 563.66, 390, 593.66, 420, W),
    item('plantRubber', 562, 478.95, 592, 508.95, W),
    item('plantYucca', 563.66, 596.58, 593.66, 626.58, W),
    // Sofa (back on the west, a chaise at the south end) and its table.
    item('sofaBack', 390, 462, 407.33, 642, E),
    item('sofaSeat', 407.33, 480.95, 463.67, 623.05, E),
    item('sofaArm', 407.33, 462, 463.67, 480.95, E),
    item('sofaArm', 407.33, 623.05, 463.67, 642, E),
    item('sofaSeat', 463.67, 585.16, 520, 623.05, E),
    item('sofaArm', 463.67, 623.05, 520, 642, E),
    item('sofaTable', 484, 470.48, 528.5, 569.9, W),
    // Bed, head against the west wall.
    item('bedFrame', 166.33, 448.47, 350, 539.42, E),
    item('headboard', 166.33, 448.47, 183.66, 539.42, E, false),
    item('mattress', 183.66, 450.5, 348, 537.4, E, false),
    item('duvet', 220, 448.47, 350, 539.42, E, false),
    item('pillow', 186, 468.95, 213.66, 518.95, E, false),
    // Bookcases (1.8 m) behind the chair.
    item('bookcase', 166.33, 556.58, 240, 596.58, N),
    item('bookcase', 240, 556.58, 284.5, 647.53, E),
    // Desk under the window: keyboard, two speakers, two displays turned in.
    item('desk', 290, 650, 380, 690, N),
    item('keyboard', 312.75, 657, 357.25, 667, N, false),
    item('speaker', 290, 670, 307.33, 680, N, false),
    item('speaker', 360.75, 670, 378.08, 680, N, false),
    item('display', 289.99, 680, 334.49, 690, N, false, 10),
    item('display', 335.3, 678.47, 379.8, 688.47, N, false, -15),
    item('chairSeat', 312.75, 605.5, 357.25, 645.5, S),
    item('chairBack', 312.75, 598.9, 357.25, 608.9, S),
    // Built-in storage: fronts flush with the walls.
    item('cabinet', 170, 370, 200, 410, S, false),
    item('closet', 218.16, 370, 291.83, 410, S, false),
    item('closet', 298.16, 370, 371.83, 410, S, false),
    item('cabinet', 166, 330, 196, 360, N, false),
    item('shoeCabinet', 199.99, 330, 273.66, 360, N, false),
    item('cabinet', 277.25, 330, 340, 360, N, false),
    // Hall.
    item('displayShelf', 170, HN - 19, 214.5, HN, S, false),
    item('genkan', 160, HN, 214.5, 330, E, false),
  ];
}

/** Wall faces with their openings (drawing units, t along the wall from a). */
function walls(): RoomWall[] {
  const w = (ax: number, ay: number, bx: number, by: number, out: Vec2, openings: WallOpening[] = []): RoomWall => {
    return { a: P(ax, ay), b: P(bx, by), out, openings: openings.map((o) => ({ kind: o.kind, a: o.t0 * SCALE, b: o.t1 * SCALE, sill: o.sill, head: o.head, curtain: o.curtain })) };
  };
  // Openings are given as offsets from the wall's start point `a` (drawing units).
  return [
    // North of the hall and the kitchen: the bathroom door, then the gap into the living room.
    w(160, HN, 500, HN, N, [{ kind: 'bathDoor', t0: 323.16 - 160, t1: 380 - 160 }]),
    w(500, HN, 500, 210, W),
    w(500, 210, 600, 210, N),
    // East: three floor-to-ceiling windows.
    w(600, 210, 600, 630, E, [
      { kind: 'glass', t0: 210.58 - 210, t1: 310 - 210, curtain: 'lace' },
      { kind: 'glass', t0: 374.95 - 210, t1: 454.95 - 210, curtain: 'lace' },
      { kind: 'glass', t0: 494.5 - 210, t1: 605.5 - 210, curtain: 'lace' },
    ]),
    w(600, 630, 550, 630, S),
    w(550, 630, 550, 690, E),
    // South: the glass door to the veranda.
    w(550, 690, 390, 690, S, [{ kind: 'glass', t0: 550 - 524.5, t1: 550 - 418.58, head: 2.05, curtain: 'drape' }]),
    w(390, 690, 390, 650, W),
    w(390, 650, 380, 650, S),
    w(380, 650, 380, 690, E),
    // The desk alcove: a window from the desk top to the ceiling.
    w(380, 690, 280, 690, S, [{ kind: 'window', t0: 380 - 375, t1: 380 - 295, sill: 0.75, curtain: 'drape' }]),
    w(280, 690, 280, 650, W),
    w(280, 650, 230, 650, S),
    w(230, 650, 230, 600, W),
    w(230, 600, 160, 600, S),
    w(160, 600, 160, 410, W),
    // The closets' wall, and the storage between the living room and the hall.
    w(160, 410, 380, 410, N),
    w(380, 410, 380, 330, W),
    w(380, 330, 160, 330, S),
    // The front door stands against this wall, as every stage's entrance does.
    w(160, 330, 160, HN, W),
  ];
}

export function generateRoom(): StageLayout {
  const bounds = { x0: 0, z0: 0, x1: wx(620), z1: wz(790) };
  const gw = Math.ceil((bounds.x1 - bounds.x0) / CELL);
  const gh = Math.ceil((bounds.z1 - bounds.z0) / CELL);
  const label = Grid.i16(gw, gh, CELL);
  label.data.fill(-1);
  const regions: Region[] = [];
  const floors = [HALL, LIVING].map((poly) => poly.map(([x, y]) => P(x, y)));
  floors.forEach((poly, id) => {
    regions.push({ id, kind: id === 0 ? 'corridor' : 'room', poly: [...poly].reverse(), ceiling: ROOM_HEIGHT });
    for (let cz = 0; cz < gh; cz++)
      for (let cx = 0; cx < gw; cx++) if (inPoly(poly, label.wx(cx), label.wz(cz))) label.set(cx, cz, id);
  });

  const items = furniture();
  const walkable = label.like(Uint8Array);
  const occluder = label.like(Uint8Array);
  const ground = label.like(Uint8Array);
  for (let i = 0; i < label.data.length; i++) {
    const inside = label.data[i] >= 0;
    walkable.data[i] = inside ? 1 : 0;
    occluder.data[i] = inside ? 0 : 1;
    ground.data[i] = inside ? Ground.Wood : Ground.None;
  }
  for (const it of items) {
    if (it.kind === 'genkan') ground.fillRect(it.rect.x0, it.rect.z0, it.rect.x1, it.rect.z1, Ground.StoneFloor);
    if (it.solid) {
      walkable.fillRect(it.rect.x0, it.rect.z0, it.rect.x1, it.rect.z1, 0);
      ground.fillRect(it.rect.x0, it.rect.z0, it.rect.x1, it.rect.z1, Ground.None);
    }
  }

  const portals: Portal[] = [];
  const doorMid = P(160, HALL_MID);
  portals.push({ id: 0, kind: 'entrance', a: -1, b: 0, pos: doorMid, normal: E, width: (330 - HN - 3) * SCALE, height: DOOR_HEAD });
  portals.push({ id: 1, kind: 'door', a: 0, b: 1, pos: P(380, HALL_MID), normal: E, width: (330 - HN - 3) * SCALE, height: DOOR_HEAD });

  const screenFace = turned(N, 10);
  const extra: RoomExtra = {
    height: ROOM_HEIGHT,
    doorHead: DOOR_HEAD,
    halls: { hall: R(160, HN, 380, 330), genkan: R(160, HN, 214.5, 330) },
    walls: walls(),
    items,
    floors,
    veranda: R(280, 690, 542.83, 770),
    innerDoor: { a: P(380, HN + 3), b: P(380, 330) },
    endZone: R(284.5, 540, 390, 600),
    screen: { pos: P(312.24, 685), face: screenFace, width: 44.5 * SCALE },
  };

  return {
    theme: 'room',
    seed: 0,
    bounds,
    regions,
    portals,
    graph: buildGraph(portals),
    walkable,
    occluder,
    regionMap: label,
    ground,
    markers: {
      spawn: { pos: P(207, HALL_MID), angle: dirToAngle(E) },
      entrance: { pos: doorMid, angle: dirToAngle(E) },
      // The "exit" is the display; the ending starts in front of it.
      exit: { pos: P(335, 690), angle: dirToAngle(N) },
      exitApproach: P(337, 575),
      keys: [],
    },
    extra: extra as unknown as Record<string, unknown>,
  };
}

export function inPoly(poly: Vec2[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
