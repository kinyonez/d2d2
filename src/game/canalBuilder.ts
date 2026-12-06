import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Grid } from '../core/grid';
import { Rng } from '../core/rng';
import type { CanalExtra } from '../gen/canal';
import { Ground, type Rect, type StageLayout } from '../gen/types';
import type { BuiltLevel } from './level';
import { greedyBoxes } from './palaceBuilder';

/**
 * Canal city 3D (design memo: 水路都市 / 3D化), gray-box stage: buildings are the height grid
 * extruded into boxes, canals sit below street level with low curbs along the banks, bridges are
 * flat decks with parapets. A ring of buildings stands outside the map so the skyline closes.
 */

const BUILDING = 0xe4e0d8;
const PAVING = 0x9c968c;
const BANK = 0x847e74;
const WATER = 0x3f6f86;
const BRIDGE = 0xb0a898;
const SKY = 0xdcd8e2;

const RING = 24;

export function buildCanal(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as CanalExtra;
  const b = layout.bounds;
  const g = layout.walkable;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const addMerged = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    if (!geos.length) return;
    group.add(new THREE.Mesh(track(mergeGeometries(geos)), mat));
    geos.forEach((x) => x.dispose());
  };
  const buildingMat = track(new THREE.MeshLambertMaterial({ color: BUILDING }));
  const pavingMat = track(new THREE.MeshLambertMaterial({ color: PAVING }));
  const bankMat = track(new THREE.MeshLambertMaterial({ color: BANK }));
  const bridgeMat = track(new THREE.MeshLambertMaterial({ color: BRIDGE }));
  const waterMat = track(new THREE.MeshLambertMaterial({ color: WATER }));
  const water = -extra.waterDepth;

  // Land: solid slabs from below the water to street level, so the canal walls come for free.
  const isLand = new Grid(g.w, g.h, g.cell, g.ox, g.oz, new Float32Array(g.w * g.h));
  for (let i = 0; i < isLand.data.length; i++) isLand.data[i] = layout.ground.data[i] === Ground.Water ? 0 : 1;
  addMerged(
    greedyBoxes(isLand, (x, z) => isLand.get(x, z)).map(({ rect }) => box(rect, water - 0.6, 0)),
    pavingMat,
  );

  // Buildings.
  const bh = extra.buildingHeight;
  addMerged(
    greedyBoxes(bh, (x, z) => bh.get(x, z)).map(({ rect, value }) => box(rect, 0, value)),
    buildingMat,
  );

  // Water: the canals, carried on past the map edge between the ring buildings.
  const waterGeos: THREE.BufferGeometry[] = [];
  for (const c of extra.canals) {
    const r = { ...c };
    if (r.x0 <= b.x0) r.x0 -= RING + 40;
    if (r.x1 >= b.x1) r.x1 += RING + 40;
    if (r.z0 <= b.z0) r.z0 -= RING + 40;
    if (r.z1 >= b.z1) r.z1 += RING + 40;
    const pl = new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0);
    pl.rotateX(-Math.PI / 2);
    pl.translate((r.x0 + r.x1) / 2, water, (r.z0 + r.z1) / 2);
    waterGeos.push(pl);
  }
  addMerged(waterGeos, waterMat);

  // Curbs: a low kerb on walkable cells beside the water.
  const curbs: THREE.BufferGeometry[] = [];
  const isWater = (x: number, z: number) => layout.ground.get(x, z) === Ground.Water;
  const walkLand = (x: number, z: number) => g.get(x, z) === 1 && layout.ground.get(x, z) !== Ground.Bridge;
  const CURB = 0.22;
  const CURB_H = 0.3;
  for (let z = 0; z < g.h; z++) {
    // Runs along x for water above (north) / below (south).
    for (const dz of [-1, 1]) {
      let x0 = -1;
      for (let x = 0; x <= g.w; x++) {
        const on = x < g.w && walkLand(x, z) && isWater(x, z + dz);
        if (on && x0 < 0) x0 = x;
        if (!on && x0 >= 0) {
          const zEdge = g.oz + (dz < 0 ? z : z + 1) * g.cell;
          const zIn = zEdge - dz * CURB;
          curbs.push(box({ x0: g.ox + x0 * g.cell, x1: g.ox + x * g.cell, z0: Math.min(zEdge, zIn), z1: Math.max(zEdge, zIn) }, 0, CURB_H));
          x0 = -1;
        }
      }
    }
  }
  for (let x = 0; x < g.w; x++) {
    for (const dx of [-1, 1]) {
      let z0 = -1;
      for (let z = 0; z <= g.h; z++) {
        const on = z < g.h && walkLand(x, z) && isWater(x + dx, z);
        if (on && z0 < 0) z0 = z;
        if (!on && z0 >= 0) {
          const xEdge = g.ox + (dx < 0 ? x : x + 1) * g.cell;
          const xIn = xEdge - dx * CURB;
          curbs.push(box({ z0: g.oz + z0 * g.cell, z1: g.oz + z * g.cell, x0: Math.min(xEdge, xIn), x1: Math.max(xEdge, xIn) }, 0, CURB_H));
          z0 = -1;
        }
      }
    }
  }
  addMerged(curbs, bankMat);

  // Bridges: deck plus a parapet on each side, standing just over the water.
  const bridgeGeos: THREE.BufferGeometry[] = [];
  for (const br of extra.bridges) {
    const r = br.rect;
    bridgeGeos.push(box(r, -0.35, 0.02));
    const T = 0.3;
    const H = 0.95;
    if (br.alongX) {
      bridgeGeos.push(box({ ...r, z0: r.z0 - T, z1: r.z0 }, -0.35, H));
      bridgeGeos.push(box({ ...r, z0: r.z1, z1: r.z1 + T }, -0.35, H));
    } else {
      bridgeGeos.push(box({ ...r, x0: r.x0 - T, x1: r.x0 }, -0.35, H));
      bridgeGeos.push(box({ ...r, x0: r.x1, x1: r.x1 + T }, -0.35, H));
    }
  }
  addMerged(bridgeGeos, bridgeMat);

  // Plaza centrepieces: a low round step under the key-part pedestal.
  const pedMat = track(new THREE.MeshLambertMaterial({ color: 0xc9c3b8 }));
  const stepGeo = track(new THREE.CylinderGeometry(1.7, 1.8, 0.16, 12));
  const pedGeo = track(new THREE.CylinderGeometry(0.28, 0.34, 0.9, 8));
  for (const k of layout.markers.keys) {
    const step = new THREE.Mesh(stepGeo, pedMat);
    step.position.set(k.pos.x, 0.08, k.pos.z);
    const ped = new THREE.Mesh(pedGeo, pedMat);
    ped.position.set(k.pos.x, 0.45, k.pos.z);
    group.add(step, ped);
  }

  // A ring of buildings outside the map (gaps where canals run out), on land at street level.
  const ringRng = new Rng(layout.seed ^ 0x5a5a5a);
  const ringGeos: THREE.BufferGeometry[] = [];
  const blockedByCanal = (r: Rect) =>
    extra.canals.some((c) => {
      const e = { x0: c.x0 - 1, x1: c.x1 + 1, z0: c.z0 - 1, z1: c.z1 + 1 };
      // Canals that touch the map edge carry on outwards.
      const out = { ...e };
      if (c.x0 <= b.x0) out.x0 = -Infinity;
      if (c.x1 >= b.x1) out.x1 = Infinity;
      if (c.z0 <= b.z0) out.z0 = -Infinity;
      if (c.z1 >= b.z1) out.z1 = Infinity;
      return r.x0 < out.x1 && r.x1 > out.x0 && r.z0 < out.z1 && r.z1 > out.z0;
    });
  const ringLot = (r: Rect) => {
    if (blockedByCanal(r)) return;
    ringGeos.push(box(r, water - 0.6, ringRng.int(2, 4) * 3.2 + ringRng.range(0, 1.5)));
  };
  for (let x = b.x0 - RING; x < b.x1 + RING; ) {
    const w = ringRng.range(5, 10);
    ringLot({ x0: x, x1: x + w, z0: b.z0 - RING, z1: b.z0 });
    ringLot({ x0: x, x1: x + w, z0: b.z1, z1: b.z1 + RING });
    x += w;
  }
  for (let z = b.z0; z < b.z1; ) {
    const w = Math.min(ringRng.range(5, 10), b.z1 - z);
    ringLot({ x0: b.x0 - RING, x1: b.x0, z0: z, z1: z + w });
    ringLot({ x0: b.x1, x1: b.x1 + RING, z0: z, z1: z + w });
    z += w;
  }
  addMerged(ringGeos, buildingMat);

  // Soft daylight; walls facing different ways read apart.
  group.add(new THREE.HemisphereLight(0xf2f0ff, 0x8e887e, 1.7));
  const sun = new THREE.DirectionalLight(0xfff2e0, 1.2);
  sun.position.set(0.5, 1, 0.3);
  group.add(sun);

  return {
    group,
    background: new THREE.Color(SKY),
    fog: { color: new THREE.Color(SKY), near: 12, far: 70 },
    groundAt: () => 0,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function box(r: Rect, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(r.x1 - r.x0, y1 - y0, r.z1 - r.z0);
  g.translate((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2);
  return g;
}
