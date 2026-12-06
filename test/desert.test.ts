import { describe, expect, it } from 'vitest';
import type { DesertExtra } from '../src/gen/desert';
import { generateStage } from '../src/gen/stage';
import { validateLayout } from '../src/gen/validate';
import { Terrain } from '../src/game/terrain';

describe('desert generator', () => {
  it('is deterministic', () => {
    const a = generateStage(777, 0, 'desert').layout;
    const b = generateStage(777, 0, 'desert').layout;
    expect(Array.from(a.walkable.data)).toEqual(Array.from(b.walkable.data));
    expect(a.markers).toEqual(b.markers);
  });

  it('generates valid stages for 100 stage indices', () => {
    for (let i = 0; i < 100; i++) {
      const { layout, attempts } = generateStage(42, i, 'desert');
      expect(validateLayout(layout).ok).toBe(true);
      expect(attempts).toBeLessThan(16);
    }
  }, 60_000);

  it('puts the three key parts in three different bands', () => {
    for (let i = 0; i < 50; i++) {
      const { layout } = generateStage(9, i, 'desert');
      expect(new Set(layout.markers.keys.map((k) => k.regionId)).size).toBe(3);
    }
  }, 30_000);

  it('places entrance and exit in different bands', () => {
    for (let i = 0; i < 50; i++) {
      const { layout } = generateStage(10, i, 'desert');
      const e = layout.portals.find((p) => p.kind === 'entrance')!;
      const x = layout.portals.find((p) => p.kind === 'exit')!;
      expect(e.b).not.toBe(x.a);
    }
  }, 30_000);

  it('closes the stage edge with an invisible wall', () => {
    const { layout } = generateStage(4, 0, 'desert');
    const w = layout.walkable;
    for (let x = 0; x < w.w; x++) expect(w.get(x, 0) + w.get(x, w.h - 1)).toBe(0);
    for (let z = 0; z < w.h; z++) expect(w.get(0, z) + w.get(w.w - 1, z)).toBe(0);
  });
});

describe('terrain', () => {
  it('interpolates exactly through its own vertices', () => {
    const { layout } = generateStage(5, 0, 'desert');
    const f = (layout.extra as unknown as DesertExtra).renderField;
    const t = new Terrain(f, f.ox, f.oz, f.w * f.cell, f.h * f.cell, 2);
    const pos = t.geometry().attributes.position;
    for (let i = 0; i < pos.count; i += 37) expect(t.heightAt(pos.getX(i), pos.getZ(i))).toBeCloseTo(pos.getY(i), 5);
  });
});
