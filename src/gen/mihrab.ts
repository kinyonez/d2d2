import { labelComponents } from '../core/grid';
import { Rng } from '../core/rng';
import type { PalaceExtra } from './palace';
import type { StageLayout, Vec2 } from './types';

/**
 * Mihrabs for the Islamic palace: the stage gets one qibla direction, and some of its rooms a mihrab
 * on the wall that faces it — every one on the same side. A mihrab stands a little proud of its wall,
 * so the floor just in front is blocked (only while the floor stays connected).
 */

export interface Mihrab {
  /** Middle of its foot, on the wall face. */
  centre: Vec2;
  /** Into the room (away from the qibla). */
  normal: Vec2;
  width: number;
  height: number;
  seed: number;
}

export function addMihrabs(layout: StageLayout, seed: number): void {
  const extra = layout.extra as unknown as PalaceExtra & { mihrabs?: Mihrab[]; qibla?: Vec2 };
  const rng = new Rng(seed).fork('mihrab');
  const w = layout.walkable;
  const qibla = rng.pick([
    { x: 0, z: -1 },
    { x: 1, z: 0 },
    { x: 0, z: 1 },
    { x: -1, z: 0 },
  ]);
  const avoid = [layout.markers.spawn.pos, layout.markers.exitApproach, ...layout.markers.keys.map((k) => k.pos)];
  const rooms = layout.regions
    .filter((r) => r.kind === 'room' && r.id !== extra.courtyard?.region && r.ceiling !== undefined)
    .map((r) => {
      const xs = r.poly.map((v) => v.x);
      const zs = r.poly.map((v) => v.z);
      return { r, f: { x0: Math.min(...xs) + w.cell, z0: Math.min(...zs) + w.cell, x1: Math.max(...xs) - w.cell, z1: Math.max(...zs) - w.cell } };
    });
  const out: Mihrab[] = [];
  const order = rng.shuffle(rooms.map((_, i) => i));
  for (const k of order) {
    const { r, f } = rooms[k];
    // The wall on the qibla side, as a line along x or z.
    const alongX = qibla.z !== 0;
    const line = qibla.z < 0 ? f.z0 : qibla.z > 0 ? f.z1 : qibla.x < 0 ? f.x0 : f.x1;
    const lo = alongX ? f.x0 : f.z0;
    const hi = alongX ? f.x1 : f.z1;
    const len = hi - lo;
    if (len < 3.5) continue;
    if (out.length >= 4 || (out.length >= 1 && !rng.chance(0.3))) continue;
    const width = len >= 5 ? 2.4 : 2.0;
    const normal = { x: -qibla.x, z: -qibla.z };
    const mid = (lo + hi) / 2;
    for (const o of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
      const c = mid + o;
      if (c - width / 2 < lo + 0.4 || c + width / 2 > hi - 0.4) continue;
      const centre = alongX ? { x: c, z: line } : { x: line, z: c };
      if (avoid.some((a) => Math.hypot(a.x - centre.x, a.z - centre.z) < 2.5)) continue;
      // No doorway in the wall row behind it, nor just beside it.
      let clear = true;
      for (let t = c - width / 2 - 1; clear && t <= c + width / 2 + 1; t += w.cell / 2) {
        const behind = alongX ? { x: t, z: line + qibla.z * 0.25 } : { x: line + qibla.x * 0.25, z: t };
        if (extra.doorway.get(w.cx(behind.x), w.cz(behind.z))) clear = false;
      }
      if (!clear) continue;
      // Block the strip of floor in front of it.
      const cells: number[] = [];
      for (let t = c - width / 2 + w.cell / 2; t < c + width / 2; t += w.cell) {
        const p = alongX ? { x: t, z: line + normal.z * 0.25 } : { x: line + normal.x * 0.25, z: t };
        const i = w.idx(w.cx(p.x), w.cz(p.z));
        if (!w.data[i] || layout.regionMap.data[i] !== r.id) clear = false;
        cells.push(i);
      }
      if (!clear) continue;
      for (const i of cells) w.data[i] = 0;
      if (labelComponents(w).sizes.length !== 1) {
        for (const i of cells) w.data[i] = 1;
        continue;
      }
      out.push({ centre, normal, width, height: Math.min(4.2, (r.ceiling ?? 5) - 1.0), seed: rng.int(0, 0x7fffffff) });
      break;
    }
  }
  extra.mihrabs = out;
  extra.qibla = qibla;
}
