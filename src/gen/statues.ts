import { labelComponents } from '../core/grid';
import { Rng } from '../core/rng';
import type { PalaceExtra } from './palace';
import type { StageLayout, Vec2 } from './types';

/**
 * Marble statues for the (Western) palace: rooms of 55 m² or more get a plinth or two,
 * against the middle of a wall or in a corner, facing into the room. Which famous statue stands on
 * each is the 3D builder's choice (from the imported catalogue, by kind and seed). A plinth blocks
 * its footprint, and is kept only if the floor stays connected.
 */

export interface StatueSlot {
  pos: Vec2;
  /** Yaw the statue faces (0 = north, -z). */
  angle: number;
  kind: 'figure' | 'bust' | 'reclining';
  /** Plinth footprint, along and across the facing direction. */
  width: number;
  depth: number;
  /** Picks the statue from the catalogue. */
  pick: number;
}

export function addStatues(layout: StageLayout, seed: number): void {
  const extra = layout.extra as unknown as PalaceExtra & { statues?: StatueSlot[] };
  const rng = new Rng(seed).fork('statues');
  const w = layout.walkable;
  const slots: StatueSlot[] = [];
  const avoid: { p: Vec2; r: number }[] = [
    ...layout.markers.keys.map((k) => ({ p: k.pos, r: 2.4 })),
    ...layout.portals.filter((p) => p.kind !== 'opening').map((p) => ({ p: p.pos, r: 2.6 })),
    { p: layout.markers.spawn.pos, r: 3 },
    { p: layout.markers.exitApproach, r: 3 },
  ];
  for (const region of layout.regions) {
    if (region.kind !== 'room' || region.id === extra.courtyard?.region) continue;
    const xs = region.poly.map((v) => v.x);
    const zs = region.poly.map((v) => v.z);
    const f = { x0: Math.min(...xs) + w.cell, z0: Math.min(...zs) + w.cell, x1: Math.max(...xs) - w.cell, z1: Math.max(...zs) - w.cell };
    const area = (f.x1 - f.x0) * (f.z1 - f.z0);
    if (area < 55 || f.x1 - f.x0 < 6 || f.z1 - f.z0 < 6) continue;
    const want = area > 110 ? 2 : rng.chance(0.75) ? 1 : 0;
    const cx = (f.x0 + f.x1) / 2;
    const cz = (f.z0 + f.z1) / 2;
    const inset = 1.25;
    // Candidate spots: wall middles and corners, a little in from the walls.
    const spots: Vec2[] = rng.shuffle([
      { x: cx, z: f.z0 + inset },
      { x: cx, z: f.z1 - inset },
      { x: f.x0 + inset, z: cz },
      { x: f.x1 - inset, z: cz },
      { x: f.x0 + inset, z: f.z0 + inset },
      { x: f.x1 - inset, z: f.z0 + inset },
      { x: f.x0 + inset, z: f.z1 - inset },
      { x: f.x1 - inset, z: f.z1 - inset },
    ]);
    let placed = 0;
    for (const pos of spots) {
      if (placed >= want) break;
      if (avoid.some((a) => Math.hypot(a.p.x - pos.x, a.p.z - pos.z) < a.r)) continue;
      const kind = rng.pick(['figure', 'figure', 'figure', 'bust', 'reclining'] as const);
      const onWallX = Math.abs(pos.z - f.z0 - inset) < 0.01 || Math.abs(pos.z - f.z1 + inset) < 0.01;
      const corner = Math.abs(pos.x - cx) > 0.01 && Math.abs(pos.z - cz) > 0.01;
      if (kind === 'reclining' && corner) continue;
      const face = { x: cx - pos.x, z: cz - pos.z };
      const angle = corner ? Math.atan2(face.x, -face.z) : onWallX ? (pos.z < cz ? Math.PI : 0) : pos.x < cx ? Math.PI / 2 : -Math.PI / 2;
      const width = kind === 'reclining' ? 2.3 : kind === 'bust' ? 0.55 : 1.0;
      const depth = kind === 'reclining' ? 1.0 : kind === 'bust' ? 0.55 : 1.0;
      // Footprint in world axes (spots on x-walls run along x).
      const alongX = corner || onWallX;
      const hx = (alongX ? width : depth) / 2 + 0.1;
      const hz = (alongX ? depth : width) / 2 + 0.1;
      const cells: number[] = [];
      let ok = true;
      for (let z = w.cz(pos.z - hz); ok && z <= w.cz(pos.z + hz); z++)
        for (let x = w.cx(pos.x - hx); x <= w.cx(pos.x + hx); x++) {
          if (!w.get(x, z) || layout.regionMap.get(x, z) !== region.id) ok = false;
          cells.push(w.idx(x, z));
        }
      if (!ok) continue;
      for (const i of cells) w.data[i] = 0;
      if (labelComponents(w).sizes.length !== 1) {
        for (const i of cells) w.data[i] = 1;
        continue;
      }
      slots.push({ pos, angle, kind, width, depth, pick: rng.int(0, 0x7fffffff) });
      placed++;
    }
  }
  extra.statues = slots;
}
