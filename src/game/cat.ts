import * as THREE from 'three';
import { bfsDistance, type Grid } from '../core/grid';
import type { Vec2 } from '../gen/types';

/**
 * The black cat of the final map: a small low-poly cat with jointed legs, tail and head, and the
 * chase that leads the player to the exit. It walks ahead along the shortest path; if the player
 * falls too far behind it stops, sits and looks back (and meows), and walks on once they come
 * close again. At the exit it slips through the half-open door and is gone.
 */

const FUR = 0x18181e;
const EYES = 0xd8f060;

/** A leg in two segments: upper (shoulder → elbow, hip → knee) and lower, with the paw on a foot joint. */
interface Leg {
  hip: THREE.Group;
  knee: THREE.Group;
  foot: THREE.Group;
  a: number;
  b: number;
  /** Front legs bend at the elbow (backwards), hind legs at the knee (forwards). */
  front: boolean;
  /** Body-space x of the leg. */
  x: number;
}

/** The hind hips on the torso (torso-local); the hind legs hang from the body group there. */
const HIP = new THREE.Vector3(0, -0.02, 0.01);
const X_AXIS = new THREE.Vector3(1, 0, 0);

/**
 * A pose of the resting cat, in model units (before the model's scale), the cat facing +z with its
 * paws on y = 0. Legs are placed by inverse kinematics from paw targets.
 */
export interface CatRig {
  /** Body group: lifted, shifted along x and rolled about z (lying on its side). */
  lift: number;
  shift: number;
  roll: number;
  /** Torso pivot (at the hips) and its pitch (+ = front down). */
  hipY: number;
  hipZ: number;
  pitch: number;
  /** The front half of the spine bends at mid-back. */
  spinePitch: number;
  spineYaw: number;
  neckPitch: number;
  neckYaw: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  /** Paw targets in body space, (y, z) per leg: front right, front left, hind right, hind left. */
  paws: number[];
  /** Hip rotation about z per leg (spreads a leg sideways; + = to the cat's left). */
  abduct: number[];
  /** Tail: the root segment's pitch (- = up and back) and yaw, then bend and curl per segment, and the tip. */
  tailPitch: number;
  tailYaw: number;
  tailBend: number;
  tailCurl: number;
  tailTip: number;
  /** 1 = eyes open, 0 = shut. */
  eyes: number;
  /** 0 = in, 1 = lapping out. */
  tongue: number;
  /** Ear swivel, right and left (+ = turned back). */
  earR: number;
  earL: number;
  /** Chest rise of breathing (fraction). */
  breathe: number;
}

export function copyRig(dst: CatRig, src: CatRig): CatRig {
  for (const k of Object.keys(src) as (keyof CatRig)[]) {
    const v = src[k];
    if (Array.isArray(v)) (dst[k] as number[]) = [...v];
    else (dst[k] as number) = v;
  }
  return dst;
}

export function cloneRig(r: CatRig): CatRig {
  return copyRig({} as CatRig, r);
}

/** Ease `cur` towards `to` by `k` (0..1). */
export function lerpRig(cur: CatRig, to: CatRig, k: number) {
  for (const key of Object.keys(to) as (keyof CatRig)[]) {
    const v = to[key];
    if (Array.isArray(v)) {
      const c = cur[key] as number[];
      for (let i = 0; i < v.length; i++) c[i] += (v[i] - c[i]) * k;
    } else (cur[key] as number) += (v - (cur[key] as number)) * k;
  }
}

/**
 * Two-bone IK in a leg's plane (y, z): hip at s, paw wanted at t. Returns the hip and knee
 * rotations about x; a leg with rotation θ points (0, -cos θ, -sin θ).
 */
