import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Grid } from '../core/grid';
import type { PalaceExtra } from '../gen/palace';
import type { Rect, StageLayout } from '../gen/types';

/**
 * Pipeline step 5 for the palace (design memo: 宮殿の生成 / 3D化), gray-box stage:
 * walls come from the wall-height grid, merged greedily into boxes; rooms get high ceilings,
 * corridors low ones, so stepping through a door opens up the space.
 */

export interface BuiltLevel {
  group: THREE.Group;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  background: THREE.Color;
  dispose(): void;
}

const WALL = 0xbdb8ae;
const FLOOR = 0x8f8a80;
const CEILING = 0xa8a398;

export function buildPalace(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as PalaceExtra;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  const wallMat = track(new THREE.MeshLambertMaterial({ color: WALL }));
  const floorMat = track(new THREE.MeshLambertMaterial({ color: FLOOR }));
  const ceilMat = track(new THREE.MeshLambertMaterial({ color: CEILING, side: THREE.DoubleSide }));

  // Walls: solid cells (wall height > 0 and not a doorway), merged by equal height.
  const wh = extra.wallHeight;
  const solid = (x: number, z: number) => (extra.doorway.get(x, z) ? 0 : wh.get(x, z));
  const wallBoxes = greedyBoxes(wh, solid).map(({ rect, value }) => boxGeo(rect, 0, value));
  // Lintels above doorways.
  const lintel = (x: number, z: number) => (extra.doorway.get(x, z) ? wh.get(x, z) : 0);
  const lintelBoxes = greedyBoxes(wh, lintel).map(({ rect, value }) => boxGeo(rect, extra.doorHeight, value));
  const walls = mergeGeometries([...wallBoxes, ...lintelBoxes]);
  [...wallBoxes, ...lintelBoxes].forEach((g) => g.dispose());
  group.add(new THREE.Mesh(track(walls), wallMat));

  // Floor.
  const b = layout.bounds;
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
  group.add(floor);

  // Ceilings per region.
  const ceilGeos: THREE.BufferGeometry[] = [];
  for (const r of layout.regions) {
    if (r.ceiling === undefined) continue;
    const xs = r.poly.map((p) => p.x);
    const zs = r.poly.map((p) => p.z);
    const rect: Rect = { x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs) };
    const g = new THREE.PlaneGeometry(rect.x1 - rect.x0, rect.z1 - rect.z0);
    g.rotateX(Math.PI / 2);
    g.translate((rect.x0 + rect.x1) / 2, r.ceiling, (rect.z0 + rect.z1) / 2);
    ceilGeos.push(g);
  }
  if (ceilGeos.length) {
    group.add(new THREE.Mesh(track(mergeGeometries(ceilGeos)), ceilMat));
    ceilGeos.forEach((g) => g.dispose());
  }

  // Pedestals for the key parts.
  const pedMat = track(new THREE.MeshLambertMaterial({ color: 0x9a948a }));
  const pedGeo = track(new THREE.CylinderGeometry(0.28, 0.34, 0.9, 8));
  for (const k of layout.markers.keys) {
    const ped = new THREE.Mesh(pedGeo, pedMat);
    ped.position.set(k.pos.x, 0.45, k.pos.z);
    group.add(ped);
  }

  // Lighting: hemisphere fill plus one directional light so wall orientations read differently.
  group.add(new THREE.HemisphereLight(0xf4f0ff, 0xa49c8e, 1.6));
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.1);
  sun.position.set(0.4, 1, 0.25);
  group.add(sun);

  return {
    group,
    fogColor: new THREE.Color(0xd8d4cc),
    fogNear: 6,
    fogFar: 38,
    background: new THREE.Color(0xd8d4cc),
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function boxGeo(r: Rect, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(r.x1 - r.x0, y1 - y0, r.z1 - r.z0);
  g.translate((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2);
  return g;
}

/** Merge cells with the same non-zero value into maximal-ish rectangles (row-greedy). */
export function greedyBoxes(grid: Grid<Float32Array>, value: (x: number, z: number) => number): { rect: Rect; value: number }[] {
  const used = new Uint8Array(grid.w * grid.h);
  const out: { rect: Rect; value: number }[] = [];
  for (let z = 0; z < grid.h; z++)
    for (let x = 0; x < grid.w; x++) {
      const v = value(x, z);
      if (!v || used[grid.idx(x, z)]) continue;
      let x1 = x;
      while (x1 + 1 < grid.w && !used[grid.idx(x1 + 1, z)] && value(x1 + 1, z) === v) x1++;
      let z1 = z;
      grow: while (z1 + 1 < grid.h) {
        for (let xx = x; xx <= x1; xx++) if (used[grid.idx(xx, z1 + 1)] || value(xx, z1 + 1) !== v) break grow;
        z1++;
      }
      for (let zz = z; zz <= z1; zz++) for (let xx = x; xx <= x1; xx++) used[grid.idx(xx, zz)] = 1;
      out.push({
        rect: { x0: grid.ox + x * grid.cell, z0: grid.oz + z * grid.cell, x1: grid.ox + (x1 + 1) * grid.cell, z1: grid.oz + (z1 + 1) * grid.cell },
        value: v,
      });
    }
  return out;
}
