import { describe, expect, it } from 'vitest';
import { bfsDistance } from '../src/core/grid';
import type { CanalExtra } from '../src/gen/canal';
import { generateStage } from '../src/gen/stage';
import { Ground } from '../src/gen/types';
import { validateLayout } from '../src/gen/validate';

describe('canal city generator', () => {
  it('is deterministic', () => {
    const a = generateStage(5, 3, 'canal').layout;
    const b = generateStage(5, 3, 'canal').layout;
    expect(Array.from(a.walkable.data)).toEqual(Array.from(b.walkable.data));
    expect(a.markers).toEqual(b.markers);
  });

  it('generates valid stages for 100 consecutive stage indices', () => {
    for (let i = 0; i < 100; i++) {
      const { layout, attempts } = generateStage(41, i, 'canal');
      expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
      expect(attempts).toBeLessThan(16);
    }
  }, 60_000);

  it('connects every street, keeps water unwalkable and the map edge closed', () => {
    for (let i = 0; i < 60; i++) {
      const { layout } = generateStage(8, i, 'canal');
      const w = layout.walkable;
      const d = bfsDistance(w, w.cx(layout.markers.spawn.pos.x), w.cz(layout.markers.spawn.pos.z));
      for (let c = 0; c < w.data.length; c++) {
        if (w.data[c]) expect(d[c], `stage ${i}: walkable cell cut off`).toBeGreaterThanOrEqual(0);
        if (layout.ground.data[c] === Ground.Water) expect(w.data[c]).toBe(0);
      }
      for (let x = 0; x < w.w; x++) expect(w.get(x, 0) + w.get(x, w.h - 1)).toBe(0);
      for (let z = 0; z < w.h; z++) expect(w.get(0, z) + w.get(w.w - 1, z)).toBe(0);
    }
  }, 60_000);

  it('puts the three key parts in different plazas and uses bridges', () => {
    for (let i = 0; i < 60; i++) {
      const { layout } = generateStage(12, i, 'canal');
      const extra = layout.extra as unknown as CanalExtra;
      const plazaOf = layout.markers.keys.map((k) => layout.regionMap.get(layout.regionMap.cx(k.pos.x), layout.regionMap.cz(k.pos.z)));
      expect(plazaOf.every((r) => r >= 0 && layout.regions[r].kind === 'plaza')).toBe(true);
      expect(new Set(plazaOf).size).toBe(3);
      expect(extra.bridges.length).toBeGreaterThanOrEqual(extra.canals.length > 0 ? 1 : 0);
    }
  }, 60_000);
});
