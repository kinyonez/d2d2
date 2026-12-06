import { describe, expect, it } from 'vitest';
import { bfsDistance } from '../src/core/grid';
import { Rng, stageSeed } from '../src/core/rng';
import { generatePalace, type PalaceExtra } from '../src/gen/palace';
import { generateStage } from '../src/gen/stage';
import { validateLayout } from '../src/gen/validate';

describe('rng', () => {
  it('is deterministic and in range', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 1000; i++) {
      const x = a.next();
      expect(x).toBe(b.next());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
  it('derives distinct stage seeds', () => {
    const seeds = new Set(Array.from({ length: 200 }, (_, i) => stageSeed(7, i)));
    expect(seeds.size).toBe(200);
  });
});

describe('palace generator', () => {
  it('produces the same layout for the same seed', () => {
    const a = generatePalace(12345);
    const b = generatePalace(12345);
    expect(Array.from(a.walkable.data)).toEqual(Array.from(b.walkable.data));
    expect(a.markers).toEqual(b.markers);
  });

  it('generates valid stages for 200 consecutive stage indices', () => {
    for (let i = 0; i < 200; i++) {
      const { layout, attempts } = generateStage(99, i, 'palace');
      expect(validateLayout(layout).ok).toBe(true);
      expect(attempts).toBeLessThan(16);
    }
  });

  it('makes every room reachable from the spawn', () => {
    for (let i = 0; i < 100; i++) {
      const { layout } = generateStage(3, i, 'palace');
      const w = layout.walkable;
      const d = bfsDistance(w, w.cx(layout.markers.spawn.pos.x), w.cz(layout.markers.spawn.pos.z));
      const reached = new Set<number>();
      const present = new Set(layout.regionMap.data);
      for (let c = 0; c < d.length; c++) if (d[c] >= 0) reached.add(layout.regionMap.data[c]);
      // Very short corridor edges can be painted over entirely by their neighbours; rooms never are.
      for (const r of layout.regions.filter((r) => r.kind === 'room' || present.has(r.id))) expect(reached.has(r.id), `stage ${i} region ${r.id} (${r.kind})`).toBe(true);
    }
  });

  it('keeps rooms rectangular, with no corridor notches', () => {
    for (let i = 0; i < 100; i++) {
      const { layout } = generateStage(21, i, 'palace');
      const extra = layout.extra as unknown as PalaceExtra;
      const g = layout.regionMap;
      extra.rooms.forEach((r, id) => {
        // Every cell inside the room's rectangle belongs to the room, and no cell outside it does.
        let inside = 0;
        for (let z = g.cz(r.z0); z < g.cz(r.z1); z++)
          for (let x = g.cx(r.x0); x < g.cx(r.x1); x++) {
            expect(g.get(x, z), `stage ${i} room ${id}`).toBe(id);
            inside++;
          }
        expect(g.data.filter((v) => v === id).length).toBe(inside);
      });
    }
  });

  it('keeps the stage enclosed', () => {
    const { layout } = generateStage(5, 0);
    const w = layout.walkable;
    for (let x = 0; x < w.w; x++) expect(w.get(x, 0) + w.get(x, w.h - 1)).toBe(0);
    for (let z = 0; z < w.h; z++) expect(w.get(0, z) + w.get(w.w - 1, z)).toBe(0);
  });

  it('puts walls wherever a cell is blocked (the bare plan, before courtyard or exhibits)', () => {
    const layout = generatePalace(generateStage(8, 0, 'palace').layout.seed);
    const extra = layout.extra as unknown as PalaceExtra;
    for (let i = 0; i < layout.walkable.data.length; i++) {
      if (!layout.walkable.data[i]) expect(extra.wallHeight.data[i]).toBeGreaterThan(0);
    }
  });
});
