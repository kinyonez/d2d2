import { describe, expect, it } from 'vitest';
import type { Mihrab } from '../src/gen/mihrab';
import { generateStage } from '../src/gen/stage';
import type { Vec2 } from '../src/gen/types';
import { validateLayout } from '../src/gen/validate';

describe('mihrabs', () => {
  it('stand in a few rooms of the Islamic palace, all on the same (qibla) side', () => {
    let total = 0;
    for (let i = 0; i < 30; i++) {
      const { layout } = generateStage(97, i, 'islamic');
      expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
      const extra = layout.extra as unknown as { mihrabs?: Mihrab[]; qibla?: Vec2 };
      const ms = extra.mihrabs ?? [];
      total += ms.length;
      expect(ms.length).toBeLessThanOrEqual(4);
      for (const m of ms) expect(m.normal).toEqual({ x: -extra.qibla!.x, z: -extra.qibla!.z });
      // The floor right in front of each is blocked.
      const w = layout.walkable;
      for (const m of ms) expect(w.get(w.cx(m.centre.x + m.normal.x * 0.25), w.cz(m.centre.z + m.normal.z * 0.25))).toBe(0);
    }
    expect(total / 30).toBeGreaterThan(1.5);
  });
});
