import { describe, expect, it } from 'vitest';
import { generateHotel, type HotelExtra } from '../src/gen/hotel';
import { generateStage } from '../src/gen/stage';
import { validateLayout } from '../src/gen/validate';

describe('hotel', () => {
  it('generates valid floors in both styles', () => {
    const styles = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const { layout } = generateStage(31, i, 'hotel');
      expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
      styles.add((layout.extra as unknown as HotelExtra).style);
    }
    expect(styles).toEqual(new Set(['tokyo', 'miami']));
  });

  it('has equal rooms either side of one corridor, doors alternating, 1–4 lines per half', () => {
    for (const style of ['tokyo', 'miami'] as const) {
      for (let s = 1; s < 30; s++) {
        const layout = generateHotel(s * 7919, style);
        const x = layout.extra as unknown as HotelExtra;
        const sizes = new Set(x.rooms.map((r) => `${r.rect.x1 - r.rect.x0}x${r.rect.z1 - r.rect.z0}`));
        expect(sizes.size).toBe(1);
        for (const top of [true, false]) {
          const half = x.rooms.filter((r) => r.top === top).sort((a, b) => a.rect.x0 - b.rect.x0);
          half.forEach((r, i) => expect(r.mirror).toBe(i % 2 === 1));
          const lines = x.lines.filter((l) => (l.z1 <= x.corridor.z0) === top);
          expect(lines.length).toBeGreaterThanOrEqual(1);
          expect(lines.length).toBeLessThanOrEqual(4);
        }
        // Halves are the same depth, split evenly by the corridor.
        const b = layout.bounds;
        expect(x.corridor.z0 - b.z0).toBeCloseTo(b.z1 - x.corridor.z1);
      }
    }
    // Miami: fewer, larger rooms.
    const t = generateHotel(5, 'tokyo').extra as unknown as HotelExtra;
    const m = generateHotel(5, 'miami').extra as unknown as HotelExtra;
    expect(m.rooms.length).toBeLessThan(t.rooms.length);
    expect(m.rooms[0].rect.x1 - m.rooms[0].rect.x0).toBeGreaterThan(t.rooms[0].rect.x1 - t.rooms[0].rect.x0);
  });
});
