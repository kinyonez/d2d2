import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Grid } from '../core/grid';
import type { Courtyard } from '../gen/courtyard';
import type { PalaceExtra } from '../gen/palace';
import { buildCourtyard } from './courtyardBuilder';
import { pickStatue } from './statueCatalog';
import type { Rect, StageLayout } from '../gen/types';
import { mergeAll } from './geom';
import type { BuiltLevel } from './level';
import { buildPalaceDecor } from './palaceDecor';
import { buildFurniture } from './palaceFurniture';
import { decal, makeTexture, type Ps1Texture } from './ps1';

/**
 * Pipeline step 5 for the palace (design memo: 宮殿の生成 / 3D化): walls come from the wall-height
 * grid, merged greedily into boxes; rooms get high ceilings, corridors low ones, so stepping through
 * a door opens up the space. The museum reuses the shell with its own look (museumBuilder.ts).
 */

// A baroque palace: cream stucco, checkered marble floors, silk-hung rooms, gilding, warm light.
const WALL = 0xefe3c8;
const FLOOR = 0xffffff;
const CEILING = 0xe9dcc0;
const FOG = 0xe6d6b8;
const TRIM = 0xf2e8d2;
const GOLD = 0xc9a24a;
const DARK_MARBLE = 0x3c4a40;

export interface ShellLook {
  wall: number;
  floor: number;
  ceiling: number;
  wallTex: Ps1Texture;
  floorTex: Ps1Texture;
  ceilingTex: Ps1Texture;
}

/** The courtyard (open to the sky) of a palace-plan layout, if it has one. */
export function courtyardOf(layout: StageLayout): Courtyard | undefined {
  return (layout.extra as unknown as PalaceExtra).courtyard;
}

/**
 * The palace-plan interior shared by the palace and the museum: walls from the wall-height grid
 * (merged greedily into boxes), lintels over doorways, the floor, and a ceiling per region.
 */
export function buildShell(layout: StageLayout, group: THREE.Group, track: <T extends { dispose(): void }>(x: T) => T, look: ShellLook): void {
  const extra = layout.extra as unknown as PalaceExtra;
  const textured = (m: THREE.MeshLambertMaterial, tex: Ps1Texture) => ((m.userData.ps1 = tex), track(m));
  const wallMat = textured(new THREE.MeshLambertMaterial({ color: look.wall }), look.wallTex);
  const floorMat = textured(new THREE.MeshLambertMaterial({ color: look.floor }), look.floorTex);
  const ceilMat = textured(new THREE.MeshLambertMaterial({ color: look.ceiling, side: THREE.DoubleSide }), look.ceilingTex);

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

  // Floor (split into tiles when first drawn: Ps1Renderer).
  const b = layout.bounds;
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
  group.add(floor);

  // Ceilings per region.
  const ceilGeos: THREE.BufferGeometry[] = [];
  const open = courtyardOf(layout)?.region;
  for (const r of layout.regions) {
    if (r.ceiling === undefined || r.id === open) continue;
    const rect = regionRect(r.poly);
    const g = new THREE.PlaneGeometry(rect.x1 - rect.x0, rect.z1 - rect.z0);
    g.rotateX(Math.PI / 2);
    g.translate((rect.x0 + rect.x1) / 2, r.ceiling, (rect.z0 + rect.z1) / 2);
    ceilGeos.push(g);
  }
  if (ceilGeos.length) {
    group.add(new THREE.Mesh(track(mergeGeometries(ceilGeos)), ceilMat));
    ceilGeos.forEach((g) => g.dispose());
  }
}

export function regionRect(poly: { x: number; z: number }[]): Rect {
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  return { x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs) };
}

