import { describe, expect, it } from 'vitest';
import { PATTERNS, patternOrder } from '../src/gen/run';
import { generateStage } from '../src/gen/stage';

const key = (p: { theme: string; style?: string }) => `${p.theme}/${p.style ?? ''}`;

describe('normal mode run', () => {
  it('visits every pattern once, in an order the run seed decides', () => {
    for (const seed of [1, 2, 3, 99, 12345]) {
      const order = patternOrder(seed);
      expect(order.length).toBe(PATTERNS.length);
      expect(new Set(order.map(key))).toEqual(new Set(PATTERNS.map(key)));
      expect(patternOrder(seed).map(key)).toEqual(order.map(key));
    }
    const firsts = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => key(patternOrder(s)[0])));
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('generates each pattern in its own style', () => {
    patternOrder(7).forEach((p, i) => {
      const { layout } = generateStage(7, i, p.theme, p.style);
      expect(layout.theme).toBe(p.theme);
      if (p.style) expect(layout.extra.style).toBe(p.style);
    });
  });
});
