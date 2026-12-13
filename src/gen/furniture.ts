import { reachableFor } from '../core/grid';
import { placeKeysOnSpots, type KeySpot } from './keys';
import { Rng } from '../core/rng';
import type { Mihrab } from './mihrab';
import type { PalaceExtra } from './palace';
import type { StageLayout, Vec2 } from './types';

/**
 * Furnished rooms for the palace-plan palaces: each room gets a use that suits its size and the
 * palace's culture (a Baroque court: throne room, ballroom, dining room, salon, music room, library,
 * state bedchamber, study, boudoir; a Nasrid palace: hall of the throne, fountain hall, majlis,
 * dining room, library, bedchamber, oratory), and the pieces that go with it.
 *
 * Pieces stand with their backs to the walls, in the corners, or (tables, a fountain) in the middle
 * with room to walk all round. They block the floor cells under them. Nothing stands in front of a
 * doorway, by a key part's pedestal, a statue or a mihrab; no two pieces touch, and a gap between a
 * piece and anything else is either none or wide enough to walk through. Each room is checked once
 * furnished: every bit of floor the player could reach before must still be reachable (body radius
 * included), else its pieces are taken out again, last first, until it is.
 */

export type PalaceStyle = 'baroque' | 'islamic';

export type RoomUse =
  | 'throne'
  | 'ballroom'
  | 'dining'
  | 'salon'
  | 'music'
  | 'library'
  | 'bedchamber'
  | 'study'
  | 'boudoir'
  | 'antechamber'
  | 'fountainHall'
  | 'majlis'
  | 'oratory'
  | 'guestroom';

export interface FurnitureItem {
  kind: string;
  /** Centre of the piece as drawn. */
  pos: Vec2;
  /** The way its front looks (an axis). */
  face: Vec2;
  /** Size across the front, and front to back. */
  w: number;
  d: number;
  /** False for flat things (carpets) that don't block the floor. */
  blocks: boolean;
  seed: number;
}

export interface FurnishedRoom {
  region: number;
  use: RoomUse;
}

type At = 'far' | 'wall' | 'side' | 'corner' | 'farCorner' | 'centre';

interface Req {
  kind: string;
  /** Widths to try, widest first. */
  w: number | number[];
  d: number;
  at: At;
  /** How many (default 1). */
  n?: [number, number];
  /** Chance to want it at all (default 1). */
  p?: number;
  /** Floor kept free in front of it (m), for whoever uses it. */
  front?: number;
  /** Middle pieces: free floor all round (m). */
  clear?: number;
  /**
   * Fill the whole free length of this many walls (far one first), one piece per stretch between
   * doorways, as long as it goes (w: the shortest worth placing). Such pieces may abut the others
   * standing against the walls, so divans run on round the corners.
   */
  run?: number;
  /** Middle pieces: look towards the far wall (an audience), away from it (players), else either way. */
  facing?: 'far' | 'room';
  /** Middle pieces: as near the far wall as they may stand, rather than the middle. */
  near?: 'far';
}

interface Room {
  W: number;
  D: number;
  A: number;
  long: number;
  short: number;
}

interface UseDef {
  use: RoomUse;
  minA: number;
  maxA: number;
  minShort: number;
  max: number;
  weight: number;
  reqs: (r: Room) => Req[];
}

const range = (hi: number, lo: number, step: number) => {
  const out: number[] = [];
  for (let x = hi; x >= lo - 1e-6; x -= step) out.push(Math.round(x * 10) / 10);
  return out;
};

