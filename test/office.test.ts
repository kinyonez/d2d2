import { describe, expect, it } from 'vitest';
import { CUBE, DESK_H, OPENING, cubeToWorld, type OfficeExtra } from '../src/gen/office';
import { generateStage } from '../src/gen/stage';
import { validateLayout } from '../src/gen/validate';
import { EYE_HEIGHT } from '../src/game/player';

describe('office generator', () => {
  it('is deterministic', () => {
    const a = generateStage(5, 3, 'office').layout;
    const b = generateStage(5, 3, 'office').layout;
    expect(Array.from(a.walkable.data)).toEqual(Array.from(b.walkable.data));
    expect(a.markers).toEqual(b.markers);
  });

  it('generates valid stages', () => {
    for (let i = 0; i < 60; i++) {
      const { layout, attempts } = generateStage(17, i, 'office');
      expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
      expect(attempts).toBeLessThan(8);
    }
  }, 60_000);

  it('puts both doors on the north wall at aisle ends, and keys low on desks in cubicles', () => {
    for (let i = 0; i < 40; i++) {
      const { layout } = generateStage(23, i, 'office');
      const extra = layout.extra as unknown as OfficeExtra;
      const { entrance, exit, keys } = layout.markers;
      for (const d of [entrance, exit]) {
        expect(d.pos.z).toBeLessThan(0.5);
        expect(extra.aisles.some((x) => Math.abs(x - d.pos.x) < 1e-6)).toBe(true);
      }
      // The south side is the window wall.
      expect(extra.windowZ).toBeGreaterThan(layout.bounds.z1 - 0.5);
      // Partitions are just under the eye, the keys well under the partitions.
      expect(extra.params.partition).toBeLessThan(EYE_HEIGHT);
      expect(extra.params.partition).toBeGreaterThan(EYE_HEIGHT - 0.3);
      expect(new Set(keys.map((k) => k.regionId)).size).toBe(3);
      for (const k of keys) {
        expect(layout.regions[k.regionId].kind).toBe('room');
        expect(k.y!).toBeLessThan(DESK_H + 0.3);
        expect(Math.hypot(k.show!.x - k.pos.x, k.show!.z - k.pos.z)).toBeLessThan(1.0);
      }
    }
  });

  it('opens every cubicle at its outer corner, onto the aisles', () => {
    const { layout } = generateStage(3, 0, 'office');
    const extra = layout.extra as unknown as OfficeExtra;
    const w = layout.walkable;
    const free = (p: { x: number; z: number }) => w.get(w.cx(p.x), w.cz(p.z)) === 1;
    for (const c of extra.cubicles) {
      // Just inside the opening and just outside the outer corner are both open floor.
      expect(free(cubeToWorld(c, CUBE - OPENING / 2, CUBE - OPENING / 2))).toBe(true);
      expect(free(cubeToWorld(c, CUBE + 0.4, c.againstWall ? CUBE - 0.4 : CUBE + 0.4))).toBe(true);
    }
  });
});
