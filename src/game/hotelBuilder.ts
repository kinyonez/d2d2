import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Batch } from './batch';
import { Rng } from '../core/rng';
import { faceToWorld, hotelGroundAt, localRect, roomToWorld, type HotelExtra, type HotelItem, type HotelRoom } from '../gen/hotel';
import type { Rect, StageLayout, Vec2 } from '../gen/types';
import { buildHotelView } from './hotelScenery';
import { buildSunset, buildSuite, suiteFloor, suiteShell } from './hotelSuite';
import {
  bedPanel,
  carpetTexture,
  closetTexture,
  crtScreen,
  exitSign,
  memphisPrint,
  numberPlate,
  suitePlate,
  vendingFront,
} from './hotelTextures';
import type { BuiltLevel } from './level';
import { greedyBoxes } from './palaceBuilder';
import { decal, makeTexture, type Ps1Texture } from './ps1';

/**
 * Hotel (gen/hotel.ts) in 3D. Tokyo: a 1990s business hotel at night, beige wallpaper, a maroon
 * corridor carpet, fluorescent light, vending machines; through the small window, 1980s Shinjuku in
 * neon. Miami: a 1980s resort in the afternoon, white lacquer and pastel, glass and marble, potted
 * palms; behind the terrace glazing, the pool deck, the road and the sea (hotelScenery.ts).
 */

interface Look {
  wall: number;
  ceiling: number;
  roomFloor: number;
  roomFloorTex: 'carpet' | 'marble';
  corridorFloor: number;
  frame: number;
  doorLeaf: number;
  skirting: number;
  fog: number;
}

const LOOKS: Record<'tokyo' | 'miami', Look> = {
  tokyo: { wall: 0xe6dcc4, ceiling: 0xf2efe6, roomFloor: 0x8c7c68, roomFloorTex: 'carpet', corridorFloor: 0x7a2630, frame: 0x4a3628, doorLeaf: 0x6a5040, skirting: 0x4a3a2e, fog: 0x101018 },
  miami: { wall: 0xf7f3ea, ceiling: 0xfbf9f4, roomFloor: 0xf4f1ea, roomFloorTex: 'marble', corridorFloor: 0x52c2c4, frame: 0xf4f2ec, doorLeaf: 0xf6f4ee, skirting: 0xd8d0c4, fog: 0xdfeef4 },
};

const MIAMI_PASTELS = [0xf4b6c2, 0x9fdcd4, 0xf8d9a8, 0xc9b8ea, 0xffc8a8];

