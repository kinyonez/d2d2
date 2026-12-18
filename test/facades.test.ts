import { describe, expect, it } from 'vitest';
import * as P from '../src/core/poly';
import { buildFacades } from '../src/game/facades';
import { CANAL_STYLES, type CanalExtra } from '../src/gen/canal';
import { generateStage } from '../src/gen/stage';

describe('canal city facades', () => {
  it('have no door or window partly buried in a neighbouring building', () => {
    for (const style of CANAL_STYLES)
      for (let i = 0; i < 6; i++) {
        const extra = generateStage(70, i, 'canal', style).layout.extra as unknown as CanalExtra;
        const parts = buildFacades(extra.buildings, extra.buildingHeight, style, 5);
        let buried = 0;
        // Panes, shutters and door leaves (not the bands that run the length of a wall).
        for (const g of [...parts.glass, ...parts.shutters, ...parts.wood, ...parts.accent]) {
          g.computeBoundingBox();
          const b = g.boundingBox!;
          if (b.max.y - b.min.y < 0.5 || Math.hypot(b.max.x - b.min.x, b.max.z - b.min.z) > 2.6) continue;
          const pos = g.getAttribute('position');
          const inside = new Set<number>();
          for (let v = 0; v < pos.count; v++)
            extra.buildings.forEach((bd, k) => {
              const [x, y, z] = [pos.getX(v), pos.getY(v), pos.getZ(v)];
              if (y > (bd.base ?? 0) && y < bd.height && P.pointInPolygon(bd.poly, x, z) && P.edgeDist2(bd.poly, x, z) > 0.02) inside.add(k);
            });
          if (inside.size) buried++;
        }
        expect(buried, `${style} ${i}`).toBe(0);
      }
  });
});
