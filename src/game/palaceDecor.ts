import * as THREE from 'three';
import type { PalaceExtra } from '../gen/palace';
import type { StageLayout } from '../gen/types';
import { wallBox, wallFrame, type WallFrame } from './geom';

/**
 * Palace interior ornament (design memo: テーマ別の部品 — 壁パネル、柱、アーチ、室内扉の枠),
 * built from the wall grid: skirting, a dado rail and a crown moulding along every wall face,
 * pilasters with capitals along room walls, architraves round the doors, beams across room ceilings.
 */

export interface PalaceDecor {
  trim: THREE.BufferGeometry[];
  beams: THREE.BufferGeometry[];
}

export interface WallRun {
  /** Wall face from p to q, facing `n` (into the floor side). */
  p: { x: number; z: number };
  q: { x: number; z: number };
  n: { x: number; z: number };
  region: number;
}

export function buildPalaceDecor(layout: StageLayout): PalaceDecor {
  const extra = layout.extra as unknown as PalaceExtra;
  const wh = extra.wallHeight;
  const door = extra.doorway;
    const out: PalaceDecor = { trim: [], beams: [] };
  const ceilingOf = (region: number) => layout.regions[region]?.ceiling ?? 3.2;

  const runs = wallRuns(layout);
  const c = wh.cell;

  for (const run of runs) {
    const { f, len } = wallFrame(run.p, run.q, run.n);
    const ceil = ceilingOf(run.region);
    const isRoom = layout.regions[run.region]?.kind === 'room';
    // Skirting, dado rail, crown moulding (two steps).
    out.trim.push(wallBox(f, 0, len, 0, 0.22, 0, 0.06));
    out.trim.push(wallBox(f, 0, len, 0.92, 1.0, 0, 0.05));
    out.trim.push(wallBox(f, 0, len, ceil - 0.16, ceil, 0, 0.16));
    out.trim.push(wallBox(f, 0, len, ceil - 0.34, ceil - 0.16, 0, 0.08));
    if (isRoom && len >= 2.4) pilasters(f, len, ceil);
  }

  // ---------- door architraves, on both faces of every door
  for (const portal of layout.portals) {
    if (portal.kind !== 'door') continue;
    const n = portal.normal;
    const t = { x: n.z, z: n.x };
    const hw = portal.width / 2;
    for (const s of [-1, 1]) {
      // March out of the doorway to the wall face on this side.
      let d = 0;
      while (d < 4 && door.get(door.cx(portal.pos.x + n.x * s * (d + 0.01)), door.cz(portal.pos.z + n.z * s * (d + 0.01)))) d += c / 2;
      const face = { x: portal.pos.x + n.x * s * d, z: portal.pos.z + n.z * s * d };
      const out2 = { x: n.x * s, z: n.z * s };
      const p = { x: face.x - t.x * hw, z: face.z - t.z * hw };
      const q = { x: face.x + t.x * hw, z: face.z + t.z * hw };
      const { f, len } = wallFrame(p, q, out2);
      const H = extra.doorHeight;
      const ceil = ceilingOf(layout.regionMap.get(layout.regionMap.cx(face.x + out2.x * 0.3), layout.regionMap.cz(face.z + out2.z * 0.3)));
      out.trim.push(wallBox(f, -0.24, 0, 0, H + 0.24, 0, 0.1));
      out.trim.push(wallBox(f, len, len + 0.24, 0, H + 0.24, 0, 0.1));
      out.trim.push(wallBox(f, -0.24, len + 0.24, H, H + 0.24, 0, 0.1));
      // A small cornice over the door, if the room is tall enough.
      if (ceil - H > 1.2) out.trim.push(wallBox(f, -0.4, len + 0.4, H + 0.34, H + 0.46, 0, 0.2));
    }
  }

  // ---------- beams across room ceilings, along the short side
  for (const r of layout.regions) {
    if (r.kind !== 'room' || r.ceiling === undefined) continue;
    const xs = r.poly.map((v) => v.x);
    const zs = r.poly.map((v) => v.z);
    const x0 = Math.min(...xs) + c;
    const x1 = Math.max(...xs) - c;
    const z0 = Math.min(...zs) + c;
    const z1 = Math.max(...zs) - c;
    const alongX = x1 - x0 < z1 - z0; // beams span the short side
    const span0 = alongX ? z0 : x0;
    const span1 = alongX ? z1 : x1;
    const count = Math.floor((span1 - span0) / 2.6);
    for (let k = 1; k <= count; k++) {
      const s = span0 + ((span1 - span0) * k) / (count + 1);
      const g = new THREE.BoxGeometry(alongX ? x1 - x0 : 0.3, 0.32, alongX ? 0.3 : z1 - z0);
      g.translate(alongX ? (x0 + x1) / 2 : s, r.ceiling - 0.16, alongX ? s : (z0 + z1) / 2);
      out.beams.push(g);
    }
  }
  return out;

  function pilasters(f: WallFrame, len: number, ceil: number) {
    const count = Math.floor((len - 1.2) / 3.2) + 1;
    for (let k = 0; k < count; k++) {
      const u = len / 2 + (k - (count - 1) / 2) * 3.2;
      out.trim.push(wallBox(f, u - 0.32, u + 0.32, 0, 0.32, 0, 0.2));
      out.trim.push(wallBox(f, u - 0.25, u + 0.25, 0.32, ceil - 0.6, 0, 0.13));
      out.trim.push(wallBox(f, u - 0.36, u + 0.36, ceil - 0.6, ceil - 0.34, 0, 0.22));
    }
  }
}

/** Wall faces, as runs of floor cells with a wall on one side (split where the floor's region changes). */
export function wallRuns(layout: StageLayout): WallRun[] {
  const extra = layout.extra as unknown as PalaceExtra;
  const wh = extra.wallHeight;
  const door = extra.doorway;
  const regionMap = layout.regionMap;
  const c = wh.cell;
  const floor = (x: number, z: number) => wh.inside(x, z) && (wh.get(x, z) === 0 || door.get(x, z) === 1);
  const solid = (x: number, z: number) => wh.inside(x, z) && wh.get(x, z) > 0 && door.get(x, z) === 0;
  // ---------- wall faces, as runs of floor cells with a wall on one side
  const runs: WallRun[] = [];
  for (const [dx, dz] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ]) {
    const alongX = dz !== 0;
    const outer = alongX ? wh.h : wh.w;
    const inner = alongX ? wh.w : wh.h;
    for (let a = 0; a < outer; a++) {
      let start = -1;
      let reg = -1;
      for (let b = 0; b <= inner; b++) {
        const x = alongX ? b : a;
        const z = alongX ? a : b;
        const r = b < inner ? regionMap.get(x, z) : -2;
        const on = b < inner && floor(x, z) && !door.get(x, z) && solid(x + dx, z + dz);
        if (start >= 0 && (!on || r !== reg)) {
          // Face on the cell edge towards the wall.
          const line = alongX ? wh.oz + (dz < 0 ? a : a + 1) * c : wh.ox + (dx < 0 ? a : a + 1) * c;
          const s0 = (alongX ? wh.ox : wh.oz) + start * c;
          const s1 = (alongX ? wh.ox : wh.oz) + b * c;
          runs.push({
            p: alongX ? { x: s0, z: line } : { x: line, z: s0 },
            q: alongX ? { x: s1, z: line } : { x: line, z: s1 },
            n: { x: -dx, z: -dz },
            region: reg,
          });
          start = -1;
        }
        if (on && start < 0) (start = b), (reg = r);
      }
    }
  }

  return runs;
}
