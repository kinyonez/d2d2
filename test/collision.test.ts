import { describe, expect, it } from 'vitest';
import { bfsDistance } from '../src/core/grid';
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
});