function box(r: Rect, y0: number, y1: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(r.x1 - r.x0, y1 - y0, r.z1 - r.z0).translate((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2);
}

/** Plane w × h centred at (c, y), facing `dir`. */
function plane(c: Vec2, y: number, dir: Vec2, w: number, h: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(w, h).rotateY(Math.atan2(dir.x, dir.z)).translate(c.x, y, c.z);
}

export function buildHotel(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as HotelExtra;
  const style = extra.style;
  const look = LOOKS[style];
  const p = extra.params;
  const H = p.height;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const batch = new Batch(group, track);
  const rng = new Rng(layout.seed).fork('hotel3d');

  const plaster = track(makeTexture('plaster', layout.seed));
  const marbleTex = track(makeTexture('marble', layout.seed + 1));
  const woodTex = track(makeTexture('wood', layout.seed + 2));
  const textured = (m: THREE.MeshLambertMaterial, tex: Ps1Texture) => ((m.userData.ps1 = tex), track(m));
  // Every map-textured part is a thin plate laid on another surface: draw it as a decal so the two don't flicker.
  const mapped = (tex: THREE.Texture) => decal(track(new THREE.MeshLambertMaterial({ map: track(tex) })));
  const glowMapped = (tex: THREE.Texture) => decal(track(new THREE.MeshBasicMaterial({ map: track(tex) })));

  // Shared materials.
  const paint = track(new THREE.MeshLambertMaterial({ vertexColors: true })); // plain coloured parts
  const glow = track(new THREE.MeshBasicMaterial({ vertexColors: true })); // lamps, LEDs, neon
  const glowDecal = decal(track(new THREE.MeshBasicMaterial({ vertexColors: true }))); // lit faces on fittings
  const leafMat = track(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const paintDecal = decal(track(new THREE.MeshLambertMaterial({ vertexColors: true }))); // laid on walls and floors
  const woodMat = textured(new THREE.MeshLambertMaterial({ vertexColors: true }), { map: woodTex, size: 0.8 });
  const marbleMat = textured(new THREE.MeshLambertMaterial({ vertexColors: true }), { map: marbleTex, size: 0.9 });
  const glass = track(new THREE.MeshBasicMaterial({ color: style === 'tokyo' ? 0x5a6a88 : 0xbfe4ee, transparent: true, opacity: style === 'tokyo' ? 0.18 : 0.14, depthWrite: false }));
  const tableGlass = track(new THREE.MeshLambertMaterial({ color: 0xbfe8ea, transparent: true, opacity: 0.4, depthWrite: false }));

  // ---------------------------------------------------------------- shell
  const wallMat = textured(new THREE.MeshLambertMaterial({ color: look.wall }), style === 'tokyo' ? { map: plaster, size: 2.2 } : { map: track(makeTexture('paint', layout.seed + 9)), size: 2.5 });
  const wh = extra.wallHeight;
  const suite = extra.suite;
  // Rooms with a door on the corridor: the rooms and the suite.
  const doorRooms: HotelRoom[] = suite ? [...extra.rooms, suite] : extra.rooms;
  const winCells = wh.like(Uint8Array);
  // The suite's two-storey glazing is built with the suite (no sill, a head above the loft).
  const suiteWin = wh.like(Uint8Array);
  if (suite) {
    const a = roomToWorld(suite, suite.window.u0, 0);
    const b = roomToWorld(suite, suite.window.u1, 0);
    const z0 = suite.top ? suite.rect.z0 - 0.5 : suite.rect.z1;
    suiteWin.fillRect(Math.min(a.x, b.x), z0, Math.max(a.x, b.x), z0 + 0.5, 1);
  }
  for (const r of extra.rooms) {
    const a = roomToWorld(r, r.window.u0, 0);
    const b = roomToWorld(r, r.window.u1, 0);
    const z0 = r.top ? r.rect.z0 - 0.5 : r.rect.z1;
    winCells.fillRect(Math.min(a.x, b.x), z0, Math.max(a.x, b.x), z0 + 0.5, 1);
  }
  const solid = (x: number, z: number) => (extra.doorway.get(x, z) || winCells.get(x, z) || suiteWin.get(x, z) ? 0 : wh.get(x, z));
  const lintel = (x: number, z: number) => (extra.doorway.get(x, z) ? wh.get(x, z) : 0);
  const winv = (x: number, z: number) => winCells.get(x, z);
  const sill = extra.rooms[0].window.sill;
  const head = extra.rooms[0].window.head;
  const wallGeos = [
    ...greedyBoxes(wh, solid).map(({ rect, value }) => box(rect, 0, value)),
    ...greedyBoxes(wh, lintel).map(({ rect, value }) => box(rect, extra.doorHeight, value)),
    ...greedyBoxes(wh, winv).flatMap(({ rect }) => [...(sill > 0 ? [box(rect, 0, sill)] : []), box(rect, head, H)]),
    // Unit baths: solid to the ceiling.
    ...extra.baths.map((b) => box({ x0: b.x0 + 0.001, z0: b.z0 + 0.001, x1: b.x1 - 0.001, z1: b.z1 - 0.001 }, 0, H)),
    ...(suite ? suiteShell(extra) : []),
  ];
  group.add(new THREE.Mesh(track(mergeGeometries(wallGeos)), wallMat));
  wallGeos.forEach((g) => g.dispose());

  // Floors per region, the corridor carpet, thresholds; one ceiling.
  const roomFloorMat =
    look.roomFloorTex === 'marble'
      ? textured(new THREE.MeshLambertMaterial({ color: look.roomFloor }), { map: track(makeTexture('slabs', layout.seed + 8)), size: 2.4 })
      : textured(new THREE.MeshLambertMaterial({ color: look.roomFloor }), { map: track(carpetTexture('tokyo', layout.seed + 5)), size: 0.6 });
  const corridorMat = textured(new THREE.MeshLambertMaterial({ color: look.corridorFloor }), { map: track(carpetTexture(style, layout.seed + 6)), size: style === 'tokyo' ? 1.2 : 2.4 });
  const floorOf = (r: Rect) => new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0).rotateX(-Math.PI / 2).translate((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2);
  for (const r of extra.rooms) batch.add(roomFloorMat, floorOf(r.rect));
  if (suite) batch.add(roomFloorMat, suiteFloor(extra));
  batch.add(corridorMat, floorOf(extra.corridor));
  for (const n of extra.niches) batch.add(corridorMat, floorOf(n.rect));
  const b = layout.bounds;
  const ceilMat = textured(new THREE.MeshLambertMaterial({ color: look.ceiling, emissive: new THREE.Color(look.ceiling).multiplyScalar(0.45) }), { map: plaster, size: 3 });
  const ceilingOf = (r: Rect, y: number) => new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0).rotateX(Math.PI / 2).translate((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2);
  if (suite) {
    // One ceiling at H with the suite cut out of it; the suite's two storeys up.
    const sr = suite.rect;
    const parts: Rect[] = [
      { x0: b.x0, z0: b.z0, x1: b.x1, z1: sr.z0 },
      { x0: b.x0, z0: sr.z1, x1: b.x1, z1: b.z1 },
      // (Beside the suite only within the building: its bay stands out past the face.)
      { x0: b.x0, z0: Math.max(sr.z0, b.z0), x1: sr.x0, z1: Math.min(sr.z1, b.z1) },
      { x0: sr.x1, z0: Math.max(sr.z0, b.z0), x1: b.x1, z1: Math.min(sr.z1, b.z1) },
    ].filter((r) => r.x1 - r.x0 > 1e-6 && r.z1 - r.z0 > 1e-6);
    const geos = [...parts.map((r) => ceilingOf(r, H)), ceilingOf(sr, 2 * H)];
    group.add(new THREE.Mesh(track(mergeGeometries(geos)), ceilMat));
    geos.forEach((g) => g.dispose());
  } else group.add(new THREE.Mesh(track(ceilingOf(b, H)), ceilMat));

  // ---------------------------------------------------------------- rooms
  const panelMat = glowMapped(bedPanel());
  const closetMat = mapped(closetTexture(0xd8c6a4));
  const screens = [0, 1, 2].map((i) => glowMapped(crtScreen(layout.seed + i)));
  for (const r of extra.rooms) {
    const rr = new Rng(r.seed);
    const LB = (u0: number, u1: number, y0: number, y1: number, v0: number, v1: number) => box(localRect(r, u0, u1, v0, v1), y0, y1);
    const at = (u: number, v: number) => roomToWorld(r, u, v);
    const dir = (f: HotelItem['face']) => faceToWorld(r, f);
    const cyl = (u: number, v: number, rt: number, rb: number, y0: number, y1: number, seg = 8) => {
      const c = at(u, v);
      return new THREE.CylinderGeometry(rt, rb, y1 - y0, seg).translate(c.x, (y0 + y1) / 2, c.z);
    };
    const W = p.roomW;
    const D = p.roomD;

    // The room door, swung open flat against the side wall.
    const hinge = r.door[0];
    batch.add(paint, LB(hinge, hinge + 0.04, 0, extra.doorHeight - 0.02, 0.04, 0.04 + p.doorW - 0.06), look.doorLeaf);
    batch.add(paint, LB(hinge + 0.04, hinge + 0.09, 0.95, 0.99, 0.75, 0.88), 0xc8c4bc);

    // Skirting on the side walls and under the window.
    batch.add(paint, LB(0, 0.015, 0, 0.08, 0, D), look.skirting);
    batch.add(paint, LB(W - 0.015, W, 0, 0.08, 0, D), look.skirting);
    batch.add(paint, LB(0, W, 0, 0.08, D - 0.015, D), look.skirting);

    // Window: frame, glass, curtains.
    const w = r.window;
    const wv = D + 0.3;
    const frameC = style === 'tokyo' ? 0xb4b8bc : 0xf6f6f2;
    batch.add(paint, LB(w.u0, w.u1, w.head - 0.05, w.head, D, D + 0.5), frameC);
    batch.add(paint, LB(w.u0, w.u1, w.sill, w.sill + (w.sill > 0 ? 0.03 : 0.05), D - 0.04, D + 0.5), frameC);
    batch.add(paint, LB(w.u0, w.u0 + 0.05, w.sill, w.head, D, D + 0.5), frameC);
    batch.add(paint, LB(w.u1 - 0.05, w.u1, w.sill, w.head, D, D + 0.5), frameC);
    const mid = (w.u0 + w.u1) / 2;
    if (style === 'miami') batch.add(paint, LB(mid - 0.025, mid + 0.025, w.sill, w.head, wv - 0.04, wv + 0.04), frameC);
    batch.add(glass, plane(at(mid, wv), (w.sill + w.head) / 2, dir('v-'), w.u1 - w.u0, w.head - w.sill));
    const drape = style === 'tokyo' ? 0xc4ae86 : 0xf6f3ec;
    const drapeTop = style === 'tokyo' ? 2.25 : H - 0.05;
    const drapeBot = style === 'tokyo' ? 0.7 : 0.02;
    for (const [c0, c1] of [
      [w.u0 - 0.45, w.u0 + 0.05],
      [w.u1 - 0.05, w.u1 + 0.45],
    ]) {
      const a0 = Math.max(0.02, c0);
      const a1 = Math.min(W - 0.02, c1);
      for (let u = a0, k = 0; u < a1 - 0.01; u += 0.1, k++)
        batch.add(paint, LB(u, Math.min(a1, u + 0.1), drapeBot, drapeTop, D - 0.16 + (k % 2) * 0.04, D - 0.08 + (k % 2) * 0.04), drape);
    }
    batch.add(paint, LB(Math.max(0.02, w.u0 - 0.5), Math.min(W - 0.02, w.u1 + 0.5), drapeTop, drapeTop + 0.04, D - 0.14, D - 0.06), 0xb8b4ac);

    // Lights.
    const lampC = style === 'tokyo' ? 0xfff6e6 : 0xfffaf0;
    batch.add(glow, cyl(W / 2, D * 0.72, 0.26, 0.26, H - 0.04, H, 12), lampC);
    batch.add(glow, cyl(r.door[0] + 0.5, 0.9, 0.1, 0.1, H - 0.02, H, 8), lampC);

    if (style === 'tokyo') {
      // Unit bath door on the hallway face of the bath block.
      batch.add(paint, LB(1.47, 1.5, 0, 1.95, 0.35, 1.15), 0xe4ded2);
      batch.add(paint, LB(1.46, 1.5, 1.95, 2.0, 0.3, 1.2), look.frame);
      batch.add(paint, LB(1.46, 1.5, 0, 2.0, 0.3, 0.35), look.frame);
      batch.add(paint, LB(1.46, 1.5, 0, 2.0, 1.15, 1.2), look.frame);
      for (let y = 0.12; y < 0.42; y += 0.06) batch.add(paint, LB(1.455, 1.47, y, y + 0.025, 0.5, 1.0), 0x9a948a);
      batch.add(paint, LB(1.4, 1.47, 0.95, 0.98, 0.95, 1.08), 0xc8c8c4);
      // Closet doors on the hallway wall.
      batch.addUv(closetMat, plane(at(0.03, 1.5), 1.14, dir('u+'), 0.9, 2.12));
      // Headboard with its control panel, a reading lamp.
      batch.add(woodMat, LB(1.9, W, 0, 0.72, 2, 2.3), 0x8a6a4c);
      batch.addUv(panelMat, plane(at(2.45, 2.31), 0.62, dir('v+'), 0.9, 0.18));
      batch.add(paint, LB(2.35, 2.65, 1.15, 1.25, 2, 2.12), 0xd8d0c0);
      batch.add(glow, LB(2.37, 2.63, 1.14, 1.15, 2.01, 2.11), 0xfff0d0);
      // Bed.
      batch.add(woodMat, LB(1.9, W, 0.05, 0.3, 2.3, 4.3), 0x6a4a32);
      batch.add(paint, LB(1.92, W - 0.02, 0.3, 0.48, 2.32, 4.28), 0xf2f0ea);
      batch.add(paint, LB(1.9, W, 0.46, 0.55, 2.7, 4.32), 0xf6f4ee);
      batch.add(paint, LB(1.88, W, 0.38, 0.59, 3.55, 3.9), rr.pick([0x7a2630, 0x5a4636, 0x3a4a6a]));
      batch.add(paint, LB(2.05, 2.85, 0.48, 0.64, 2.36, 2.72), 0xffffff);
      // Desk with mini fridge, CRT TV, lamp, telephone and a mirror.
      batch.add(woodMat, LB(0, 0.55, 0.7, 0.74, 2.2, 3.9), 0x7a5a3e);
      batch.add(woodMat, LB(0, 0.55, 0, 0.7, 2.2, 2.25), 0x7a5a3e);
      batch.add(woodMat, LB(0, 0.55, 0, 0.7, 3.85, 3.9), 0x7a5a3e);
      batch.add(paint, LB(0.03, 0.48, 0, 0.5, 3.35, 3.82), 0xdcd8ce);
      batch.add(paint, LB(0.05, 0.47, 0.74, 1.12, 3.3, 3.76), 0x2a2a2e);
      batch.add(paint, LB(0.02, 0.3, 0.8, 1.06, 3.36, 3.7), 0x2a2a2e);
      batch.addUv(rr.pick(screens), plane(at(0.48, 3.53), 0.93, dir('u+'), 0.34, 0.26));
      batch.add(paint, cyl(0.25, 2.45, 0.06, 0.07, 0.74, 1.0), 0x8a7a60);
      batch.add(glow, cyl(0.25, 2.45, 0.1, 0.15, 1.0, 1.2, 10), 0xfff0d4);
      batch.add(paint, LB(0.1, 0.3, 0.74, 0.8, 2.7, 2.92), 0xe8e0c8);
      batch.add(paint, LB(0, 0.015, 1.02, 1.88, 2.5, 3.6), 0x5a4636);
      batch.add(paint, LB(0.015, 0.02, 1.06, 1.84, 2.54, 3.56), 0xaebcc4);
      // Chair facing the desk.
      batch.add(paint, LB(0.6, 1.05, 0.42, 0.48, 2.8, 3.3), 0x4a5a78);
      batch.add(paint, LB(0.99, 1.05, 0.48, 0.86, 2.82, 3.28), 0x4a5a78);
      for (const [lu, lv] of [
        [0.62, 2.82],
        [1.0, 2.82],
        [0.62, 3.26],
        [1.0, 3.26],
      ])
        batch.add(paint, LB(lu, lu + 0.03, 0, 0.42, lv, lv + 0.03), 0x3a3a3a);
      // Wall air conditioner above the window.
      batch.add(paint, LB(0.9, 2.1, 2.12, 2.42, D - 0.22, D), 0xf0f0ea);
      batch.add(paint, LB(0.95, 2.05, 2.14, 2.17, D - 0.24, D - 0.2), 0x6a6a6a);
      batch.add(glowDecal, LB(1.95, 2.0, 2.3, 2.33, D - 0.235, D - 0.21), 0x40ff70);
    } else {
      const pastel = rr.pick(MIAMI_PASTELS);
      const pastel2 = rr.pick(MIAMI_PASTELS.filter((c) => c !== pastel));
      // Louvred bath door.
      batch.add(paint, LB(2.97, 3, 0, 2.1, 0.6, 1.6), 0xf6f4ee);
      for (let y = 0.2; y < 1.9; y += 0.08) batch.add(paint, LB(2.955, 2.97, y, y + 0.03, 0.7, 1.5), 0xe2ded4);
      batch.add(paint, LB(2.9, 2.97, 1.0, 1.03, 1.42, 1.55), 0xd4b060);
      // Console with a marble vase of flowers, mirror above.
      batch.add(marbleMat, LB(0, 0.45, 0.76, 0.82, 1, 2.2), 0xffffff);
      batch.add(paint, LB(0, 0.4, 0, 0.76, 1.1, 1.3), 0xf6f4ee);
      batch.add(paint, LB(0, 0.4, 0, 0.76, 1.9, 2.1), 0xf6f4ee);
      const vase = at(0.22, 1.6);
      const lathe = new THREE.LatheGeometry(
        [
          [0.0, 0],
          [0.09, 0],
          [0.13, 0.12],
          [0.1, 0.28],
          [0.06, 0.36],
          [0.08, 0.42],
        ].map(([x, y]) => new THREE.Vector2(x, y)),
        10,
      );
      batch.add(marbleMat, lathe.translate(vase.x, 0.82, vase.z), 0xf2f0ec);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        batch.add(paint, new THREE.IcosahedronGeometry(0.06, 0).translate(vase.x + Math.cos(a) * 0.1, 1.3 + rr.range(-0.04, 0.08), vase.z + Math.sin(a) * 0.1), rr.pick([0xf0506e, 0xff8a5c, 0xffd35c, 0xffffff]));
        batch.add(paint, new THREE.BoxGeometry(0.01, 0.12, 0.01).translate(vase.x + Math.cos(a) * 0.07, 1.2, vase.z + Math.sin(a) * 0.07), 0x3e8a48);
      }
      batch.add(paint, LB(0, 0.02, 1.1, 2.1, 1.05, 2.15), 0xd4b060);
      batch.add(paint, LB(0.02, 0.025, 1.14, 2.06, 1.09, 2.11), 0xb8d4dc);
      // Accent wall behind the bed, padded headboard, the bed, nightstands with lamps.
      batch.add(paintDecal, plane(at(W - 0.004, 4.05), H / 2, dir('u-'), 3.3, H), pastel);
      batch.add(paint, LB(W - 0.12, W, 0, 1.4, 2.95, 5.15), 0xfbf6f0);
      for (let k = 0; k < 4; k++) batch.add(paint, LB(W - 0.16, W - 0.12, 0.6, 1.35, 3.0 + k * 0.53, 3.5 + k * 0.53), 0xfbf6f0);
      batch.add(paint, LB(3.4, W - 0.12, 0, 0.35, 3, 5.1), 0xeeeae2);
      batch.add(paint, LB(3.42, W - 0.14, 0.35, 0.6, 3.02, 5.08), 0xfbfaf6);
      batch.add(paint, LB(3.38, 4.1, 0.4, 0.63, 2.98, 5.12), pastel2);
      batch.add(paint, LB(4.85, W - 0.16, 0.6, 0.8, 3.15, 4.0), 0xffffff);
      batch.add(paint, LB(4.85, W - 0.16, 0.6, 0.8, 4.1, 4.95), 0xffffff);
      batch.add(paint, LB(4.7, 4.85, 0.6, 0.74, 3.6, 4.5), pastel);
      for (const nv of [2.72, 5.38]) {
        batch.add(paint, LB(5.02, W - 0.02, 0, 0.55, nv - 0.22, nv + 0.22), 0xf6f4ee);
        batch.add(paint, new THREE.SphereGeometry(0.12, 8, 6).translate(at(5.26, nv).x, 0.67, at(5.26, nv).z), pastel2);
        batch.add(glow, cyl(5.26, nv, 0.15, 0.18, 0.78, 1.0, 10), 0xfff4e0);
      }
      // Low cabinet with a big CRT TV, facing the bed.
      batch.add(paint, LB(0, 0.5, 0, 0.55, 3.3, 4.7), 0xf6f4ee);
      batch.add(paint, LB(0.05, 0.5, 0.55, 1.15, 3.62, 4.38), 0x2a2a2e);
      batch.add(paint, LB(0.02, 0.3, 0.6, 1.1, 3.7, 4.3), 0x2a2a2e);
      batch.addUv(rr.pick(screens), plane(at(0.51, 4.0), 0.86, dir('u+'), 0.6, 0.44));
      // White sofa, glass coffee table on a rug, armchair, arc lamp, a Memphis print.
      batch.add(paint, LB(0, 0.95, 0.04, 0.25, 6, 8), 0xf3f1ea);
      batch.add(paint, LB(0.25, 0.95, 0.25, 0.45, 6.18, 6.99), 0xfbfaf6);
      batch.add(paint, LB(0.25, 0.95, 0.25, 0.45, 7.01, 7.82), 0xfbfaf6);
      batch.add(paint, LB(0, 0.25, 0.25, 0.86, 6.0, 8.0), 0xf3f1ea);
      batch.add(paint, LB(0, 0.95, 0.25, 0.62, 6.0, 6.18), 0xf3f1ea);
      batch.add(paint, LB(0, 0.95, 0.25, 0.62, 7.82, 8.0), 0xf3f1ea);
      batch.add(paint, LB(0.25, 0.4, 0.45, 0.8, 6.3, 6.75).rotateY(0), pastel);
      batch.add(paint, LB(0.25, 0.4, 0.45, 0.8, 7.25, 7.7), pastel2);
      batch.add(paintDecal, LB(1.05, 2.85, 0, 0.01, 6.05, 7.95), pastel2);
      batch.add(tableGlass, LB(1.45, 2.45, 0.4, 0.43, 6.5, 7.5));
      batch.add(paint, LB(1.85, 2.05, 0.01, 0.4, 6.62, 6.78), 0xd4b060);
      batch.add(paint, LB(1.85, 2.05, 0.01, 0.4, 7.22, 7.38), 0xd4b060);
      batch.add(paint, LB(3, 3.85, 0.04, 0.4, 6.6, 7.45), 0xf3f1ea);
      batch.add(paint, LB(3.65, 3.85, 0.4, 0.85, 6.6, 7.45), 0xf3f1ea);
      batch.add(paint, LB(3, 3.85, 0.4, 0.58, 6.6, 6.72), 0xf3f1ea);
      batch.add(paint, LB(3, 3.85, 0.4, 0.58, 7.33, 7.45), 0xf3f1ea);
      batch.add(paint, cyl(0.25, 5.7, 0.015, 0.015, 0, 1.65, 4), 0xd8d8d8);
      batch.add(paint, cyl(0.25, 5.7, 0.16, 0.16, 0, 0.03, 10), 0xd8d8d8);
      batch.add(glow, cyl(0.25, 5.7, 0.22, 0.06, 1.62, 1.78, 10), 0xfff6e8);
      const print = mapped(memphisPrint(r.seed));
      batch.add(paint, LB(0, 0.03, 1.15, 2.15, 6.6, 7.4), 0x1d1d2a);
      group.add(new THREE.Mesh(track(plane(at(0.04, 7.0), 1.65, dir('u+'), 0.72, 0.92)), print));
      // Potted palms in marble planters by the glazing.
      for (const it of r.items.filter((i) => i.kind === 'plant')) {
        const u = (it.u0 + it.u1) / 2;
        const v = (it.v0 + it.v1) / 2;
        const pv = v > D / 2 ? D - 0.42 : v;
        batch.add(marbleMat, cyl(u, pv, 0.25, 0.2, 0, 0.5, 10), 0xf2f0ec);
        pottedPalm(batch, leafMat, at(u, pv), 0.5, 1.4, rr);
      }
      // Ceiling fan.
      const fc = at(2.3, 6.9);
      batch.add(paint, new THREE.CylinderGeometry(0.02, 0.02, 0.4, 4).translate(fc.x, H - 0.2, fc.z), 0xd4b060);
      batch.add(paint, new THREE.CylinderGeometry(0.12, 0.1, 0.12, 8).translate(fc.x, H - 0.44, fc.z), 0xd4b060);
      const spin = rr.range(0, Math.PI);
      for (let k = 0; k < 5; k++)
        batch.add(paint, new THREE.BoxGeometry(0.62, 0.015, 0.13).translate(0.42, 0, 0).rotateY(spin + (k / 5) * Math.PI * 2).translate(fc.x, H - 0.46, fc.z), 0xc8a878);
    }
  }

  if (suite)
    buildSuite(extra, {
      batch,
      group,
      track,
      paint,
      glow,
      paintDecal,
      leafMat,
      floorMat: roomFloorMat,
      stoneMat: textured(new THREE.MeshLambertMaterial({ vertexColors: true }), { map: track(makeTexture('limestone', layout.seed + 11)), size: 1.6 }),
      glass,
      tableGlass,
      mapped,
      glowMapped,
      screens,
      palm: (c, y, h, rr) => pottedPalm(batch, leafMat, c, y, h, rr),
    });

  // ---------------------------------------------------------------- corridor
  const cor = extra.corridor;
  const plateMats = new Map<number, THREE.Material>();
  for (const r of doorRooms) {
    const isSuite = r === suite;
    const a = roomToWorld(r, r.door[0], 0);
    const c = roomToWorld(r, r.door[1], 0);
    const x0 = Math.min(a.x, c.x);
    const x1 = Math.max(a.x, c.x);
    const face = r.top ? cor.z0 : cor.z1;
    const n = { x: 0, z: r.top ? 1 : -1 };
    const out = (d0: number, d1: number): [number, number] => (r.top ? [face + d0, face + d1] : [face - d1, face - d0]);
    // Wholly in front of the wall face, so no face of the frame lies on the reveal or the lintel.
    const [fz0, fz1] = out(0, 0.04);
    // Frame: jambs and head (gold round the suite's door).
    const frameC = isSuite ? 0xd4b060 : look.frame;
    batch.add(paint, box({ x0: x0 - 0.08, x1: x0, z0: fz0, z1: fz1 }, 0, extra.doorHeight + 0.08), frameC);
    batch.add(paint, box({ x0: x1, x1: x1 + 0.08, z0: fz0, z1: fz1 }, 0, extra.doorHeight + 0.08), frameC);
    batch.add(paint, box({ x0: x0 - 0.08, x1: x1 + 0.08, z0: fz0, z1: fz1 }, extra.doorHeight, extra.doorHeight + 0.08), frameC);
    // Threshold through the wall.
    const tz0 = r.top ? r.rect.z1 : r.rect.z0 - 0.5;
    batch.add(paint, box({ x0, x1, z0: tz0, z1: tz0 + 0.5 }, 0, 0.012), style === 'tokyo' ? 0x8a8478 : 0xe8e2d6);
    // Room number on the far side of the frame from the hinge.
    const hingeX = roomToWorld(r, r.door[0], 0).x;
    const px = hingeX === x0 ? x1 + 0.25 : x0 - 0.25;
    if (isSuite) {
      group.add(new THREE.Mesh(track(plane({ x: px, z: face + n.z * 0.012 }, 1.5, n, 0.24, 0.18)), decal(mapped(suitePlate(r.number)))));
      continue;
    }
    let mat = plateMats.get(r.number);
    if (!mat) plateMats.set(r.number, (mat = mapped(numberPlate(r.number, style))));
    group.add(new THREE.Mesh(track(plane({ x: px, z: face + n.z * 0.012 }, 1.5, n, 0.2, 0.1)), decal(mat)));
  }

  // Corridor lights.
  const span = cor.x1 - cor.x0;
  const zc = (cor.z0 + cor.z1) / 2;
  const nl = Math.max(2, Math.round(span / (style === 'tokyo' ? 3.5 : 4)));
  for (let i = 0; i < nl; i++) {
    const x = cor.x0 + ((i + 0.5) / nl) * span;
    if (style === 'tokyo') {
      batch.add(paint, box({ x0: x - 0.62, x1: x + 0.62, z0: zc - 0.16, z1: zc + 0.16 }, H - 0.05, H - 0.002), 0xd8d8d4);
      batch.add(glowDecal, box({ x0: x - 0.58, x1: x + 0.58, z0: zc - 0.12, z1: zc + 0.12 }, H - 0.08, H - 0.05), 0xf2f8ff);
    } else {
      batch.add(glow, new THREE.CylinderGeometry(0.2, 0.2, 0.03, 12).translate(x, H - 0.015, zc), 0xfff6ea);
    }
  }
  // Wall runs along the corridor between door frames and niches.
  const gaps: [number, number, boolean][] = [];
  for (const r of doorRooms) {
    const a = roomToWorld(r, r.door[0], 0).x;
    const c = roomToWorld(r, r.door[1], 0).x;
    gaps.push([Math.min(a, c) - 0.1, Math.max(a, c) + 0.1, r.top]);
  }
  for (const n of extra.niches) gaps.push([n.rect.x0, n.rect.x1, n.normal.z > 0]);
  const runs = (top: boolean): [number, number][] => {
    const cuts = gaps.filter((g) => g[2] === top).sort((a, c) => a[0] - c[0]);
    let x = cor.x0;
    const segs: [number, number][] = [];
    for (const [g0, g1] of cuts) {
      if (g0 > x + 0.05) segs.push([x, g0]);
      x = Math.max(x, g1);
    }
    if (cor.x1 > x + 0.05) segs.push([x, cor.x1]);
    return segs;
  };
  if (style === 'miami') {
    // Neon cove along both walls, pastel bands broken at the doors and niches, prints between doors.
    for (const top of [true, false]) {
      const face = top ? cor.z0 : cor.z1;
      const s = top ? 1 : -1;
      batch.add(glow, box({ x0: cor.x0, x1: cor.x1, z0: Math.min(face, face + s * 0.04), z1: Math.max(face, face + s * 0.04) }, H - 0.1, H - 0.06), 0xff6fb4);
      const segs = runs(top);
      for (const [s0, s1] of segs) {
        const zz = (d: number) => ({ z0: Math.min(face, face + s * d), z1: Math.max(face, face + s * d) });
        batch.add(paint, box({ x0: s0, x1: s1, ...zz(0.02) }, 0.92, 1.0), 0xf4a6c0);
        batch.add(paint, box({ x0: s0, x1: s1, ...zz(0.02) }, 1.06, 1.1), 0x6fd0d0);
        batch.add(paint, box({ x0: s0, x1: s1, ...zz(0.015) }, 0, 0.1), look.skirting);
        if (s1 - s0 > 1.6 && rng.chance(0.6)) {
          const cx = (s0 + s1) / 2;
          batch.add(paint, box({ x0: cx - 0.42, x1: cx + 0.42, ...zz(0.03) }, 1.25, 2.25), 0xd4b060);
          group.add(new THREE.Mesh(track(plane({ x: cx, z: face + s * 0.04 }, 1.75, { x: 0, z: s }, 0.74, 0.9)), mapped(memphisPrint(layout.seed + Math.round(cx * 13)))));
        }
      }
    }
  } else {
    // Skirting along the corridor (dark), a fire extinguisher at each end.
    for (const top of [true, false]) {
      const face = top ? cor.z0 : cor.z1;
      const s = top ? 1 : -1;
      for (const [s0, s1] of runs(top)) batch.add(paint, box({ x0: s0, x1: s1, z0: Math.min(face, face + s * 0.015), z1: Math.max(face, face + s * 0.015) }, 0, 0.08), look.skirting);
    }
    // Fire extinguishers near each end, on a stretch of wall clear of door frames and niches.
    const wall = runs(true).filter(([s0, s1]) => s1 - s0 >= 0.8);
    // Well clear of the frames: the middle of a short stretch, or 0.6 m in from its end.
    const spot = ([s0, s1]: [number, number], fromStart: boolean) => (s1 - s0 < 1.6 ? (s0 + s1) / 2 : fromStart ? s0 + 0.6 : s1 - 0.6);
    const spots = wall.length ? [spot(wall[0], true), spot(wall[wall.length - 1], false)] : [];
    for (const x of spots) {
      batch.add(paint, new THREE.CylinderGeometry(0.08, 0.08, 0.5, 8).translate(x, 0.27, cor.z0 + 0.12), 0xc81e1e);
      batch.add(paint, new THREE.CylinderGeometry(0.03, 0.03, 0.06, 6).translate(x, 0.55, cor.z0 + 0.12), 0x222222);
    }
  }

  // Niches: vending machines (Tokyo) or palms (Miami).
  for (const n of extra.niches) {
    const r = n.rect;
    const s = n.normal.z;
    // Lintel over the opening.
    const lz = s > 0 ? { z0: r.z1 - 0.5, z1: r.z1 } : { z0: r.z0, z1: r.z0 + 0.5 };
    batch.add(paint, box({ x0: r.x0, x1: r.x1, ...lz }, 2.15, H), look.wall);
    const back = s > 0 ? r.z0 : r.z1;
    if (n.kind === 'vending') {
      const count = Math.max(1, Math.floor((r.x1 - r.x0) / 0.95));
      const mw = (r.x1 - r.x0) / count;
      for (let i = 0; i < count; i++) {
        const x0 = r.x0 + i * mw + 0.04;
        const x1 = r.x0 + (i + 1) * mw - 0.04;
        const zA = back + s * 0.05;
        const zB = back + s * 0.8;
        batch.add(paint, box({ x0, x1, z0: Math.min(zA, zB), z1: Math.max(zA, zB) }, 0, 1.83), 0xe8e8e8);
        const front = mapped(vendingFront(layout.seed + i * 17 + Math.round(r.x0 * 7)));
        (front as THREE.MeshLambertMaterial).emissive = new THREE.Color(0x404040);
        (front as THREE.MeshLambertMaterial).emissiveMap = (front as THREE.MeshLambertMaterial).map;
        group.add(new THREE.Mesh(track(plane({ x: (x0 + x1) / 2, z: zB + s * 0.01 }, 0.915, n.normal, x1 - x0 - 0.02, 1.8)), front));
      }
    } else {
      const c = { x: (r.x0 + r.x1) / 2, z: back + s * 0.55 };
      batch.add(paintDecal, plane({ x: c.x, z: back + s * 0.005 }, 1.1, n.normal, r.x1 - r.x0, 2.1), 0x9fdcd4);
      batch.add(marbleMat, new THREE.BoxGeometry(0.6, 0.6, 0.6).translate(c.x, 0.3, c.z), 0xffffff);
      pottedPalm(batch, leafMat, c, 0.6, 1.5, rng);
      batch.add(glow, new THREE.BoxGeometry(0.04, 0.04, 0.04).translate(c.x, 0.62, c.z), 0xff6fb4);
    }
  }

  // Exit sign hanging in front of the exit door.
  const ex = layout.markers.exit;
  const f = { x: Math.sin(ex.angle), z: -Math.cos(ex.angle) };
  const sc = { x: ex.pos.x + f.x * 1.2, z: ex.pos.z + f.z * 1.2 };
  batch.add(paint, new THREE.BoxGeometry(Math.abs(f.z) * 0.6 + 0.06, 0.24, Math.abs(f.x) * 0.6 + 0.06).translate(sc.x, H - 0.3, sc.z), 0xe8e8e4);
  batch.add(paint, new THREE.BoxGeometry(0.02, 0.18, 0.02).translate(sc.x, H - 0.09, sc.z), 0xa0a0a0);
  const signMat = style === 'tokyo' ? glowMapped(exitSign()) : glowMapped(redExit());
  group.add(new THREE.Mesh(track(plane({ x: sc.x + f.x * 0.04, z: sc.z + f.z * 0.04 }, H - 0.3, f, 0.56, 0.19)), signMat));

  batch.flush();

  // ---------------------------------------------------------------- outside
  const view = buildHotelView(extra, layout, group, track);

  const background = new THREE.Color(view.background);
  let skyLive: BuiltLevel['skyLive'];
  let update: BuiltLevel['update'];
  // Light: warm fluorescent at night, bright afternoon in Miami.
  if (style === 'tokyo') {
    group.add(new THREE.HemisphereLight(0xfff6e8, 0x6a5a48, 2.3));
    const key = new THREE.DirectionalLight(0xf4f0ff, 0.8);
    key.position.set(0.3, 1, 0.4);
    group.add(key);
  } else {
    const hemi = new THREE.HemisphereLight(0xffffff, 0xd8c8b0, 2.6);
    group.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff2dc, 1.4);
    sun.position.set(-0.5, 1, 0.3);
    group.add(sun);
    if (suite) {
      // In the suite (only), the sun goes down over the sea: lights, sky and a sun on the horizon
      // fade over as the eye comes in through its door.
      const s = suite.top ? -1 : 1;
      const sunset = buildSunset(extra, layout, group, track);
      const day = { hemi: new THREE.Color(0xffffff), ground: new THREE.Color(0xd8c8b0), sun: new THREE.Color(0xfff2dc), dir: new THREE.Vector3(-0.5, 1, 0.3), zenith: new THREE.Color(0x3d8ee0), horizon: new THREE.Color(0xd6eef6), ceil: new THREE.Color(look.ceiling).multiplyScalar(0.45) };
      const dusk = { hemi: new THREE.Color(0xffdcc8), ground: new THREE.Color(0x7a6488), sun: new THREE.Color(0xff9a5a), dir: new THREE.Vector3(0.15, 0.22, s), zenith: new THREE.Color(0x2c2866), horizon: new THREE.Color(0xff9a6a), ceil: new THREE.Color(0x4a3440) };
      const sky = { zenith: day.zenith.clone(), horizon: day.horizon.clone() };
      skyLive = sky;
      const r = suite.rect;
      let last = -1;
      update = (_time, eye) => {
        const dx = Math.max(r.x0 - eye.x, 0, eye.x - r.x1);
        const dz = Math.max(r.z0 - eye.z, 0, eye.z - r.z1);
        const d = Math.hypot(dx, dz);
        const x = Math.min(1, d / 2);
        const t = 1 - x * x * (3 - 2 * x);
        if (Math.abs(t - last) < 1e-3) return;
        last = t;
        hemi.color.copy(day.hemi).lerp(dusk.hemi, t);
        hemi.groundColor.copy(day.ground).lerp(dusk.ground, t);
        hemi.intensity = 2.6 - 0.6 * t;
        sun.color.copy(day.sun).lerp(dusk.sun, t);
        sun.intensity = 1.4 + 0.4 * t;
        sun.position.copy(day.dir).lerp(dusk.dir, t);
        sky.zenith.copy(day.zenith).lerp(dusk.zenith, t);
        sky.horizon.copy(day.horizon).lerp(dusk.horizon, t);
        background.copy(sky.horizon);
        ceilMat.emissive.copy(day.ceil).lerp(dusk.ceil, t);
        sunset.set(t);
      };
    }
  }

  return {
    group,
    background,
    ...(skyLive ? { skyLive } : {}),
    ...(update ? { update } : {}),
    fog: null,
    sky: view.sky,
    maxDoorHeight: H - 0.05,
    groundAt: (x, z) => hotelGroundAt(extra, x, z),
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** A small potted palm (areca): blades arching out from the pot. */
function pottedPalm(batch: Batch, mat: THREE.Material, c: Vec2, y: number, h: number, rng: Rng) {
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.2, 0.2);
    const tilt = rng.range(0.35, 0.8);
    const len = h * rng.range(0.7, 1);
    const leaf = new THREE.BufferGeometry();
    leaf.setAttribute('position', new THREE.Float32BufferAttribute([-0.07, 0, 0, 0.07, 0, 0, 0, len, 0, 0.07, 0, 0, -0.07, 0, 0, 0, len, 0], 3));
    leaf.computeVertexNormals();
    leaf.rotateX(tilt).rotateY(a).translate(c.x, y, c.z);
    batch.add(mat, leaf, rng.pick([0x3e8a48, 0x4a9a50, 0x2f7a3e]));
  }
  batch.add(mat, new THREE.CylinderGeometry(0.03, 0.04, h * 0.5, 5).translate(c.x, y + h * 0.25, c.z), 0x6a7a3a);
}

function redExit(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 16;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1a0a0a';
  ctx.fillRect(0, 0, 48, 16);
  ctx.fillStyle = '#ff3030';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EXIT', 24, 9);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  return tex;
}