const BAROQUE: UseDef[] = [
  {
    use: 'throne',
    minA: 70,
    maxA: Infinity,
    minShort: 7,
    max: 1,
    weight: 4,
    reqs: (r) => [
      { kind: 'throne', w: 3.2, d: 2.2, at: 'far', front: 1.5 },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'farCorner', n: [2, 2] },
      { kind: 'bench', w: [2.0, 1.6], d: 0.55, at: 'side', n: [2, 2 + Math.floor(r.long / 5)] },
      { kind: 'wallChairs', w: 1.3, d: 0.6, at: 'wall', n: [1, 3] },
      { kind: 'orangeTree', w: 0.8, d: 0.8, at: 'corner', n: [1, 2] },
      { kind: 'console', w: 1.2, d: 0.45, at: 'wall', n: [0, 2] },
      { kind: 'vase', w: 0.5, d: 0.5, at: 'wall', n: [0, 2] },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'wall', n: [0, 2] },
    ],
  },
  {
    use: 'ballroom',
    minA: 95,
    maxA: Infinity,
    minShort: 8,
    max: 1,
    weight: 2,
    reqs: (r) => [
      { kind: 'harpsichord', w: 1.0, d: 2.4, at: 'far', p: 0.6, front: 0.6 },
      { kind: 'ensemble', w: 3.4, d: 2.0, at: 'centre', clear: 1, facing: 'room', near: 'far', p: 0.6 },
      { kind: 'bench', w: [2.0, 1.6], d: 0.55, at: 'wall', n: [4, 4 + Math.floor(r.long / 3)] },
      { kind: 'wallChairs', w: 1.3, d: 0.6, at: 'wall', n: [2, 4] },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', n: [4, 4] },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'wall', n: [0, 2] },
      { kind: 'orangeTree', w: 0.8, d: 0.8, at: 'wall', n: [2, 4] },
      { kind: 'vase', w: 0.5, d: 0.5, at: 'wall', n: [0, 2] },
    ],
  },
  {
    use: 'dining',
    minA: 38,
    maxA: Infinity,
    minShort: 5.5,
    max: 2,
    weight: 3,
    reqs: (r) => [
      { kind: 'diningTable', w: range(Math.min(r.long - 3.4, 7.2), 2.4, 0.7), d: 2.3, at: 'centre', clear: 1 },
      { kind: 'sideboard', w: 1.8, d: 0.55, at: 'wall', n: [2, 3], front: 0.8 },
      { kind: 'vitrine', w: 1.2, d: 0.5, at: 'wall', n: [0, 2], front: 0.6 },
      { kind: 'fireplace', w: 1.8, d: 0.5, at: 'wall', p: 0.6, front: 0.8 },
      { kind: 'clock', w: [0.85, 0.55], d: 0.6, at: 'wall', p: 0.4 },
      { kind: 'wallChairs', w: 1.3, d: 0.6, at: 'wall', n: [0, 2] },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', n: [2, 4] },
      { kind: 'orangeTree', w: 0.8, d: 0.8, at: 'corner', p: 0.4 },
      { kind: 'screen', w: 1.6, d: 0.45, at: 'corner', p: 0.3 },
    ],
  },
  {
    use: 'salon',
    minA: 22,
    maxA: Infinity,
    minShort: 4,
    max: 4,
    weight: 3,
    reqs: (r) => [
      { kind: 'fireplace', w: 1.8, d: 0.5, at: 'wall', p: 0.7, front: 0.8 },
      { kind: 'gameTable', w: 1.9, d: 1.9, at: 'centre', clear: 1, n: [1, r.A > 90 ? 2 : 1], p: r.A > 45 ? 0.8 : 0 },
      { kind: 'sofaSet', w: 2.8, d: 2.0, at: 'wall', n: [1, r.A > 100 ? 3 : r.A > 60 ? 2 : 1], front: 0.6 },
      { kind: 'commode', w: 1.3, d: 0.55, at: 'wall', n: [1, r.A > 80 ? 3 : 2] },
      { kind: 'armchair', w: 0.8, d: 0.8, at: 'wall', n: [1, r.A > 80 ? 4 : 3], front: 0.5 },
      { kind: 'wallChairs', w: 1.3, d: 0.6, at: 'wall', n: [1, 2] },
      { kind: 'vitrine', w: 1.2, d: 0.5, at: 'wall', p: 0.4, front: 0.6 },
      { kind: 'clock', w: [0.85, 0.55], d: 0.6, at: 'wall', p: 0.4 },
      { kind: 'vase', w: 0.5, d: 0.5, at: 'wall', n: [0, 2] },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', n: [2, 3] },
      { kind: 'orangeTree', w: 0.8, d: 0.8, at: 'corner', n: [0, 2] },
    ],
  },
  {
    use: 'music',
    minA: 28,
    maxA: Infinity,
    minShort: 5,
    max: 2,
    weight: 2.5,
    reqs: (r) => [
      { kind: 'harpsichord', w: 1.0, d: 2.4, at: 'far', front: 0.8 },
      // The players by the instrument, facing the room; the audience facing them.
      { kind: 'ensemble', w: [3.4, 2.6], d: 2.0, at: 'centre', clear: 1, facing: 'room', near: 'far' },
      { kind: 'chairRow', w: [4.0, 3.2, 2.4], d: 0.6, at: 'centre', clear: 1, facing: 'far', n: [1, r.A > 55 ? 2 : 1], p: r.A > 40 ? 1 : 0 },
      { kind: 'harp', w: 0.7, d: 0.8, at: 'corner' },
      { kind: 'cello', w: 0.6, d: 0.6, at: 'corner', n: [1, 2] },
      { kind: 'squarePiano', w: 1.7, d: 1.3, at: 'wall', p: 0.6, front: 0.4 },
      { kind: 'sofa', w: 2.2, d: 0.85, at: 'wall', n: [1, 2], front: 0.6 },
      { kind: 'wallChairs', w: 1.3, d: 0.6, at: 'wall', n: [0, 2] },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', n: [2, 3] },
    ],
  },
  {
    use: 'library',
    minA: 26,
    maxA: 110,
    minShort: 4.5,
    max: 3,
    weight: 2,
    reqs: (r) => [
      { kind: 'readingTable', w: 2.0, d: 2.2, at: 'centre', clear: 1, n: [1, r.A > 70 ? 2 : 1], p: r.A > 36 ? 1 : 0 },
      { kind: 'desk', w: 1.6, d: 1.6, at: 'wall', n: [1, r.A > 50 ? 2 : 1], front: 0.8 },
      { kind: 'bookcase', w: 1.5, d: 0.5, at: 'wall', n: [8, 8 + Math.round(r.long)] },
      { kind: 'secretary', w: 1.0, d: 0.6, at: 'wall', p: 0.5, front: 0.8 },
      { kind: 'globe', w: 0.7, d: 0.7, at: 'corner' },
      { kind: 'armchair', w: 0.8, d: 0.8, at: 'wall', n: [1, 3], front: 0.5 },
      { kind: 'clock', w: [0.85, 0.55], d: 0.6, at: 'wall', p: 0.3 },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', n: [1, 2] },
    ],
  },
  {
    use: 'bedchamber',
    minA: 18,
    maxA: 85,
    minShort: 4.5,
    max: 3,
    weight: 3,
    reqs: () => [
      { kind: 'bed', w: 3.2, d: 2.4, at: 'far', front: 1 },
      { kind: 'desk', w: 1.6, d: 1.6, at: 'wall', p: 0.6, front: 0.8 },
      { kind: 'wardrobe', w: 1.6, d: 0.7, at: 'wall', n: [1, 2], front: 0.8 },
      { kind: 'commode', w: 1.3, d: 0.55, at: 'wall', n: [1, 2] },
      { kind: 'fireplace', w: 1.8, d: 0.5, at: 'wall', p: 0.5, front: 0.8 },
      { kind: 'dressingTable', w: 1.2, d: 1.0, at: 'wall', p: 0.5, front: 0.6 },
      { kind: 'chaise', w: 1.9, d: 0.8, at: 'wall', p: 0.6 },
      { kind: 'armchair', w: 0.8, d: 0.8, at: 'wall', n: [1, 2], front: 0.5 },
      { kind: 'secretary', w: 1.0, d: 0.6, at: 'wall', p: 0.3, front: 0.8 },
      { kind: 'screen', w: 1.6, d: 0.45, at: 'corner', p: 0.5 },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', p: 0.5 },
    ],
  },
  {
    use: 'guestroom',
    minA: 12,
    maxA: 50,
    minShort: 3.5,
    max: 4,
    weight: 2.5,
    reqs: () => [
      { kind: 'bed', w: 3.2, d: 2.4, at: 'far', front: 0.8 },
      { kind: 'desk', w: 1.6, d: 1.6, at: 'wall', front: 0.6 },
      { kind: 'wardrobe', w: 1.6, d: 0.7, at: 'wall', front: 0.8 },
      { kind: 'commode', w: 1.3, d: 0.55, at: 'wall', p: 0.6 },
      { kind: 'armchair', w: 0.8, d: 0.8, at: 'wall', p: 0.6, front: 0.5 },
      { kind: 'screen', w: 1.6, d: 0.45, at: 'corner', p: 0.4 },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', p: 0.5 },
    ],
  },
  {
    use: 'study',
    minA: 10,
    maxA: 45,
    minShort: 3,
    max: 3,
    weight: 2,
    reqs: () => [
      { kind: 'desk', w: 1.6, d: 1.6, at: 'far', front: 0.8 },
      { kind: 'secretary', w: 1.0, d: 0.6, at: 'wall', p: 0.5, front: 0.8 },
      { kind: 'bookcase', w: 1.5, d: 0.5, at: 'wall', n: [2, 4] },
      { kind: 'globe', w: 0.7, d: 0.7, at: 'corner', p: 0.8 },
      { kind: 'armchair', w: 0.8, d: 0.8, at: 'wall', n: [1, 2], front: 0.5 },
      { kind: 'clock', w: [0.85, 0.55], d: 0.6, at: 'wall', p: 0.4 },
      { kind: 'commode', w: 1.3, d: 0.55, at: 'wall', p: 0.5 },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', p: 0.7 },
    ],
  },
  {
    use: 'boudoir',
    minA: 10,
    maxA: 40,
    minShort: 3,
    max: 2,
    weight: 1.5,
    reqs: () => [
      { kind: 'dressingTable', w: 1.2, d: 1.0, at: 'wall', front: 0.6 },
      { kind: 'chaise', w: 1.9, d: 0.8, at: 'wall' },
      { kind: 'screen', w: 1.6, d: 0.45, at: 'corner' },
      { kind: 'armchair', w: 0.8, d: 0.8, at: 'wall', n: [1, 2], front: 0.5 },
      { kind: 'secretary', w: 1.0, d: 0.6, at: 'wall', p: 0.4, front: 0.8 },
      { kind: 'commode', w: 1.3, d: 0.55, at: 'wall', p: 0.6 },
      { kind: 'vase', w: 0.5, d: 0.5, at: 'wall', p: 0.5 },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', p: 0.5 },
    ],
  },
  {
    use: 'antechamber',
    minA: 0,
    maxA: Infinity,
    minShort: 0,
    max: 99,
    weight: 0.3,
    reqs: () => [
      { kind: 'console', w: 1.2, d: 0.45, at: 'wall', n: [1, 2] },
      { kind: 'bench', w: [2.0, 1.6], d: 0.55, at: 'wall', n: [1, 2] },
      { kind: 'wallChairs', w: 1.3, d: 0.6, at: 'wall', n: [0, 2] },
      { kind: 'clock', w: [0.85, 0.55], d: 0.6, at: 'wall', p: 0.4 },
      { kind: 'vase', w: 0.5, d: 0.5, at: 'wall', p: 0.5 },
      { kind: 'candelabra', w: 0.5, d: 0.5, at: 'corner', n: [1, 2] },
      { kind: 'orangeTree', w: 0.8, d: 0.8, at: 'corner', p: 0.4 },
    ],
  },
];

