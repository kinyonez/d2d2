import { describe, expect, it } from 'vitest';
import type { FurnishedRoom, FurnitureItem } from '../src/gen/furniture';
import type { PalaceExtra } from '../src/gen/palace';
import { generateStage } from '../src/gen/stage';
import { validateLayout } from '../src/gen/validate';

describe('palace furniture', () => {
  for (const theme of ['palace', 'islamic'] as const)
    it(`furnishes every ${theme} room for a use, blocks the floor under each piece and keeps doorways clear`, () => {
      let pieces = 0;
      let rooms = 0;
      for (let i = 0; i < 12; i++) {
        const { layout } = generateStage(57, i, theme);
        expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
        const extra = layout.extra as unknown as PalaceExtra & {
          furniture: FurnitureItem[];
          roomUses: FurnishedRoom[];
        };
        const w = layout.walkable;
        const court = extra.courtyard?.region;
        const roomIds = layout.regions.filter((r) => r.kind === 'room' && r.id !== court).map((r) => r.id);
        expect(new Set(extra.roomUses.map((u) => u.region))).toEqual(new Set(roomIds));
        rooms += roomIds.length;
        // Cells in front of every doorway, 2 m in and the opening's width.
        const mouth = new Set<number>();
        for (let z = 1; z < w.h - 1; z++)
          for (let x = 1; x < w.w - 1; x++)
            for (const [dx, dz] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ])
              if (extra.doorway.get(x - dx, z - dz) && !extra.doorway.get(x, z) && extra.wallHeight.get(x, z) === 0)
                for (let k = 0; k < 4; k++) mouth.add(w.idx(x + dx * k, z + dz * k));
        for (const it of extra.furniture) {
          if (!it.blocks) continue;
          pieces++;
          const hx = (it.face.x !== 0 ? it.d : it.w) / 2 - 0.05;
          const hz = (it.face.z !== 0 ? it.d : it.w) / 2 - 0.05;
          for (let z = w.cz(it.pos.z - hz); z <= w.cz(it.pos.z + hz); z++)
            for (let x = w.cx(it.pos.x - hx); x <= w.cx(it.pos.x + hx); x++) {
              expect(w.get(x, z), `${it.kind} stands on blocked floor`).toBe(0);
              expect(mouth.has(w.idx(x, z)), `${it.kind} in front of a doorway (stage ${i})`).toBe(false);
            }
        }
      }
      expect(pieces / rooms).toBeGreaterThan(3);
    });
});
