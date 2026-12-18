import { bfsDistance } from '../core/grid';
import { Rng, hashInts, hashString } from '../core/rng';
import type { CanalExtra } from '../gen/canal';
import type { Courtyard } from '../gen/courtyard';
import { cubeToWorld, type OfficeExtra } from '../gen/office';
import type { SpaceportExtra } from '../gen/spaceport';
import { carToWorld, trainFace, type TrainExtra } from '../gen/train';
import type { StageLayout, Vec2 } from '../gen/types';
import { BAL, bridgeDeck } from './canalShapes';
import { CANAL_LOOKS } from './canalStyles';

/**
 * Where the black cat of normal mode rests on a map, and what it is doing there:
 * - palace, museum, Islamic palace: by the courtyard fountain or pool, drinking;
 * - canal city: sitting on the parapet (or rail) of a bridge, washing;
 * - office: sitting on a task chair (turned round from the desk), watching the player;
 * - space port (clean): curled up asleep on the information counter;
 * - Orient Express: curled up asleep on the sofa of a first-class compartment.
 * Other maps have no spot. Deterministic for a layout.
 */

export type CatPose = 'drink' | 'sleep' | 'sit' | 'groom';

export interface CatSpot {
  pose: CatPose;
  /** The model's origin (between the legs, a little ahead of the hips) on the floor plan. */
  pos: Vec2;
  /** Height of the surface it is on. */
  y: number;
  /** Model yaw (three.js rotation.y; the model faces +z). */
  heading: number;
  /** Drinking: where the water is, relative to the heading (0 = straight ahead, + = to its left). */
  water?: number;
  /** Sitting: how far it may turn from `heading` to face the player (the chair back is behind it). */
  turn?: number;
  /** Office: the centre of the chair it sits on; officeBuilder.ts turns that chair to the cat's heading. */
  seat?: Vec2;
  /** Canal: the bridge it sits on and how far along it (bridge-local x), so no merlon stands there. */
  bridge?: number;
  along?: number;
  side?: number;
}

/** Contact is the key's: within this of the player's centre (game.ts: PICKUP_RANGE + PLAYER_RADIUS). */
export const CAT_CONTACT = 1.3;

/**
 * Whether a player at `from` touches the cat at `cat`: in range, and no wall between them (a cubicle
 * partition or a train compartment's wall, say; the last stretch up to the cat, over whatever it sits on, isn't checked).
 */
export function canTouch(layout: StageLayout, from: Vec2, cat: Vec2, range = CAT_CONTACT): boolean {
  const d = Math.hypot(cat.x - from.x, cat.z - from.z);
  if (d > range) return false;
  const g = layout.regionMap;
  // A train car is one region, its inner walls only on the occluder grid.
  const walls = layout.theme === 'train' ? layout.occluder : null;
  for (let t = 0; t < d - 0.35; t += g.cell * 0.4) {
    const x = from.x + ((cat.x - from.x) * t) / d;
    const z = from.z + ((cat.z - from.z) * t) / d;
    if (g.get(g.cx(x), g.cz(z), -1) < 0) return false;
    if (walls?.get(walls.cx(x), walls.cz(z), 1)) return false;
  }
  return true;
}

/** Model yaw that faces direction `d`. */
const yawTo = (d: Vec2) => Math.atan2(d.x, d.z);
/** 1 if `d` is to the left of someone facing `f` (the left of f is (f.z, -f.x)), else -1. */
const leftOf = (f: Vec2, d: Vec2) => (f.z * d.x - f.x * d.z > 0 ? 1 : -1);

export function findCatSpot(layout: StageLayout): CatSpot | null {
  const rng = new Rng(hashInts(layout.seed, hashString('cat-spot')));
  const cands = candidates(layout, rng);
  if (!cands.length) return null;
  const w = layout.walkable;
  const spawn = layout.markers.spawn.pos;
  const dist = bfsDistance(w, w.cx(spawn.x), w.cz(spawn.z));
  // The player must be able to come within touching distance (with a margin).
  const reachable = (p: Vec2) => {
    const r = CAT_CONTACT - 0.2;
    for (let cz = w.cz(p.z - r); cz <= w.cz(p.z + r); cz++)
      for (let cx = w.cx(p.x - r); cx <= w.cx(p.x + r); cx++) {
        if (!w.inside(cx, cz) || dist[w.idx(cx, cz)] < 0) continue;
        if (canTouch(layout, { x: w.wx(cx), z: w.wz(cz) }, p, r)) return true;
      }
    return false;
  };
  return cands.find((c) => reachable(c.pos)) ?? null;
}

function candidates(layout: StageLayout, rng: Rng): CatSpot[] {
  switch (layout.theme) {
    case 'palace':
    case 'museum':
    case 'islamic':
      return fountain(layout, rng);
    case 'canal':
      return bridges(layout, rng);
    case 'office':
      return office(layout, rng);
    case 'spaceport':
      return counter(layout, rng);
    case 'train':
      return sofa(layout, rng);
    default:
      return [];
  }
}

