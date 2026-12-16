import * as THREE from 'three';
import { CAR_W, carRect, carToWorld, type TrainCar, type TrainExtra } from '../gen/train';
import type { StageLayout, Vec2 } from '../gen/types';
import { Batch } from './batch';
import type { BuiltLevel } from './level';
import { decal } from './ps1';
import { furnishOrient, orientMaterials } from './trainOrient';
import { buildTrainView } from './trainScenery';
import { furnishSubway, subwayMaterials } from './trainSubway';

/**
 * The train (gen/train.ts) in 3D: each car a shell — floor, side walls with their windows, the end
 * walls with the doorway to the gangway, a curved roof — furnished by trainOrient.ts or
 * trainSubway.ts; the gangways between the cars; the view outside (trainScenery.ts), going past.
 */

type Track = <T extends { dispose(): void }>(x: T) => T;

/** A window or a side door in a side wall: u range (metres), sill and head heights. */
export interface Opening {
  u0: number;
  u1: number;
  sill: number;
  head: number;
  door?: boolean;
}

/** What the car furnishers get: materials, the batch, and helpers in car-local coordinates. */
export interface TrainCtx {
  extra: TrainExtra;
  layout: StageLayout;
  group: THREE.Group;
  batch: Batch;
  track: Track;
  paint: THREE.Material;
  glow: THREE.Material;
  glowDecal: THREE.Material;
  paintDecal: THREE.Material;
  glass: THREE.Material;
  /** Roof height over v (metres across the car from the north wall). */
  roof(v: number): number;
  /** Box over car-local decimetres u0..u1, v0..v1, metres y0..y1. */
  box(car: TrainCar, u0: number, u1: number, y0: number, y1: number, v0: number, v1: number): THREE.BufferGeometry;
  at(car: TrainCar, u: number, v: number): Vec2;
  /** Vertical cylinder at car-local (u, v) decimetres. */
  cyl(car: TrainCar, u: number, v: number, rt: number, rb: number, y0: number, y1: number, seg?: number): THREE.BufferGeometry;
  /** Plane w × h (metres) centred at car-local (u, v) and height y, facing `dir`. */
  plane(car: TrainCar, u: number, v: number, y: number, dir: Vec2, w: number, h: number): THREE.BufferGeometry;
  /** Textured material (laid on in world space). */
  textured(map: THREE.Texture, size: number, color?: number, o?: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial;
  /** Material with the texture drawn once over a plane's UVs. */
  mapped(map: THREE.Texture, glow?: boolean): THREE.Material;
}

export interface CarShellLook {
  /** Wall below the windows, piers, above them; the roof; the floor of each part. */
  wallMat: (car: TrainCar) => THREE.Material;
  upperMat: (car: TrainCar) => THREE.Material;
  roofMat: (car: TrainCar) => THREE.Material;
  endMat: (car: TrainCar) => THREE.Material;
  windows: (car: TrainCar, north: boolean) => Opening[];
  frame: number;
  /** Colour tints for the plain parts (vertex colour under the texture). */
  wallTint: number;
}

export function buildTrain(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as TrainExtra;
  const p = extra.params;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track: Track = (x) => (disposables.push(x), x);
  const batch = new Batch(group, track);
  const Wm = CAR_W * 0.1;
  const HS = p.sideHeight;
  const HR = p.roofHeight;
  const roof = (v: number) => {
    const t = (v - Wm / 2) / (Wm / 2);
    return HS + (HR - HS) * Math.sqrt(Math.max(0, 1 - t * t));
  };

  const ctx: TrainCtx = {
    extra,
    layout,
    group,
    batch,
    track,
    paint: track(new THREE.MeshLambertMaterial({ vertexColors: true })),
    glow: track(new THREE.MeshBasicMaterial({ vertexColors: true })),
    glowDecal: decal(track(new THREE.MeshBasicMaterial({ vertexColors: true }))),
    paintDecal: decal(track(new THREE.MeshLambertMaterial({ vertexColors: true }))),
    glass: track(new THREE.MeshBasicMaterial({ color: extra.style === 'orient' ? 0xc8e0e8 : 0x404848, transparent: true, opacity: extra.style === 'orient' ? 0.12 : 0.16, depthWrite: false })),
    roof,
    box: (car, u0, u1, y0, y1, v0, v1) => {
      const r = carRect(extra, car, u0, u1, v0, v1);
      return new THREE.BoxGeometry(r.x1 - r.x0, y1 - y0, r.z1 - r.z0).translate((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2);
    },
    at: (car, u, v) => carToWorld(extra, car, u, v),
    cyl: (car, u, v, rt, rb, y0, y1, seg = 8) => {
      const c = carToWorld(extra, car, u, v);
      return new THREE.CylinderGeometry(rt, rb, y1 - y0, seg).translate(c.x, (y0 + y1) / 2, c.z);
    },
    plane: (car, u, v, y, dir, w, h) => {
      const c = carToWorld(extra, car, u, v);
      return new THREE.PlaneGeometry(w, h).rotateY(Math.atan2(dir.x, dir.z)).translate(c.x, y, c.z);
    },
    textured: (map, size, color = 0xffffff, o = {}) => {
      const m = track(new THREE.MeshLambertMaterial({ color, vertexColors: true, ...o }));
      m.userData.ps1 = { map: track(map), size };
      return m;
    },
    mapped: (map, glow = false) => decal(track(glow ? new THREE.MeshBasicMaterial({ map: track(map) }) : new THREE.MeshLambertMaterial({ map: track(map) }))),
  };

  const look = extra.style === 'orient' ? orientMaterials(ctx) : subwayMaterials(ctx);
  for (const car of extra.cars) shell(ctx, car, look);
  for (const g of extra.gangways) gangway(ctx, g);
  if (extra.style === 'orient') furnishOrient(ctx);
  const subway = extra.style === 'subway' ? furnishSubway(ctx) : undefined;
  batch.flush();

  const view = buildTrainView(extra, layout, group, track);
  if (extra.style === 'orient') {
    group.add(new THREE.HemisphereLight(0xfff2dc, 0x6a3a22, 2.1));
    const sun = new THREE.DirectionalLight(0xfff4e0, 1.3);
    sun.position.set(0.4, 1, -0.6);
    group.add(sun);
  } else {
    group.add(new THREE.HemisphereLight(0xeef8f0, 0x5a5a4a, 2.4));
    const fill = new THREE.DirectionalLight(0xf0fff4, 0.5);
    fill.position.set(0.2, 1, 0.3);
    group.add(fill);
  }

  return {
    group,
    background: new THREE.Color(view.background),
    fog: view.fog ? { color: new THREE.Color(view.fog.color), near: view.fog.near, far: view.fog.far } : null,
    sky: view.sky,
    maxDoorHeight: extra.style === 'orient' ? 2.3 : 2.1,
    update(time) {
      view.update(time);
      subway?.update(time);
    },
    groundAt: () => 0,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Floor, side walls with windows, the end walls and the roof of one car. */
function shell(ctx: TrainCtx, car: TrainCar, look: CarShellLook) {
  const { extra, batch, roof } = ctx;
  const L = car.length * 0.1;
  const Wm = CAR_W * 0.1;
  const HS = extra.params.sideHeight;
  const x0 = car.x0;
  const x1 = car.x0 + L;
  const T = 0.14;
  const wall = look.wallMat(car);
  const upper = look.upperMat(car);

  // Side walls: dado, piers between the openings, the band over them; glass and frames in the openings.
  for (const north of [true, false]) {
    const face = north ? extra.z0 : extra.z1;
    const s = north ? -1 : 1; // outwards
    const zr = (d0: number, d1: number) => ({ z0: Math.min(face + s * d0, face + s * d1), z1: Math.max(face + s * d0, face + s * d1) });
    const bx = (a: number, b: number, y0: number, y1: number, d0 = 0, d1 = T) => {
      const z = zr(d0, d1);
      return new THREE.BoxGeometry(b - a, y1 - y0, z.z1 - z.z0).translate(x0 + (a + b) / 2, (y0 + y1) / 2, (z.z0 + z.z1) / 2);
    };
    const ops = look.windows(car, north).sort((a, b) => a.u0 - b.u0);
    const lowest = Math.min(...ops.map((o) => o.sill), 1);
    const highest = Math.max(...ops.map((o) => o.head), 1.5);
    batch.add(wall, bx(0, L, 0, lowest), look.wallTint);
    batch.add(upper, bx(0, L, highest, HS + 0.02), look.wallTint);
    let u = 0;
    for (const o of ops) {
      if (o.u0 > u) batch.add(wall, bx(u, o.u0, lowest, highest), look.wallTint);
      if (o.sill > lowest) batch.add(wall, bx(o.u0, o.u1, lowest, o.sill), look.wallTint);
      if (o.head < highest) batch.add(upper, bx(o.u0, o.u1, o.head, highest), look.wallTint);
      u = o.u1;
      // Glass and the frame round it.
      const c = { x: x0 + (o.u0 + o.u1) / 2, z: face + s * 0.07 };
      batch.add(ctx.glass, new THREE.PlaneGeometry(o.u1 - o.u0, o.head - o.sill).rotateY(north ? 0 : Math.PI).translate(c.x, (o.sill + o.head) / 2, c.z));
      const f = 0.035;
      batch.add(ctx.paint, bx(o.u0, o.u1, o.sill, o.sill + f, -0.02, T), look.frame);
      batch.add(ctx.paint, bx(o.u0, o.u1, o.head - f, o.head, -0.01, T), look.frame);
      batch.add(ctx.paint, bx(o.u0, o.u0 + f, o.sill, o.head, -0.01, T), look.frame);
      batch.add(ctx.paint, bx(o.u1 - f, o.u1, o.sill, o.head, -0.01, T), look.frame);
      if (o.door) {
        // A side door: the seam down the middle, the leaves below and above the window.
        const m = (o.u0 + o.u1) / 2;
        batch.add(ctx.paint, bx(m - 0.02, m + 0.02, 0, 1.98, -0.015, T), 0x2a2a28);
      }
    }
    if (u < L) batch.add(wall, bx(u, L, lowest, highest), look.wallTint);
  }

  // Roof: a shallow arch from cornice to cornice.
  const N = 12;
  const pos: number[] = [];
  for (let k = 0; k < N; k++) {
    const va = (k / N) * Wm;
    const vb = ((k + 1) / N) * Wm;
    const za = extra.z0 + va;
    const zb = extra.z0 + vb;
    const ya = roof(va);
    const yb = roof(vb);
    pos.push(x0, ya, za, x1, ya, za, x1, yb, zb, x0, ya, za, x1, yb, zb, x0, yb, zb);
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  rg.computeVertexNormals();
  batch.add(look.roofMat(car), rg, 0xffffff);

  // End walls: the arch profile, with the doorway to the gangway where there is a next car.
  const n = extra.cars.length;
  const dz0 = Wm / 2 - 0.4;
  const dz1 = Wm / 2 + 0.4;
  for (const [x, outward, open] of [
    [x0, -1, car.index > 0],
    [x1, 1, car.index < n - 1],
  ] as const) {
    // Shape x across the car (v, negated for the far end), y up, extruded outwards from the inner face.
    const sx = outward > 0 ? -1 : 1;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    if (open) {
      shape.lineTo(sx * dz0, 0);
      shape.lineTo(sx * dz0, 2.0);
      shape.lineTo(sx * dz1, 2.0);
      shape.lineTo(sx * dz1, 0);
    }
    shape.lineTo(sx * Wm, 0);
    for (let k = N; k >= 0; k--) shape.lineTo(sx * (k / N) * Wm, roof((k / N) * Wm) + 0.01);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false, curveSegments: 1 });
    g.rotateY(outward > 0 ? Math.PI / 2 : -Math.PI / 2).translate(x, 0, extra.z0);
    batch.add(look.endMat(car), g, look.wallTint);
  }
}

/** The covered gangway between two cars: steel plates underfoot, bellows round it. */
function gangway(ctx: TrainCtx, g: { x0: number; x1: number; z0: number; z1: number }) {
  const { batch, paint } = ctx;
  const orient = ctx.extra.style === 'orient';
  const c = orient ? 0x1a1612 : 0x2a2a28;
  batch.add(paint, new THREE.BoxGeometry(g.x1 - g.x0 + 0.4, 0.02, g.z1 - g.z0).translate((g.x0 + g.x1) / 2, 0.01, (g.z0 + g.z1) / 2), 0x5a5852);
  const folds = 6;
  for (const z of [g.z0, g.z1]) {
    const s = z === g.z0 ? -1 : 1;
    for (let k = 0; k < folds; k++) {
      const xa = g.x0 + ((g.x1 - g.x0) * k) / folds;
      const out = k % 2 ? 0.12 : 0.04;
      batch.add(paint, new THREE.BoxGeometry((g.x1 - g.x0) / folds, 2.1, 0.06).translate(xa + (g.x1 - g.x0) / folds / 2, 1.05, z + s * (out + 0.03)), k % 2 ? c : c + 0x0a0a0a);
    }
  }
  batch.add(paint, new THREE.BoxGeometry(g.x1 - g.x0, 0.06, g.z1 - g.z0 + 0.3).translate((g.x0 + g.x1) / 2, 2.1, (g.z0 + g.z1) / 2), c);
  if (!orient) {
    // Safety chains across the gap at waist height.
    for (const z of [g.z0 + 0.04, g.z1 - 0.04]) for (const y of [0.85, 1.15]) batch.add(paint, new THREE.BoxGeometry(g.x1 - g.x0, 0.02, 0.02).translate((g.x0 + g.x1) / 2, y, z), 0x8a8a84);
  }
}