const ISLAMIC: UseDef[] = [
  {
    use: 'throne',
    minA: 70,
    maxA: Infinity,
    minShort: 7,
    max: 1,
    weight: 4,
    reqs: () => [
      { kind: 'takht', w: 3.4, d: 2.0, at: 'far', front: 1.5 },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'farCorner', n: [2, 2] },
      { kind: 'brazier', w: 0.7, d: 0.7, at: 'corner', n: [1, 2] },
      { kind: 'citrus', w: 0.8, d: 0.8, at: 'corner', n: [1, 2] },
      { kind: 'divan', w: 1.5, d: 0.9, at: 'side', run: 2 },
      { kind: 'floorCushions', w: 1.4, d: 0.8, at: 'wall', n: [0, 2] },
      { kind: 'chest', w: 1.0, d: 0.55, at: 'wall', n: [0, 2] },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'wall', n: [0, 2] },
    ],
  },
  {
    use: 'fountainHall',
    minA: 45,
    maxA: Infinity,
    minShort: 6,
    max: 2,
    weight: 3,
    reqs: () => [
      { kind: 'fountain', w: 2.2, d: 2.2, at: 'centre', clear: 1.5 },
      { kind: 'citrus', w: 0.8, d: 0.8, at: 'corner', n: [2, 4] },
      { kind: 'divan', w: 1.5, d: 0.9, at: 'wall', run: 4 },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'wall', n: [1, 3] },
      { kind: 'floorCushions', w: 1.4, d: 0.8, at: 'wall', n: [0, 2] },
      { kind: 'trayTable', w: 1.0, d: 1.0, at: 'centre', clear: 1, n: [0, 2] },
    ],
  },
  {
    use: 'dining',
    minA: 30,
    maxA: Infinity,
    minShort: 5,
    max: 2,
    weight: 2,
    reqs: (r) => [
      { kind: 'sofra', w: 2.6, d: 2.6, at: 'centre', clear: 1, n: [1, r.A > 55 ? 3 : 2] },
      { kind: 'cupboard', w: 1.4, d: 0.5, at: 'wall', n: [1, 2] },
      { kind: 'ewerStand', w: 0.6, d: 0.6, at: 'corner' },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'corner', n: [1, 3] },
      { kind: 'floorCushions', w: 1.4, d: 0.8, at: 'wall', n: [0, 2] },
      { kind: 'chest', w: 1.0, d: 0.55, at: 'wall', p: 0.5 },
    ],
  },
  {
    use: 'majlis',
    minA: 18,
    maxA: Infinity,
    minShort: 4,
    max: 5,
    weight: 3,
    reqs: () => [
      // Divans all round the walls, a lamp or a brazier in some corners.
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'corner', n: [1, 2] },
      { kind: 'brazier', w: 0.7, d: 0.7, at: 'corner', p: 0.5 },
      { kind: 'divan', w: 1.5, d: 0.9, at: 'wall', run: 4 },
      { kind: 'trayTable', w: 1.0, d: 1.0, at: 'centre', clear: 1, n: [1, 2] },
      { kind: 'floorCushions', w: 1.4, d: 0.8, at: 'wall', n: [0, 2] },
      { kind: 'chest', w: 1.0, d: 0.55, at: 'wall', p: 0.4 },
    ],
  },
  {
    use: 'music',
    minA: 20,
    maxA: Infinity,
    minShort: 4,
    max: 2,
    weight: 2.5,
    reqs: () => [
      // Musicians on a carpeted dais by the far wall, listeners on divans and cushions.
      { kind: 'musicians', w: [3.2, 2.6], d: 1.8, at: 'far', front: 0.8 },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'corner', n: [1, 2] },
      { kind: 'divan', w: 1.5, d: 0.9, at: 'side', run: 2 },
      { kind: 'floorCushions', w: 1.4, d: 0.8, at: 'wall', n: [1, 3] },
      { kind: 'trayTable', w: 1.0, d: 1.0, at: 'centre', clear: 1, p: 0.6 },
      { kind: 'citrus', w: 0.8, d: 0.8, at: 'corner', p: 0.5 },
    ],
  },
  {
    use: 'library',
    minA: 16,
    maxA: 100,
    minShort: 4,
    max: 3,
    weight: 2,
    reqs: (r) => [
      { kind: 'cupboard', w: 1.4, d: 0.5, at: 'wall', n: [4, 4 + Math.round(r.long / 2)] },
      { kind: 'lowDesk', w: 1.0, d: 1.2, at: 'wall', n: [1, 2], front: 0.4 },
      { kind: 'readingStand', w: 0.9, d: 1.3, at: 'wall', n: [1, 2], front: 0.4 },
      { kind: 'kursi', w: 0.6, d: 0.6, at: 'corner', p: 0.8 },
      { kind: 'divan', w: 1.5, d: 0.9, at: 'wall', run: 1, p: 0.5 },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'corner', n: [1, 2] },
      { kind: 'chest', w: 1.0, d: 0.55, at: 'wall', p: 0.4 },
    ],
  },
  {
    use: 'bedchamber',
    minA: 14,
    maxA: 80,
    minShort: 4,
    max: 3,
    weight: 3,
    reqs: () => [
      { kind: 'lowBed', w: 2.0, d: 2.3, at: 'far', front: 0.8 },
      { kind: 'lowDesk', w: 1.0, d: 1.2, at: 'wall', p: 0.6, front: 0.4 },
      { kind: 'chest', w: 1.0, d: 0.55, at: 'wall', n: [1, 2] },
      { kind: 'cupboard', w: 1.4, d: 0.5, at: 'wall', p: 0.4 },
      { kind: 'brazier', w: 0.7, d: 0.7, at: 'corner', p: 0.7 },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'corner', n: [1, 2] },
      { kind: 'divan', w: 1.5, d: 0.9, at: 'wall', run: 1, p: 0.5 },
      { kind: 'floorCushions', w: 1.4, d: 0.8, at: 'wall', p: 0.4 },
      { kind: 'trayTable', w: 1.0, d: 1.0, at: 'centre', clear: 1, p: 0.4 },
    ],
  },
  {
    use: 'guestroom',
    minA: 10,
    maxA: 45,
    minShort: 3,
    max: 4,
    weight: 2.5,
    reqs: () => [
      { kind: 'lowBed', w: 2.0, d: 2.3, at: 'far', front: 0.8 },
      { kind: 'chest', w: 1.0, d: 0.55, at: 'wall', n: [1, 2] },
      { kind: 'lowDesk', w: 1.0, d: 1.2, at: 'wall', p: 0.5, front: 0.4 },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'corner' },
      { kind: 'floorCushions', w: 1.4, d: 0.8, at: 'wall', p: 0.5 },
      { kind: 'brazier', w: 0.7, d: 0.7, at: 'corner', p: 0.4 },
    ],
  },
  {
    use: 'oratory',
    minA: 0,
    maxA: Infinity,
    minShort: 0,
    max: 1,
    weight: 0,
    reqs: () => [
      { kind: 'readingStand', w: 0.9, d: 1.3, at: 'wall', n: [1, 2], front: 0.4 },
      { kind: 'kursi', w: 0.6, d: 0.6, at: 'corner', p: 0.8 },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'corner', n: [2, 4] },
      { kind: 'floorCushions', w: 1.4, d: 0.8, at: 'wall', p: 0.5 },
    ],
  },
  {
    use: 'antechamber',
    minA: 0,
    maxA: Infinity,
    minShort: 0,
    max: 99,
    weight: 0.3,
    reqs: () => [
      { kind: 'chest', w: 1.0, d: 0.55, at: 'wall', n: [1, 2] },
      { kind: 'lampStand', w: 0.5, d: 0.5, at: 'corner', n: [1, 2] },
      { kind: 'divan', w: 1.5, d: 0.9, at: 'wall', run: 1, p: 0.6 },
      { kind: 'floorCushions', w: 1.4, d: 0.8, at: 'wall', p: 0.5 },
      { kind: 'citrus', w: 0.8, d: 0.8, at: 'corner', p: 0.4 },
    ],
  },
];