function solveLeg(sy: number, sz: number, ty: number, tz: number, a: number, b: number, kneeForward: boolean): [number, number] {
  const dy = ty - sy;
  const dz = tz - sz;
  const d = Math.hypot(dy, dz);
  const dc = Math.min(a + b - 1e-4, Math.max(Math.abs(a - b) + 0.004, d));
  const phi = Math.atan2(-dz, -dy);
  const g = Math.acos(Math.max(-1, Math.min(1, (a * a + dc * dc - b * b) / (2 * a * dc))));
  const alpha = kneeForward ? phi - g : phi + g;
  const ky = sy - a * Math.cos(alpha);
  const kz = sz - a * Math.sin(alpha);
  const py = sy + (d > 1e-6 ? dy / d : -1) * dc;
  const pz = sz + (d > 1e-6 ? dz / d : 0) * dc;
  const lower = Math.atan2(-(pz - kz), -(py - ky));
  return [alpha, wrapAngle(lower - alpha)];
}

export class CatModel {
  readonly root = new THREE.Group();
  /** Everything below the root: lifted and rolled for lying on the side. */
  private readonly body = new THREE.Group();
  private readonly torso = new THREE.Group();
  /** Front half of the body (chest, neck, front legs), bending at mid-back. */
  private readonly front = new THREE.Group();
  private readonly neck = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly frontLegs: Leg[] = [];
  private readonly hindLegs: Leg[] = [];
  private readonly tail: THREE.Group[] = [];
  private readonly ears: THREE.Group[] = [];
  private readonly eyes: THREE.Mesh[] = [];
  private readonly tongue = new THREE.Group();
  private readonly belly: THREE.Mesh;
  private readonly chest: THREE.Mesh;
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private phase = 0;
  /** 0 = standing, 1 = sitting. */
  private sit = 0;
  /** Head yaw relative to the body. */
  private headYaw = 0;
  private time = 0;

  constructor() {
    const fur = this.mat(new THREE.MeshLambertMaterial({ color: FUR }));
    const eye = this.mat(new THREE.MeshBasicMaterial({ color: EYES }));
    const pink = this.mat(new THREE.MeshLambertMaterial({ color: 0x8a5a60 }));
    const tongueMat = this.mat(new THREE.MeshLambertMaterial({ color: 0xc06a78 }));
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
      this.geometries.push(g);
      return new THREE.Mesh(g, m);
    };

    // Torso pivots at the hips; the cat faces +z.
    this.root.add(this.body);
    this.torso.position.set(0, 0.22, -0.13);
    this.belly = mesh(new THREE.SphereGeometry(1, 8, 6), fur);
    this.belly.scale.set(0.095, 0.1, 0.2);
    this.belly.position.set(0, 0.02, 0.12);
    this.torso.add(this.belly);
    // The front half hinges at mid-back.
    this.front.position.set(0, 0.02, 0.16);
    this.chest = mesh(new THREE.SphereGeometry(1, 7, 5), fur);
    this.chest.scale.set(0.088, 0.1, 0.13);
    this.chest.position.set(0, 0.01, 0.08);
    this.front.add(this.chest);
    this.torso.add(this.front);
    this.body.add(this.torso);

    // Head on a neck at the top of the chest.
    this.neck.position.set(0, 0.05, 0.14);
    this.head.position.set(0, 0.06, 0.06);
    const skull = mesh(new THREE.SphereGeometry(1, 8, 6), fur);
    skull.scale.set(0.075, 0.068, 0.072);
    const muzzle = mesh(new THREE.SphereGeometry(1, 6, 4), fur);
    muzzle.scale.set(0.04, 0.032, 0.035);
    muzzle.position.set(0, -0.022, 0.058);
    const nose = mesh(new THREE.BoxGeometry(0.014, 0.01, 0.01), pink);
    nose.position.set(0, -0.012, 0.092);
    this.head.add(skull, muzzle, nose);
    for (const s of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.set(s * 0.04, 0.05, -0.005);
      ear.rotation.z = -s * 0.25;
      const cone = mesh(new THREE.ConeGeometry(0.028, 0.06, 4), fur);
      cone.position.y = 0.02;
      ear.add(cone);
      this.ears.push(ear);
      const e = mesh(new THREE.BoxGeometry(0.018, 0.012, 0.006), eye);
      e.position.set(s * 0.028, 0.008, 0.066);
      e.rotation.y = s * 0.3;
      this.eyes.push(e);
      this.head.add(ear, e);
    }
    // The tongue, out only when lapping.
    this.tongue.position.set(0, -0.042, 0.075);
    const tip = mesh(new THREE.BoxGeometry(0.02, 0.005, 0.03).translate(0, 0, 0.015), tongueMat);
    this.tongue.add(tip);
    this.tongue.visible = false;
    this.head.add(this.tongue);
    this.neck.add(this.head);
    this.front.add(this.neck);

