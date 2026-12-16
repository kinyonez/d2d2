import * as THREE from 'three';
import { Rng } from '../core/rng';
import { CAR_W, SUBWAY_DOOR_W, type TrainCar, type TrainItem } from '../gen/train';
import { canvasTexture } from './hotelTextures';
import type { CarShellLook, Opening, TrainCtx } from './trainBuilder';
import { adCards, graffiti, newspaper, routeSign, subwayFloor } from './trainTextures';

/**
 * New York subway cars of the late 1970s and 1980s: stainless sides and a cream ceiling under layer
 * on layer of tags, long fibreglass benches in faded orange, red or yellow, poles and grab bars with
 * hanging straps, two rows of fluorescent tubes (a few of them failing), ad cards over the windows,
 * newspapers and cans on the floor.
 */

const STEEL = 0xb4b2a8;
const BENCH_COLOURS = [0xc8582a, 0xb83a2a, 0xd8a030, 0x8a8a84, 0xc87a3a];
const SILL = 0.92;
const HEAD = 1.62;

interface Mats {
  walls: THREE.Material[];
  roof: THREE.Material;
  end: THREE.Material;
  benches: THREE.Material[];
  floor: THREE.Material;
  door: THREE.Material;
  ads: THREE.Material[];
  papers: THREE.Material[];
  route: THREE.Material;
  flicker: THREE.MeshBasicMaterial;
}

let mats: Mats;

export function subwayMaterials(ctx: TrainCtx): CarShellLook {
  const seed = ctx.layout.seed;
  mats = {
    walls: [0, 1, 2].map((k) => ctx.textured(graffiti(seed + k * 7, STEEL, 1.3), 1.7)),
    roof: ctx.textured(graffiti(seed + 50, 0xd8d0b8, 0.9), 2.0, 0xffffff, { side: THREE.DoubleSide, emissive: new THREE.Color(0x242420) }),
    end: ctx.textured(graffiti(seed + 60, 0x9aa09a, 1.4, 128, 128, 0.3), 1.4),
    benches: BENCH_COLOURS.map((c, k) => ctx.textured(graffiti(seed + 70 + k, c, 0.7, 64, 64, 0.3), 0.9)),
    floor: ctx.textured(subwayFloor(seed), 1.3),
    door: ctx.textured(graffiti(seed + 90, 0x8a908c, 1.6, 64, 64), 0.9),
    ads: [0, 1, 2].map((k) => ctx.mapped(adCards(seed + k * 13))),
    papers: [0, 1].map((k) => ctx.mapped(newspaper(seed + k))),
    route: ctx.mapped(routeSign(seed), true),
    flicker: ctx.track(new THREE.MeshBasicMaterial({ color: 0xe8fff0 })),
  };
  return {
    wallMat: (car) => mats.walls[car.index % 3],
    upperMat: (car) => mats.walls[(car.index + 1) % 3],
    roofMat: () => mats.roof,
    endMat: () => mats.end,
    windows: subwayWindows,
    frame: 0x8a8a84,
    wallTint: 0xffffff,
  };
}

/** Two windows over each bench between the door pairs; the doors with their own windows. */
function subwayWindows(car: TrainCar): Opening[] {
  const L = car.length * 0.1;
  const hw = SUBWAY_DOOR_W * 0.05;
  const doors = car.sideDoors.map((c) => c * 0.1);
  const out: Opening[] = doors.map((c) => ({ u0: c - hw, u1: c + hw, sill: 1.0, head: HEAD, door: true }));
  const edges = [0.3, ...doors.flatMap((c) => [c - hw - 0.15, c + hw + 0.15]), L - 0.3];
  for (let k = 0; k < edges.length; k += 2) {
    const a = edges[k];
    const b = edges[k + 1];
    const n = b - a > 2.2 ? 2 : 1;
    const w = Math.min(0.95, (b - a) / n - 0.35);
    for (let i = 0; i < n; i++) {
      const c = a + ((i + 0.5) * (b - a)) / n;
      out.push({ u0: c - w / 2, u1: c + w / 2, sill: SILL, head: HEAD });
    }
  }
  return out;
}

