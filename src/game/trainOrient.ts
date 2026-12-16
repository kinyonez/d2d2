import * as THREE from 'three';
import { Rng } from '../core/rng';
import { CAR_W, type TrainCar, type TrainItem } from '../gen/train';
import { makeTexture } from './ps1';
import type { CarShellLook, Opening, TrainCtx } from './trainBuilder';
import { bottleShelves, crest, laliquePanel, marquetry, trainCarpet, upholstery } from './trainTextures';

/**
 * The Orient Express cars, after the Wagons-Lits stock as it ran until 2009 (the 1929 Lx sleeping
 * cars, the Pullmans with René Lalique's glass, the bar car with its baby grand): mahogany
 * marquetry everywhere, brass fittings, cream curved ceilings with dark ribs, tulip lamps, red and
 * gold carpets, blue ikat and olive upholstery, pleated blinds and velvet curtains at the windows.
 */

const BRASS = 0xc8a050;
const DARK_WOOD = 0x3a1608;
const CLOTH = 0xf6f4ee;
const SILL = 0.78;
const HEAD = 1.78;

interface Mats {
  panel: THREE.Material;
  plain: THREE.Material;
  ikat: THREE.Material;
  waves: THREE.Material;
  velvet: THREE.Material;
  tapestry: THREE.Material;
  roof: THREE.Material;
  carpets: Record<'corridor' | 'dining' | 'lounge' | 'bar' | 'compartment', THREE.Material>;
  lalique: THREE.Material;
  bottles: THREE.Material;
  crest: THREE.Material;
  mirror: THREE.Material;
}

let mats: Mats;

export function orientMaterials(ctx: TrainCtx): CarShellLook {
  const seed = ctx.layout.seed;
  mats = {
    panel: ctx.textured(marquetry(seed, true), 0.9),
    plain: ctx.textured(marquetry(seed + 1, false), 0.6),
    ikat: ctx.textured(upholstery('ikat', seed), 0.35),
    waves: ctx.textured(upholstery('waves', seed), 0.3),
    velvet: ctx.textured(upholstery('velvet', seed), 0.4),
    tapestry: ctx.textured(upholstery('tapestry', seed), 0.3),
    roof: ctx.textured(makeTexture('plaster', seed), 2.2, 0xf4ead4, { side: THREE.DoubleSide, emissive: new THREE.Color(0x2a2418) }),
    carpets: {
      corridor: ctx.textured(trainCarpet('corridor'), 0.9),
      dining: ctx.textured(trainCarpet('dining'), 0.8),
      lounge: ctx.textured(trainCarpet('lounge'), 1.1),
      bar: ctx.textured(trainCarpet('bar'), 1.1),
      compartment: ctx.textured(trainCarpet('compartment'), 0.6),
    },
    lalique: ctx.mapped(laliquePanel(seed)),
    bottles: ctx.mapped(bottleShelves(seed), true),
    crest: ctx.mapped(crest()),
    mirror: ctx.track(new THREE.MeshBasicMaterial({ color: 0x8a9aa0 })),
  };
  return {
    wallMat: () => mats.panel,
    upperMat: () => mats.plain,
    roofMat: () => mats.roof,
    endMat: () => mats.panel,
    windows: orientWindows,
    frame: BRASS,
    wallTint: 0xffffff,
  };
}

/** Windows along `from`..`to` (metres) every `pitch`, `w` wide. */
function row(from: number, to: number, pitch: number, w: number): Opening[] {
  const out: Opening[] = [];
  const n = Math.max(1, Math.floor((to - from) / pitch));
  const off = (to - from - n * pitch) / 2;
  for (let k = 0; k < n; k++) {
    const c = from + off + (k + 0.5) * pitch;
    out.push({ u0: c - w / 2, u1: c + w / 2, sill: SILL, head: HEAD });
  }
  return out;
}

/** The windows of a car side: over each compartment, the table bays, along the corridor. */
function orientWindows(car: TrainCar, north: boolean): Opening[] {
  const L = car.length * 0.1;
  // The narrow windows of the vestibule doors at either end.
  const vest: Opening[] = [
    { u0: 0.35, u1: 0.8, sill: 1.0, head: HEAD },
    { u0: L - 0.8, u1: L - 0.35, sill: 1.0, head: HEAD },
  ];
  const at = (cs: number[], w: number) => cs.map((c) => ({ u0: c - w / 2, u1: c + w / 2, sill: SILL, head: HEAD }));
  switch (car.kind) {
    case 'sleeper1':
    case 'sleeper2': {
      if (!north) return [...vest, ...row(2.2, L - 1.3, 1.9, 0.95)];
      const parts = car.walls.filter((w) => w.v0 === 0).map((w) => w.u0).sort((a, b) => a - b);
      const cs: number[] = [];
      for (let k = 0; k + 1 < parts.length; k++) cs.push(((parts[k] + 1 + parts[k + 1]) / 2) * 0.1);
      const len = (parts[1] - parts[0] - 1) * 0.1;
      return [...vest, ...at(cs, Math.min(1.1, len - 0.6))];
    }
    case 'dining': {
      const tables = car.items.filter((i) => i.kind === 'diningTable' && i.v0 === 0).map((i) => ((i.u0 + i.u1) / 2) * 0.1);
      return [...vest, ...at(tables, 1.15), ...(north ? [] : at([2.2, 3.8], 0.6))];
    }
    case 'bar': {
      const tables = car.items.filter((i) => i.kind === 'roundTable' && (north ? i.v0 < 10 : i.v0 > 10)).map((i) => ((i.u0 + i.u1) / 2) * 0.1);
      const piano = car.items.find((i) => i.kind === 'piano')!;
      return [...vest, ...at([...tables, ((piano.u0 + piano.u1) / 2) * 0.1], 1.25), ...(north ? [] : row(1.2, 5.0, 1.9, 1.1))];
    }
    default: {
      const tables = car.items.filter((i) => i.kind === 'coffeeTable' && (north ? i.v0 < 10 : i.v0 > 10)).map((i) => ((i.u0 + i.u1) / 2) * 0.1);
      const desk = car.items.find((i) => i.kind === 'desk');
      return [...vest, ...at(tables, 1.3), ...(north && desk ? at([((desk.u0 + desk.u1) / 2) * 0.1], 1.0) : [])];
    }
  }
}

export function furnishOrient(ctx: TrainCtx) {
  for (const car of ctx.extra.cars) {
    const rng = new Rng(car.seed);
    floors(ctx, car);
    ceiling(ctx, car);
    windowsDressing(ctx, car, rng);
    endWalls(ctx, car);
    partitions(ctx, car);
    for (const it of car.items) item(ctx, car, it, rng);
  }
}

function floors(ctx: TrainCtx, car: TrainCar) {
  const L = car.length;
  const f = (m: THREE.Material, u0: number, u1: number, v0: number, v1: number) => {
    const a = ctx.at(car, u0, v0);
    const b = ctx.at(car, u1, v1);
    ctx.batch.add(m, new THREE.PlaneGeometry(b.x - a.x, b.z - a.z).rotateX(-Math.PI / 2).translate((a.x + b.x) / 2, 0, (a.z + b.z) / 2), 0xffffff);
  };
  const c = mats.carpets;
  if (car.kind === 'sleeper1' || car.kind === 'sleeper2') {
    f(c.corridor, 0, L, 18, CAR_W);
    f(c.corridor, 0, 22, 0, 18);
    f(c.compartment, 22, L - 12, 0, 18);
    f(c.corridor, L - 12, L, 0, 18);
  } else f(car.kind === 'dining' ? c.dining : car.kind === 'bar' ? c.bar : c.lounge, 0, L, 0, CAR_W);
}

