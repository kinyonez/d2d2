import { Rng, attemptSeed, stageSeed } from '../core/rng';
import { generateCanal } from './canal';
import { addCourtyard } from './courtyard';
import { addMihrabs } from './mihrab';
import { addStatues } from './statues';
import { NAMIB_DESERT, generateDesert } from './desert';
import { generateHotel } from './hotel';
import { generateMuseum } from './museum';
import { generateSpaceport } from './spaceport';
import { GenerationError, generatePalace } from './palace';
import type { StageLayout, ThemeId } from './types';
import { validateLayout } from './validate';

/**
 * Pipeline steps 1–4 (design memo: 全体アーキテクチャ): seed → 2D layout → placement → validation.
 * Pure logic, no engine calls, deterministic for a given (runSeed, stageIndex).
 */

export const MAX_ATTEMPTS = 64;

/** Themes the run picks from. */
export const AVAILABLE_THEMES: readonly ThemeId[] = ['palace', 'desert', 'canal', 'museum', 'islamic', 'namib', 'hotel', 'spaceport'];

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

export function generateLayout(theme: ThemeId, seed: number): StageLayout {
  switch (theme) {
    case 'palace': {
      const l = generatePalace(seed);
      addCourtyard(l, 'palace', seed);
      addStatues(l, seed);
      return l;
    }
    case 'islamic': {
      // The palace plan again, dressed as an Islamic palace.
      const l = generatePalace(seed);
      l.theme = 'islamic';
      addCourtyard(l, 'islamic', seed);
      addMihrabs(l, seed);
      return l;
    }
    case 'desert':
      return generateDesert(seed);
    case 'namib':
      return generateDesert(seed, NAMIB_DESERT);
    case 'canal':
      return generateCanal(seed);
    case 'museum':
      return generateMuseum(seed);
    case 'hotel':
      return generateHotel(seed);
    case 'spaceport':
      return generateSpaceport(seed);
    default:
      throw new Error(`theme not implemented: ${theme}`);
  }
}

export interface GeneratedStage {
  plan: StagePlan;
  layout: StageLayout;
  attempts: number;
}

export function generateStage(runSeed: number, stageIndex: number, forceTheme?: ThemeId): GeneratedStage {
  const plan = planStage(runSeed, stageIndex, forceTheme);
  let lastError = '';
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const seed = attemptSeed(plan.seed, attempt);
    try {
      const layout = generateLayout(plan.theme, seed);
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
