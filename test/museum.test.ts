import { describe, expect, it } from 'vitest';
import { bfsDistance } from '../src/core/grid';
import type { MuseumExtra } from '../src/gen/museum';
import { generatePalace } from '../src/gen/palace';
import { generateStage } from '../src/gen/stage';
import { validateLayout } from '../src/gen/validate';

describe('museum stage', () => {
  it('uses the palace plan unchanged apart from the exhibits', () => {
    const { layout, plan } = generateStage(17, 2, 'museum');
    const palace = generatePalace(layout.seed);
    expect(layout.theme).toBe('museum');
    expect(plan.theme).toBe('museum');
    expect(layout.regions).toEqual(palace.regions);
    expect(layout.markers).toEqual(palace.markers);
    // Cells under exhibits go from walkable to blocked; the only cells opened up are the courtyard's
    // new ways in (door openings bored through the wall).
    const door = (layout.extra as unknown as MuseumExtra).doorway.data;
    for (let i = 0; i < palace.walkable.data.length; i++)
      if (layout.walkable.data[i] !== palace.walkable.data[i]) {
        if (palace.walkable.data[i] === 1) continue;
        expect(door[i]).toBe(1);
      }
  });

  it('keeps every stage valid and its floor connected', () => {
    for (let i = 0; i < 60; i++) {
      const { layout } = generateStage(23, i, 'museum');
      expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
      const w = layout.walkable;
      const d = bfsDistance(w, w.cx(layout.markers.spawn.pos.x), w.cz(layout.markers.spawn.pos.z));
      for (let c = 0; c < w.data.length; c++) if (w.data[c]) expect(d[c], `stage ${i}`).toBeGreaterThanOrEqual(0);
      expect((layout.extra as unknown as MuseumExtra).exhibits.length).toBeGreaterThan(0);
    }
  });
});
