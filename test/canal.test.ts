import { describe, expect, it } from 'vitest';
import { bfsDistance } from '../src/core/grid';
import { DEFAULT_CANAL, lotWidth, type CanalExtra } from '../src/gen/canal';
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

  it('leaves no house narrower than the narrowest lot', () => {
    for (let i = 0; i < 30; i++) {
      const extra = generateStage(23, i, 'canal').layout.extra as unknown as CanalExtra;
      for (const bd of extra.buildings) if (!bd.base) expect(lotWidth(bd.poly), `stage ${i}`).toBeGreaterThanOrEqual(DEFAULT_CANAL.minLotWidth);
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

  it('keeps Jiangnan towns to two floors and joins some Venetian and Levantine houses over the streets', () => {
    let passages = 0;
    for (let i = 0; i < 20; i++) {
      const cn = generateStage(70, i, 'canal', 'chinese').layout.extra as unknown as CanalExtra;
      expect(cn.style).toBe('chinese');
      for (const b of cn.buildings) expect(b.height).toBeLessThanOrEqual(2 * 3.2 + 0.5);
      expect(cn.buildings.some((b) => b.base)).toBe(false);
      for (const style of ['venice', 'levant'] as const) {
        const l = generateStage(71, i, 'canal', style).layout;
        const ex = l.extra as unknown as CanalExtra;
        for (const b of ex.buildings.filter((x) => x.base)) {
          passages++;
          expect(b.base).toBeGreaterThan(2.5);
          // The street runs on under the passage.
          const ring = b.poly[0];
          const cx = ring.slice(0, -1).reduce((s, v) => s + v[0], 0) / (ring.length - 1);
          const cz = ring.slice(0, -1).reduce((s, v) => s + v[1], 0) / (ring.length - 1);
          expect(l.walkable.get(l.walkable.cx(cx), l.walkable.cz(cz))).toBe(1);
          // Joined to a house of the same height.
          expect(ex.buildings[b.tint!].height).toBe(b.height);
        }
      }
    }
    expect(passages).toBeGreaterThan(10);
  }, 60_000);
});