/** Dark ribs across the roof, the brass-railed cornice, tulip lamps down the middle. */
function ceiling(ctx: TrainCtx, car: TrainCar) {
  const { batch, paint, glow, roof } = ctx;
  const L = car.length;
  const Wm = CAR_W * 0.1;
  const HS = ctx.extra.params.sideHeight;
  for (let u = 6; u < L - 3; u += 15) {
    for (let k = 0; k < 10; k++) {
      const va = (k / 10) * Wm;
      const vb = ((k + 1) / 10) * Wm;
      const ya = roof(va);
      const yb = roof(vb);
      const a = ctx.at(car, u, va * 10);
      const len = Math.hypot(vb - va, yb - ya);
      const g = new THREE.BoxGeometry(0.06, 0.04, len + 0.01)
        .rotateX(-Math.atan2(yb - ya, vb - va))
        .translate(a.x, (ya + yb) / 2 - 0.02, a.z + (vb - va) / 2);
      batch.add(paint, g, DARK_WOOD);
    }
  }
  for (const v of [0, CAR_W]) {
    const s = v === 0 ? 1 : -1;
    batch.add(paint, ctx.box(car, 0, L, HS - 0.06, HS + 0.02, v, v + s * 1.2), DARK_WOOD);
    batch.add(paint, ctx.box(car, 0, L, HS - 0.1, HS - 0.08, v + s * 1.0, v + s * 1.3), BRASS);
  }
  // Tulip lamps (frosted glass) along the centre line.
  const lampV = car.kind === 'sleeper1' || car.kind === 'sleeper2' ? 23.5 : CAR_W / 2;
  for (let u = 13; u < L - 6; u += 24) {
    const y = roof(lampV * 0.1);
    batch.add(paint, ctx.cyl(car, u, lampV, 0.05, 0.05, y - 0.05, y, 6), BRASS);
    batch.add(glow, ctx.cyl(car, u, lampV, 0.12, 0.06, y - 0.2, y - 0.05, 8), 0xfff0d0);
  }
  if (car.kind === 'sleeper1' || car.kind === 'sleeper2')
    for (let u = 30; u < L - 20; u += 23) {
      const y = roof(0.9);
      batch.add(glow, ctx.cyl(car, u, 9, 0.1, 0.05, y - 0.15, y - 0.02, 8), 0xfff0d0);
    }
}

/** Pleated blinds half down and velvet curtains either side of every window; table lamps in the saloons. */
function windowsDressing(ctx: TrainCtx, car: TrainCar, rng: Rng) {
  const { batch, paint } = ctx;
  const velvet = rng.pick([0x7a1420, 0x1a2a5a, 0x2a4a2a, 0x6a2a40]);
  for (const north of [true, false]) {
    const v0 = north ? 0 : CAR_W;
    const s = north ? 1 : -1;
    for (const o of orientWindows(car, north)) {
      if (o.u1 - o.u0 < 0.6) continue;
      const u0 = o.u0 * 10;
      const u1 = o.u1 * 10;
      const drop = rng.range(0.08, 0.25);
      batch.add(paint, ctx.box(car, u0 + 0.3, u1 - 0.3, HEAD - drop, HEAD, v0 + s * 0.4, v0 + s * 0.6), 0xf0e6cc);
      for (let k = 0; k < 6; k++) batch.add(paint, ctx.box(car, u0 + 0.3, u1 - 0.3, HEAD - drop + k * (drop / 6), HEAD - drop + k * (drop / 6) + 0.012, v0 + s * 0.6, v0 + s * 0.7), 0xd8ccb0);
      for (const side of [-1, 1]) {
        const e = side < 0 ? u0 : u1;
        batch.add(paint, ctx.box(car, e - 1.2, e + 1.2, 0.55, HEAD + 0.12, v0 + s * 0.5, v0 + s * 1.0), velvet);
        batch.add(paint, ctx.box(car, e - 1.3, e + 1.3, 1.1, 1.15, v0 + s * 0.5, v0 + s * 1.1), BRASS);
      }
      // Brass rail and a sill shelf.
      batch.add(paint, ctx.box(car, u0, u1, SILL - 0.03, SILL, v0, v0 + s * 1.2), DARK_WOOD);
    }
  }
  // Wall lamps (shell sconces) between the saloon windows.
  if (car.kind === 'dining' || car.kind === 'bar' || car.kind === 'lounge') {
    for (const north of [true, false]) {
      const v = north ? 0.6 : CAR_W - 0.6;
      const ws = orientWindows(car, north).filter((o) => o.u1 - o.u0 > 0.6);
      for (let k = 0; k + 1 < ws.length; k++) {
        const u = ((ws[k].u1 + ws[k + 1].u0) / 2) * 10;
        ctx.batch.add(paint, ctx.box(car, u - 0.6, u + 0.6, 1.78, 1.86, v - 0.6, v + 0.6), BRASS);
        ctx.batch.add(ctx.glow, ctx.cyl(car, u, north ? 1.0 : CAR_W - 1.0, 0.07, 0.04, 1.86, 2.0, 6), 0xfff0d0);
      }
    }
  }
}

function endWalls(ctx: TrainCtx, car: TrainCar) {
  const { batch, paint, extra } = ctx;
  const L = car.length;
  const n = extra.cars.length;
  for (const [u, s, open] of [
    [0, 1, car.index > 0],
    [L, -1, car.index < n - 1],
  ] as const) {
    const c = CAR_W / 2;
    // Crest over the doorway, pilasters either side.
    ctx.group.add(new THREE.Mesh(ctx.track(ctx.plane(car, u + s * 0.12, c, 2.22, { x: s, z: 0 }, 0.32, 0.32)), mats.crest));
    if (!open) continue;
    for (const e of [c - 4.6, c + 4.6]) batch.add(paint, ctx.box(car, u, u + s * 0.4, 0, 2.08, e - 0.6, e + 0.6), DARK_WOOD);
    batch.add(paint, ctx.box(car, u, u + s * 0.4, 2.0, 2.08, c - 5.2, c + 5.2), DARK_WOOD);
    // The door, folded back against the end wall, its etched glass panel.
    batch.add(mats.plain, ctx.box(car, u + s * 0.2, u + s * 0.6, 0, 1.98, c + 5.2, c + 12.6), 0xffffff);
    ctx.group.add(new THREE.Mesh(ctx.track(ctx.plane(car, u + s * 0.65, c + 8.9, 1.35, { x: s, z: 0 }, 0.42, 0.75)), mats.lalique));
  }
}

