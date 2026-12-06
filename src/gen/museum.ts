import { labelComponents } from '../core/grid';
import { Rng } from '../core/rng';
import { addCourtyard, type Courtyard } from './courtyard';
import { generatePalace, type PalaceExtra } from './palace';
import type { StageLayout, Vec2 } from './types';

/**
 * Museum stage: the palace plan as it is (same generator, same rooms and corridors), furnished as a
 * modern art museum. Only the free-standing exhibits need the 2D layer — sculpture plinths and
 * benches block the floor under them — and each is kept only if the floor stays connected.
 * Everything on the walls is decoration for the 3D builder.
 */

export interface Exhibit {
  kind: 'plinth' | 'bench';
  centre: Vec2;
  /** Footprint along x and z. */
  sx: number;
  sz: number;
  height: number;
  /** Which sculpture stands on a plinth (builder's variant index). */
  variant: number;
}

export interface MuseumExtra extends PalaceExtra {
  exhibits: Exhibit[];
  courtyard?: Courtyard;
}

export function generateMuseum(seed: number): StageLayout {
  const layout = generatePalace(seed);
  layout.theme = 'museum';
  addCourtyard(layout, 'museum', seed);
  const extra = layout.extra as unknown as MuseumExtra;
  const rng = new Rng(seed).fork('museum');
  const w = layout.walkable;
  const exhibits: Exhibit[] = [];
  // Keep away from things the player must reach or pass.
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
    // Inside the walls (a cell thick) with room to walk round.
    const r = { x0: Math.min(...xs) + 1.9, z0: Math.min(...zs) + 1.9, x1: Math.max(...xs) - 1.9, z1: Math.max(...zs) - 1.9 };
    if (r.x1 - r.x0 < 1 || r.z1 - r.z0 < 1) continue;
    const area = (r.x1 - r.x0 + 3.8) * (r.z1 - r.z0 + 3.8);
    const want = area > 90 ? 3 : area > 45 ? 2 : area > 22 ? 1 : 0;
    let placed = 0;
    for (let t = 0; t < 40 && placed < want; t++) {
      const longX = r.x1 - r.x0 >= r.z1 - r.z0;
      const bench = Math.max(r.x1 - r.x0, r.z1 - r.z0) >= 3 && rng.chance(0.35);
      const e: Exhibit = bench
        ? { kind: 'bench', centre: { x: 0, z: 0 }, sx: longX ? 1.8 : 0.5, sz: longX ? 0.5 : 1.8, height: 0.45, variant: 0 }
        : (() => {
            const s = rng.range(0.55, 0.9);
            return { kind: 'plinth' as const, centre: { x: 0, z: 0 }, sx: s, sz: s, height: rng.range(0.85, 1.1), variant: rng.int(0, 7) };
          })();
      e.centre = { x: rng.range(r.x0 + e.sx / 2, Math.max(r.x0 + e.sx / 2, r.x1 - e.sx / 2)), z: rng.range(r.z0 + e.sz / 2, Math.max(r.z0 + e.sz / 2, r.z1 - e.sz / 2)) };
      if (avoid.some((a) => Math.hypot(a.p.x - e.centre.x, a.p.z - e.centre.z) < a.r + Math.max(e.sx, e.sz) / 2)) continue;
      if (exhibits.some((o) => Math.hypot(o.centre.x - e.centre.x, o.centre.z - e.centre.z) < 2.6)) continue;
      // The cells under it (with a hand's breadth round it) must be open floor of this room.
      const cells: number[] = [];
      let ok = true;
      for (let cz = w.cz(e.centre.z - e.sz / 2 - 0.1); ok && cz <= w.cz(e.centre.z + e.sz / 2 + 0.1); cz++)
        for (let cx = w.cx(e.centre.x - e.sx / 2 - 0.1); cx <= w.cx(e.centre.x + e.sx / 2 + 0.1); cx++) {
          if (!w.get(cx, cz) || layout.regionMap.get(cx, cz) !== region.id) ok = false;
          cells.push(w.idx(cx, cz));
        }
      if (!ok) continue;
      for (const i of cells) w.data[i] = 0;
      if (labelComponents(w).sizes.length !== 1) {
        for (const i of cells) w.data[i] = 1;
        continue;
      }
      exhibits.push(e);
      placed++;
    }
  }
  extra.exhibits = exhibits;
  return layout;
}
