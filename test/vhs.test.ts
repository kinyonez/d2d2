import { describe, expect, it } from 'vitest';
import { TRACKING_PERIOD, trackingAt } from '../src/game/vhs';

describe('VHS tracking error', () => {
  it('comes once per spell, briefly, with no jump in strength', () => {
    for (let n = 0; n < 50; n++) {
      let on = 0;
      let peak = 0;
      let prev = 0;
      let starts = 0;
      for (let t = 0; t < TRACKING_PERIOD; t += 1 / 60) {
        const { pos, strength } = trackingAt(n * TRACKING_PERIOD + t);
        expect(strength).toBeGreaterThanOrEqual(0);
        expect(strength).toBeLessThanOrEqual(1);
        expect(pos).toBeGreaterThanOrEqual(0);
        expect(pos).toBeLessThanOrEqual(1.2);
        expect(Math.abs(strength - prev)).toBeLessThan(0.05);
        if (strength > 0) on += 1 / 60;
        if (strength > 0 && prev === 0) starts++;
        peak = Math.max(peak, strength);
        prev = strength;
      }
      expect(starts).toBe(1);
      expect(on).toBeLessThan(4.1);
      expect(peak).toBeGreaterThan(0.5);
    }
  });
});