/** Drinking at the courtyard water (courtyardBuilder.ts draws the basin and pools). */
function fountain(layout: StageLayout, rng: Rng): CatSpot[] {
  const c = (layout.extra as { courtyard?: Courtyard }).courtyard;
  if (!c) return [];
  const p = c.pool;
  if (p.x1 - p.x0 < 0.2) return [];
  const w = layout.walkable;
  const open = (q: Vec2) => w.get(w.cx(q.x), w.cz(q.z)) === 1;
  const cx = (p.x0 + p.x1) / 2;
  const cz = (p.z0 + p.z1) / 2;
  const out: CatSpot[] = [];
  if (c.round) {
    // On the basin's rim (0.5 m high, its top a band 0.15 m wide), along it, turned to the water.
    const r = (p.x1 - p.x0) / 2;
    const dirs = rng.shuffle([
      { x: 1, z: 0 },
      { x: -1, z: 0 },
      { x: 0, z: 1 },
      { x: 0, z: -1 },
    ]);
    for (const d of dirs) {
      if (!open({ x: cx + d.x * (r + 0.6), z: cz + d.z * (r + 0.6) })) continue;
      // Rotate a little off the axis, so it isn't square to the paths.
      const a = Math.atan2(d.z, d.x) + rng.range(-0.35, 0.35);
      const u = { x: Math.cos(a), z: Math.sin(a) };
      const side = rng.chance(0.5) ? 1 : -1;
      const t = { x: -u.z * side, z: u.x * side };
      out.push({ pose: 'drink', pos: { x: cx + u.x * (r - 0.08), z: cz + u.z * (r - 0.08) }, y: 0.5, heading: yawTo(t), water: leftOf(t, { x: -u.x, z: -u.z }) * (Math.PI / 2) });
    }
    return out;
  }
  const longX = p.x1 - p.x0 >= p.z1 - p.z0;
  const len = longX ? p.x1 - p.x0 : p.z1 - p.z0;
  // The long sides first, then the ends (small courtyards crowd the long sides with planting).
  const banks: { edge: Vec2; outw: Vec2; t: Vec2 }[] = [];
  for (const s of rng.shuffle([-1, 1])) {
    const along = rng.range(-0.22, 0.22) * len;
    if (longX) banks.push({ edge: { x: cx + along, z: s < 0 ? p.z0 : p.z1 }, outw: { x: 0, z: s }, t: { x: 1, z: 0 } });
    else banks.push({ edge: { x: s < 0 ? p.x0 : p.x1, z: cz + along }, outw: { x: s, z: 0 }, t: { x: 0, z: 1 } });
  }
  for (const s of rng.shuffle([-1, 1])) {
    if (longX) banks.push({ edge: { x: s < 0 ? p.x0 : p.x1, z: cz }, outw: { x: s, z: 0 }, t: { x: 0, z: 1 } });
    else banks.push({ edge: { x: cx, z: s < 0 ? p.z0 : p.z1 }, outw: { x: 0, z: s }, t: { x: 1, z: 0 } });
  }
  for (const { edge, outw, t: axis } of banks) {
    if (!open({ x: edge.x + outw.x * 0.5, z: edge.z + outw.z * 0.5 })) continue;
    if (layout.theme === 'museum') {
      // A flush pool with a thin low kerb: on the paving (laid 2 cm up, courtyardBuilder.ts, and
      // drawn a little forward), facing the water.
      out.push({ pose: 'drink', pos: { x: edge.x + outw.x * 0.3, z: edge.z + outw.z * 0.3 }, y: 0.03, heading: yawTo({ x: -outw.x, z: -outw.z }), water: 0 });
    } else {
      // Islamic: on the broad stone lip (0.3 m high, 0.25 m wide), along it, turned to the water.
      const side = rng.chance(0.5) ? 1 : -1;
      const t = { x: axis.x * side, z: axis.z * side };
      out.push({ pose: 'drink', pos: { x: edge.x + outw.x * 0.11, z: edge.z + outw.z * 0.11 }, y: 0.3, heading: yawTo(t), water: leftOf(t, { x: -outw.x, z: -outw.z }) * (Math.PI / 2) });
    }
  }
  return out;
}

/** Washing on a bridge's parapet (canalShapes.ts: buildBridge), at the crown: room to sit, not to lie. */
function bridges(layout: StageLayout, rng: Rng): CatSpot[] {
  const extra = layout.extra as unknown as CanalExtra;
  const look = CANAL_LOOKS[extra.style];
  const out: CatSpot[] = [];
  const order = rng.shuffle(extra.bridges.map((_, i) => i));
  for (const bi of order) {
    const br = extra.bridges[bi];
    const L = br.halfLength;
    const D = bridgeDeck(L, look);
    const deck = D.stepped;
    let along = rng.range(-0.3, 0.3);
    let top: number;
    let lateralOff = 0.12;
    switch (look.bridge.rail) {
      case 'wall':
        // Parapet wall with a coping 0.34 wide on top.
        top = deck(along) + 1.0;
        break;
      case 'balustrade':
        // The coping of the low balustrade, on the level top (a post there is left out).
        along = Math.max(-D.flat, Math.min(D.flat, along));
        top = D.smooth(along) + BAL.top;
        lateralOff = -BAL.inset;
        break;
      default:
        // Crenellated parapet: the wall top (the merlons there are left out).
        top = deck(along) + 0.9;
    }
    const s = rng.chance(0.5) ? 1 : -1;
    const lateral = s * (br.halfWidth + lateralOff);
    // Bridge-local (x along, z across) to world, as canalShapes.ts places it.
    const pos = { x: br.centre.x + br.dir.x * along - br.dir.z * lateral, z: br.centre.z + br.dir.z * along + br.dir.x * lateral };
    const fwd = rng.chance(0.5) ? 1 : -1;
    out.push({ pose: 'groom', pos, y: top, heading: yawTo({ x: br.dir.x * fwd, z: br.dir.z * fwd }), bridge: bi, along, side: s });
  }
  return out;
}

