import { describe, expect, it } from 'vitest';
import { PATTERNS, catOnStage, catPattern, patternAt, patternOrder } from '../src/gen/run';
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

describe('normal mode run, pass after pass', () => {
  it('goes through every pattern in each pass, never the same one twice in a row', () => {
    for (const seed of [1, 7, 4242]) {
      const n = PATTERNS.length;
      const stages = Array.from({ length: n * 4 }, (_, i) => patternAt(seed, i));
      for (let r = 0; r < 4; r++) expect(new Set(stages.slice(r * n, (r + 1) * n).map(key))).toEqual(new Set(PATTERNS.map(key)));
      for (let i = 1; i < stages.length; i++) expect(key(stages[i])).not.toBe(key(stages[i - 1]));
      // The first pass is the old order.
      expect(stages.slice(0, n).map(key)).toEqual(patternOrder(seed).map(key));
    }
  });

  it('has the cat on about half of the stages', () => {
    let on = 0;
    for (let i = 0; i < 400; i++) if (catOnStage(99, i)) on++;
    expect(on).toBeGreaterThan(160);
    expect(on).toBeLessThan(240);
  });

  it('lets the cat be found by fountains, bridges, desks and the clean port counter only', () => {
    expect(PATTERNS.filter(catPattern).map(key).sort()).toEqual(
      ['canal/chinese', 'canal/levant', 'canal/venice', 'islamic/', 'museum/', 'office/', 'palace/', 'spaceport/clean'].sort(),
    );
  });
});
