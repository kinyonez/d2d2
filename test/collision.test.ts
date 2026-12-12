import { describe, expect, it } from 'vitest';
import { Grid, bfsDistance, reachableFor } from '../src/core/grid';
import { Rng } from '../src/core/rng';
import { generateStage } from '../src/gen/stage';
import { PLAYER_RADIUS, resolveCollision } from '../src/game/player';

describe('player collision', () => {
  it('never lets a random walker reach a cell unreachable from the spawn', () => {
    for (let stage = 0; stage < 10; stage++) {
      const { layout } = generateStage(11, stage);
      const w = layout.walkable;
      const blocked = (cx: number, cz: number) => !w.get(cx, cz);
      const reach = bfsDistance(w, w.cx(layout.markers.spawn.pos.x), w.cz(layout.markers.spawn.pos.z));
      const rng = new Rng(stage);
      const p = { ...layout.markers.spawn.pos };
      let heading = rng.range(0, Math.PI * 2);
      for (let i = 0; i < 20000; i++) {
        if (rng.chance(0.02)) heading = rng.range(0, Math.PI * 2);
        // Run speed at 60 fps.
        p.x += Math.sin(heading) * 0.08;
        p.z -= Math.cos(heading) * 0.08;
        resolveCollision(p, PLAYER_RADIUS, blocked, w);
        const c = w.idx(w.cx(p.x), w.cz(p.z));
        expect(w.data[c], `stage ${stage} step ${i}`).toBe(1);
        expect(reach[c]).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('knows a gap a cell wide lets nobody through, and a diagonal street does', () => {
    // Two rooms joined by a corridor `width` cells wide.
    const rooms = (width: number) => {
      const g = Grid.u8(30, 12, 0.5);
      for (let z = 1; z < 11; z++)
        for (let x = 1; x < 29; x++) if (x < 10 || x > 19 || (z >= 5 && z < 5 + width)) g.data[g.idx(x, z)] = 1;
      return g;
    };
    for (const [width, through] of [
      [1, false],
      [2, true],
    ] as const) {
      const g = rooms(width);
      expect(reachableFor(g, PLAYER_RADIUS, { x: 2, z: 3 })[g.idx(25, 5)], `corridor ${width} cells`).toBe(through ? 1 : 0);
    }
    // A staircase street three cells wide, at 45°: the circle gets through.
    const g = Grid.u8(40, 40, 0.5);
    for (let k = 0; k < 36; k++) for (let o = 0; o < 3; o++) g.data[g.idx(k + o + 1, k + 2)] = 1;
    expect(reachableFor(g, PLAYER_RADIUS, { x: 1.25, z: 1.25 })[g.idx(37, 37)]).toBe(1);
  });
});