/** Office chair seat top (officeBuilder.ts). */
const SEAT_H = 0.5;

/**
 * On the chair in front of the PC, in a cubicle without a key part: the chair turned round from the
 * desk towards the room (somewhat askew, as left by whoever got up), the cat sitting up on the seat
 * with its back to the chair back, facing whoever comes in.
 */
function office(layout: StageLayout, rng: Rng): CatSpot[] {
  const extra = layout.extra as unknown as OfficeExtra;
  const withKey = new Set(layout.markers.keys.map((k) => k.regionId));
  const out: CatSpot[] = [];
  for (const c of rng.shuffle(extra.cubicles.filter((c) => !withKey.has(c.region)))) {
    const chair = c.items.find((it) => it.kind === 'chair');
    if (!chair) continue;
    const seat = cubeToWorld(c, (chair.u0 + chair.u1) / 2, (chair.v0 + chair.v1) / 2);
    // Away from the desk, turned up to ~30° either way.
    const away = chair.face === 'u' ? { x: c.su, z: 0 } : { x: 0, z: c.sv };
    const a = rng.range(-0.5, 0.5);
    const f = { x: away.x * Math.cos(a) - away.z * Math.sin(a), z: away.x * Math.sin(a) + away.z * Math.cos(a) };
    // The origin ahead of the seat's centre: hips clear of the chair back, front paws near the front
    // edge; it turns only so far, so as not to sit out over the side.
    out.push({ pose: 'sit', pos: { x: seat.x + f.x * 0.07, z: seat.z + f.z * 0.07 }, y: SEAT_H, heading: yawTo(f), turn: 0.8, seat });
    if (out.length >= 6) break;
  }
  return out;
}

/** Asleep on the information counter of a clean space port hall (a ring, top 1.08 m, 1.5–2.32 m out). */
function counter(layout: StageLayout, rng: Rng): CatSpot[] {
  const extra = layout.extra as unknown as SpaceportExtra;
  if (extra.style !== 'clean') return [];
  const out: CatSpot[] = [];
  for (const it of rng.shuffle(extra.items.filter((i) => i.kind === 'counter'))) {
    for (let k = 0; k < 4; k++) {
      const a = rng.range(0, Math.PI * 2);
      const u = { x: Math.cos(a), z: Math.sin(a) };
      // Curled up along the ring on its right side, belly and paws outwards (towards the player);
      // the paws point along the model's +x, which yaw h turns to (cos h, -sin h).
      out.push({ pose: 'sleep', pos: { x: it.c.x + u.x * 1.92, z: it.c.z + u.z * 1.92 }, y: 1.08, heading: Math.atan2(-u.z, u.x) });
    }
  }
  return out;
}

/**
 * Asleep on the sofa of a first-class compartment (trainOrient.ts draws it: the back 0.16 m deep, a
 * bolster at the window end and a cushion at the door end), in a compartment without a key part.
 */
function sofa(layout: StageLayout, rng: Rng): CatSpot[] {
  const extra = layout.extra as unknown as TrainExtra;
  if (extra.style !== 'orient') return [];
  const out: CatSpot[] = [];
  for (const car of extra.cars.filter((c) => c.kind === 'sleeper1')) {
    for (const it of car.items.filter((i) => i.kind === 'sofa')) {
      const f = trainFace(it.face);
      // The compartment runs from the sofa's back to the next partition in front of it.
      const back = f.x > 0 ? it.u0 : it.u1;
      const far = f.x > 0 ? Math.min(...car.walls.filter((w) => w.v0 === 0 && w.u0 > back).map((w) => w.u0)) : Math.max(...car.walls.filter((w) => w.v0 === 0 && w.u1 < back).map((w) => w.u1));
      const [x0, x1] = [back, far].map((u) => carToWorld(extra, car, u, 0).x).sort((a, b) => a - b);
      if (layout.markers.keys.some((k) => k.pos.x > x0 && k.pos.x < x1)) continue;
      // Between bolster and cushion, on the seat in front of the back; belly and paws to the room
      // (along the model's +x, as on the counter).
      const pos = carToWorld(extra, car, back + f.x * 4.4, (it.v0 + it.v1) / 2);
      out.push({ pose: 'sleep', pos, y: it.h, heading: Math.atan2(-f.z, f.x) });
    }
  }
  return rng.shuffle(out);
}
