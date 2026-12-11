import { describe, expect, it } from 'vitest';
import { bfsDistance } from '../src/core/grid';
import { canTouch, findCatSpot } from '../src/game/catSpot';
import { PATTERNS, catPattern } from '../src/gen/run';
import { generateStage } from '../src/gen/stage';

const POSE: Record<string, string> = { palace: 'drink', museum: 'drink', islamic: 'drink', canal: 'sleep', office: 'sit', spaceport: 'groom' };

describe('black cat spots', () => {
  for (const p of PATTERNS.filter(catPattern)) {
    it(`${p.theme}${p.style ? ` ${p.style}` : ''}: found on most maps, within reach of the player`, () => {
      let found = 0;
      const n = 12;
      for (let i = 0; i < n; i++) {
        const { layout } = generateStage(500 + i, 2, p.theme, p.style);
        const spot = findCatSpot(layout);
        if (!spot) continue;
        found++;
        expect(spot.pose).toBe(POSE[p.theme]);
        expect(findCatSpot(layout)).toEqual(spot);
        // Some cell the player can walk to from the entrance is within touching distance.
        const w = layout.walkable;
        const d = bfsDistance(w, w.cx(layout.markers.spawn.pos.x), w.cz(layout.markers.spawn.pos.z));
        let near = false;
        for (let cz = 0; cz < w.h && !near; cz++)
          for (let cx = 0; cx < w.w && !near; cx++)
            if (d[w.idx(cx, cz)] >= 0 && canTouch(layout, { x: w.wx(cx), z: w.wz(cz) }, spot.pos)) near = true;
        expect(near).toBe(true);
      }
      expect(found).toBeGreaterThanOrEqual(n - 2);
    });
  }

  it('is nowhere on the other maps', () => {
    for (const p of PATTERNS.filter((x) => !catPattern(x))) {
      const { layout } = generateStage(77, 1, p.theme, p.style);
      expect(findCatSpot(layout)).toBeNull();
    }
  });
});
