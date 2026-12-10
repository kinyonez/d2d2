import { Rng, hashInts, hashString } from '../core/rng';
import type { ThemeId } from './types';

/**
 * Normal mode: one run visits every map pattern (each theme, and each style of the themes that have
 * styles) once, in a random order drawn from the run seed. The last pattern is played as the final
 * map, where a black cat leads the player to the room (gen/room.ts) and the ending.
 * Infinity mode keeps the old endless run: a random theme per stage (stage.ts: planStage).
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

/** Every pattern once, shuffled by the run seed. */
export function patternOrder(runSeed: number): Pattern[] {
  const rng = new Rng(hashInts(runSeed, hashString('pattern-order')));
  const out = [...PATTERNS];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Stage index of the final (cat) map in normal mode. */
export const FINAL_STAGE = PATTERNS.length - 1;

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