    const leg = (a: number, b: number, front: boolean, x: number): Leg => {
      const hip = new THREE.Group();
      const upper = mesh(new THREE.CylinderGeometry(0.019, 0.016, a + 0.01, 5), fur);
      upper.position.y = -a / 2;
      const knee = new THREE.Group();
      knee.position.y = -a;
      const lower = mesh(new THREE.CylinderGeometry(0.016, 0.014, b, 5), fur);
      lower.position.y = -b / 2;
      const foot = new THREE.Group();
      foot.position.y = -b;
      const paw = mesh(new THREE.BoxGeometry(0.03, 0.018, 0.04), fur);
      paw.position.set(0, 0.006, 0.008);
      foot.add(paw);
      knee.add(lower, foot);
      hip.add(upper, knee);
      hip.rotation.order = 'ZXY';
      return { hip, knee, foot, a, b, front, x };
    };
    for (const s of [-1, 1]) {
      const f = leg(0.095, 0.095, true, s * 0.045);
      // On the front half: shoulder at torso (±0.045, -0.02, 0.28).
      f.hip.position.set(s * 0.045, -0.04, 0.12);
      this.front.add(f.hip);
      this.frontLegs.push(f);
      const h = leg(0.1, 0.1, false, s * 0.05);
      h.hip.position.set(s * 0.05, 0.2, -0.12);
      const thigh = mesh(new THREE.SphereGeometry(1, 6, 4), fur);
      thigh.scale.set(0.035, 0.06, 0.055);
      thigh.position.set(0, -0.03, 0.01);
      h.hip.add(thigh);
      this.body.add(h.hip);
      this.hindLegs.push(h);
    }