/** A piece's back stands this far off the wall face (clear of skirting, dado and panels). */
const BACK = 0.06;
/** Cells of floor a piece may cut off (a nook against the wall) before it counts as a loss. */
const NOOK = 6;
/** Body radius for the reach check (the player's 0.3, with a margin for the coarse lattice). */
const PASS_RADIUS = 0.35;

export function addFurniture(layout: StageLayout, style: PalaceStyle, seed: number): void {
  const extra = layout.extra as unknown as PalaceExtra & {
    furniture?: FurnitureItem[];
    roomUses?: FurnishedRoom[];
    mihrabs?: Mihrab[];
  };
  const rng = new Rng(seed).fork('furniture');
  const w = layout.walkable;
  const wh = extra.wallHeight;
  const door = extra.doorway;
  const reg = layout.regionMap;
  const c = w.cell;
  const N = w.data.length;
  /** 1 = furniture, 2 = keep clear. */
  const res = new Uint8Array(N);
  const floor = (x: number, z: number) => w.inside(x, z) && wh.get(x, z) === 0;
  const blockedAt = (x: number, z: number) => !w.inside(x, z) || !w.data[w.idx(x, z)] || res[w.idx(x, z)] === 1;
  const keep = (x: number, z: number) => {
    if (w.inside(x, z) && floor(x, z) && res[w.idx(x, z)] === 0) res[w.idx(x, z)] = 2;
  };

  // ---------- floor kept clear
  // Statues, mihrabs, the courtyard's columns and beds: a ring round whatever already blocks the floor.
  for (let z = 0; z < w.h; z++)
    for (let x = 0; x < w.w; x++)
      if (floor(x, z) && !w.data[w.idx(x, z)]) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) keep(x + dx, z + dz);
  // Before a mihrab: the floor where one would stand to pray.
  for (const m of extra.mihrabs ?? []) {
    const t = { x: m.normal.z, z: m.normal.x };
    for (let a = -m.width / 2 - 0.5; a <= m.width / 2 + 0.5; a += c / 2)
      for (let d = 0; d <= 2.6; d += c / 2) keep(w.cx(m.centre.x + t.x * a + m.normal.x * d), w.cz(m.centre.z + t.z * a + m.normal.z * d));
  }
  // Before every doorway: 2.5 m in, and 1 m either side of the opening.
  for (let z = 0; z < w.h; z++)
    for (let x = 0; x < w.w; x++) {
      if (!floor(x, z) || door.get(x, z)) continue;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        if (!door.get(x - dx, z - dz)) continue;
        const room = reg.get(x, z);
        for (let k = 0; k <= 5; k++)
          for (let j = -2; j <= 2; j++) {
            const px = x + dx * k + dz * j;
            const pz = z + dz * k + dx * j;
            if (reg.get(px, pz, -1) === room) keep(px, pz);
          }
      }
    }

  const base = reachableFor(w, PASS_RADIUS, layout.markers.spawn.pos, 5);
  const items: FurnitureItem[] = [];
  const uses: FurnishedRoom[] = [];
  const used = new Map<RoomUse, number>();
  const defs = style === 'baroque' ? BAROQUE : ISLAMIC;
  const mihrabRooms = new Set((extra.mihrabs ?? []).map((m) => reg.get(w.cx(m.centre.x + m.normal.x * 0.75), w.cz(m.centre.z + m.normal.z * 0.75))));

  const rooms = layout.regions
    .filter((r) => r.kind === 'room' && r.id !== extra.courtyard?.region)
    .map((r) => {
      const xs = r.poly.map((v) => v.x);
      const zs = r.poly.map((v) => v.z);
      // Floor cells inside the room's wall ring.
      const box = {
        a: w.cx(Math.min(...xs)) + 1,
        b: w.cx(Math.max(...xs)) - 2,
        c: w.cz(Math.min(...zs)) + 1,
        d: w.cz(Math.max(...zs)) - 2,
      };
      const W = (box.b - box.a + 1) * c;
      const D = (box.d - box.c + 1) * c;
      return {
        id: r.id,
        box,
        dims: { W, D, A: W * D, long: Math.max(W, D), short: Math.min(W, D) },
      };
    })
    .filter((r) => r.box.b > r.box.a && r.box.d > r.box.c)
    .sort((p, q) => q.dims.A - p.dims.A);

  // The oratory: the smallest room with a mihrab (a quiet room, not a hall).
  const oratory = style === 'islamic' ? rooms.filter((r) => mihrabRooms.has(r.id) && r.dims.A >= 12).pop()?.id : undefined;

  /** Cells of the pieces standing against a wall (Req.run pieces may abut them). */
  const against = new Set<number>();
  const placed: {
    item: FurnitureItem;
    undo: [number, number, number][];
    cells: number[];
  }[] = [];
  /** Carpets laid once the pieces are settled (a runner only before a throne still standing). */
  const finish: (() => void)[] = [];

  for (const room of rooms) {
    const { id, box, dims } = room;
    let def: UseDef | undefined;
    if (id === oratory) def = defs.find((u) => u.use === 'oratory');
    if (!def) {
      const ok = defs.filter((u) => u.weight > 0 && dims.A >= u.minA && dims.A <= u.maxA && dims.short >= u.minShort && (used.get(u.use) ?? 0) < u.max);
      const weights = ok.map((u) => u.weight * Math.pow(0.25, used.get(u.use) ?? 0));
      let t = rng.next() * weights.reduce((s, x) => s + x, 0);
      def = ok.find((_, i) => (t -= weights[i]) < 0) ?? ok[ok.length - 1];
    }
    if (!def) continue;
    used.set(def.use, (used.get(def.use) ?? 0) + 1);
    uses.push({ region: id, use: def.use });

    // Which wall is the far one: the side farthest from the room's doorways.
    const mouths: Vec2[] = [];
    for (let z = box.c; z <= box.d; z++)
      for (let x = box.a; x <= box.b; x++) if (door.get(x - 1, z) || door.get(x + 1, z) || door.get(x, z - 1) || door.get(x, z + 1)) mouths.push({ x, z });
    const mid = mouths.length
      ? {
          x: mouths.reduce((s, m) => s + m.x, 0) / mouths.length,
          z: mouths.reduce((s, m) => s + m.z, 0) / mouths.length,
        }
      : { x: (box.a + box.b) / 2, z: (box.c + box.d) / 2 };
    const sides = SIDES.map((s) => ({ ...s, dist: sideDist(s.id, mid) })).sort((p, q) => q.dist - p.dist);
    const far = sides[0];

    const mark = (cells: number[], front: number[], item: FurnitureItem, backed: boolean) => {
      const undo: [number, number, number][] = [];
      if (backed) for (const i of cells) against.add(i);
      for (const i of cells) (undo.push([i, res[i], w.data[i]]), (res[i] = 1), (w.data[i] = 0));
      for (const i of front) if (res[i] === 0) (undo.push([i, 0, w.data[i]]), (res[i] = 2));
      items.push(item);
      placed.push({ item, undo, cells });
    };
    const mine = placed.length;

    for (const q of def.reqs(dims)) {
      if (q.p !== undefined && !rng.chance(q.p)) continue;
      const n = q.n ? rng.int(q.n[0], q.n[1]) : 1;
      for (let k = 0; k < n; k++) {
        const widths = Array.isArray(q.w) ? q.w : [q.w];
        if (q.run) run(q);
        else for (const wd of widths) if (place(q, wd)) break;
      }
    }
    // A carpet runner from the throne to the far end, prayer rugs before the mihrab.
    const throne = placed.slice(mine).find((p) => p.item.kind === 'throne')?.item;
    const use = def.use;
    finish.push(() => {
      if (throne && items.includes(throne)) {
        const length = runnerLength(throne);
        if (length > 2)
          items.push({
            kind: 'runner',
            pos: {
              x: throne.pos.x + throne.face.x * (throne.d / 2 + length / 2),
              z: throne.pos.z + throne.face.z * (throne.d / 2 + length / 2),
            },
            face: throne.face,
            w: 1.5,
            d: length,
            blocks: false,
            seed: rng.int(0, 0x7fffffff),
          });
      }
      if (use === 'oratory') prayerRugs(id);
    });

    function sideDist(s: string, p: Vec2) {
      return s === 'N' ? p.z - box.c : s === 'S' ? box.d - p.z : s === 'W' ? p.x - box.a : box.b - p.x;
    }

    function runnerLength(t: FurnitureItem) {
      // From the dais front to a metre short of the opposite wall.
      const front = {
        x: t.pos.x + (t.face.x * t.d) / 2,
        z: t.pos.z + (t.face.z * t.d) / 2,
      };
      const to =
        t.face.x > 0
          ? w.ox + (box.b + 1) * c - front.x
          : t.face.x < 0
            ? front.x - (w.ox + box.a * c)
            : t.face.z > 0
              ? w.oz + (box.d + 1) * c - front.z
              : front.z - (w.oz + box.c * c);
      return Math.floor(to - 1);
    }

    function prayerRugs(region: number) {
      const m = (extra.mihrabs ?? []).find((x) => reg.get(w.cx(x.centre.x + x.normal.x * 0.75), w.cz(x.centre.z + x.normal.z * 0.75)) === region);
      if (!m) return;
      const t = { x: m.normal.z, z: m.normal.x };
      for (let row = 0; row < 4; row++)
        for (let col = -3; col <= 3; col++) {
          const d = 1.6 + row * 1.6;
          const a = col * 1.05;
          const p = {
            x: m.centre.x + m.normal.x * d + t.x * a,
            z: m.centre.z + m.normal.z * d + t.z * a,
          };
          // The whole rug on open floor of this room.
          let ok = true;
          for (const [da, dd] of [
            [-0.4, -0.65],
            [0.4, -0.65],
            [-0.4, 0.65],
            [0.4, 0.65],
          ]) {
            const x = w.cx(p.x + t.x * da + m.normal.x * dd);
            const z = w.cz(p.z + t.z * da + m.normal.z * dd);
            if (x < box.a || x > box.b || z < box.c || z > box.d || blockedAt(x, z)) ok = false;
          }
          if (ok)
            items.push({
              kind: 'prayerRug',
              pos: p,
              face: { x: -m.normal.x, z: -m.normal.z },
              w: 0.8,
              d: 1.3,
              blocks: false,
              seed: rng.int(0, 0x7fffffff),
            });
        }
    }

    /** Try to stand one piece; true if it found a place. */
    function place(q: Req, wd: number): boolean {
      const cw = Math.ceil(wd / c - 0.01);
      const cd = Math.ceil((q.d + (q.at === 'centre' ? 0 : BACK)) / c - 0.01);
      const spots: Spot[] = [];
      if (q.at === 'centre') {
        const alongX = q.facing ? far.axis === 'x' : dims.W >= dims.D;
        const sx = alongX ? cw : cd;
        const sz = alongX ? cd : cw;
        const face =
          q.facing === 'far'
            ? { x: -far.face.x, z: -far.face.z }
            : q.facing === 'room'
              ? { ...far.face }
              : alongX
                ? { x: 0, z: rng.chance(0.5) ? 1 : -1 }
                : { x: rng.chance(0.5) ? 1 : -1, z: 0 };
        let cx = (box.a + box.b + 1 - sx) / 2;
        let cz = (box.c + box.d + 1 - sz) / 2;
        // Towards the far wall: aim at its foot (the first spots that fit are nearest it).
        if (q.near === 'far') {
          if (far.id === 'N') cz = box.c;
          else if (far.id === 'S') cz = box.d - sz + 1;
          else if (far.id === 'W') cx = box.a;
          else cx = box.b - sx + 1;
        }
        const cand: Spot[] = [];
        for (let z = box.c; z + sz - 1 <= box.d; z++)
          for (let x = box.a; x + sx - 1 <= box.b; x++)
            cand.push({
              x0: x,
              z0: z,
              x1: x + sx - 1,
              z1: z + sz - 1,
              face,
              back: false,
              score: Math.hypot(x - cx, z - cz),
            });
        cand.sort((p, r) => p.score - r.score);
        spots.push(...cand);
      } else {
        const list = q.at === 'far' || q.at === 'farCorner' ? sides : q.at === 'side' ? sides.filter((s) => s.axis !== far.axis) : rng.shuffle([...sides]);
        for (const s of list) {
          const along = s.axis === 'x' ? [box.a, box.b] : [box.c, box.d];
          const starts: number[] = [];
          for (let t = along[0]; t + cw - 1 <= along[1]; t++) starts.push(t);
          const centre = (along[0] + along[1] + 1 - cw) / 2;
          let order: number[];
          if (q.at === 'far') order = starts.sort((p, r) => Math.abs(p - centre) - Math.abs(r - centre));
          else if (q.at === 'corner' || q.at === 'farCorner') order = starts.filter((t) => t === along[0] || t + cw - 1 === along[1]);
          else order = rng.shuffle(starts);
          for (const t of order) spots.push(sideSpot(s, t, cw, cd));
          if (q.at === 'farCorner' && s === far) break;
        }
      }
      for (const s of spots) {
        const ok = check(s, q);
        if (!ok) continue;
        const item = itemAt(s, q, wd);
        mark(ok.cells, ok.front, item, s.back);
        return true;
      }
      return false;
    }

    /** Pieces filling whole stretches of wall (Req.run). */
    function run(q: Req) {
      const min = Math.ceil(Math.min(...(Array.isArray(q.w) ? q.w : [q.w])) / c - 0.01);
      const cd = Math.ceil((q.d + BACK) / c - 0.01);
      const list = q.at === 'far' ? [far] : q.at === 'side' ? sides.filter((s) => s.axis !== far.axis) : sides;
      let walls = 0;
      for (const side of list) {
        if (walls >= (q.run ?? 0)) break;
        const along = side.axis === 'x' ? [box.a, box.b] : [box.c, box.d];
        let any = false;
        for (let t = along[0]; t + min - 1 <= along[1];) {
          let done = 0;
          for (let cw = along[1] - t + 1; cw >= min && !done; cw--) {
            const spot = sideSpot(side, t, cw, cd);
            const ok = check(spot, q);
            if (!ok) continue;
            mark(ok.cells, ok.front, itemAt(spot, q, cw * c), true);
            done = cw;
          }
          if (done) any = true;
          t += done || 1;
        }
        if (any) walls++;
      }
    }

    function sideSpot(s: (typeof SIDES)[number], t: number, cw: number, cd: number): Spot {
      // The footprint's back row lies against the wall.
      if (s.id === 'N')
        return {
          x0: t,
          x1: t + cw - 1,
          z0: box.c,
          z1: box.c + cd - 1,
          face: s.face,
          back: true,
          score: 0,
        };
      if (s.id === 'S')
        return {
          x0: t,
          x1: t + cw - 1,
          z0: box.d - cd + 1,
          z1: box.d,
          face: s.face,
          back: true,
          score: 0,
        };
      if (s.id === 'W')
        return {
          x0: box.a,
          x1: box.a + cd - 1,
          z0: t,
          z1: t + cw - 1,
          face: s.face,
          back: true,
          score: 0,
        };
      return {
        x0: box.b - cd + 1,
        x1: box.b,
        z0: t,
        z1: t + cw - 1,
        face: s.face,
        back: true,
        score: 0,
      };
    }

    function itemAt(s: Spot, q: Req, wd: number): FurnitureItem {
      // World box of the footprint, and the piece in it: centred across, its back off the wall.
      const X0 = w.ox + s.x0 * c;
      const X1 = w.ox + (s.x1 + 1) * c;
      const Z0 = w.oz + s.z0 * c;
      const Z1 = w.oz + (s.z1 + 1) * c;
      let pos = { x: (X0 + X1) / 2, z: (Z0 + Z1) / 2 };
      if (s.back) {
        const f = s.face;
        if (f.z > 0) pos = { x: pos.x, z: Z0 + BACK + q.d / 2 };
        else if (f.z < 0) pos = { x: pos.x, z: Z1 - BACK - q.d / 2 };
        else if (f.x > 0) pos = { x: X0 + BACK + q.d / 2, z: pos.z };
        else pos = { x: X1 - BACK - q.d / 2, z: pos.z };
      }
      return {
        kind: q.kind,
        pos,
        face: s.face,
        w: wd,
        d: q.d,
        blocks: true,
        seed: rng.int(0, 0x7fffffff),
      };
    }

    /** The cells a spot blocks and keeps free, if it may go there. */
    function check(s: Spot, q: Req): { cells: number[]; front: number[] } | null {
      const cells: number[] = [];
      for (let z = s.z0; z <= s.z1; z++)
        for (let x = s.x0; x <= s.x1; x++) {
          if (x < box.a || x > box.b || z < box.c || z > box.d) return null;
          const i = w.idx(x, z);
          if (!w.data[i] || res[i] !== 0 || reg.data[i] !== id) return null;
          cells.push(i);
        }
      // Touching nothing but the walls, and no gap too narrow to walk through.
      const ring = q.at === 'centre' ? Math.ceil((q.clear ?? 1) / c) : 1;
      for (let z = s.z0 - ring; z <= s.z1 + ring; z++)
        for (let x = s.x0 - ring; x <= s.x1 + ring; x++) {
          if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) continue;
          if (!w.inside(x, z)) return null;
          const i = w.idx(x, z);
          const wall = wh.data[i] > 0 || (q.run !== undefined && against.has(i));
          if (q.at === 'centre' ? blockedAt(x, z) : !wall && blockedAt(x, z)) return null;
        }
      // Anything two cells out (straight or slanting) must be reached through blocked cells, i.e. be
      // part of what the piece already touches: else the one free cell between is a gap too narrow
      // to walk through.
      for (let z = s.z0 - 2; z <= s.z1 + 2; z++)
        for (let x = s.x0 - 2; x <= s.x1 + 2; x++) {
          const ox = x < s.x0 ? x - s.x0 : x > s.x1 ? x - s.x1 : 0;
          const oz = z < s.z0 ? z - s.z0 : z > s.z1 ? z - s.z1 : 0;
          if (Math.max(Math.abs(ox), Math.abs(oz)) !== 2 || !blockedAt(x, z)) continue;
          if (!blockedAt(x - Math.sign(ox) * (Math.abs(ox) === 2 ? 1 : 0), z - Math.sign(oz) * (Math.abs(oz) === 2 ? 1 : 0))) return null;
        }
      // The floor kept in front for whoever uses it.
      const front: number[] = [];
      const fd = Math.ceil((q.front ?? 0) / c - 0.01);
      for (let k = 1; k <= fd; k++) {
        const f = s.face;
        const xs = f.x > 0 ? [s.x1 + k] : f.x < 0 ? [s.x0 - k] : range2(s.x0, s.x1);
        const zs = f.z > 0 ? [s.z1 + k] : f.z < 0 ? [s.z0 - k] : range2(s.z0, s.z1);
        for (const x of xs)
          for (const z of zs) {
            if (!w.inside(x, z) || blockedAt(x, z) || reg.get(x, z) !== id) return null;
            front.push(w.idx(x, z));
          }
      }
      return { cells, front };
    }
  }

  // Still every bit of floor reachable as before? Else take out the pieces by the floor cut off,
  // and look again.
  for (let guard = 0; guard < 40 && placed.length; guard++) {
    const now = reachableFor(w, PASS_RADIUS, layout.markers.spawn.pos, 5);
    // Floor cut off: a nook of a few cells between a piece and a wall is no loss; anything bigger is.
    const cut = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (base[i] && w.data[i] && !now[i]) cut[i] = 1;
    const lost: number[] = [];
    for (let i = 0; i < N; i++) {
      if (cut[i] !== 1) continue;
      const blob = [i];
      cut[i] = 2;
      for (let k = 0; k < blob.length; k++) {
        const j = blob[k];
        for (const n of [j - 1, j + 1, j - w.w, j + w.w])
          if (n >= 0 && n < N && cut[n] === 1 && Math.abs((n % w.w) - (j % w.w)) <= 1) ((cut[n] = 2), blob.push(n));
      }
      if (blob.length > NOOK) lost.push(...blob);
    }
    if (!lost.length) break;
    const near = (a: number, b: number) => Math.abs((a % w.w) - (b % w.w)) <= 3 && Math.abs(Math.floor(a / w.w) - Math.floor(b / w.w)) <= 3;
    let drop = placed.filter((p) => p.cells.some((ci) => lost.some((li) => near(ci, li))));
    if (!drop.length) drop = [placed[placed.length - 1]];
    for (const p of drop.reverse()) {
      for (const [i, r0, w0] of [...p.undo].reverse()) ((res[i] = r0), (w.data[i] = w0));
      items.splice(items.indexOf(p.item), 1);
      placed.splice(placed.indexOf(p), 1);
    }
  }
  for (const f of finish) f();

  extra.furniture = items;
  extra.roomUses = uses;

  // The key parts lie on the furniture, once it stands.
  {
    const avoid = [
      ...layout.portals.filter((q) => q.kind === 'door').map((q) => ({ p: q.pos, r: 1.4 })),
      { p: layout.markers.spawn.pos, r: 3 },
      { p: layout.markers.exitApproach, r: 3 },
    ];
    const spots = items.flatMap((it) => keySpotsOn(it)).map((s) => ({ ...s, region: reg.get(w.cx(s.pos.x), w.cz(s.pos.z)) }));
    layout.markers.keys = placeKeysOnSpots(w, spots.filter((s) => s.region >= 0), layout.markers.spawn.pos, rng.fork('keys'), avoid);
  }
}

