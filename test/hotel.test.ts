import { describe, expect, it } from 'vitest';
import { SUITE, generateHotel, hotelGroundAt, roomToWorld, type HotelExtra } from '../src/gen/hotel';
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
          half.forEach((r) => expect(r.mirror).toBe(r.index % 2 === 1));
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

  it('knocks two Miami rooms into a two-storey suite with a loft reached by the spiral stair', () => {
    for (let s = 1; s < 40; s++) {
      const layout = generateHotel(s * 104729, 'miami');
      const x = layout.extra as unknown as HotelExtra;
      const suite = x.suite!;
      expect(suite).toBeTruthy();
      expect(suite.rect.x1 - suite.rect.x0).toBeCloseTo(2 * x.params.roomW + 0.5);
      // Out over the terrace: past the building's face by the bay.
      expect(suite.rect.z1 - suite.rect.z0).toBeCloseTo(x.params.roomD + SUITE.bay);
      expect(suite.top ? suite.rect.z0 < layout.bounds.z0 : suite.rect.z1 > layout.bounds.z1).toBe(true);
      expect(validateLayout(layout).ok, `seed ${s}`).toBe(true);
      // One door into it.
      expect(layout.portals.filter((q) => q.kind === 'door' && q.b === suite.region)).toHaveLength(1);
      const H = x.params.height;
      const g = (u: number, v: number) => {
        const w = roomToWorld(suite, u, v);
        return hotelGroundAt(x, w.x, w.z);
      };
      const walk = (u: number, v: number) => {
        const w = roomToWorld(suite, u, v);
        return layout.walkable.get(layout.walkable.cx(w.x), layout.walkable.cz(w.z)) === 1;
      };
      // Loft up, entry hall and living room down, the stair in between.
      expect(g(6.5, 2.3)).toBe(H);
      expect(walk(6.5, 2.3)).toBe(true);
      expect(g(1.2, 2)).toBe(0);
      // The pit: a step down on the window side, then its floor.
      expect(g(SUITE.pit.u, SUITE.pit.v + 2.25)).toBeCloseTo(-SUITE.pit.depth / 2);
      expect(g(SUITE.pit.u, SUITE.pit.v + 1.2)).toBeCloseTo(-SUITE.pit.depth);
      expect(walk(SUITE.pit.u, SUITE.pit.v + 1.2)).toBe(true);
      expect(g(SUITE.pit.u, SUITE.pit.v + 3)).toBe(0);
      expect(g(SUITE.stair.u - 1.2, SUITE.stair.v + 0.2)).toBe(0);
      expect(g(SUITE.stair.u + 0.5, SUITE.stair.v - 1.2)).toBe(H);
      // Wherever the player can step from one walkable cell to the next, the floor never jumps.
      const m = layout.walkable;
      for (let cz = 0; cz < m.h; cz++)
        for (let cx = 0; cx < m.w; cx++) {
          if (!m.get(cx, cz)) continue;
          for (const [dx, dz] of [
            [1, 0],
            [0, 1],
          ]) {
            if (!m.inside(cx + dx, cz + dz) || !m.get(cx + dx, cz + dz)) continue;
            // The shared edge, sampled where a player's centre can be.
            for (const t of [0.35, 0.5, 0.65]) {
              const ex = m.ox + (cx + (dx ? 1 : t)) * m.cell;
              const ez = m.oz + (cz + (dz ? 1 : t)) * m.cell;
              const a = hotelGroundAt(x, ex - dx * 0.01, ez - dz * 0.01);
              const b = hotelGroundAt(x, ex + dx * 0.01, ez + dz * 0.01);
              expect(Math.abs(a - b), `seed ${s} at ${ex},${ez}`).toBeLessThan(0.3);
            }
          }
        }
    }
    // Tokyo has none.
    expect((generateHotel(5, 'tokyo').extra as unknown as HotelExtra).suite).toBeNull();
  });
});