/** Compartment partitions (to the roof), the corridor wall and its sliding doors. */
function partitions(ctx: TrainCtx, car: TrainCar) {
  const { batch, paint, roof } = ctx;
  for (const w of car.walls) {
    if (w.v0 === 0 && w.v1 > 10) {
      // Across the car: follows the roof.
      const shape = new THREE.Shape();
      shape.moveTo(w.v0 * 0.1, 0);
      shape.lineTo(w.v1 * 0.1, 0);
      for (let k = 6; k >= 0; k--) {
        const v = (w.v0 + ((w.v1 - w.v0) * k) / 6) * 0.1;
        shape.lineTo(v, roof(v));
      }
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: (w.u1 - w.u0) * 0.1, bevelEnabled: false, curveSegments: 1 });
      const a = ctx.at(car, w.u1, 0);
      g.rotateY(-Math.PI / 2).translate(a.x, 0, a.z);
      batch.add(mats.panel, g, 0xffffff);
    } else {
      batch.add(mats.panel, ctx.box(car, w.u0, w.u1, 0, roof(((w.v0 + w.v1) / 2) * 0.1), w.v0, w.v1), 0xffffff);
    }
  }
  const sorted = [...car.doors].sort((a, b) => a.u0 - b.u0);
  sorted.forEach((d, k) => {
    const top = roof(((d.v0 + d.v1) / 2) * 0.1);
    batch.add(mats.panel, ctx.box(car, d.u0, d.u1, 1.95, top, d.v0, d.v1), 0xffffff);
    // Frame on the corridor face.
    batch.add(paint, ctx.box(car, d.u0 - 0.5, d.u0, 0, 2.0, d.v1, d.v1 + 0.3), DARK_WOOD);
    batch.add(paint, ctx.box(car, d.u1, d.u1 + 0.5, 0, 2.0, d.v1, d.v1 + 0.3), DARK_WOOD);
    batch.add(paint, ctx.box(car, d.u0 - 0.5, d.u1 + 0.5, 1.95, 2.02, d.v1, d.v1 + 0.3), DARK_WOOD);
    // The sliding door, pushed open over the wall away from its neighbour.
    const [l0, l1] = k % 2 === 0 ? [d.u0 - 8, d.u0 - 0.5] : [d.u1 + 0.5, d.u1 + 8];
    batch.add(mats.panel, ctx.box(car, l0, l1, 0.02, 1.93, d.v1 + 0.3, d.v1 + 0.6), 0xffffff);
    const lm = (l0 + l1) / 2;
    ctx.group.add(new THREE.Mesh(ctx.track(ctx.plane(car, lm, d.v1 + 0.62, 1.3, { x: 0, z: 1 }, 0.3, 0.6)), mats.lalique));
    batch.add(paint, ctx.box(car, k % 2 === 0 ? l1 - 1 : l0 + 0.4, k % 2 === 0 ? l1 - 0.4 : l0 + 1, 0.95, 1.15, d.v1 + 0.6, d.v1 + 0.75), BRASS);
    // Number plate on the lintel.
    batch.add(paint, ctx.box(car, (d.u0 + d.u1) / 2 - 0.8, (d.u0 + d.u1) / 2 + 0.8, 2.06, 2.14, d.v1, d.v1 + 0.15), BRASS);
  });
  // Brass handrail along the corridor windows.
  if (car.kind === 'sleeper1' || car.kind === 'sleeper2') batch.add(paint, ctx.box(car, 12, car.length - 12, 1.02, 1.05, CAR_W - 0.9, CAR_W - 0.6), BRASS);
}

const lampShade = (ctx: TrainCtx, car: TrainCar, u: number, v: number, y: number, colour: number) => {
  ctx.batch.add(ctx.paint, ctx.cyl(car, u, v, 0.08, 0.1, y, y + 0.03, 8), BRASS);
  ctx.batch.add(ctx.paint, ctx.cyl(car, u, v, 0.012, 0.012, y, y + 0.26, 4), BRASS);
  ctx.batch.add(ctx.glow, ctx.cyl(car, u, v, 0.06, 0.13, y + 0.22, y + 0.38, 8), colour);
};

