import { describe, expect, it } from 'vitest';
import { bfsDistance } from '../src/core/grid';
import type { Courtyard } from '../src/gen/courtyard';
import { generatePalace } from '../src/gen/palace';
import { generateStage } from '../src/gen/stage';
import type { ThemeId } from '../src/gen/types';
import { validateLayout } from '../src/gen/validate';

describe('palace-plan courtyards', () => {
  for (const theme of ['palace', 'museum', 'islamic'] as ThemeId[])
    it(`${theme}: a courtyard in most stages, never with a key, floor still connected`, () => {
      let with_ = 0;
      for (let i = 0; i < 40; i++) {
        const { layout } = generateStage(57, i, theme);
        expect(layout.theme).toBe(theme);
        expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
        const c = (layout.extra as unknown as { courtyard?: Courtyard }).courtyard;
        // Same plan as the plain palace generator.
        expect(layout.regions).toEqual(generatePalace(layout.seed).regions);
        if (!c) continue;
        with_++;
        expect(layout.markers.keys.every((k) => k.regionId !== c.region)).toBe(true);
        expect(c.columns.length).toBeGreaterThan(6);
        const w = layout.walkable;
        const d = bfsDistance(w, w.cx(layout.markers.spawn.pos.x), w.cz(layout.markers.spawn.pos.z));
        for (let k = 0; k < w.data.length; k++) if (w.data[k]) expect(d[k], `stage ${i}`).toBeGreaterThanOrEqual(0);
      }
      expect(with_).toBeGreaterThan(30);
    });
});