    // Tail: a chain of segments from the rump, curving up.
    let parent: THREE.Object3D = this.torso;
    let at = new THREE.Vector3(0, 0.05, -0.07);
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.Group();
      seg.position.copy(at);
      const m = mesh(new THREE.CylinderGeometry(0.014 - i * 0.0012, 0.016 - i * 0.0012, 0.065, 5), fur);
      m.position.y = 0.0325;
      seg.add(m);
      seg.rotation.x = i === 0 ? -1.0 : 0.18;
      parent.add(seg);
      this.tail.push(seg);
      parent = seg;
      at = new THREE.Vector3(0, 0.065, 0);
    }
    // A little larger than life, so it reads at 240 lines.
    this.root.scale.setScalar(CAT_SCALE);
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  /**
   * Animate one step of the chase. `speed` in m/s (0 = still), `sitting` eases into a sitting pose,
   * `look` is the head's wanted yaw relative to the body (radians, + to the cat's left).
   */
  animate(dt: number, speed: number, sitting: boolean, look = 0) {
    this.time += dt;
    this.sit += ((sitting ? 1 : 0) - this.sit) * Math.min(1, dt * 4);
    const s = this.sit;
    // Running is a bound: front legs together, hind legs together, the back flexing; long strides.
    const run = speed > 2.2;
    this.phase += dt * speed * (run ? 4.2 : 11);
    const amp = (run ? 0.85 : Math.min(0.6, speed * 0.35)) * (1 - s);
    const p = this.phase;
    const lag = run ? 0.35 : Math.PI;
    const [f0, f1] = this.frontLegs;
    const [h0, h1] = this.hindLegs;
    f0.hip.rotation.x = Math.sin(p) * amp + s * 0.55;
    f1.hip.rotation.x = Math.sin(p + (run ? 0.3 : Math.PI)) * amp + s * 0.55;
    h0.hip.rotation.x = Math.sin(p + Math.PI) * amp - s * 1.3;
    h1.hip.rotation.x = Math.sin(p + Math.PI + (run ? lag : -Math.PI)) * amp - s * 1.3;
    // Knees flex a little on the swing.
    for (const l of [f0, f1, h0, h1]) {
      const swing = Math.max(0, Math.sin(p + (l === f1 || l === h0 ? Math.PI : 0))) * amp * 0.6;
      l.knee.rotation.x = l.front ? -swing : swing;
      l.foot.rotation.x = -l.knee.rotation.x;
    }
    this.hindLegs.forEach((h) => (h.hip.position.y = 0.2 - s * 0.1));
    const bob = run ? Math.max(0, Math.sin(p + 0.8)) * 0.045 : Math.abs(Math.sin(p)) * amp * 0.02;
    this.torso.position.y = 0.22 - s * 0.11 + bob;
    this.torso.rotation.x = -s * 0.6 + (run ? Math.sin(p) * 0.12 : 0);
    this.front.rotation.x = run ? Math.sin(p + 1.2) * 0.1 : 0;
    // The head stays level as the body rises, and turns towards `look`.
    this.headYaw += (Math.max(-1.3, Math.min(1.3, look)) - this.headYaw) * Math.min(1, dt * 5);
    this.head.rotation.set(s * 0.6 - this.front.rotation.x, this.headYaw, 0, 'YXZ');
    // Tail: up and swaying while walking, curled round when sitting.
    const sway = Math.sin(this.time * (speed > 0 ? 3 : 1.4)) * (speed > 0 ? 0.12 : 0.25);
    this.tail.forEach((seg, i) => {
      if (i === 0) seg.rotation.x = -1.0 - s * 1.3;
      else seg.rotation.x = 0.18 * (1 - s) + s * 0.05;
      seg.rotation.z = sway * (i === 0 ? 1 : 0.5) + s * (i > 1 ? 0.45 : 0);
    });
  }

  /** Put the cat in a pose (the resting cats: catRest.ts). */
  pose(r: CatRig) {
    this.body.position.set(r.shift, r.lift, 0);
    this.body.rotation.set(0, 0, r.roll);
    this.torso.position.set(0, r.hipY, r.hipZ);
    this.torso.rotation.set(r.pitch, 0, 0);
    this.front.rotation.set(r.spinePitch, r.spineYaw, 0, 'YXZ');
    this.neck.rotation.set(r.neckPitch, r.neckYaw, 0, 'YXZ');
    this.head.rotation.set(r.headPitch, r.headYaw, r.headRoll, 'YXZ');
    const hip = HIP.clone().applyAxisAngle(X_AXIS, r.pitch).add(this.torso.position);
    for (const h of this.hindLegs) h.hip.position.set(h.x, hip.y, hip.z);

    // Legs: IK in each leg's parent frame, paw targets given in body space.
    this.root.updateMatrixWorld(true);
    const toParent = new THREE.Matrix4();
    const t = new THREE.Vector3();
    [...this.frontLegs, ...this.hindLegs].forEach((l, i) => {
      const parent = l.hip.parent!;
      toParent.copy(parent.matrixWorld).invert().multiply(this.body.matrixWorld);
      t.set(l.x, r.paws[i * 2], r.paws[i * 2 + 1]).applyMatrix4(toParent);
      const [alpha, beta] = solveLeg(l.hip.position.y, l.hip.position.z, t.y, t.z, l.a, l.b, !l.front);
      // A paw off to the side of its shoulder (the front of the body turned): swing the leg out to it.
      const side = Math.atan2(t.x - l.hip.position.x, Math.max(0.06, l.hip.position.y - t.y));
      l.hip.rotation.set(alpha, 0, r.abduct[i] + side, 'ZXY');
      l.knee.rotation.x = beta;
      // Paws flat on the ground (in the body's frame).
      l.foot.rotation.x = -(alpha + beta) - (l.front ? r.pitch + r.spinePitch : 0);
    });

    this.tail.forEach((seg, i) => {
      if (i === 0) seg.rotation.set(r.tailPitch, 0, r.tailYaw);
      else seg.rotation.set(r.tailBend + (i >= 4 ? r.tailTip : 0), 0, r.tailCurl);
    });
    const open = Math.max(0.12, Math.min(1, r.eyes));
    for (const e of this.eyes) e.scale.y = open;
    this.tongue.visible = r.tongue > 0.05;
    this.tongue.scale.z = Math.max(0.05, r.tongue);
    this.tongue.rotation.x = 0.35 + r.tongue * 0.25;
    this.ears[0].rotation.set(0, -r.earR * 0.9, 0.25 + r.earR * 0.3);
    this.ears[1].rotation.set(0, r.earL * 0.9, -0.25 - r.earL * 0.3);
    this.belly.scale.y = 0.1 * (1 + r.breathe);
    this.chest.scale.y = 0.1 * (1 + r.breathe * 0.7);
  }

  /** Yaw and pitch (+ = down) from the neck to `target` (world), in the frame of the front of the body. */
  lookAngles(target: THREE.Vector3): { yaw: number; pitch: number } {
    this.root.updateMatrixWorld(true);
    const d = target.clone().sub(this.neck.getWorldPosition(new THREE.Vector3()));
    d.applyQuaternion(this.front.getWorldQuaternion(new THREE.Quaternion()).invert());
    return { yaw: Math.atan2(d.x, d.z), pitch: -Math.atan2(d.y, Math.hypot(d.x, d.z)) };
  }

  dispose() {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}