export function furnishSubway(ctx: TrainCtx): { update(t: number): void } {
  const { batch, paint, glow, roof, extra } = ctx;
  const flickerRng = new Rng(ctx.layout.seed).fork('flicker');
  for (const car of extra.cars) {
    const rng = new Rng(car.seed);
    const L = car.length;
    const B = (u0: number, u1: number, y0: number, y1: number, v0: number, v1: number) => ctx.box(car, u0, u1, y0, y1, v0, v1);
    // Floor, a newspaper or two, cans.
    const a = ctx.at(car, 0, 0);
    const b = ctx.at(car, L, CAR_W);
    batch.add(mats.floor, new THREE.PlaneGeometry(b.x - a.x, b.z - a.z).rotateX(-Math.PI / 2).translate((a.x + b.x) / 2, 0, (a.z + b.z) / 2), 0xffffff);
    for (let k = rng.int(1, 4); k > 0; k--) {
      const c = ctx.at(car, rng.range(10, L - 10), rng.range(7, 21));
      ctx.group.add(new THREE.Mesh(ctx.track(new THREE.PlaneGeometry(0.4, 0.55).rotateX(-Math.PI / 2).rotateY(rng.range(0, 6)).translate(c.x, 0.006 + k * 0.002, c.z)), rng.pick(mats.papers)));
    }
    for (let k = rng.int(0, 3); k > 0; k--) {
      const c = ctx.at(car, rng.range(10, L - 10), rng.pick([6, 22]) + rng.range(-0.5, 0.5));
      batch.add(paint, new THREE.CylinderGeometry(0.033, 0.033, 0.12, 6).rotateZ(Math.PI / 2).rotateY(rng.range(0, 6)).translate(c.x, 0.033, c.z), rng.pick([0xc82a2a, 0x2a5ac8, 0xc8c8c8, 0x2a8a3a]));
    }

    // Ad cards over the windows, the strip map over the doors.
    const adsMat = mats.ads[car.index % 3];
    for (const north of [true, false]) {
      const v = north ? 0.05 : CAR_W - 0.05;
      const dir = { x: 0, z: north ? 1 : -1 };
      for (let u = 4; u + 16 < L - 3; u += 16.5) {
        const nearDoor = car.sideDoors.some((c) => Math.abs(u + 8 - c) < 9);
        if (nearDoor) {
          batch.add(paint, ctx.plane(car, u + 8, v, 1.83, dir, 1.5, 0.14), 0xe8e4d8);
          batch.add(paint, ctx.plane(car, u + 8, v + (north ? 0.01 : -0.01), 1.83, dir, 1.3, 0.02), 0x00933c);
          continue;
        }
        ctx.group.add(new THREE.Mesh(ctx.track(ctx.plane(car, u + 8, v, 1.8, dir, 1.6, 0.22)), adsMat));
      }
    }

    // Lights: two rows of fluorescent tubes; one in a few flickers.
    for (const v of [8, 20]) {
      const y = roof(v * 0.1);
      for (let u = 6; u + 12 < L - 4; u += 13) {
        batch.add(paint, B(u, u + 12, y - 0.06, y - 0.01, v - 1.2, v + 1.2), 0xd8d8d0);
        const bad = flickerRng.chance(0.06);
        if (bad) ctx.group.add(new THREE.Mesh(ctx.track(B(u + 0.4, u + 11.6, y - 0.08, y - 0.06, v - 0.8, v + 0.8)), mats.flicker));
        else if (!flickerRng.chance(0.04)) batch.add(glow, B(u + 0.4, u + 11.6, y - 0.08, y - 0.06, v - 0.8, v + 0.8), 0xeefff2);
        else batch.add(paint, B(u + 0.4, u + 11.6, y - 0.08, y - 0.06, v - 0.8, v + 0.8), 0x6a706a);
      }
    }
    // Ceiling fans down the middle.
    for (let u = 22; u < L - 10; u += 44) {
      const y = roof(1.4);
      batch.add(paint, ctx.cyl(car, u, 14, 0.38, 0.38, y - 0.05, y - 0.01, 12), 0x5a5a56);
      for (let k = 0; k < 4; k++) {
        const c = ctx.at(car, u, 14);
        batch.add(paint, new THREE.BoxGeometry(0.55, 0.01, 0.1).rotateY((k * Math.PI) / 2 + car.seed).translate(c.x, y - 0.08, c.z), 0x3a3a38);
      }
    }
    // Grab bars over the benches with straps, poles at the bench ends and in the doorways.
    const cabItem = car.items.find((i) => i.kind === 'cab');
    for (const v of [6, 22]) {
      const cabSide = cabItem && (v < 14 ? cabItem.v0 === 0 : cabItem.v1 === CAR_W);
      const g0 = cabSide && cabItem!.u0 === 0 ? cabItem!.u1 + 1 : 4;
      const g1 = cabSide && cabItem!.u0 > 0 ? cabItem!.u0 - 1 : L - 4;
      batch.add(paint, B(g0, g1, 1.92, 1.95, v - 0.15, v + 0.15), 0xc8c8c0);
      for (let u = g0 + 2; u < g1 - 1; u += 3.5) {
        if (rng.chance(0.15)) continue;
        // A long thin triangle of plastic hung straight from the bar (no strap).
        const c = ctx.at(car, u, v);
        const apex = new THREE.Vector3(c.x, 1.92, c.z);
        const l = new THREE.Vector3(c.x - 0.05, 1.64, c.z);
        const r = new THREE.Vector3(c.x + 0.05, 1.64, c.z);
        for (const [p, q] of [
          [apex, l],
          [apex, r],
          [l, r],
        ])
          batch.add(paint, tube(p, q, 0.009), 0xe8e4d8);
      }
    }
    for (const it of car.items) item(ctx, car, it, rng, B);

    // Side doors: leaves proud of the wall, rubber edges, a window each.
    for (const c of car.sideDoors)
      for (const north of [true, false]) {
        const v = north ? 0 : CAR_W;
        const s = north ? 1 : -1;
        const hw = SUBWAY_DOOR_W / 2;
        batch.add(mats.door, B(c - hw, c + hw, 0, 1.0, v, v + s * 0.15), 0xffffff);
        batch.add(mats.door, B(c - hw, c + hw, HEAD, 1.98, v, v + s * 0.15), 0xffffff);
        batch.add(mats.door, B(c - hw, c - hw + 1.2, 1.0, HEAD, v, v + s * 0.15), 0xffffff);
        batch.add(mats.door, B(c + hw - 1.2, c + hw, 1.0, HEAD, v, v + s * 0.15), 0xffffff);
        batch.add(mats.door, B(c - 1.2, c + 1.2, 1.0, HEAD, v, v + s * 0.15), 0xffffff);
        batch.add(paint, B(c - 0.15, c + 0.15, 0, 1.98, v, v + s * 0.25), 0x1a1a1a);
        batch.add(paint, B(c - hw - 0.6, c + hw + 0.6, 1.98, 2.04, v, v + s * 0.3), 0x8a8a84);
      }

    // End walls: the storm door folded back, the car number, the route sign over the doorway.
    const n = extra.cars.length;
    for (const [u, s, open] of [
      [0, 1, car.index > 0],
      [L, -1, car.index < n - 1],
    ] as const) {
      const c = CAR_W / 2;
      const plate = ctx.mapped(
        canvasTexture(32, 12, (g) => {
          g.fillStyle = '#101010';
          g.fillRect(0, 0, 32, 12);
          g.fillStyle = '#e8e8e8';
          g.font = 'bold 9px sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(String(car.number), 16, 6.5);
        }),
      );
      ctx.group.add(new THREE.Mesh(ctx.track(ctx.plane(car, u + s * 0.05, c + 7, 2.12, { x: s, z: 0 }, 0.28, 0.1)), plate));
      if (!open) continue;
      ctx.group.add(new THREE.Mesh(ctx.track(ctx.plane(car, u + s * 0.05, c - 7, 2.12, { x: s, z: 0 }, 0.16, 0.16)), mats.route));
      batch.add(mats.door, B(u + s * 0.2, u + s * 0.6, 0, 1.98, c + 4.5, c + 12), 0xffffff);
      batch.add(paint, ctx.plane(car, u + s * 0.65, c + 8.2, 1.4, { x: s, z: 0 }, 0.38, 0.55), 0x1a2020);
      batch.add(paint, B(u + s * 0.6, u + s * 0.9, 0.95, 1.05, c + 10.5, c + 11.2), 0x8a8a84);
    }
  }

  let lastT = -1;
  return {
    update(t: number) {
      // Failing tubes: on, with a stutter now and then.
      const k = Math.floor(t * 12);
      if (k === lastT) return;
      lastT = k;
      const phase = (Math.sin(t * 1.3) + Math.sin(t * 3.7)) * 0.5;
      const on = phase > -0.2 || (k * 7919) % 5 === 0;
      mats.flicker.color.setHex(on ? 0xe8fff0 : 0x5a605a);
    },
  };
}

