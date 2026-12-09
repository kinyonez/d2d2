import * as THREE from 'three';
import { Rng } from '../core/rng';
import { inPoly, wx, wz, type RoomExtra, type RoomItem } from '../gen/room';
import type { Rect, StageLayout, Vec2 } from '../gen/types';
import { Batch } from './batch';
import { wallBox, wallFrame, wallPlane } from './geom';
import type { BuiltLevel } from './level';
import { decal, makeTexture } from './ps1';

/**
 * The room at the end (gen/room.ts) in 3D: a small flat at night. White walls, a wooden floor,
 * a kitchen, a sofa, a bed, bookcases, plants by the floor-to-ceiling windows, and the desk under
 * the window with two displays, the left one showing this game. Outside: a veranda and the city.
 */

const WALL_T = 0.14;

/** Canvases the game draws on: the two displays on the desk. */
export interface RoomScreens {
  canvases: HTMLCanvasElement[];
  textures: THREE.CanvasTexture[];
}

export const SCREEN_W = 320;
export const SCREEN_H = 180;

function box(r: Rect, y0: number, y1: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(r.x1 - r.x0, y1 - y0, r.z1 - r.z0).translate((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2);
}

function shapeOf(poly: Vec2[], sign: 1 | -1): THREE.Shape {
  return new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, sign * p.z)));
}

/**
 * Item-local frame: the item's front faces local +z; u runs across the front, v from the front face
 * (v = 0) towards the back (v = depth).
 */
function itemFrame(it: RoomItem) {
  const r = it.rect;
  const c = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
  const f = it.face;
  const along = Math.abs(f.x) > Math.abs(f.z);
  const width = along ? r.z1 - r.z0 : r.x1 - r.x0;
  const depth = along ? r.x1 - r.x0 : r.z1 - r.z0;
  const yaw = Math.atan2(f.x, f.z);
  const place = (g: THREE.BufferGeometry) => g.rotateY(yaw).translate(c.x, 0, c.z);
  const lbox = (u0: number, u1: number, y0: number, y1: number, v0: number, v1: number) =>
    place(new THREE.BoxGeometry(u1 - u0, y1 - y0, v1 - v0).translate((u0 + u1) / 2, (y0 + y1) / 2, depth / 2 - (v0 + v1) / 2));
  const lcyl = (u: number, v: number, rt: number, rb: number, y0: number, y1: number, seg = 8) =>
    place(new THREE.CylinderGeometry(rt, rb, y1 - y0, seg).translate(u, (y0 + y1) / 2, depth / 2 - v));
  return { c, width, depth, yaw, place, lbox, lcyl };
}