function item(ctx: TrainCtx, car: TrainCar, it: TrainItem, rng: Rng) {
  const { batch, paint, glow, roof } = ctx;
  const B = (u0: number, u1: number, y0: number, y1: number, v0: number, v1: number) => ctx.box(car, u0, u1, y0, y1, v0, v1);
  const { u0, u1, v0, v1, h } = it;
  const um = (u0 + u1) / 2;
  const vm = (v0 + v1) / 2;
  // Back side (opposite the face) and front side, in car-local decimetres.
  const backU = it.face === 'u+' ? u0 : u1;
  const sU = it.face === 'u+' ? 1 : -1;
  switch (it.kind) {
    case 'toilet': {
      const top = roof(1.9);
      batch.add(mats.panel, B(u0, u1, 0, top, v0, v1), 0xffffff);
      // Its door on the vestibule side, Lalique panels on the corridor side.
      batch.add(paint, B(u0 - 0.3, u0, 0, 1.95, 11, 18), DARK_WOOD);
      batch.add(paint, B(u0 - 0.5, u0 - 0.3, 0.95, 1.05, 16.5, 17.3), BRASS);
      for (const u of [u0 + 2.5, u1 - 2.5]) ctx.group.add(new THREE.Mesh(ctx.track(ctx.plane(car, u, v1 + 0.05, 1.3, { x: 0, z: 1 }, 0.3, 0.6)), mats.lalique));
      break;
    }
    case 'galley': {
      const top = roof(1.9);
      batch.add(mats.panel, B(u0, u1, 0, top, v0, v1), 0xffffff);
      // A hatch on the corridor side and a door into the saloon.
      batch.add(paint, B(u0 + 15, u0 + 25, 0.95, 1.6, v1, v1 + 0.2), 0x1a1006);
      batch.add(paint, B(u0 + 14, u0 + 26, 0.92, 0.96, v1, v1 + 2), DARK_WOOD);
      batch.add(paint, B(u1, u1 + 0.3, 0, 1.98, 9, 17), DARK_WOOD);
      ctx.group.add(new THREE.Mesh(ctx.track(ctx.plane(car, u1 + 0.35, 13, 1.4, { x: 1, z: 0 }, 0.4, 0.7)), mats.lalique));
      break;
    }
    case 'sofa': {
      const isLounge = car.kind === 'lounge';
      const cloth = isLounge ? mats.velvet : mats.ikat;
      if (isLounge) {
        // Against the north wall, facing the aisle.
        batch.add(paint, B(u0, u1, 0, 0.12, v0, v1), DARK_WOOD);
        batch.add(cloth, B(u0, u1, 0.12, h, v0 + 1.5, v1), 0xffffff);
        batch.add(cloth, B(u0, u1, 0.12, 0.92, v0, v0 + 1.6), 0xffffff);
        batch.add(cloth, B(u0, u0 + 1.2, 0.12, 0.66, v0, v1), 0xffffff);
        batch.add(cloth, B(u1 - 1.2, u1, 0.12, 0.66, v0, v1), 0xffffff);
        for (let k = 0; k < 3; k++) batch.add(paint, B(u0 + 3 + k * 6, u0 + 7 + k * 6, h, h + 0.25, v0 + 1.6, v0 + 2.4), rng.pick([0xe8dcc0, 0x2a3a6a, 0xc8a050]));
        break;
      }
      // Compartment sofa (made up at night): plinth, seat, back against the partition, bolsters, lace.
      batch.add(mats.plain, B(u0, u1, 0, 0.3, v0, v1), 0xffffff);
      batch.add(cloth, B(u0, u1, 0.3, h, v0, v1), 0xffffff);
      batch.add(cloth, B(backU, backU + sU * 1.6, h, 0.98, v0, v1), 0xffffff);
      const pillow = (v: number) => {
        const c = ctx.at(car, backU + sU * 2.6, v);
        batch.add(paint, new THREE.CylinderGeometry(0.12, 0.12, 0.45, 8).rotateX(Math.PI / 2).translate(c.x, h + 0.13, c.z), 0xf2eee2);
      };
      pillow(v0 + 3);
      batch.add(paint, B(backU + sU * 1.6, backU + sU * 3.6, h, h + 0.28, v1 - 5, v1 - 2), 0x1a2050);
      break;
    }
    case 'rack': {
      // Brass luggage rack over the sofa, a suitcase on it now and then.
      const back = it.face === 'u+' ? u0 : u1;
      const s = it.face === 'u+' ? 1 : -1;
      for (const k of [1, 3]) batch.add(paint, B(back + s * (k - 0.2), back + s * (k + 0.2), 1.93, 1.96, v0, v1), BRASS);
      batch.add(paint, B(back, back + s * 4, 1.9, 1.93, v0, v1), BRASS);
      break;
    }
    case 'hooks': {
      passenger(ctx, car, it, rng);
      break;
    }
    case 'bunks': {
      batch.add(mats.plain, B(u0, u1, 0, 0.28, v0, v1), 0xffffff);
      batch.add(mats.waves, B(u0, u1, 0.28, h, v0, v1), 0xffffff);
      batch.add(paint, B(u0 + 0.5, u1 - 0.5, h, h + 0.05, v0 + 2, v1 - 0.5), 0xf2eee2);
      batch.add(paint, B(backU + sU * 0.8, backU + sU * 3.2, h + 0.05, h + 0.18, v0 + 1, v0 + 6), 0xfaf8f0);
      // Upper berth with its blanket, a brass ladder at its foot.
      batch.add(mats.plain, B(u0, u1, 1.45, 1.55, v0, v1), 0xffffff);
      batch.add(mats.waves, B(u0, u1, 1.55, 1.68, v0, v1), 0xffffff);
      batch.add(paint, B(u0, u1, 1.68, 1.72, v0 + 4, v1 - 1), 0x7a2a20);
      batch.add(paint, B(u0, u1, 1.55, 1.85, v1 - 0.3, v1), BRASS);
      const lu = it.face === 'u+' ? u1 + 0.3 : u0 - 0.3;
      for (const vv of [v1 - 3, v1 - 0.5]) batch.add(paint, ctx.cyl(car, lu, vv, 0.012, 0.012, 0, 1.6, 4), BRASS);
      for (let y = 0.35; y < 1.5; y += 0.3) batch.add(paint, B(lu - 0.1, lu + 0.1, y, y + 0.02, v1 - 3, v1 - 0.5), BRASS);
      break;
    }
    case 'table': {
      batch.add(mats.plain, B(u0, u1, h - 0.035, h, v0, v1), 0xffffff);
      batch.add(paint, ctx.cyl(car, um, v0 + 1.5, 0.025, 0.025, 0, h - 0.035, 5), BRASS);
      lampShade(ctx, car, um + (it.n! % 2 ? 1.5 : -1.5), v0 + 1, h, 0xff9a7a);
      break;
    }
    case 'washstand': {
      batch.add(mats.panel, B(u0, u1, 0, h - 0.02, v0, v1), 0xffffff);
      batch.add(paint, B(u0, u1, h - 0.02, h, v0, v1 + 0.1), 0xe8e4dc);
      // Mirror and a sconce on the partition behind.
      const back = it.face === 'u-' ? u1 : u0;
      const s = it.face === 'u-' ? -1 : 1;
      batch.add(paint, B(back, back + s * 0.15, 1.05, 1.72, v0 + 0.5, v1 - 0.5), BRASS);
      batch.add(ctx.paintDecal, B(back + s * 0.15, back + s * 0.2, 1.08, 1.69, v0 + 0.8, v1 - 0.8), 0x9aaab0);
      batch.add(glow, ctx.cyl(car, back + s * 0.8, v1 - 0.5, 0.05, 0.08, 1.75, 1.9, 6), 0xfff0d0);
      break;
    }
    case 'armchair': {
      const cloth = car.kind === 'lounge' ? mats.velvet : mats.ikat;
      if (car.kind === 'lounge') {
        // Wing chair facing across the table.
        batch.add(cloth, B(u0, u1, 0.1, h, v0 + 0.5, v1 - 0.5), 0xffffff);
        batch.add(cloth, B(backU, backU + sU * 1.6, 0.1, 1.05, v0 + 0.3, v1 - 0.3), 0xffffff);
        batch.add(cloth, B(u0, u1, 0.1, 0.66, v0, v0 + 1.2), 0xffffff);
        batch.add(cloth, B(u0, u1, 0.1, 0.66, v1 - 1.2, v1), 0xffffff);
        for (const vv of [v0 + 0.8, v1 - 0.8]) batch.add(paint, ctx.cyl(car, um, vv, 0.03, 0.03, 0, 0.1, 4), DARK_WOOD);
        batch.add(paint, B(backU + sU * 1.6, backU + sU * 3, h, h + 0.22, vm - 1.5, vm + 1.5), rng.pick([0x1a2050, 0xe8dcc0]));
      } else {
        batch.add(mats.plain, B(u0, u1, 0, 0.28, v0, v1), 0xffffff);
        batch.add(cloth, B(u0, u1, 0.28, h, v0, v1), 0xffffff);
        batch.add(cloth, B(backU, backU + sU * 1.4, h, 0.95, v0, v1), 0xffffff);
        batch.add(mats.plain, B(u0, u1, 0.28, 0.62, v0 - 0.6, v0), 0xffffff);
        batch.add(mats.plain, B(u0, u1, 0.28, 0.62, v1, v1 + 0.6), 0xffffff);
      }
      break;
    }
    case 'samovar': {
      batch.add(mats.panel, B(u0, u1, 0, h - 0.03, v0, v1), 0xffffff);
      batch.add(paint, B(u0, u1, h - 0.03, h, v0, v1 + 0.1), DARK_WOOD);
      const c = ctx.at(car, u1 - 1.2, v0 + 1.6);
      const lathe = new THREE.LatheGeometry(
        [
          [0.0, 0],
          [0.09, 0],
          [0.07, 0.05],
          [0.13, 0.12],
          [0.14, 0.26],
          [0.08, 0.34],
          [0.04, 0.42],
          [0.06, 0.45],
        ].map(([x, y]) => new THREE.Vector2(x, y)),
        8,
      );
      batch.add(paint, lathe.translate(c.x, h, c.z), 0xd8a848);
      batch.add(paint, B(u0 + 1, u0 + 1.8, h, h + 0.1, v0 + 3.5, v0 + 4.3), 0xf2eee2);
      break;
    }
    case 'flapSeat': {
      batch.add(mats.plain, B(u0, u1, 0.45, 0.9, v1 - 0.6, v1), 0xffffff);
      batch.add(mats.velvet, B(u0 + 0.3, u1 - 0.3, 0.5, 0.85, v1 - 0.8, v1 - 0.6), 0xffffff);
      break;
    }
    case 'chair': {
      // Dining chair: tapestry seat, rounded back, mahogany legs.
      batch.add(mats.plain, B(u0 + 0.5, u1 - 0.5, 0.38, 0.41, v0 + 0.5, v1 - 0.5), 0xffffff);
      batch.add(mats.tapestry, B(u0 + 0.5, u1 - 0.5, 0.41, h, v0 + 0.5, v1 - 0.5), 0xffffff);
      batch.add(mats.tapestry, B(backU, backU + sU * 0.8, 0.41, 1.05, v0 + 0.7, v1 - 0.7), 0xffffff);
      batch.add(mats.plain, B(backU - sU * 0.1, backU + sU * 0.2, 0.41, 1.08, v0 + 0.5, v1 - 0.5), 0xffffff);
      for (const [a, b] of [
        [u0 + 0.8, v0 + 0.8],
        [u1 - 1.1, v0 + 0.8],
        [u0 + 0.8, v1 - 1.1],
        [u1 - 1.1, v1 - 1.1],
      ])
        batch.add(paint, B(a, a + 0.3, 0, 0.38, b, b + 0.3), DARK_WOOD);
      break;
    }
    case 'diningTable': {
      // White cloth to the knees, the place settings, a pink-shaded lamp by the window, a posy.
      batch.add(paint, B(u0, u1, h - 0.04, h, v0, v1), CLOTH);
      const edge = it.face === 'v+' ? v1 : v0;
      batch.add(paint, B(u0, u1, 0.5, h - 0.04, edge - 0.3, edge + 0.3), CLOTH);
      batch.add(paint, B(u0, u0 + 0.03, 0.5, h - 0.04, v0, v1), CLOTH);
      batch.add(paint, B(u1 - 0.03, u1, 0.5, h - 0.04, v0, v1), CLOTH);
      const win = it.face === 'v+' ? v0 + 1 : v1 - 1;
      const aisle = it.face === 'v+' ? v1 - 2.5 : v0 + 2.5;
      lampShade(ctx, car, um, win, h, 0xffa8a0);
      const seats = it.n === 4 ? [aisle, (win + aisle) / 2] : [(win + aisle) / 2];
      for (const vv of seats)
        for (const uu of [u0 + 1.4, u1 - 1.4]) {
          batch.add(paint, ctx.cyl(car, uu, vv, 0.12, 0.1, h, h + 0.012, 10), 0xffffff);
          batch.add(paint, ctx.cyl(car, uu + (uu < um ? 1.8 : -1.8), vv + 1.1, 0.03, 0.02, h, h + 0.14, 6), 0xd8e8ee);
        }
      batch.add(paint, ctx.cyl(car, um + 1.8, win + 0.5, 0.03, 0.03, h, h + 0.12, 6), 0xe8e8e8);
      batch.add(paint, new THREE.IcosahedronGeometry(0.05, 0).translate(ctx.at(car, um + 1.8, win + 0.5).x, h + 0.16, ctx.at(car, um + 1.8, win + 0.5).z), rng.pick([0xe84a6a, 0xf0e0f0, 0xf8c040]));
      break;
    }
    case 'backBar': {
      batch.add(mats.panel, B(u0, u1, 0, h - 0.03, v0, v1), 0xffffff);
      batch.add(paint, B(u0, u1, h - 0.03, h, v0, v1 + 0.2), DARK_WOOD);
      // Bottles on lit shelves up the wall, a mirror frieze, bar lamps.
      const a = ctx.at(car, u0, 0.05);
      const b = ctx.at(car, u1, 0.05);
      ctx.group.add(new THREE.Mesh(ctx.track(new THREE.PlaneGeometry(b.x - a.x, 0.8).translate((a.x + b.x) / 2, h + 0.42, a.z + 0.15)), mats.bottles));
      for (let k = 0; k < 3; k++) batch.add(paint, B(u0, u1, h + 0.02 + k * 0.4, h + 0.04 + k * 0.4, v0, v0 + 2), 0xd8e8ee);
      for (let u = u0 + 6; u < u1 - 3; u += 12) lampShade(ctx, car, u, v0 + 2.5, h, 0xffd8a0);
      break;
    }
    case 'counter': {
      batch.add(mats.panel, B(u0, u1, 0, h - 0.05, v0, v1), 0xffffff);
      batch.add(paint, B(u0, u1 + 0.5, h - 0.05, h, v0 - 0.5, v1 + 0.6), 0x1a0c04);
      batch.add(paint, B(u0, u1, 0.12, 0.16, v1 + 0.6, v1 + 1.0), BRASS);
      // Shaker, ice bucket, a glass or two.
      batch.add(paint, ctx.cyl(car, u0 + 4, vm - 1, 0.04, 0.035, h, h + 0.2, 8), 0xc8ccd0);
      batch.add(paint, ctx.cyl(car, u0 + 20, vm - 1.5, 0.1, 0.08, h, h + 0.22, 10), 0xc8ccd0);
      for (const u of [u0 + 9, u0 + 30]) batch.add(paint, ctx.cyl(car, u, vm, 0.03, 0.02, h, h + 0.12, 6), 0xd8e8ee);
      break;
    }
    case 'stool': {
      batch.add(paint, ctx.cyl(car, um, vm, 0.02, 0.02, 0, h - 0.06, 5), BRASS);
      batch.add(paint, ctx.cyl(car, um, vm, 0.16, 0.18, 0, 0.03, 8), BRASS);
      batch.add(paint, ctx.cyl(car, um, vm, 0.18, 0.17, h - 0.08, h, 10), 0x7a1a1a);
      break;
    }
    case 'pianoBench': {
      batch.add(paint, B(u0, u1, 0.42, h, v0, v1), 0x0a0a0a);
      for (const [a, b] of [
        [u0, v0],
        [u1 - 0.4, v0],
        [u0, v1 - 0.4],
        [u1 - 0.4, v1 - 0.4],
      ])
        batch.add(paint, B(a, a + 0.4, 0, 0.42, b, b + 0.4), 0x0a0a0a);
      break;
    }
    case 'piano': {
      // A baby grand: keyboard towards the bench (-u), the curved case running to the tail.
      const shape = new THREE.Shape();
      const w = (v1 - v0) * 0.1;
      const l = (u1 - u0) * 0.1;
      shape.moveTo(0, 0);
      shape.lineTo(0, w);
      shape.lineTo(l * 0.45, w);
      shape.bezierCurveTo(l * 0.75, w, l * 0.7, w * 0.45, l, w * 0.35);
      shape.lineTo(l, 0.05);
      shape.lineTo(l * 0.95, 0);
      shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false, curveSegments: 6 });
      const a = ctx.at(car, u0, v0);
      // Shape x → +x (u), y → +z (v), depth → +y.
      g.rotateX(Math.PI / 2).translate(a.x, h, a.z);
      batch.add(paint, g, 0x0a0a0a);
      batch.add(paint, B(u0 - 1.5, u0 + 0.3, 0.7, 0.76, v0 + 0.5, v1 - 0.5), 0xf4f0e6);
      for (let k = 0; k < 18; k++) batch.add(paint, B(u0 - 1.2, u0 + 0.3, 0.76, 0.785, v0 + 1 + k * 0.7, v0 + 1.3 + k * 0.7), 0x101010);
      batch.add(paint, B(u0 - 1.6, u0, 0.6, 0.7, v0 + 0.3, v1 - 0.3), 0x0a0a0a);
      for (const [lu, lv] of [
        [u0 + 1, v0 + 1],
        [u0 + 1, v1 - 1.5],
        [u1 - 2, v0 + 4],
      ])
        batch.add(paint, B(lu, lu + 0.6, 0, h, lv, lv + 0.6), 0x0a0a0a);
      // Key cheeks either side of the keyboard.
      for (const vv of [v0 + 0.3, v1 - 0.6]) batch.add(paint, B(u0 - 1.6, u0, 0.6, 0.84, vv, vv + 0.3), 0x0a0a0a);
      // The music desk, standing on the case just behind the keys and leaning back, on its ledge.
      const md = ctx.at(car, u0 + 1.1, vm);
      const width = (v1 - v0 - 6) * 0.1;
      batch.add(paint, new THREE.BoxGeometry(0.02, 0.27, width).translate(0, 0.135, 0).rotateZ(-0.26).translate(md.x, h, md.z), 0x0a0a0a);
      batch.add(paint, B(u0 + 0.6, u0 + 1.3, h, h + 0.025, v0 + 3, v1 - 3), 0x0a0a0a);
      break;
    }
    case 'tubChair': {
      const c = ctx.at(car, um, vm);
      batch.add(mats.velvet, new THREE.CylinderGeometry(0.3, 0.28, h - 0.05, 10).translate(c.x, 0.05 + (h - 0.05) / 2, c.z), 0xffffff);
      // The back: a solid half-round shell (seen from inside and out), a padded roll along its top
      // and a cushion inside, behind the sitter (away from the way the chair faces).
      const a0 = it.face === 'u+' ? Math.PI / 2 : -Math.PI / 2;
      const leather = car.seed % 2 ? 0x7a1a1a : 0x6a1420;
      const shell = (r0: number, r1: number, y0: number, y1: number) => {
        const sh = new THREE.Shape();
        sh.absarc(0, 0, r1, a0, a0 + Math.PI, false);
        sh.absarc(0, 0, r0, a0 + Math.PI, a0, true);
        // Shape (x, y) → world (x, up, -y): extruded upwards.
        return new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false, curveSegments: 5 }).rotateX(-Math.PI / 2).translate(c.x, y0, c.z);
      };
      batch.add(paint, shell(0.28, 0.36, 0.05, 0.8), leather);
      batch.add(mats.velvet, shell(0.22, 0.28, h, 0.76), 0xffffff);
      const roll = new THREE.TorusGeometry(0.32, 0.05, 4, 8, Math.PI).rotateX(Math.PI / 2).rotateY(-a0);
      batch.add(paint, roll.translate(c.x, 0.8, c.z), leather);
      break;
    }
    case 'roundTable': {
      batch.add(paint, ctx.cyl(car, um, vm, 0.3, 0.3, h - 0.03, h, 12), 0x3a1608);
      batch.add(paint, ctx.cyl(car, um, vm, 0.03, 0.04, 0, h - 0.03, 5), BRASS);
      batch.add(paint, ctx.cyl(car, um, vm, 0.18, 0.2, 0, 0.03, 8), BRASS);
      lampShade(ctx, car, um - 1.3, vm, h, 0xffc890);
      break;
    }
    case 'coffeeTable': {
      batch.add(mats.plain, B(u0, u1, h - 0.04, h, v0, v1), 0xffffff);
      for (const [a, b] of [
        [u0 + 0.3, v0 + 0.3],
        [u1 - 0.6, v0 + 0.3],
        [u0 + 0.3, v1 - 0.6],
        [u1 - 0.6, v1 - 0.6],
      ])
        batch.add(paint, B(a, a + 0.3, 0, h - 0.04, b, b + 0.3), DARK_WOOD);
      if (rng.chance(0.6)) {
        const f = ctx.at(car, um - 1.5, vm);
        batch.add(paint, ctx.cyl(car, um - 1.5, vm, 0.05, 0.04, h, h + 0.15, 6), 0xd8e8ee);
        for (let k = 0; k < 5; k++) batch.add(paint, new THREE.IcosahedronGeometry(0.045, 0).translate(f.x + rng.range(-0.06, 0.06), h + 0.2 + rng.range(0, 0.06), f.z + rng.range(-0.06, 0.06)), rng.pick([0xffffff, 0xf0c0d0, 0xe84a6a]));
      }
      break;
    }
    case 'desk': {
      batch.add(mats.panel, B(u0, u1, 0, h - 0.03, v0, v1), 0xffffff);
      batch.add(paint, B(u0 - 0.1, u1 + 0.1, h - 0.03, h - 0.012, v0, v1 + 0.15), DARK_WOOD);
      batch.add(paint, B(u0 + 0.4, u1 - 0.4, h - 0.012, h, v0 + 0.4, v1 - 0.3), 0x2a3a2a);
      lampShade(ctx, car, u0 + 1.5, v0 + 1.5, h, 0xd8f0d0);
      batch.add(paint, B(u1 - 4, u1 - 1.5, h + 0.004, h + 0.014, v0 + 2, v0 + 4), 0xf4f0e2);
      batch.add(paint, B(um - 2, um + 2, 0, 0.46, v1 + 1, v1 + 5), DARK_WOOD);
      batch.add(paint, B(um - 2, um + 2, 0.46, 0.95, v1 + 4.5, v1 + 5), DARK_WOOD);
      break;
    }
    case 'palm': {
      const c = ctx.at(car, um, vm);
      batch.add(paint, ctx.cyl(car, um, vm, 0.22, 0.17, 0, 0.5, 8), BRASS);
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2;
        const leaf = new THREE.BufferGeometry();
        leaf.setAttribute('position', new THREE.Float32BufferAttribute([-0.06, 0, 0, 0.06, 0, 0, 0, 1.1, 0, 0.06, 0, 0, -0.06, 0, 0, 0, 1.1, 0], 3));
        leaf.computeVertexNormals();
        batch.add(paint, leaf.rotateX(0.6).rotateY(a).translate(c.x, 0.5, c.z), 0x2e6a32);
      }
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------- passengers' things