/** The model is drawn a little larger than life. */
export const CAT_SCALE = 1.25;

/** Yaw (three.js rotation.y) that turns the model's +z towards `d`. */
export function yawOf(d: Vec2): number {
  return Math.atan2(d.x, d.z);
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

// ---------------------------------------------------------------- path

/**
 * Shortest walkable path from `from` to `to` (cell centres), pulled tight where the straight line
 * keeps clear of blocked cells by `margin`.
 */
export function findPath(walkable: Grid<Uint8Array>, from: Vec2, to: Vec2, margin = 0.25): Vec2[] {
  const g = walkable;
  const dist = bfsDistance(g, g.cx(to.x), g.cz(to.z));
  let cx = g.cx(from.x);
  let cz = g.cz(from.z);
  if (dist[g.idx(cx, cz)] < 0) return [from, to];
  const cells: Vec2[] = [{ ...from }];
  for (let guard = 0; guard < g.w * g.h && dist[g.idx(cx, cz)] > 0; guard++) {
    let best = -1;
    let bx = cx;
    let bz = cz;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (!g.inside(nx, nz)) continue;
        const d = dist[g.idx(nx, nz)];
        if (d < 0) continue;
        // Diagonals only past two open sides.
        if (dx && dz && (dist[g.idx(cx + dx, cz)] < 0 || dist[g.idx(cx, cz + dz)] < 0)) continue;
        const score = d + (dx && dz ? 0.4 : 0);
        if (best < 0 || score < best) (best = score), (bx = nx), (bz = nz);
      }
    if (best < 0) break;
    cx = bx;
    cz = bz;
    cells.push({ x: g.wx(cx), z: g.wz(cz) });
  }
  cells.push({ ...to });
  // String-pull.
  const clear = (a: Vec2, b: Vec2) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = { x: -(b.z - a.z) / (len || 1), z: (b.x - a.x) / (len || 1) };
    for (let t = 0; t <= len; t += g.cell * 0.4)
      for (const o of [-margin, 0, margin]) {
        const x = a.x + ((b.x - a.x) * t) / (len || 1) + n.x * o;
        const z = a.z + ((b.z - a.z) * t) / (len || 1) + n.z * o;
        if (!g.get(g.cx(x), g.cz(z))) return false;
      }
    return true;
  };
  const out: Vec2[] = [cells[0]];
  let i = 0;
  while (i < cells.length - 1) {
    let j = cells.length - 1;
    while (j > i + 1 && !clear(cells[i], cells[j])) j--;
    out.push(cells[j]);
    i = j;
  }
  return out;
}

