import { describe, expect, it } from 'vitest';
import { generateStage } from '../src/gen/stage';

/** Key parts lie on things: the furniture, or the sand, never on stands of their own. */
describe('key parts on things', () => {
  const cases: [string, string | undefined][] = [
    ['palace', undefined],
    ['islamic', undefined],
    ['hotel', 'tokyo'],
    ['hotel', 'miami'],
    ['spaceport', 'clean'],
    ['spaceport', 'dirty'],
  ];
  for (const [theme, style] of cases)
    it(`${theme} ${style ?? ''}: on furniture, stood for beside it`, () => {
      for (let s = 1; s <= 12; s++) {
        const { layout } = generateStage(500 + s, s, theme as never, style);
        const keys = layout.markers.keys;
        expect(new Set(keys.map((k) => k.regionId)).size).toBe(3);
        for (const k of keys) {
          expect(k.on, `seed ${s}`).toBeGreaterThan(0.3);
          expect(k.on, `seed ${s}`).toBeLessThan(1.2);
          expect(k.show).toBeDefined();
          expect(Math.hypot(k.show!.x - k.pos.x, k.show!.z - k.pos.z), `seed ${s}`).toBeLessThan(1.45);
        }
      }
    });
  it('desert: on the sand itself', () => {
    for (const theme of ['desert', 'namib'])
      for (let s = 1; s <= 6; s++) for (const k of generateStage(500 + s, s, theme as never).layout.markers.keys) expect(k.on).toBe(0);
  });
});