type HatKind = 'top' | 'homburg' | 'fedora' | 'trilby' | 'cloche' | 'wide' | 'beret' | 'cap' | 'boater' | 'panama';
type BagKind = 'suitcase' | 'gladstone' | 'hatbox' | 'vanity' | 'briefcase' | 'holdall' | 'carpetbag' | 'rucksack';
type SmallKind = 'handbag' | 'book' | 'newspaper' | 'gloves' | 'scarf' | 'map' | 'sketchbook';

/** A kind of traveller: what they wear and carry, in their colours. */
interface Traveller {
  coat: number[];
  long: boolean;
  hats: HatKind[];
  hatColours: number[];
  bags: BagKind[];
  bagColours: number[];
  small: SmallKind[];
  /** Weight in first and in second class. */
  w: [number, number];
}

const TRAVELLERS: Traveller[] = [
  // The gentleman of means: black overcoat, silk hat or homburg, a Gladstone and a cabin trunk.
  { coat: [0x18181c, 0x22222a, 0x2a2420], long: true, hats: ['top', 'homburg'], hatColours: [0x141414, 0x2a2a2e], bags: ['gladstone', 'suitcase'], bagColours: [0x5a3018, 0x3a2414, 0x6a1e1a], small: ['newspaper', 'gloves', 'book'], w: [3, 1] },
  // The lady: camel or claret coat, cloche or a wide brim, hatbox and vanity case, a handbag.
  { coat: [0xb89a6a, 0x6a1a2a, 0x2a3a5a, 0xe0d8c8], long: true, hats: ['cloche', 'wide', 'cloche'], hatColours: [0x8a1a3a, 0x1a3a5a, 0xd8c8a8, 0x2a2a2a, 0x5a7a5a], bags: ['hatbox', 'vanity', 'suitcase'], bagColours: [0xe8dcc8, 0x8a2a3a, 0x2a4a6a, 0xc8a878], small: ['handbag', 'gloves', 'scarf', 'book'], w: [3, 2] },
  // On business: grey or navy overcoat, fedora, a briefcase.
  { coat: [0x4a4a50, 0x1e2a44, 0x3a3430], long: true, hats: ['fedora', 'homburg'], hatColours: [0x4a4038, 0x3a3a3e, 0x2a2a30], bags: ['briefcase', 'suitcase'], bagColours: [0x3a2414, 0x1a1a1a, 0x5a3a20], small: ['newspaper', 'book'], w: [2, 2] },
  // The traveller: trench coat, trilby or flat cap, a canvas holdall or a carpet bag, a map.
  { coat: [0xa8946a, 0x7a6a4a, 0x5a5a3a], long: true, hats: ['trilby', 'cap'], hatColours: [0x6a5a44, 0x4a4a3a, 0x7a6a50], bags: ['holdall', 'carpetbag', 'rucksack'], bagColours: [0x6a6a4a, 0x7a2a2a, 0x4a5a3a, 0x8a6a3a], small: ['map', 'newspaper', 'book'], w: [1, 3] },
  // The artist: cream linen jacket, panama or boater, a sketchbook, a red scarf.
  { coat: [0xe8e0c8, 0xd8c8a0, 0x8a9aa8], long: false, hats: ['panama', 'boater', 'beret'], hatColours: [0xe8dcb0, 0xd8c890, 0x1a1a1a, 0x8a1a1a], bags: ['carpetbag', 'holdall'], bagColours: [0x6a2a4a, 0x8a6a3a, 0x3a5a6a], small: ['sketchbook', 'scarf', 'book'], w: [1, 2] },
  // The student: tweed jacket, beret or cap, a rucksack and books.
  { coat: [0x6a5a40, 0x5a4a3a, 0x3a4a3a], long: false, hats: ['beret', 'cap'], hatColours: [0x1a1a1a, 0x2a3a5a, 0x6a1a1a, 0x5a4a3a], bags: ['rucksack', 'holdall'], bagColours: [0x5a5a3a, 0x3a3a3a, 0x6a4a2a], small: ['book', 'map', 'newspaper'], w: [0, 3] },
];

