import { describe, expect, it } from 'vitest';
import { dropoutDips, tapeCurve } from '../src/game/vhsSound';

describe('VHS music', () => {
  it('saturates evenly, with silence staying silent', () => {
    expect(tapeCurve(0)).toBe(0);
    expect(tapeCurve(1)).toBe(1);
    expect(tapeCurve(-1)).toBe(-1);
    for (let x = -1; x < 1; x += 0.01) expect(tapeCurve(x + 0.01)).toBeGreaterThanOrEqual(tapeCurve(x));
  });

  it('dips now and then, never to silence, and loops without a jump', () => {
    for (let k = 0; k < 50; k++) {
      const d = dropoutDips(23 * 8000, 8000);
      expect(d[0]).toBe(0);
      expect(d[d.length - 1]).toBe(0);
      expect(Math.min(...d.filter((_, i) => i % 8 === 0))).toBeGreaterThan(-0.76);
      const share = d.reduce((n, x) => n + (x < 0 ? 1 : 0), 0) / d.length;
      expect(share).toBeGreaterThan(0.005);
      expect(share).toBeLessThan(0.15);
    }
  });
});
