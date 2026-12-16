import { Rng, attemptSeed, stageSeed } from '../core/rng';
import { CANAL_STYLES, generateCanal, type CanalStyle } from './canal';
import { addCourtyard } from './courtyard';
import { addMihrabs } from './mihrab';
import { addStatues } from './statues';
import { NAMIB_DESERT, generateDesert } from './desert';
import { generateHotel, type HotelStyle } from './hotel';
import { generateMuseum } from './museum';
import { generateOffice } from './office';
import { generateRoom } from './room';
import { generateTrain, TRAIN_STYLES, type TrainStyle } from './train';
import { generateSpaceport, type SpaceportStyle } from './spaceport';
import { addFurniture } from './furniture';
import { GenerationError, generatePalace } from './palace';
import type { StageLayout, ThemeId } from './types';
import { validateLayout } from './validate';

/**
 * Pipeline steps 1–4 (design memo: 全体アーキテクチャ): seed → 2D layout → placement → validation.
 * Pure logic, no engine calls, deterministic for a given (runSeed, stageIndex).
 */

export const MAX_ATTEMPTS = 64;

/** Themes the run picks from. */
export const AVAILABLE_THEMES: readonly ThemeId[] = ['palace', 'desert', 'canal', 'museum', 'islamic', 'namib', 'hotel', 'spaceport', 'office', 'train'];

export interface StagePlan {
  runSeed: number;
  stageIndex: number;
  seed: number;
  theme: ThemeId;
  /** Index into the door catalogue for this stage's exit door. */
  exitDoor: number;
  /** Variant/dimension/colour seed for the three key parts. */
  keySeed: number;
}

export function planStage(runSeed: number, stageIndex: number, forceTheme?: ThemeId): StagePlan {
  const seed = stageSeed(runSeed, stageIndex);
  const rng = new Rng(seed);
  return {
    runSeed,
    stageIndex,
    seed,
    theme: forceTheme ?? rng.fork('theme').pick(AVAILABLE_THEMES),
    exitDoor: Math.floor(rng.fork('door').next() * 0x7fffffff),
    keySeed: Math.floor(rng.fork('key').next() * 0x7fffffff),
  };
}

/**
 * `style` forces the canal, hotel, space port or train style (ignored when it isn't one of the theme's);
 * otherwise the seed picks it.
 */
export function generateLayout(theme: ThemeId, seed: number, style?: string): StageLayout {
  switch (theme) {
    case 'palace': {
      const l = generatePalace(seed);
      addCourtyard(l, 'palace', seed);
      addStatues(l, seed);
      addFurniture(l, 'baroque', seed);
      return l;
    }
    case 'islamic': {
      // The palace plan again, dressed as an Islamic palace.
      const l = generatePalace(seed);
      l.theme = 'islamic';
      addCourtyard(l, 'islamic', seed);
      addMihrabs(l, seed);
      addFurniture(l, 'islamic', seed);
      return l;
    }
    case 'desert':
      return generateDesert(seed);
    case 'namib':
      return generateDesert(seed, NAMIB_DESERT);
    case 'canal': {
      // The style shapes the plan too (Jiangnan towns stay low, Venice and the Levant have passages).
      return generateCanal(seed, {}, CANAL_STYLES.includes(style as CanalStyle) ? (style as CanalStyle) : undefined);
    }
    case 'museum':
      return generateMuseum(seed);
    case 'hotel':
      return generateHotel(seed, style === 'tokyo' || style === 'miami' ? (style as HotelStyle) : undefined);
    case 'spaceport':
      return generateSpaceport(seed, style === 'clean' || style === 'dirty' ? (style as SpaceportStyle) : undefined);
    case 'office':
      return generateOffice(seed);
    case 'train':
      return generateTrain(seed, TRAIN_STYLES.includes(style as TrainStyle) ? (style as TrainStyle) : undefined);
    case 'room':
      return generateRoom();
    default:
      throw new Error(`theme not implemented: ${theme}`);
  }
}

export interface GeneratedStage {
  plan: StagePlan;
  layout: StageLayout;
  attempts: number;
}

export function generateStage(runSeed: number, stageIndex: number, forceTheme?: ThemeId, style?: string): GeneratedStage {
  const plan = planStage(runSeed, stageIndex, forceTheme);
  let lastError = '';
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const seed = attemptSeed(plan.seed, attempt);
    try {
      const layout = generateLayout(plan.theme, seed, style);
      const v = validateLayout(layout);
      if (v.ok) return { plan, layout, attempts: attempt + 1 };
      lastError = v.reasons.join(', ');
    } catch (e) {
      if (!(e instanceof GenerationError)) throw e;
      lastError = e.message;
    }
  }
  throw new Error(`stage generation failed after ${MAX_ATTEMPTS} attempts: ${lastError}`);
}