/** The point `d` metres along a path, and the rest of the path from there. */
export function alongPath(path: Vec2[], d: number): { at: Vec2; rest: Vec2[] } {
  let left = d;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i];
    const b = path[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= len) {
      const t = len ? left / len : 0;
      const at = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      return { at, rest: [at, ...path.slice(i + 1)] };
    }
    left -= len;
  }
  const last = path[path.length - 1];
  return { at: last, rest: [last] };
}

// ---------------------------------------------------------------- chase

/** Distance at which the cat stops and looks back. */
export const CAT_STOP = 7;
/** It walks on once the player is this close again. */
export const CAT_RESUME = 4.2;
/** It runs a little faster than the player is going (walking or running), so it keeps pulling ahead. */
const LEAD = 1.12;
/** Slipping in through the door. */
const DOOR_SPEED = 2.2;

export type CatState = 'intro' | 'walk' | 'wait' | 'door' | 'gone';

export interface CatEvents {
  /** `short`: the quick mew when it stops and looks back. */
  meow(at: Vec2, loud: boolean, short?: boolean): void;
}

export class CatChase {
  state: CatState = 'intro';
  pos: Vec2;
  private heading: number;
  private path: Vec2[];
  private next = 1;
  private timer = 0;
  private meowIn = 0;
  private doorPath: Vec2[];
  private doorStep = 0;
  /** Current walking speed, eased. */
  private speed = 0;

  /**
   * `path` runs from the cat's start to the point in front of the exit door; `doorPath` from there
   * through the gap of the half-open door to just inside it.
   */
  constructor(
    readonly model: CatModel,
    path: Vec2[],
    doorPath: Vec2[],
    private readonly groundAt: (x: number, z: number) => number,
    private readonly events: CatEvents,
    facePlayer: Vec2,
  ) {
    this.path = path;
    this.doorPath = doorPath;
    this.pos = { ...path[0] };
    // It starts facing the player, then turns and goes.
    this.heading = yawOf({ x: facePlayer.x - this.pos.x, z: facePlayer.z - this.pos.z });
    this.place();
  }

  get entered(): boolean {
    return this.state === 'gone';
  }

  private place() {
    this.model.root.position.set(this.pos.x, this.groundAt(this.pos.x, this.pos.z), this.pos.z);
    this.model.root.rotation.y = this.heading;
  }

  private turnTowards(target: number, dt: number, rate = 6) {
    this.heading += wrapAngle(target - this.heading) * Math.min(1, dt * rate);
  }

  /** Head yaw relative to the body towards the player. */
  private lookAt(player: Vec2): number {
    return wrapAngle(yawOf({ x: player.x - this.pos.x, z: player.z - this.pos.z }) - this.heading);
  }

