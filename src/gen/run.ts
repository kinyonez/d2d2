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
  /** Canal, hotel, space port and train style; undefined = the theme has none. */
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
  { theme: 'train', style: 'orient' },
  { theme: 'train', style: 'subway' },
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
 * Background tracks that suit each kind of map (track numbers as in bgm_NN.mp3, from 1), keyed by
 * theme or theme/style. Both deserts share one list.
 */
export const BGM_FOR: Readonly<Record<string, readonly number[]>> = {
  palace: [2, 6, 9],
  islamic: [2, 3, 4, 5, 7],
  museum: [1, 2, 3, 8, 9, 14],
  desert: [3, 4],
  'hotel/tokyo': [1, 2, 8, 10, 13, 14, 15, 17],
  'hotel/miami': [1, 8, 14],
  'canal/venice': [2, 3, 5],
  'canal/chinese': [3, 4, 5, 9, 16],
  'canal/levant': [2, 3, 4, 5, 6, 7, 9],
  'spaceport/clean': [1, 4, 6, 8, 9, 14],
  'spaceport/dirty': [2, 6, 10, 13, 15, 16, 17],
  office: [2, 4, 8, 10, 11, 13, 15, 17],
  'train/orient': [2, 3, 5, 6, 9],
  'train/subway': [10, 11, 13, 15, 16, 17],
};

/** Which list of BGM_FOR a map draws from. */
export function musicKey(theme: string, style?: string): string {
  if (theme === 'namib') return 'desert';
  return style && BGM_FOR[`${theme}/${style}`] ? `${theme}/${style}` : theme;
}

/**
 * Background track (index into the `count` tracks, i.e. bgm_NN.mp3 is NN - 1) for the `visit`-th map of
 * kind `key` this run: drawn from that kind's list like cards from a shuffled pack, the pack shuffled
 * anew once used up, never the same track twice running across the reshuffle. A kind with no list
 * draws from all tracks. -1 with no tracks.
 */
export function trackFor(runSeed: number, key: string, visit: number, count: number): number {
  if (count <= 0) return -1;
  const listed = (BGM_FOR[key] ?? []).map((n) => n - 1).filter((i) => i < count);
  const pack = listed.length ? listed : Array.from({ length: count }, (_, i) => i);
  const n = pack.length;
  const order = (round: number) => new Rng(hashInts(runSeed, hashString('bgm-order'), hashString(key), round)).shuffle([...pack]);
  if (n === 2) return order(0)[visit % 2];
  const round = Math.floor(visit / n);
  const o = order(round);
  if (round > 0 && n > 1 && o[0] === order(round - 1)[n - 1]) [o[0], o[1]] = [o[1], o[0]];
  return o[visit % n];
}

/** How many maps of music kind `key` come before stage `index` this run (normal mode). */
export function visitsBefore(runSeed: number, index: number, key: string): number {
  let k = 0;
  for (let i = 0; i < index; i++) {
    const p = patternAt(runSeed, i);
    if (musicKey(p.theme, p.style) === key) k++;
  }
  return k;
}

/** Maps the black cat can be found on (game/catSpot.ts says where). */
export function catPattern(p: Pattern): boolean {
  return ['palace', 'museum', 'islamic', 'canal', 'office'].includes(p.theme) || (p.theme === 'spaceport' && p.style === 'clean') || (p.theme === 'train' && p.style === 'orient');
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
  train: 'Train',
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
  orient: 'Orient Express',
  subway: 'New York 1980s',
};

/** "Canal city · Venice" */
export function placeName(theme: string, style?: string): string {
  const t = THEME_NAMES[theme] ?? theme;
  return style ? `${t} · ${STYLE_NAMES[style] ?? style}` : t;
}