export function buildRoom(layout: StageLayout): BuiltLevel & { screens: RoomScreens } {
  const x = layout.extra as unknown as RoomExtra;
  const H = x.height;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(o: T) => (disposables.push(o), o);
  const batch = new Batch(group, track);
  const rng = new Rng(0x4e0e).fork('room3d');

  const paint = track(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const glow = track(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const lace = track(new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
  const leafMat = track(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const woodTex = track(makeTexture('wood', 41));
  const wood = track(new THREE.MeshLambertMaterial({ vertexColors: true }));
  wood.userData.ps1 = { map: woodTex, size: 0.7 };
  const glass = track(new THREE.MeshBasicMaterial({ color: 0x40507a, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));

  // ---------------------------------------------------------------- floor, ceiling, walls
  const floorMat = track(new THREE.MeshLambertMaterial({ color: 0xb08a62 }));
  floorMat.userData.ps1 = { map: track(makeTexture('planks', 7)), size: 1.2 };
  const tileMat = track(new THREE.MeshLambertMaterial({ color: 0x8c8a86 }));
  tileMat.userData.ps1 = { map: track(makeTexture('slabs', 3)), size: 0.6 };
  for (const poly of x.floors) {
    group.add(new THREE.Mesh(track(new THREE.ShapeGeometry(shapeOf(poly, -1)).rotateX(-Math.PI / 2)), floorMat));
    group.add(new THREE.Mesh(track(new THREE.ShapeGeometry(shapeOf(poly, 1)).rotateX(Math.PI / 2).translate(0, H, 0)), ceilingMat()));
  }
  function ceilingMat() {
    const m = track(new THREE.MeshLambertMaterial({ color: 0xf2f0ea, emissive: new THREE.Color(0x26241f) }));
    m.userData.ps1 = { map: track(makeTexture('plaster', 5)), size: 3 };
    return m;
  }
  // Genkan: tiles a step down from the hall's wooden floor, with a wooden edge.
  const gk = x.halls.genkan;
  group.add(new THREE.Mesh(track(new THREE.PlaneGeometry(gk.x1 - gk.x0, gk.z1 - gk.z0).rotateX(-Math.PI / 2).translate((gk.x0 + gk.x1) / 2, 0.004, (gk.z0 + gk.z1) / 2)), decal(tileMat)));
  batch.add(wood, box({ x0: gk.x1 - 0.03, z0: gk.z0, x1: gk.x1 + 0.02, z1: gk.z1 }, 0, 0.035), 0x6a4a30);

  const wallMat = track(new THREE.MeshLambertMaterial({ color: 0xf0ede6 }));
  wallMat.userData.ps1 = { map: track(makeTexture('paint', 9)), size: 2.2 };
  const wallGeos: THREE.BufferGeometry[] = [];
  const frameC = 0xd8d4cc;
  for (const w of x.walls) {
    const { f, len } = wallFrame(w.a, w.b, w.out);
    // Openings are measured from `a`; the frame may run from `b`.
    const forward = f.a === w.a;
    const spans = w.openings.map((o) => (forward ? [o.a, o.b] : [len - o.b, len - o.a]) as [number, number]);
    // Solid between openings (ends run on into the corners).
    const cuts = w.openings.map((o, i) => ({ o, u0: spans[i][0], u1: spans[i][1] })).filter((c) => c.o.kind !== 'bathDoor').sort((a, b) => a.u0 - b.u0);
    // Run on past an end only where that is outside the floor (an outside corner).
    const at = (uu: number) => ({ x: f.a.x + f.t.x * uu + f.n.x * WALL_T * 0.5, z: f.a.z + f.t.z * uu + f.n.z * WALL_T * 0.5 });
    const inside = (p: Vec2) => x.floors.some((poly) => inPoly(poly, p.x, p.z));
    const ext0 = inside(at(-WALL_T * 0.5)) ? 0 : WALL_T;
    const ext1 = inside(at(len + WALL_T * 0.5)) ? 0 : WALL_T;
    let u = -ext0;
    for (const c of cuts) {
      if (c.u0 > u) wallGeos.push(wallBox(f, u, c.u0, 0, H, 0, WALL_T));
      const top = c.o.head ?? H - 0.02;
      // Header above, and the sill wall below a window.
      if (top < H) wallGeos.push(wallBox(f, c.u0, c.u1, top, H, 0, WALL_T));
      const sill = c.o.sill ?? 0;
      if (sill > 0) wallGeos.push(wallBox(f, c.u0, c.u1, 0, sill, 0, WALL_T));
      if (c.o.kind === 'glass' || c.o.kind === 'window') {
        // Aluminium frame and glass.
        const fc = 0x9ca0a4;
        batch.add(paint, wallBox(f, c.u0, c.u1, top - 0.04, top, 0.02, 0.09), fc);
        batch.add(paint, wallBox(f, c.u0, c.u1, sill, sill + 0.03, 0.02, 0.09), fc);
        batch.add(paint, wallBox(f, c.u0, c.u0 + 0.04, sill, top, 0.02, 0.09), fc);
        batch.add(paint, wallBox(f, c.u1 - 0.04, c.u1, sill, top, 0.02, 0.09), fc);
        const mid = (c.u0 + c.u1) / 2;
        batch.add(paint, wallBox(f, mid - 0.025, mid + 0.025, sill, top, 0.03, 0.1), fc);
        batch.add(glass, wallPlane(f, (c.u0 + c.u1) / 2, (sill + top) / 2, 0.06, c.u1 - c.u0, top - sill));
        // Curtains across the whole opening, pleated: grey and shut (the veranda door, the desk
        // window), or white lace the city shows through (the east windows).
        const cu = c.o.curtain;
        if (cu) {
          const a0 = c.o.kind === 'window' ? c.u0 + 0.005 : c.u0 - 0.08;
          const a1 = c.o.kind === 'window' ? c.u1 - 0.005 : c.u1 + 0.08;
          const bottom = cu === 'drape' ? sill + 0.02 : 0.02;
          const ctop = H - 0.07;
          for (let k = 0, uu = a0; uu < a1 - 0.01; uu += 0.07, k++) {
            const w7 = Math.min(a1, uu + 0.07) - uu;
            // (Over the desk the curtain hangs inside the window reveal, clear of the displays.)
            const dd = c.o.kind === 'window' ? 0.045 - (k % 2) * 0.02 : -0.08 - (k % 2) * 0.035;
            if (cu === 'drape') batch.add(paint, wallBox(f, uu, uu + w7, bottom, ctop, dd - 0.02, dd), k % 2 ? 0x7a7c80 : 0x8a8c90);
            else batch.add(lace, wallPlane(f, uu + w7 / 2, (bottom + ctop) / 2, dd, w7, ctop - bottom), k % 2 ? 0xf4f4f0 : 0xffffff);
          }
          if (c.o.kind !== 'window') batch.add(paint, wallBox(f, a0 - 0.03, a1 + 0.03, ctop, ctop + 0.04, -0.15, -0.06), 0xb0aca4);
        }
      }
      u = c.u1;
    }
    if (u < len + ext1) wallGeos.push(wallBox(f, u, len + ext1, 0, H, 0, WALL_T));
    // Skirting along the solid stretches.
    let s = 0;
    for (const c of cuts) {
      if (c.u0 > s) batch.add(paint, wallBox(f, s, c.u0, 0, 0.06, -0.012, 0), 0xe8e4dc);
      s = c.u1;
    }
    if (s < len) batch.add(paint, wallBox(f, s, len, 0, 0.06, -0.012, 0), 0xe8e4dc);
    // The bathroom door, drawn on the wall (it stays shut).
    for (const [i, o] of w.openings.entries()) {
      if (o.kind !== 'bathDoor') continue;
      const [u0, u1] = spans[i];
      batch.add(paint, wallBox(f, u0, u0 + 0.05, 0, x.doorHead + 0.05, -0.015, 0), frameC);
      batch.add(paint, wallBox(f, u1 - 0.05, u1, 0, x.doorHead + 0.05, -0.015, 0), frameC);
      batch.add(paint, wallBox(f, u0, u1, x.doorHead, x.doorHead + 0.05, -0.015, 0), frameC);
      batch.add(paint, wallBox(f, u0 + 0.05, u1 - 0.05, 0.01, x.doorHead, -0.03, 0), 0xf4f2ee);
      batch.add(paint, wallBox(f, u0 + 0.2, u1 - 0.2, 1.3, 1.8, -0.035, -0.02), 0xc8d4d8); // frosted strip
      batch.add(paint, wallBox(f, u1 - 0.14, u1 - 0.06, 0.98, 1.0, -0.08, -0.03), 0xc0c0bc);
    }
  }
  group.add(new THREE.Mesh(track(mergeWalls(wallGeos)), wallMat));

  // Between the hall and the living room: a door frame, the leaf standing open against the wall.
  {
    const a = x.innerDoor.a;
    const b = x.innerDoor.b;
    const z0 = Math.min(a.z, b.z) - 0.04;
    const z1 = Math.max(a.z, b.z);
    batch.add(paint, box({ x0: a.x - 0.05, z0, x1: a.x + 0.05, z1 }, x.doorHead, H), 0xf0ede6);
    batch.add(paint, box({ x0: a.x - 0.06, z0, x1: a.x + 0.06, z1 }, x.doorHead - 0.04, x.doorHead), frameC);
    batch.add(paint, box({ x0: a.x - 0.06, z0: z1 - 0.04, x1: a.x + 0.06, z1 }, 0, x.doorHead), frameC);
    const leafW = z1 - z0 - 0.04;
    const north = z0 + 0.04;
    batch.add(paint, box({ x0: a.x + 0.06, z0: north, x1: a.x + 0.06 + leafW, z1: north + 0.035 }, 0.01, x.doorHead - 0.02), 0xf6f4f0);
    batch.add(paint, box({ x0: a.x + leafW - 0.04, z0: north + 0.035, x1: a.x + leafW + 0.02, z1: north + 0.07 }, 0.96, 0.99), 0xc0c0bc);
  }

  // ---------------------------------------------------------------- furniture
  const screens: RoomScreens = { canvases: [], textures: [] };
  const books = [0x8a3a30, 0x2e4a6a, 0xd8cfb8, 0x3c5a3a, 0x1e1e22, 0xc8a050, 0x6a4a7a, 0xe8e4dc, 0x9a6a3a];
  const shelfWithBooks = (it: RoomItem, height: number, shelves: number, colour: number) => {
    const L = itemFrame(it);
    const w2 = L.width / 2;
    const d = L.depth;
    batch.add(wood, L.lbox(-w2, -w2 + 0.02, 0, height, 0, d), colour);
    batch.add(wood, L.lbox(w2 - 0.02, w2, 0, height, 0, d), colour);
    batch.add(wood, L.lbox(-w2, w2, height - 0.02, height, 0, d), colour);
    batch.add(wood, L.lbox(-w2, w2, 0, 0.06, 0, d), colour);
    batch.add(wood, L.lbox(-w2, w2, 0, height, d - 0.01, d), colour);
    const step = (height - 0.08) / shelves;
    for (let k = 0; k < shelves; k++) {
      const y = 0.06 + k * step;
      if (k > 0) batch.add(wood, L.lbox(-w2, w2, y - 0.018, y, 0, d), colour);
      // A row of books, leaving gaps.
      let u = -w2 + 0.03;
      while (u < w2 - 0.06) {
        const bw = 0.02 + rng.next() * 0.035;
        if (rng.chance(0.12)) {
          u += 0.05;
          continue;
        }
        const bh = step * (0.6 + rng.next() * 0.3);
        batch.add(paint, L.lbox(u, Math.min(w2 - 0.03, u + bw), y, y + bh, 0.03 + rng.next() * 0.03, d - 0.02), rng.pick(books));
        u += bw + 0.004;
      }
    }
  };

  for (const it of x.items) {
    const r = it.rect;
    const L = itemFrame(it);
    const place = L.place;
    const w2 = L.width / 2;
    const d = L.depth;
    switch (it.kind) {
      case 'cupboard': {
        batch.add(wood, L.lbox(-w2, w2, 0, 1.8, 0.02, d), 0x9a7a58);
        batch.add(paint, L.lbox(-w2 + 0.02, w2 - 0.02, 0.95, 1.75, 0, 0.02), 0xd8e0e0);
        batch.add(paint, L.lbox(-0.006, 0.006, 0.05, 1.75, -0.002, 0.02), 0x6a5038);
        batch.add(paint, L.lbox(-w2, w2, 0.88, 0.92, 0, 0.02), 0x8a6a48);
        // Plates behind the glass.
        for (let k = 0; k < 6; k++) batch.add(paint, L.lcyl(-w2 + 0.08 + k * ((L.width - 0.16) / 5), 0.15, 0.06, 0.06, 1.0 + (k % 2) * 0.35, 1.012 + (k % 2) * 0.35, 8), 0xf4f2ec);
        break;
      }
      case 'fridge': {
        batch.add(paint, L.lbox(-w2 + 0.02, w2 - 0.02, 0, 1.7, 0.02, d), 0xd8dad8);
        batch.add(paint, L.lbox(-w2 + 0.02, w2 - 0.02, 1.08, 1.095, 0, 0.022), 0x9a9c9c);
        batch.add(paint, L.lbox(w2 - 0.08, w2 - 0.06, 1.15, 1.55, -0.02, 0.01), 0xb0b2b2);
        batch.add(paint, L.lbox(w2 - 0.08, w2 - 0.06, 0.6, 1.0, -0.02, 0.01), 0xb0b2b2);
        // Microwave on top.
        batch.add(paint, L.lbox(-w2 + 0.06, w2 - 0.06, 1.7, 1.98, 0.08, d - 0.02), 0x2a2a2c);
        batch.add(paint, L.lbox(-w2 + 0.1, w2 - 0.2, 1.74, 1.94, 0.075, 0.08), 0x101418);
        batch.add(glow, L.lbox(w2 - 0.16, w2 - 0.1, 1.9, 1.92, 0.074, 0.08), 0x60ff90);
        break;
      }
      case 'counter': {
        batch.add(paint, L.lbox(-w2, w2, 0, 0.86, 0.05, d), 0xf2f0ea);
        batch.add(paint, L.lbox(-w2, w2, 0, 0.08, 0.06, d - 0.02), 0x3a3836);
        batch.add(paint, L.lbox(-w2, w2, 0.86, 0.9, 0, d), 0x6e6c6a);
        for (let k = 1; k < 4; k++) batch.add(paint, L.lbox(-w2 + (k * L.width) / 4 - 0.004, -w2 + (k * L.width) / 4 + 0.004, 0.1, 0.84, 0.045, 0.05), 0xc8c6c0);
        break;
      }
      case 'sink': {
        group.add(new THREE.Mesh(track(box({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1 }, 0.9, 0.903)), decal(track(new THREE.MeshLambertMaterial({ color: 0x9a9ea2 })))));
        // Faucet at the back (south) edge of the sink.
        const fx = (r.x0 + r.x1) / 2 + 0.03;
        batch.add(paint, new THREE.CylinderGeometry(0.012, 0.014, 0.28, 6).translate(fx, 1.04, r.z1 + 0.03), 0xc8c8c8);
        batch.add(paint, new THREE.BoxGeometry(0.02, 0.02, 0.16).translate(fx, 1.17, r.z1 - 0.04), 0xc8c8c8);
        break;
      }
      case 'stove': {
        group.add(new THREE.Mesh(track(box(r, 0.9, 0.904)), decal(track(new THREE.MeshLambertMaterial({ color: 0x18181a })))));
        for (const [cx, cy, rr] of [
          [555, 350, 0.06],
          [566, 361, 0.06],
          [577, 350, 0.06],
        ]) {
          const px = wx(cx);
          const pz = wz(cy);
          batch.add(paint, new THREE.CylinderGeometry(rr, rr, 0.01, 10).translate(px, 0.905, pz), 0x2e2e32);
          batch.add(paint, new THREE.CylinderGeometry(rr * 0.6, rr * 0.6, 0.012, 10).translate(px, 0.906, pz), 0x48484c);
        }
        break;
      }
      case 'lowShelf':
        shelfWithBooks(it, 0.9, 2, 0xb89a74);
        break;
      case 'bookcase':
        shelfWithBooks(it, 1.8, 5, 0xe8e2d6);
        break;
      case 'plantTall':
      case 'plantRubber':
      case 'plantYucca': {
        const c = L.c;
        const tall = it.kind === 'plantTall' ? 1.6 : it.kind === 'plantRubber' ? 0.7 : 0.8;
        const potH = it.kind === 'plantTall' ? 0.38 : 0.3;
        const pr = (r.x1 - r.x0) / 2;
        batch.add(paint, new THREE.CylinderGeometry(pr, pr * 0.78, potH, 10).translate(c.x, potH / 2, c.z), it.kind === 'plantRubber' ? 0x3a3a3c : 0xe8e4dc);
        batch.add(paint, new THREE.CylinderGeometry(pr * 0.9, pr * 0.9, 0.01, 10).translate(c.x, potH - 0.02, c.z), 0x3a2a1c);
        const prng = new Rng(it.kind.length * 97);
        if (it.kind === 'plantTall') {
          // Strelitzia: long stalks, big paddle leaves.
          for (let k = 0; k < 9; k++) {
            const a = (k / 9) * Math.PI * 2 + prng.next();
            const lean = 0.12 + prng.next() * 0.2;
            const h = potH + 0.5 + prng.next() * (tall - potH - 0.7);
            const tx = c.x + Math.sin(a) * lean;
            const tz = c.z + Math.cos(a) * lean;
            const stalk = new THREE.CylinderGeometry(0.006, 0.008, h - potH, 4);
            stalk.rotateX(lean * 0.9);
            stalk.rotateY(a);
            stalk.translate((c.x + tx) / 2, (h + potH) / 2, (c.z + tz) / 2);
            batch.add(leafMat, stalk, 0x4a6a3a);
            const leaf = new THREE.PlaneGeometry(0.13, 0.42);
            leaf.rotateX(-0.25 - lean);
            leaf.rotateY(a);
            leaf.translate(tx, h + 0.18, tz);
            batch.add(leafMat, leaf, k % 2 ? 0x3a6a34 : 0x4a7a3e);
          }
        } else if (it.kind === 'plantRubber') {
          batch.add(paint, new THREE.CylinderGeometry(0.012, 0.016, tall - potH, 5).translate(c.x, (tall + potH) / 2, c.z), 0x5a4a3a);
          for (let k = 0; k < 12; k++) {
            const y = potH + 0.12 + (k / 12) * (tall - potH - 0.05);
            const a = k * 2.4;
            const leaf = new THREE.CircleGeometry(0.06, 6);
            leaf.scale(0.7, 1.4, 1);
            leaf.rotateX(-1.0);
            leaf.rotateY(a);
            leaf.translate(c.x + Math.sin(a) * 0.08, y, c.z + Math.cos(a) * 0.08);
            batch.add(leafMat, leaf, 0x1e3a24);
          }
        } else {
          // Yucca: a cane with spiky tufts.
          for (const [ox, oz, h] of [
            [0, 0, tall],
            [0.04, -0.03, tall - 0.18],
          ]) {
            batch.add(paint, new THREE.CylinderGeometry(0.025, 0.03, h - potH, 6).translate(c.x + ox, (h + potH) / 2, c.z + oz), 0x7a6a52);
            for (let k = 0; k < 14; k++) {
              const a = (k / 14) * Math.PI * 2;
              const leaf = new THREE.PlaneGeometry(0.025, 0.3);
              leaf.translate(0, 0.15, 0);
              leaf.rotateX(0.4 + (k % 3) * 0.35);
              leaf.rotateY(a);
              leaf.translate(c.x + ox, h, c.z + oz);
              batch.add(leafMat, leaf, 0x4a7a40);
            }
          }
        }
        break;
      }
      case 'sofaBack':
        batch.add(paint, L.lbox(-w2, w2, 0.08, 0.78, 0, d), 0x56606e);
        break;
      case 'sofaSeat':
        batch.add(paint, L.lbox(-w2, w2, 0.08, 0.36, 0, d), 0x4a5260);
        batch.add(paint, L.lbox(-w2 + 0.01, w2 - 0.01, 0.36, 0.44, 0.01, d - 0.01), 0x5e6878);
        break;
      case 'sofaArm':
        batch.add(paint, L.lbox(-w2, w2, 0.08, 0.6, 0, d), 0x56606e);
        batch.add(paint, L.lbox(-w2 + 0.04, w2 - 0.04, 0, 0.08, 0.04, d - 0.04), 0x2a2420);
        break;
      case 'sofaTable': {
        batch.add(wood, L.lbox(-w2, w2, 0.57, 0.6, 0, d), 0x7a5a3c);
        for (const su of [-1, 1]) for (const sv of [0.04, d - 0.04]) batch.add(paint, L.lbox(su * (w2 - 0.04) - 0.015, su * (w2 - 0.04) + 0.015, 0, 0.57, sv - 0.015, sv + 0.015), 0x2a2420);
        // A mug and a book.
        batch.add(paint, L.lcyl(0.1, 0.3, 0.035, 0.032, 0.6, 0.69, 8), 0xe8e2d4);
        batch.add(paint, L.lbox(-0.32, -0.12, 0.6, 0.625, 0.12, 0.38), 0x8a3a30);
        break;
      }
      case 'bedFrame':
        batch.add(wood, L.lbox(-w2, w2, 0.05, 0.32, 0, d), 0x8a6a4a);
        batch.add(paint, L.lbox(-w2 + 0.05, w2 - 0.05, 0, 0.05, 0.05, d - 0.05), 0x2a2420);
        break;
      case 'headboard':
        batch.add(wood, box(r, 0, 0.85), 0x7a5a3c);
        break;
      case 'mattress':
        batch.add(paint, box(r, 0.32, 0.5), 0xf0eee8);
        break;
      case 'duvet':
        batch.add(paint, box({ x0: r.x0, z0: r.z0 - 0.02, x1: r.x1 + 0.02, z1: r.z1 + 0.02 }, 0.3, 0.56), 0x9aa4b4);
        batch.add(paint, box({ x0: r.x0, z0: r.z0 - 0.02, x1: r.x0 + 0.18, z1: r.z1 + 0.02 }, 0.56, 0.58), 0xe8e8e4);
        break;
      case 'pillow':
        batch.add(paint, box(r, 0.5, 0.62), 0xf4f2ee);
        break;
      case 'desk': {
        batch.add(wood, L.lbox(-w2, w2, 0.7, 0.74, 0, d), 0x9a7a58);
        for (const su of [-1, 1]) batch.add(paint, L.lbox(su * (w2 - 0.03) - 0.02, su * (w2 - 0.03) + 0.02, 0, 0.7, 0.04, d - 0.04), 0x2a2a2c);
        break;
      }
      case 'keyboard':
        batch.add(paint, box(r, 0.74, 0.765), 0x2c2c30);
        batch.add(paint, box({ x0: r.x0 + 0.01, z0: r.z0 + 0.01, x1: r.x1 - 0.01, z1: r.z1 - 0.01 }, 0.765, 0.772), 0x48484e);
        break;
      case 'speaker': {
        batch.add(paint, L.lbox(-w2, w2, 0.74, 0.92, 0, d), 0x3a3c40);
        batch.add(paint, place(new THREE.CylinderGeometry(0.035, 0.035, 0.01, 8).rotateX(Math.PI / 2).translate(0, 0.85, L.depth / 2 + 0.002)), 0x1a1a1c);
        batch.add(glow, L.lbox(-0.004, 0.004, 0.765, 0.773, -0.002, 0.002), 0x40ff60);
        break;
      }
      case 'display': {
        // A stand on the desk, a thin panel; the screen is a canvas the game draws into.
        const g: THREE.BufferGeometry[] = [];
        const sw = L.width;
        const sh = sw * (9 / 16);
        const cy = 1.1;
        g.push(new THREE.BoxGeometry(0.18, 0.015, 0.14).translate(0, 0.748, 0));
        g.push(new THREE.BoxGeometry(0.04, cy - 0.75, 0.025).translate(0, (cy + 0.75) / 2, -0.03));
        g.push(new THREE.BoxGeometry(sw, sh + 0.02, 0.025).translate(0, cy, 0));
        // Built facing +z, the stand behind; then turned to the item's (already turned) face.
        for (const geo of g) batch.add(paint, place(geo), 0x1a1a1c);
        const canvas = document.createElement('canvas');
        canvas.width = SCREEN_W;
        canvas.height = SCREEN_H;
        const tex = track(new THREE.CanvasTexture(canvas));
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        screens.canvases.push(canvas);
        screens.textures.push(tex);
        const screen = new THREE.Mesh(track(new THREE.PlaneGeometry(sw - 0.02, sh - 0.01)), decal(track(new THREE.MeshBasicMaterial({ map: tex }))));
        screen.position.set(L.c.x + it.face.x * 0.0135, cy, L.c.z + it.face.z * 0.0135);
        screen.rotation.y = Math.atan2(it.face.x, it.face.z);
        group.add(screen);
        break;
      }
      case 'chairSeat': {
        const c = L.c;
        batch.add(paint, L.lbox(-w2, w2, 0.44, 0.5, 0.02, d - 0.02), 0x2a2c30);
        batch.add(paint, new THREE.CylinderGeometry(0.025, 0.025, 0.36, 6).translate(c.x, 0.26, c.z), 0x9a9ca0);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          const leg = new THREE.BoxGeometry(0.03, 0.03, 0.3).translate(0, 0.07, 0.15).rotateY(a).translate(c.x, 0, c.z);
          batch.add(paint, leg, 0x2a2a2c);
          batch.add(paint, new THREE.SphereGeometry(0.025, 5, 3).translate(c.x + Math.sin(a) * 0.29, 0.025, c.z + Math.cos(a) * 0.29), 0x1a1a1a);
        }
        // Armrests.
        for (const su of [-1, 1]) {
          batch.add(paint, L.lbox(su * w2 - 0.015, su * w2 + 0.015, 0.5, 0.68, d * 0.4, d * 0.48), 0x2a2a2c);
          batch.add(paint, L.lbox(su * w2 - 0.03, su * w2 + 0.03, 0.68, 0.71, d * 0.2, d * 0.75), 0x2a2a2c);
        }
        break;
      }
      case 'chairBack': {
        // Tall mesh back, leaning back slightly, with a headrest.
        const geo = new THREE.BoxGeometry(L.width * 0.95, 0.62, 0.05);
        geo.translate(0, 0.31, 0);
        geo.rotateX(-0.12);
        geo.translate(0, 0.52, 0);
        geo.rotateY(L.yaw);
        geo.translate(L.c.x, 0, L.c.z);
        batch.add(paint, geo, 0x34363c);
        const hr = new THREE.BoxGeometry(L.width * 0.6, 0.14, 0.06).translate(0, 1.22, -0.08).rotateY(L.yaw).translate(L.c.x, 0, L.c.z);
        batch.add(paint, hr, 0x2a2c30);
        break;
      }
      case 'closet':
      case 'cabinet':
      case 'shoeCabinet': {
        // Doors flush with the wall face: the item's front edge.
        const f = it.face;
        const zf = f.z > 0 ? r.z1 : r.z0;
        const top = it.kind === 'closet' || it.kind === 'cabinet' ? x.doorHead + 0.1 : x.doorHead;
        const panel = (x0: number, x1: number) => {
          batch.add(paint, box({ x0: x0 + 0.01, z0: f.z > 0 ? zf : zf - 0.02, x1: x1 - 0.01, z1: f.z > 0 ? zf + 0.02 : zf }, 0.04, top), 0xece6da);
          const hx = f.z > 0 ? x1 - 0.06 : x0 + 0.06;
          batch.add(paint, box({ x0: hx - 0.01, z0: f.z > 0 ? zf + 0.02 : zf - 0.04, x1: hx + 0.01, z1: f.z > 0 ? zf + 0.04 : zf - 0.02 }, 0.9, 1.15), 0xb0aca4);
        };
        const n = r.x1 - r.x0 > 0.6 ? 2 : 1;
        for (let k = 0; k < n; k++) panel(r.x0 + ((r.x1 - r.x0) * k) / n, r.x0 + ((r.x1 - r.x0) * (k + 1)) / n);
        break;
      }
      case 'displayShelf': {
        // A small shelf on the hall wall by the door: a key tray, a little vase, a postcard.
        const z0 = r.z1;
        batch.add(wood, box({ x0: r.x0, z0, x1: r.x1, z1: z0 + 0.16 }, 0.98, 1.01), 0x7a5a3c);
        batch.add(paint, new THREE.CylinderGeometry(0.025, 0.035, 0.14, 7).translate(r.x0 + 0.1, 1.08, z0 + 0.08), 0x3a6a8a);
        batch.add(leafMat, new THREE.PlaneGeometry(0.06, 0.12).translate(r.x0 + 0.1, 1.2, z0 + 0.08), 0x6a8a4a);
        batch.add(paint, box({ x0: r.x0 + 0.2, z0: z0 + 0.04, x1: r.x0 + 0.34, z1: z0 + 0.12 }, 1.01, 1.03), 0x2a2420);
        batch.add(paint, box({ x0: r.x0 + 0.38, z0: z0 + 0.01, x1: r.x0 + 0.48, z1: z0 + 0.02 }, 1.01, 1.15), 0xe8d8b0);
        break;
      }
      case 'genkan':
        break;
    }
  }

  // Ceiling lights.
  const lamp = (cx: number, cz: number, r: number) => batch.add(glow, new THREE.CylinderGeometry(r, r, 0.04, 14).translate(cx, H - 0.02, cz), 0xfff4e0);
  lamp(wx(470), wz(480), 0.25);
  lamp(wx(265), wz(290), 0.1);
  lamp(wx(260), wz(500), 0.2);

  // ---------------------------------------------------------------- outside
  const v = x.veranda;
  const concrete = track(new THREE.MeshLambertMaterial({ color: 0x8a8884 }));
  concrete.userData.ps1 = { map: track(makeTexture('concrete', 4)), size: 1.5 };
  group.add(new THREE.Mesh(track(box({ x0: v.x0, z0: v.z0 + WALL_T, x1: v.x1, z1: v.z1 }, -0.2, -0.12)), concrete));
  group.add(new THREE.Mesh(track(box({ x0: v.x0 - 0.1, z0: v.z1, x1: v.x1 + 0.1, z1: v.z1 + 0.12 }, -0.2, 0.9)), concrete));
  // The balcony of the flat above, and the partitions to the neighbours.
  group.add(new THREE.Mesh(track(box({ x0: v.x0 - 0.1, z0: v.z0, x1: v.x1 + 0.1, z1: v.z1 + 0.12 }, H + 0.25, H + 0.4)), concrete));
  for (const px of [v.x0, v.x1]) batch.add(paint, box({ x0: px - 0.03, z0: v.z0 + WALL_T, x1: px + 0.03, z1: v.z1 }, -0.12, 1.9), 0xdcdad4);
  batch.add(paint, box({ x0: v.x0, z0: v.z1 + 0.04, x1: v.x1, z1: v.z1 + 0.08 }, 0.9, 1.12), 0x6a6c70);
  for (let px = v.x0 + 0.1; px < v.x1; px += 0.12) batch.add(paint, box({ x0: px - 0.01, z0: v.z1 + 0.05, x1: px + 0.01, z1: v.z1 + 0.07 }, 0.9, 1.12), 0x6a6c70);
  // An outdoor unit and a pair of sandals.
  batch.add(paint, box({ x0: v.x1 - 0.85, z0: v.z0 + 0.25, x1: v.x1 - 0.1, z1: v.z0 + 0.55 }, -0.12, 0.45), 0xe4e2dc);
  batch.add(paint, new THREE.CylinderGeometry(0.17, 0.17, 0.02, 12).rotateX(Math.PI / 2).translate(v.x1 - 0.5, 0.17, v.z0 + 0.24), 0x3a3a3c);
  for (const o of [0, 0.12]) batch.add(paint, box({ x0: v.x0 + 1.2 + o, z0: v.z0 + 0.25, x1: v.x0 + 1.3 + o, z1: v.z0 + 0.5 }, -0.12, -0.09), 0x2a3a5a);

  batch.flush();

  const backdrop = buildCity(track);

  group.add(new THREE.HemisphereLight(0xfff0dc, 0x5a4a3c, 2.2));
  const key = new THREE.DirectionalLight(0xffe8d0, 0.5);
  key.position.set(-2, 5, 1);
  group.add(key);
  const screenLight = new THREE.PointLight(0x9ab8ff, 2.2, 3.2, 1.5);
  screenLight.position.set(x.screen.pos.x + x.screen.face.x * 0.5, 1.1, x.screen.pos.z + x.screen.face.z * 0.5);
  group.add(screenLight);

  return {
    group,
    background: new THREE.Color(0x070a16),
    fog: null,
    sky: { zenith: 0x02040c, horizon: 0x1c2442 },
    backdrop,
    maxDoorHeight: x.doorHead + 0.12,
    groundAt: () => 0,
    screens,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function mergeWalls(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = geos.map((g) => g.toNonIndexed());
  const total = flat.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  let o = 0;
  for (const g of flat) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  geos.forEach((g) => g.dispose());
  flat.forEach((g) => g.dispose());
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

/** The city at night around the flat: a ring of tower silhouettes with lit windows, at infinity. */
function buildCity(track: <T extends { dispose(): void }>(x: T) => T): THREE.Object3D {
  const W = 1024;
  const Hh = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = Hh;
  const ctx = c.getContext('2d')!;
  const rng = new Rng(0xc17e);
  ctx.clearRect(0, 0, W, Hh);
  for (let layer = 0; layer < 2; layer++) {
    let px = 0;
    while (px < W) {
      const bw = 10 + rng.next() * 34;
      const bh = (layer ? 20 : 40) + rng.next() * (layer ? 50 : 70);
      ctx.fillStyle = layer ? '#0b0e18' : '#111626';
      ctx.fillRect(px, Hh - bh, bw, bh);
      for (let wy = Hh - bh + 3; wy < Hh - 2; wy += 4)
        for (let wx = px + 2; wx < px + bw - 2; wx += 3)
          if (rng.chance(layer ? 0.12 : 0.22)) {
            ctx.fillStyle = rng.chance(0.8) ? '#e8c880' : '#a8c8f0';
            ctx.fillRect(wx, wy, 1, 2);
          }
      if (!layer && rng.chance(0.15)) {
        ctx.fillStyle = '#ff3030';
        ctx.fillRect(px + bw / 2, Hh - bh - 2, 1, 1);
      }
      px += bw + (layer ? 0 : rng.next() * 8);
    }
  }
  const tex = track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  const ring = new THREE.Mesh(
    track(new THREE.CylinderGeometry(90, 90, 30, 32, 1, true).translate(0, 2, 0)),
    track(new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.BackSide, depthWrite: false, fog: false })),
  );
  ring.renderOrder = -1;
  ring.frustumCulled = false;
  return ring;
}