/**
 * The things of whoever has the compartment (most are taken): a coat on the hook, a hat on its peg
 * or put down somewhere, a bag under the table, maybe a case up on the rack and a few small things
 * on the seat — chosen to suit the kind of traveller, and kept clear of where key parts may lie.
 */
function passenger(ctx: TrainCtx, car: TrainCar, it: TrainItem, rng: Rng) {
  const { batch, paint } = ctx;
  const first = car.kind === 'sleeper1';
  if (!rng.chance(first ? 0.75 : 0.8)) return;
  const len = first ? 22 : 17;
  const mirror = (it.n ?? 0) % 2 === 1;
  // Compartment-local a (from the sofa's partition) to car u.
  const A = (a: number) => (mirror ? it.u0 + len - a : it.u1 - len + a);
  const L = (a0: number, a1: number, y0: number, y1: number, v0: number, v1: number) => ctx.box(car, A(a0), A(a1), y0, y1, v0, v1);
  const P = (a: number, v: number) => ctx.at(car, A(a), v);
  const total = TRAVELLERS.reduce((t, x) => t + x.w[first ? 0 : 1], 0);
  let pick = rng.range(0, total);
  const who = TRAVELLERS.find((x) => (pick -= x.w[first ? 0 : 1]) < 0) ?? TRAVELLERS[0];

  // Coat on the hook, hanging against the far partition.
  const hv = (it.v0 + it.v1) / 2 - 0.5;
  batch.add(paint, L(len - 0.3, len, 1.7, 1.76, hv - 0.2, hv + 0.2), BRASS);
  if (rng.chance(0.85)) {
    const c = rng.pick(who.coat);
    const bottom = who.long ? rng.range(0.7, 0.85) : 1.05;
    batch.add(paint, L(len - 1.3, len - 0.1, 1.5, 1.72, hv - 2.3, hv + 2.3), c);
    batch.add(paint, L(len - 1.4, len - 0.1, bottom, 1.5, hv - 2.0, hv + 2.0), c);
    batch.add(paint, L(len - 1.45, len - 1.3, 1.45, 1.72, hv - 0.9, hv + 0.9), darker(c));
    if (rng.chance(0.4)) batch.add(paint, L(len - 1.5, len - 1.4, 1.2, 1.7, hv - 0.6, hv + 0.6), rng.pick([0x8a1a1a, 0xe8e0d0, 0x2a3a6a, 0x6a6a2a]));
  }

  // Hat: on its peg above the coat, or put down on the seat or the upper berth.
  if (rng.chance(0.8)) {
    const kind = rng.pick(who.hats);
    const colour = rng.pick(who.hatColours);
    const where = rng.next();
    if (where < 0.55) hat(ctx, kind, colour, P(len - 1.4, hv), 1.76);
    else if (first) hat(ctx, kind, colour, P(rng.range(1.8, 3.2), rng.range(2.5, 5)), 0.5);
    else hat(ctx, kind, colour, P(rng.range(1.8, 3.2), rng.range(12, 15)), 1.72);
  }

  // A bag under the window table, perhaps another by the washstand or up on the rack.
  const bags = rng.shuffle([...who.bags]);
  if (rng.chance(0.75)) bag(ctx, car, bags[0], rng.pick(who.bagColours), A(first ? 10 : 9.5), 2.2, Math.PI / 2, rng);
  if (first && rng.chance(0.45)) bag(ctx, car, bags[1 % bags.length], rng.pick(who.bagColours), A(14.5), 2.6, 0, rng);
  if (first && rng.chance(0.55)) {
    const c = rng.pick(who.bagColours);
    batch.add(paint, L(0.5, 3.6, 1.96, 2.2, 1.5, 7.5), c);
    batch.add(paint, L(0.4, 3.7, 2.02, 2.06, 1.4, 7.6), BRASS);
  }

  // A few small things on the seat (at its window end; the key parts lie further along).
  const smalls = rng.shuffle([...who.small]).slice(0, rng.int(0, 2));
  smalls.forEach((k, i) => small(ctx, k, P(2.5 + i * 2, rng.range(2, 4.5)), first ? 0.5 : 0.48, rng));
}

