import { Rng, hashInts, hashString } from '../core/rng';
import type { ThemeId } from './types';

/**
 * Normal mode: the run goes through every map pattern (each theme, and each style of the themes that
 * have styles) once, in a random order drawn from the run seed, then through all of them again in a
 * new order, and so on. On the maps a black cat can be found on (CAT_PATTERNS), it is there about half
 * the time (catOnStage). Once the player has met it CATS_TO_FINAL times, the next map with the cat on
 * it is played as the final map, where the cat leads the player to the room (gen/room.ts) and the
 * ending.
 * Infinity mode keeps the old endless run: a random theme per stage (stage.ts: planStage), no cat.
 */

export type RunMode = 'normal' | 'infinity';

export interface Pattern {
  theme: ThemeId;
  /** Canal, hotel and space port style; undefined = the theme has none. */
  style?: string;
}

export const PATTERNS: readonly Pattern[] = [
  { theme: 'palace' },
  { theme: 'museum' },
  { theme: 'islamic' },
  { theme: 'desert' },
  { theme: 'namib' },
  { theme: 'canal', style: 'venice' },
  { theme: 'canal', style: 'chinese' },
  { theme: 'canal', style: 'levant' },
  { theme: 'hotel', style: 'tokyo' },
  { theme: 'hotel', style: 'miami' },
  { theme: 'spaceport', style: 'clean' },
  { theme: 'spaceport', style: 'dirty' },
  { theme: 'office' },
];

/** Every pattern once, shuffled by the run seed; `round` > 0 for the later passes. */
export function patternOrder(runSeed: number, round = 0): Pattern[] {
  const rng = new Rng(round ? hashInts(runSeed, hashString('pattern-order'), round) : hashInts(runSeed, hashString('pattern-order')));
  const out = [...PATTERNS];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const samePattern = (a: Pattern, b: Pattern) => a.theme === b.theme && a.style === b.style;

/** The pattern of stage `index`: pass after pass over every pattern, never the same one twice in a row. */
export function patternAt(runSeed: number, index: number): Pattern {
  const n = PATTERNS.length;
  const round = Math.floor(index / n);
  const order = patternOrder(runSeed, round);
  if (round > 0 && samePattern(order[0], patternOrder(runSeed, round - 1)[n - 1])) [order[0], order[1]] = [order[1], order[0]];
  return order[index % n];
}

/**
 * Background track of stage `index` out of `count`: every track once in a random order drawn from the
 * run seed, then all of them again in a new order, never the same one twice in a row. -1 with no tracks.
 */
export function trackAt(runSeed: number, index: number, count: number): number {
  if (count <= 0) return -1;
  const order = (round: number) => new Rng(hashInts(runSeed, hashString('bgm-order'), round)).shuffle(Array.from({ length: count }, (_, i) => i));
  // Two tracks just take turns.
  if (count === 2) return order(0)[index % 2];
  const round = Math.floor(index / count);
  const o = order(round);
  if (round > 0 && count > 1 && o[0] === order(round - 1)[count - 1]) [o[0], o[1]] = [o[1], o[0]];
  return o[index % count];
}

/** Maps the black cat can be found on (game/catSpot.ts says where). */
export function catPattern(p: Pattern): boolean {
  return ['palace', 'museum', 'islamic', 'canal', 'office'].includes(p.theme) || (p.theme === 'spaceport' && p.style === 'clean');
}

/** Whether the cat is on stage `index` this run, if it is a cat map (about half the time). */
export function catOnStage(runSeed: number, index: number): boolean {
  return new Rng(hashInts(runSeed, hashString('cat-here'), index)).chance(0.5);
}

/** Meetings with the cat before the next map with the cat on it is the final map. */
export const CATS_TO_FINAL = 3;

const THEME_NAMES: Record<string, string> = {
  palace: 'Palace',
  desert: 'Desert',
  canal: 'Canal city',
  museum: 'Museum',
  islamic: 'Islamic palace',
  namib: 'Namib',
  hotel: 'Hotel',
  spaceport: 'Space port',
  office: 'Office',
  room: 'Home',
};

const STYLE_NAMES: Record<string, string> = {
  venice: 'Venice',
  chinese: 'Jiangnan',
  levant: 'Levant',
  tokyo: 'Tokyo',
  miami: 'Miami',
  clean: 'clean',
  dirty: 'dirty',
};

/** "Canal city · Venice" */
export function placeName(theme: string, style?: string): string {
  const t = THEME_NAMES[theme] ?? theme;
  return style ? `${t} · ${STYLE_NAMES[style] ?? style}` : t;
}
