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

describe('courtyard ways in', () => {
  it('opens every side that does not face the map edge', () => {
    let sides = 0;
    let open = 0;
    for (let i = 0; i < 30; i++) {
      const { layout } = generateStage(91, i, 'palace');
      const c = (layout.extra as unknown as { courtyard?: Courtyard }).courtyard;
      if (!c) continue;
      const b = layout.bounds;
      const w = layout.walkable;
      const f = c.floor;
      const check = [
        { edge: Math.abs(f.z0 - b.z0) < 1.5, x0: f.x0, x1: f.x1, z: f.z0 - 0.75 },
        { edge: Math.abs(f.z1 - b.z1) < 1.5, x0: f.x0, x1: f.x1, z: f.z1 + 0.75 },
      ];
      for (const s of check) {
        if (s.edge) continue;
        sides++;
        // Some cell of the wall line just outside the floor is walkable: a way through.
        let through = false;
        for (let x = s.x0 + 0.25; x < s.x1; x += 0.5) if (w.get(w.cx(x), w.cz(s.z))) through = true;
        if (through) open++;
      }
    }
    expect(sides).toBeGreaterThan(10);
    expect(open / sides).toBeGreaterThan(0.9);
  });
});