function hat(ctx: TrainCtx, kind: HatKind, colour: number, c: Vec, y: number) {
  const { batch, paint } = ctx;
  const cyl = (rt: number, rb: number, y0: number, y1: number, col: number, seg = 10) =>
    batch.add(paint, new THREE.CylinderGeometry(rt, rb, y1 - y0, seg).translate(c.x, y + (y0 + y1) / 2, c.z), col);
  const band = colour === 0x141414 || colour === 0x1a1a1a ? 0x3a3a3a : 0x1a1414;
  switch (kind) {
    case 'top':
      cyl(0.16, 0.16, 0, 0.012, colour);
      cyl(0.1, 0.095, 0.012, 0.18, colour);
      cyl(0.097, 0.097, 0.02, 0.05, band);
      break;
    case 'homburg':
    case 'fedora':
    case 'trilby':
    case 'panama': {
      const brim = kind === 'trilby' ? 0.12 : 0.15;
      cyl(brim, brim, 0, 0.012, colour);
      cyl(0.08, 0.095, 0.012, kind === 'homburg' ? 0.13 : 0.11, colour);
      cyl(0.092, 0.096, 0.015, 0.04, kind === 'panama' ? 0x1a1414 : band);
      break;
    }
    case 'boater':
      cyl(0.16, 0.16, 0, 0.01, colour);
      cyl(0.09, 0.09, 0.01, 0.08, colour);
      cyl(0.092, 0.092, 0.015, 0.045, 0x1a1a3a);
      break;
    case 'cloche':
      batch.add(paint, new THREE.SphereGeometry(0.1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.1, 1).translate(c.x, y + 0.01, c.z), colour);
      cyl(0.125, 0.125, 0, 0.012, colour);
      cyl(0.102, 0.102, 0.015, 0.035, 0xe8dcc8);
      break;
    case 'wide':
      cyl(0.22, 0.22, 0, 0.008, colour);
      cyl(0.075, 0.085, 0.008, 0.09, colour);
      cyl(0.087, 0.087, 0.01, 0.04, 0xe8dcc8);
      break;
    case 'beret':
      batch.add(paint, new THREE.SphereGeometry(0.12, 8, 5).scale(1, 0.32, 1).translate(c.x, y + 0.035, c.z), colour);
      break;
    case 'cap':
      batch.add(paint, new THREE.SphereGeometry(0.11, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1.05).translate(c.x, y, c.z), colour);
      batch.add(paint, new THREE.BoxGeometry(0.12, 0.012, 0.08).translate(c.x + 0.1, y + 0.01, c.z), colour);
      break;
  }
}