export function buildPalace(layout: StageLayout): BuiltLevel {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  const plaster = track(makeTexture('plaster', layout.seed));
  const marble = track(makeTexture('marble', layout.seed + 1));
  const damask = track(makeTexture('damask', layout.seed + 2));
  const textured = (m: THREE.MeshLambertMaterial, tex: Ps1Texture) => ((m.userData.ps1 = tex), track(m));
  buildShell(layout, group, track, {
    wall: WALL,
    floor: FLOOR,
    ceiling: CEILING,
    wallTex: { map: plaster, size: 2.5 },
    floorTex: { map: marble, size: 1.8 },
    ceilingTex: { map: plaster, size: 3 },
  });

  // Ornament: mouldings, pilasters, silk panels, gilding, coffered ceilings.
  const decor = buildPalaceDecor(layout);
  const trimMat = textured(new THREE.MeshLambertMaterial({ color: TRIM }), { map: plaster, size: 1.5 });
  const goldMat = track(new THREE.MeshLambertMaterial({ color: GOLD, emissive: 0x2a1c00 }));
  const darkMat = textured(new THREE.MeshLambertMaterial({ color: DARK_MARBLE }), { map: marble, size: 0.8 });
  const silkMat = textured(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), { map: damask, size: 0.9 });
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material, colors = false) => {
    const g = mergeAll(geos, colors);
    if (g) group.add(new THREE.Mesh(track(g), mat));
  };
  add(decor.trim, trimMat);
  add(decor.beams, trimMat);
  add(decor.gold, decal(goldMat));
  add(decor.skirting, darkMat);
  add(decor.panels, decal(silkMat), true);

  // Chandeliers in the larger rooms: chain, gilded ring with candle arms, crystal drops.
  const chandGold: THREE.BufferGeometry[] = [];
  const candles: THREE.BufferGeometry[] = [];
  const flames: THREE.BufferGeometry[] = [];
  for (const r of layout.regions) {
    if (r.kind !== 'room' || r.ceiling === undefined || r.id === courtyardOf(layout)?.region) continue;
    const rect = regionRect(r.poly);
    if ((rect.x1 - rect.x0) * (rect.z1 - rect.z0) < 30) continue;
    const cx = (rect.x0 + rect.x1) / 2;
    const cz = (rect.z0 + rect.z1) / 2;
    const y = r.ceiling - 1.8;
    chandGold.push(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 4).translate(cx, y + 0.9, cz));
    chandGold.push(new THREE.TorusGeometry(0.6, 0.05, 4, 16).rotateX(Math.PI / 2).translate(cx, y, cz));
    chandGold.push(new THREE.SphereGeometry(0.16, 8, 6).translate(cx, y - 0.1, cz));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const px = cx + Math.cos(a) * 0.6;
      const pz = cz + Math.sin(a) * 0.6;
      candles.push(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 5).translate(px, y + 0.13, pz));
      flames.push(new THREE.OctahedronGeometry(0.05, 0).translate(px, y + 0.29, pz));
      flames.push(new THREE.OctahedronGeometry(0.06, 0).scale(1, 1.6, 1).translate(cx + Math.cos(a + 0.4) * 0.4, y - 0.25, cz + Math.sin(a + 0.4) * 0.4));
    }
  }
  add(chandGold, goldMat);
  add(candles, track(new THREE.MeshLambertMaterial({ color: 0xf6f0e0 })));
  add(flames, track(new THREE.MeshBasicMaterial({ color: 0xfff2c0 })));

  // The courtyard: arcade, parterre and fountain under the open sky.
  const court = courtyardOf(layout);
  if (court) buildCourtyard(court, 'palace', layout.regions[court.region].ceiling ?? 6, group, track, layout.seed);

  // Marble statues on their plinths, facing into the rooms.
  const marbleTex = track(makeTexture('paint', layout.seed + 7));
  const statueGeos: THREE.BufferGeometry[] = [];
  const plinthGeos: THREE.BufferGeometry[] = [];
  const plinthTops: THREE.BufferGeometry[] = [];
  for (const slot of (layout.extra as unknown as PalaceExtra).statues ?? []) {
    const st = pickStatue(slot.kind, slot.pick);
    const turn = Math.PI - slot.angle;
    const place = (g: THREE.BufferGeometry, y: number) => g.rotateY(turn).translate(slot.pos.x, y, slot.pos.z);
    const ph = slot.kind === 'bust' ? 1.15 : slot.kind === 'reclining' ? 0.7 : 0.9;
    if (slot.kind === 'bust') {
      plinthGeos.push(place(new THREE.CylinderGeometry(0.2, 0.24, ph - 0.12, 10).translate(0, (ph - 0.12) / 2, 0), 0));
      plinthTops.push(place(new THREE.BoxGeometry(slot.width, 0.12, slot.depth).translate(0, ph - 0.06, 0), 0));
    } else {
      plinthGeos.push(place(new THREE.BoxGeometry(slot.width + 0.12, 0.14, slot.depth + 0.12).translate(0, 0.07, 0), 0));
      plinthGeos.push(place(new THREE.BoxGeometry(slot.width, ph - 0.26, slot.depth).translate(0, 0.14 + (ph - 0.26) / 2, 0), 0));
      plinthTops.push(place(new THREE.BoxGeometry(slot.width + 0.1, 0.12, slot.depth + 0.1).translate(0, ph - 0.06, 0), 0));
    }
    if (!st) continue;
    // Shrink anything wider than its plinth.
    const { width, depth } = st.entry.size;
    const k = Math.min(1, (slot.width * 1.15) / Math.max(width, 0.01), (slot.depth * 1.15) / Math.max(depth, 0.01));
    statueGeos.push(place(st.geometry.clone().scale(k, k, k), ph));
  }
  add(plinthGeos, darkMat);
  add(plinthTops, trimMat);
  const statueMat = textured(new THREE.MeshLambertMaterial({ color: 0xf3efe6 }), { map: marbleTex, size: 1 });
  add(statueGeos, statueMat);

  // Furniture for each room's use (gen/furniture.ts).
  buildFurniture((layout.extra as unknown as PalaceExtra).furniture ?? [], 'baroque', group, track, layout.seed);

  // Pedestals for the key parts: a marble column with a gilded top.
  for (const k of layout.markers.keys) {
    const shaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.3, 0.8, 10)), darkMat);
    shaft.position.set(k.pos.x, 0.4, k.pos.z);
    const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.34, 0.26, 0.12, 10)), goldMat);
    cap.position.set(k.pos.x, 0.86, k.pos.z);
    group.add(shaft, cap);
  }

  // Lighting: hemisphere fill plus one directional light so wall orientations read differently.
  // Warm candle-and-window light.
  group.add(new THREE.HemisphereLight(0xfff0d8, 0xb89868, 2.6));
  const sun = new THREE.DirectionalLight(0xfff0d0, 1.2);
  sun.position.set(0.4, 1, 0.25);
  group.add(sun);

  return {
    group,
    fog: { color: new THREE.Color(FOG), near: 6, far: 38 },
    background: new THREE.Color(FOG),
    ...(court ? { sky: { zenith: 0x5b97cf, horizon: 0xdfe6ea } } : {}),
    groundAt: () => 0,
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