  /** `playerSpeed`: how fast the player goes when moving (walking or running), m/s. */
  update(dt: number, player: Vec2, playerSpeed: number) {
    if (this.state === 'gone') return;
    const d = Math.hypot(player.x - this.pos.x, player.z - this.pos.z);
    const atEnd = this.next >= this.path.length;
    // A player who has gone on past the cat towards the door isn't waited for.
    const goal = this.path[this.path.length - 1];
    const ahead = Math.hypot(player.x - goal.x, player.z - goal.z) < Math.hypot(this.pos.x - goal.x, this.pos.z - goal.z) - 1;
    let speed = 0;
    let sitting = false;
    let look = 0;

    switch (this.state) {
      case 'intro':
        // Sitting, looking at the player, for a moment; one meow, then off it goes.
        this.timer += dt;
        sitting = true;
        look = this.lookAt(player);
        if (this.timer > 0.6 && this.meowIn === 0) {
          this.events.meow(this.pos, true);
          this.meowIn = 99;
        }
        if (this.timer > 2.2) this.state = 'walk';
        break;
      case 'wait': {
        sitting = true;
        // Turn round to face the player and keep an eye on them.
        const toPlayer = yawOf({ x: player.x - this.pos.x, z: player.z - this.pos.z });
        this.turnTowards(toPlayer, dt, 2.5);
        look = this.lookAt(player);
        this.meowIn -= dt;
        if (this.meowIn <= 0) {
          this.events.meow(this.pos, d < 12, true);
          this.meowIn = 4 + Math.random() * 3;
        }
        if (atEnd ? d < CAT_RESUME + 0.8 : d < CAT_RESUME || ahead) this.state = atEnd ? 'door' : 'walk';
        break;
      }
      case 'walk': {
        if (atEnd) {
          this.enterWait();
          break;
        }
        if (d > CAT_STOP && !ahead) {
          this.enterWait();
          break;
        }
        // Running ahead, a little faster than the player.
        this.speed += (playerSpeed * LEAD - this.speed) * Math.min(1, dt * 4);
        speed = this.speed;
        this.follow(this.path, dt, speed);
        if (this.next >= this.path.length) this.enterWait();
        break;
      }
      case 'door': {
        speed = DOOR_SPEED;
        if (this.doorStep === 0) {
          this.events.meow(this.pos, true);
          this.doorStep = 1;
        }
        this.followDoor(dt, speed);
        break;
      }
    }
    this.model.animate(dt, speed, sitting, look);
    this.place();
  }

  private enterWait() {
    this.state = 'wait';
    this.speed = 0;
    // First look back with a meow straight away.
    this.meowIn = 0.5;
  }

  /** Move along `path` from waypoint `next`; returns false when it runs out. */
  private follow(path: Vec2[], dt: number, speed: number) {
    let step = speed * dt;
    while (step > 0 && this.next < path.length) {
      const t = path[this.next];
      const dx = t.x - this.pos.x;
      const dz = t.z - this.pos.z;
      const len = Math.hypot(dx, dz);
      if (len <= step) {
        this.pos = { ...t };
        step -= len;
        this.next++;
        continue;
      }
      this.pos.x += (dx / len) * step;
      this.pos.z += (dz / len) * step;
      this.turnTowards(yawOf({ x: dx, z: dz }), dt, 8);
      step = 0;
    }
  }

  private doorNext = 0;
  private followDoor(dt: number, speed: number) {
    const path = this.doorPath;
    let step = speed * dt;
    while (step > 0 && this.doorNext < path.length) {
      const t = path[this.doorNext];
      const dx = t.x - this.pos.x;
      const dz = t.z - this.pos.z;
      const len = Math.hypot(dx, dz);
      if (len <= step) {
        this.pos = { ...t };
        step -= len;
        this.doorNext++;
        continue;
      }
      this.pos.x += (dx / len) * step;
      this.pos.z += (dz / len) * step;
      this.turnTowards(yawOf({ x: dx, z: dz }), dt, 10);
      step = 0;
    }
    if (this.doorNext >= path.length) {
      this.state = 'gone';
      this.model.root.visible = false;
    }
  }
}
