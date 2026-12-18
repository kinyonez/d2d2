import { describe, expect, it } from 'vitest';
import { bfsDistance } from '../src/core/grid';
import { canTouch, findCatSpot } from '../src/game/catSpot';
import { PATTERNS, catPattern } from '../src/gen/run';
import { generateStage } from '../src/gen/stage';
import type { TrainExtra } from '../src/gen/train';

const POSE: Record<string, string> = { palace: 'drink', museum: 'drink', islamic: 'drink', canal: 'groom', office: 'sit', spaceport: 'sleep', train: 'sleep' };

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

  it('Orient Express: on a first-class sofa, not touched through the compartment walls', () => {
    for (let i = 0; i < 12; i++) {
      const { layout } = generateStage(500 + i, 2, 'train', 'orient');
      const spot = findCatSpot(layout)!;
      const extra = layout.extra as unknown as TrainExtra;
      const car = extra.cars.find((c) => spot.pos.x > c.x0 && spot.pos.x < c.x0 + c.length * 0.1)!;
      expect(car.kind).toBe('sleeper1');
      const u = (spot.pos.x - car.x0) * 10;
      const sofa = car.items.find((it) => it.kind === 'sofa' && u > it.u0 && u < it.u1)!;
      expect(spot.y).toBe(sofa.h);
      // Straight behind the sofa's back (the next compartment), and from the corridor beside it.
      const s = sofa.face === 'u+' ? -1 : 1;
      expect(canTouch(layout, { x: spot.pos.x + s * 1.2, z: spot.pos.z }, spot.pos)).toBe(false);
      expect(canTouch(layout, { x: spot.pos.x, z: spot.pos.z + 1.2 }, spot.pos)).toBe(false);
      // From the floor in front of it.
      expect(canTouch(layout, { x: spot.pos.x - s * 0.7, z: spot.pos.z }, spot.pos)).toBe(true);
    }
  });

  it('is nowhere on the other maps', () => {
    for (const p of PATTERNS.filter((x) => !catPattern(x))) {
      const { layout } = generateStage(77, 1, p.theme, p.style);
      expect(findCatSpot(layout)).toBeNull();
    }
  });
});