interface Spot {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  face: Vec2;
  /** Back against a wall. */
  back: boolean;
  score: number;
}

const SIDES = [
  { id: 'N', axis: 'x', face: { x: 0, z: 1 } },
  { id: 'S', axis: 'x', face: { x: 0, z: -1 } },
  { id: 'W', axis: 'z', face: { x: 1, z: 0 } },
  { id: 'E', axis: 'z', face: { x: -1, z: 0 } },
] as const;

function range2(a: number, b: number): number[] {
  const out: number[] = [];
  for (let x = a; x <= b; x++) out.push(x);
  return out;
}

/**
 * Where a key part may lie on a piece (as palaceFurniture draws it): on a table top clear
 * of what stands on it, or on a seat, each with the floor beside it to stand on.
 */
function keySpotsOn(it: FurnitureItem): Omit<KeySpot, 'region'>[] {
  const th = Math.atan2(it.face.x, it.face.z);
  const at = (u: number, v: number): Vec2 => ({ x: it.pos.x + Math.cos(th) * u + Math.sin(th) * v, z: it.pos.z - Math.sin(th) * u + Math.cos(th) * v });
  const W = it.w;
  const front = it.d / 2;
  const back = -it.d / 2;
  /** Part at (u, v), `top` the surface under it, stood for at (su, sv). */
  const S = (u: number, v: number, top: number, su: number, sv: number) => ({ show: at(u, v), on: top, pos: at(su, sv) });
  switch (it.kind) {
    case 'console':
      return [-0.35, 0.35].map((u) => S(u, 0, 0.86, u, front + 0.5));
    case 'sideboard':
    case 'commode': {
      const h = it.kind === 'sideboard' ? 0.92 : 0.86;
      return [-W / 6, W / 6].map((u) => S(u, front - 0.15, h, u, front + 0.5));
    }
    case 'desk':
      return [S(0, front - 0.17, 0.8, 0, front + 0.5)];
    case 'diningTable': {
      const L = W - 0.3;
      return [-1, 1].map((s) => S(s * (L / 2 - 0.3), 0, 0.775, s * (W / 2 + 0.5), 0));
    }
    case 'gameTable':
      return [S(0.3, -0.3, 0.745, 1.25, -1.25)];
    case 'readingTable':
      return [S(-0.75, 0, 0.785, -(W / 2 + 0.5), 0)];
    case 'dressingTable':
      return [S(0, back + 0.25, 0.74, 0, front + 0.5)];
    case 'sofaSet':
      return [-0.3, 0.3].map((u) => S(u, back + 1.4, 0.45, u, front + 0.5));
    case 'wallChairs':
      return [-0.32, 0.32].map((u) => S(u, back + 0.3, 0.5, u, front + 0.5));
    case 'bench':
      return [-W / 4, W / 4].flatMap((u) => [S(u, 0, 0.5, u, front + 0.5), S(u, 0, 0.5, u, back - 0.5)]);
    // ---------- Islamic: low pieces, lived on near the floor
    case 'takht':
      return [-W / 4, W / 4].map((u) => S(u, front - 0.45, 0.55, u, front + 0.5));
    case 'divan':
      return [-W / 4, W / 4].map((u) => S(u, front - 0.22, 0.38, u, front + 0.5));
    case 'trayTable':
      return [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].map(([a, b]) => S(-0.12, 0.05, 0.52, a * 1.0, b * 1.0));
    case 'sofra':
      return [0, 1, 2, 3, 4].map((k) => {
        const a = ((k + 0.5) / 5) * Math.PI * 2;
        return S(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0.34, Math.cos(a) * 1.7, Math.sin(a) * 1.7);
      });
    case 'chest':
      return [S(0, 0, 0.62, 0, front + 0.5)];
    case 'lowBed':
      return [-0.4, 0.4].map((u) => S(u, front - 0.6, 0.44, u, front + 0.5));
    case 'lowDesk':
      return [S(0, back + 0.3, 0.4, 0, front + 0.5)];
    case 'kursi':
      return [S(0, 0, 0.885, 0, front + 0.5)];
    case 'chairRow': {
      const n = Math.max(2, Math.floor(W / 0.65));
      return Array.from({ length: n }, (_, k) => -W / 2 + (W * (k + 0.5)) / n).map((u) => S(u, 0, 0.5, u, front + 0.5));
    }
    default:
      return [];
  }
}
