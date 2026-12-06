import { describe, expect, it } from 'vitest';
import { generateStage } from '../src/gen/stage';
import type { StatueSlot } from '../src/gen/statues';
import { validateLayout } from '../src/gen/validate';

describe('palace statues', () => {
  it('stand in the larger rooms of the Western palace only, and keep the stage valid', () => {
    let total = 0;
    for (let i = 0; i < 30; i++) {
      const { layout } = generateStage(83, i, 'palace');
      expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
      const slots = (layout.extra as unknown as { statues?: StatueSlot[] }).statues ?? [];
      total += slots.length;
      const w = layout.walkable;
      for (const s of slots) expect(w.get(w.cx(s.pos.x), w.cz(s.pos.z))).toBe(0);
      const isl = generateStage(83, i, 'islamic').layout;
      expect((isl.extra as unknown as { statues?: StatueSlot[] }).statues).toBeUndefined();
    }
    expect(total / 30).toBeGreaterThan(4);
  });
});
