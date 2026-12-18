import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildFacades } from '../src/game/facades';
import { buildHouses, ridgeAxis, type JiangnanParts } from '../src/game/jiangnan';
import type { CanalExtra } from '../src/gen/canal';
import { generateStage } from '../src/gen/stage';

/** Spots (on a 10 cm grid) where two roof slopes of different pitch or direction pass through each other. */
function crossings(roof: THREE.BufferGeometry[]): number {
  const STEP = 0.1;
  const at = new Map<number, { y: number; nx: number; nz: number }[]>();
  let found = 0;
  for (const g of roof) {
    const pos = g.getAttribute('position');
    const index = g.getIndex();
    const n = index ? index.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k)).map((v) => ({ x: pos.getX(v), y: pos.getY(v), z: pos.getZ(v) }));
      const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
      const v = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
      const N = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
      const l = Math.hypot(N.x, N.y, N.z);
      // Slopes only: no flat or upright faces, nor the upturned ends of ridges (boxes, 0.2 m wide).
      const box = g.type === 'BoxGeometry';
      if (box || l < 0.01 || Math.abs(N.y / l) < 0.8 || Math.abs(N.y / l) > 0.95) continue;
      const nx = N.x / N.y;
      const nz = N.z / N.y;
      const x1 = Math.max(a.x, b.x, c.x);
      const z1 = Math.max(a.z, b.z, c.z);
      for (let gx = Math.ceil(Math.min(a.x, b.x, c.x) / STEP); gx * STEP <= x1; gx++)
        for (let gz = Math.ceil(Math.min(a.z, b.z, c.z) / STEP); gz * STEP <= z1; gz++) {
          const x = gx * STEP;
          const z = gz * STEP;
          const s = [[a, b], [b, c], [c, a]].map(([p, q]) => Math.sign((q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x)));
          if (s.some((k) => k !== s[0])) continue;
          const y = a.y - nx * (x - a.x) - nz * (z - a.z);
          const key = (gx + 5000) * 100000 + gz + 5000;
          const here = at.get(key) ?? at.set(key, []).get(key)!;
          if (here.some((o) => Math.abs(o.y - y) < 0.08 && Math.hypot(o.nx - nx, o.nz - nz) > 0.05)) found++;
          here.push({ y, nx, nz });
        }
    }
  }
  return found;
}

describe('Jiangnan houses', () => {
  it('have roofs and eaves that stop where they meet, never running through each other', () => {
    for (let i = 0; i < 8; i++) {
      const extra = generateStage(70, i, 'canal', 'chinese').layout.extra as unknown as CanalExtra;
      const out: JiangnanParts = { walls: [], gables: [], roof: [], pieces: [] };
      const hang = buildHouses(extra.buildings.map((bd, k) => ({ house: k, poly: bd.poly, height: bd.height, color: 0, ax: ridgeAxis(bd.poly, extra.canals), firewall: false, out })));
      expect(out.pieces.length).toBeGreaterThan(extra.buildings.length);
      const { eaves } = buildFacades(out.pieces, extra.buildingHeight, 'chinese', 5, [], undefined, hang);
      expect(eaves.length).toBeGreaterThan(0);
      expect(crossings([...out.roof, ...eaves]), `stage ${i}`).toBe(0);
    }
  });

  it('cut the longer overhang off at the line where two roofs meet', () => {
    // Two gables side by side (ridges along x, parted at z = 7), one standing 0.3 m further out.
    const out: JiangnanParts = { walls: [], gables: [], roof: [], pieces: [] };
    const poly: [number, number][][] = [[[0, 0], [12, 0], [12, 14], [0.3, 14], [0.3, 7], [0, 7], [0, 0]]];
    buildHouses([{ house: 0, poly, height: 6.4, color: 0, ax: { x: 1, z: 0 }, firewall: false, out }]);
    // Pent roofs: the far one starts at x = 0.3 - 0.45, the near one at -0.45 and ends at the line.
    let near = Infinity;
    let far = Infinity;
    for (const g of out.roof) {
      const pos = g.getAttribute('position');
      for (let v = 0; v < pos.count; v++) {
        if (pos.getY(v) > 4.5) continue;
        if (pos.getZ(v) > 6.2 && pos.getZ(v) < 6.99) near = Math.min(near, pos.getX(v));
        if (pos.getZ(v) > 7.02 && pos.getZ(v) < 8) far = Math.min(far, pos.getX(v));
      }
    }
    expect(near).toBeCloseTo(-0.45, 1);
    expect(far).toBeGreaterThan(-0.2);
  });
});