type Vec = { x: number; z: number };

const darker = (c: number) => new THREE.Color(c).multiplyScalar(0.75).getHex();

/** A bag standing on the floor at car u (decimetres), v, its long side across the car. */
function bag(ctx: TrainCtx, car: TrainCar, kind: BagKind, colour: number, u: number, v: number, turn: number, rng: Rng) {
  const { paint } = ctx;
  const c = ctx.at(car, u, v);
  // Built round the origin, then turned (long side along the car or across it) and set down.
  const batch = { add: (m: THREE.Material, g: THREE.BufferGeometry, col: number) => ctx.batch.add(m, g.translate(-c.x, 0, -c.z).rotateY(turn).translate(c.x, 0, c.z), col) };
  const B = (w: number, h: number, d: number, dx = 0, dy = 0, dz = 0) => new THREE.BoxGeometry(w, h, d).translate(c.x + dx, dy + h / 2, c.z + dz);
  const handle = (top: number, col = 0x2a1a0a) => batch.add(paint, B(0.12, 0.03, 0.025, 0, top, 0), col);
  switch (kind) {
    case 'suitcase':
      batch.add(paint, B(0.2, 0.42, 0.55), colour);
      batch.add(paint, B(0.21, 0.03, 0.56, 0, 0.1), 0x2a1a0a);
      batch.add(paint, B(0.21, 0.03, 0.56, 0, 0.3), 0x2a1a0a);
      batch.add(paint, B(0.025, 0.03, 0.12, 0, 0.42), 0x2a1a0a);
      break;
    case 'gladstone':
      batch.add(paint, B(0.22, 0.24, 0.4), colour);
      batch.add(paint, new THREE.CylinderGeometry(0.11, 0.11, 0.4, 8, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(c.x, 0.24, c.z), colour);
      batch.add(paint, B(0.23, 0.02, 0.41, 0, 0.24), BRASS);
      handle(0.34);
      break;
    case 'hatbox':
      batch.add(paint, new THREE.CylinderGeometry(0.19, 0.19, 0.3, 12).translate(c.x, 0.15, c.z), colour);
      batch.add(paint, new THREE.CylinderGeometry(0.2, 0.2, 0.06, 12).translate(c.x, 0.28, c.z), rng.pick([0x1a1a1a, 0xe8dcc8, 0x8a1a3a]));
      break;
    case 'vanity':
      batch.add(paint, B(0.3, 0.22, 0.2), colour);
      batch.add(paint, B(0.31, 0.02, 0.21, 0, 0.17), BRASS);
      handle(0.22);
      break;
    case 'briefcase':
      batch.add(paint, B(0.1, 0.32, 0.42), colour);
      batch.add(paint, B(0.105, 0.02, 0.06, 0, 0.26, 0.1), BRASS);
      handle(0.32);
      break;
    case 'holdall':
    case 'carpetbag':
      batch.add(paint, new THREE.CylinderGeometry(0.15, 0.15, 0.48, 8).rotateX(Math.PI / 2).scale(1, 0.95, 1).translate(c.x, 0.15, c.z), colour);
      if (kind === 'carpetbag') for (const dz of [-0.15, 0, 0.15]) batch.add(paint, B(0.31, 0.04, 0.05, 0, 0.12, dz), 0xc89a48);
      batch.add(paint, B(0.03, 0.08, 0.2, 0, 0.29), 0x3a2414);
      break;
    case 'rucksack':
      batch.add(paint, B(0.22, 0.45, 0.32), colour);
      batch.add(paint, B(0.24, 0.12, 0.34, 0.01, 0.33), darker(colour));
      batch.add(paint, B(0.04, 0.2, 0.06, 0.12, 0.1, -0.08), 0x3a2a1a);
      batch.add(paint, B(0.04, 0.2, 0.06, 0.12, 0.1, 0.08), 0x3a2a1a);
      break;
  }
}

function small(ctx: TrainCtx, kind: SmallKind, c: Vec, y: number, rng: Rng) {
  const { batch, paint } = ctx;
  const B = (w: number, h: number, d: number, col: number, turn = 0) => batch.add(paint, new THREE.BoxGeometry(w, h, d).rotateY(turn).translate(c.x, y + h / 2, c.z), col);
  const turn = rng.range(-0.5, 0.5);
  switch (kind) {
    case 'handbag':
      B(0.24, 0.16, 0.09, rng.pick([0x1a1a1a, 0x6a1a2a, 0xc8a878, 0x2a3a5a]), turn);
      batch.add(paint, new THREE.TorusGeometry(0.07, 0.008, 3, 8, Math.PI).rotateY(turn).translate(c.x, y + 0.16, c.z), 0x2a1a0a);
      break;
    case 'book':
    case 'sketchbook':
      B(kind === 'book' ? 0.15 : 0.3, 0.03, kind === 'book' ? 0.22 : 0.22, rng.pick([0x6a1a1a, 0x1a3a2a, 0x2a2a5a, 0x8a6a3a]), turn);
      B(kind === 'book' ? 0.14 : 0.29, 0.032, kind === 'book' ? 0.2 : 0.2, 0xf0e8d0, turn);
      break;
    case 'newspaper':
    case 'map':
      B(0.3, 0.01, 0.4, kind === 'map' ? 0xe8dcb0 : 0xd8d2c0, turn);
      B(0.26, 0.012, 0.04, kind === 'map' ? 0x6a8aa8 : 0x2a2a2a, turn);
      break;
    case 'gloves':
      B(0.07, 0.02, 0.18, rng.pick([0x1a1a1a, 0xe8e0d0, 0x5a3a20]), turn);
      B(0.07, 0.02, 0.18, rng.pick([0x1a1a1a, 0xe8e0d0, 0x5a3a20]), turn + 0.4);
      break;
    case 'scarf':
      B(0.12, 0.02, 0.6, rng.pick([0x8a1a1a, 0xe8dcc8, 0x2a4a6a, 0xc8a048]), turn);
      break;
  }
}