function item(ctx: TrainCtx, car: TrainCar, it: TrainItem, rng: Rng, B: (u0: number, u1: number, y0: number, y1: number, v0: number, v1: number) => THREE.BufferGeometry) {
  const { batch, paint, roof } = ctx;
  const { u0, u1, v0, v1, h } = it;
  switch (it.kind) {
    case 'cab': {
      const top = roof(v0 === 0 ? 0.9 : CAR_W * 0.1 - 0.9);
      batch.add(mats.walls[(car.index + 2) % 3], B(u0, u1, 0, top, v0, v1), 0xffffff);
      // The cab door on the aisle side, its little window.
      const aisle = v0 === 0 ? v1 : v0;
      const s = v0 === 0 ? 1 : -1;
      batch.add(mats.door, B(u0 + 1, u1 - 1, 0, 1.95, aisle, aisle + s * 0.2), 0xffffff);
      batch.add(paint, B(u0 + 3, u1 - 3, 1.3, 1.65, aisle + s * 0.2, aisle + s * 0.25), 0x1a2020);
      break;
    }
    case 'bench': {
      const mat = mats.benches[(car.seed + (it.n ?? 0)) % mats.benches.length];
      const north = it.n === 0;
      const wall = north ? v0 : v1;
      const front = north ? v1 : v0;
      const s = north ? 1 : -1;
      // Steel skirt, the moulded seat, the back up to the window sill.
      batch.add(paint, B(u0, u1, 0, h - 0.06, wall, front - s * 0.8), 0x6a6a64);
      batch.add(mat, B(u0, u1, h - 0.06, h, wall, front), 0xffffff);
      batch.add(mat, B(u0, u1, h, SILL - 0.02, wall, wall + s * 0.8), 0xffffff);
      // Seat dividers moulded in, every 0.45 m.
      for (let u = u0 + 4.5; u < u1 - 1; u += 4.5) batch.add(mat, B(u - 0.15, u + 0.15, h, h + 0.02, wall + s * 0.8, front - s * 0.3), 0xffffff);
      // At both ends a bent pipe instead of a partition: up from the front of the seat, angled
      // back, then level into the side of the backrest.
      for (const e of [u0, u1]) {
        const d = e === u0 ? -1 : 1;
        const pt = (v: number, y: number) => {
          const q = ctx.at(car, e - d * 0.25, v);
          return new THREE.Vector3(q.x, y, q.z);
        };
        const pts = [pt(front - s * 0.4, h), pt(front - s * 0.4, 0.62), pt(wall + s * 2.4, 0.87), pt(wall + s * 0.8, 0.87)];
        for (let k = 0; k + 1 < pts.length; k++) batch.add(paint, tube(pts[k], pts[k + 1], 0.018), 0xc8c8c0);
        for (const q of pts.slice(1, 3)) batch.add(paint, new THREE.SphereGeometry(0.018, 5, 3).translate(q.x, q.y, q.z), 0xc8c8c0);
      }
      if (rng.chance(0.25)) {
        const c = ctx.at(car, rng.range(u0 + 3, u1 - 3), (wall + front) / 2);
        ctx.group.add(new THREE.Mesh(ctx.track(new THREE.PlaneGeometry(0.4, 0.5).rotateX(-Math.PI / 2).rotateY(rng.range(0, 6)).translate(c.x, h + 0.006, c.z)), rng.pick(mats.papers)));
      }
      break;
    }
    case 'pole':
      batch.add(paint, ctx.cyl(car, (u0 + u1) / 2, (v0 + v1) / 2, 0.02, 0.02, 0, roof(1.4), 6), 0xc8c8c0);
      break;
    default:
      break;
  }
}

/** A round bar from p to q. */
function tube(p: THREE.Vector3, q: THREE.Vector3, r: number): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(q, p);
  const g = new THREE.CylinderGeometry(r, r, d.length(), 5);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
}
