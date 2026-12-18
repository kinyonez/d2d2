import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { bfsDistance, type Grid } from '../core/grid';
import type { Vec2 } from '../gen/types';

/**
 * The black cat: a rigged model (public/cat/cat.glb, made by tools/import-cat.ts from a realistic
 * cat model) posed through its skeleton: pelvis, four spine joints, two neck joints, head, ears,
 * eyes, shoulder blades, front legs (humerus, radius, carpus, toes), hind legs (femur, tibia,
 * tarsus, toes) and a six-joint tail. Poses (CatRig) say where the body is and where the paws go;
 * the legs reach the paws by inverse kinematics that bends them only the way a cat's legs bend
 * (elbows back, knees forward, hocks back), with the shoulder blade riding along with the upper arm.
 * CatChase below walks it to the exit of the final map; CatResting (catRest.ts) rests it on maps.
 */

const FUR = 0x1a1a21;
const EYES = 0xc8d850;

let asset: THREE.Object3D | null = null;

/** Load the cat model once, before any CatModel is made. */
export async function loadCatAsset(base = `${import.meta.env.BASE_URL}cat/`): Promise<void> {
  if (asset) return;
  const gltf = await new GLTFLoader().loadAsync(`${base}cat.glb`);
  asset = gltf.scene;
}

/**
 * A pose of the cat, in model units (before the model's scale), the cat facing +z with its paws
 * on y = 0 ("body space": the body group, which can be lifted and rolled onto its side).
 */
export interface CatRig {
  /** Body group: lifted, shifted along x and rolled about z (lying on its side). */
  lift: number;
  shift: number;
  roll: number;
  /** The pelvis (top of the hips, where the tail starts) and its pitch (+ = front down). */
  hipY: number;
  hipZ: number;
  pitch: number;
  /** Bend of the back, spread over the spine (+ = arched, the front going down), and its turn. */
  spinePitch: number;
  spineYaw: number;
  neckPitch: number;
  neckYaw: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  /** Where the toes rest, (y, z) per leg: front right, front left, hind right, hind left. */
  paws: number[];
  /** Leg swung out sideways per leg (+ = to the cat's left). */
  abduct: number[];
  /**
   * Per leg, the angle from vertical of the front pastern (wrist → toes, + = toes ahead of the
   * wrist) or of the hind foot (hock → toes, + = hock behind the toes; π/2 = flat on the ground).
   */
  pastern: number[];
  /** Per leg, toes curled under (+) from lying flat on the ground. */
  toes: number[];
  /** Tail: the root's lift (+ = up) and turn, then each joint's lift and sideways curl, and the tip's. */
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

/** Standing square: the model's own stance (its bind pose). */
export const STAND: CatRig = {
  lift: 0,
  shift: 0,
  roll: 0,
  hipY: 0.272,
  hipZ: -0.178,
  pitch: 0,
  spinePitch: 0,
  spineYaw: 0,
  neckPitch: 0,
  neckYaw: 0,
  headPitch: 0,
  headYaw: 0,
  headRoll: 0,
  paws: [0.015, 0.165, 0.015, 0.165, 0.018, -0.174, 0.018, -0.174],
  abduct: [0, 0, 0, 0],
  pastern: [0.69, 0.69, 0.28, 0.28],
  toes: [0, 0, 0, 0],
  tailPitch: 0,
  tailYaw: 0,
  tailBend: 0,
  tailCurl: 0,
  tailTip: 0,
  eyes: 1,
  tongue: 0,
  earR: 0,
  earL: 0,
  breathe: 0,
};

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

/** A pose from the standing one with some values changed. */
export function rigFrom(over: Partial<CatRig>): CatRig {
  return { ...cloneRig(STAND), ...over };
}

/**
 * Sitting up (photos of sitting cats, side on): the haunches on the ground with the hind feet flat
 * from hock to toes, the knees forward under the chest, the back at about 50°, the front legs
 * straight and upright, the head level on a short neck, the tail along the ground round the paws.
 */
export const SIT: CatRig = rigFrom({
  hipY: 0.11,
  hipZ: -0.16,
  pitch: -0.75,
  spinePitch: 0.1,
  neckPitch: 0.55,
  headPitch: 0.1,
  paws: [0.015, 0.1, 0.015, 0.1, 0.018, -0.04, 0.018, -0.04],
  abduct: [0, 0, -0.1, 0.1],
  pastern: [0.35, 0.35, 1.5, 1.5],
  tailPitch: -0.75,
  tailYaw: 0.5,
  tailBend: 0.06,
  tailCurl: 0.45,
});

/**
 * Two-bone IK in a leg's plane (y, z): hip at s, end wanted at t. Returns the absolute angles of
 * the two segments; a segment at angle θ points (0, -cos θ, -sin θ).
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
  return [alpha, Math.atan2(-(pz - kz), -(py - ky))];
}

const smoothstep = (a: number, b: number, x: number) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Angle of a direction (y, z) in the legs' convention. */
const angleOf = (dy: number, dz: number) => Math.atan2(-dz, -dy);

/**
 * A leg: its bones from the top (front: scapula, humerus, radius, carpus, toes; hind: femur,
 * tibia, tarsus, toes), their bind positions in the frame of the top bone's parent, the segment
 * lengths and bind angles between consecutive joints.
 */
interface Leg {
  front: boolean;
  bones: THREE.Bone[];
  /** Bind joint positions in the parent's frame. */
  at: THREE.Vector3[];
  len: number[];
  theta0: number[];
  /** Body-space x of the toes. */
  x: number;
}

/** Body-space x of the front toes (for stepping round while sitting, catRest.ts). */
export const FRONT_X = 0.03;

/** Spine joints and the share of the back's bend each takes. */
const SPINE: [string, number][] = [
  ['spine1', 0.22],
  ['spine2', 0.28],
  ['spine3', 0.28],
  ['chest', 0.22],
];

export class CatModel {
  readonly root = new THREE.Group();
  /** The model under the root: lifted and rolled for lying on the side. */
  private readonly body = new THREE.Group();
  private readonly bone: Record<string, THREE.Bone> = {};
  private readonly legs: Leg[] = [];
  private readonly tail: THREE.Bone[] = [];
  private readonly tongue: THREE.Mesh;
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  // Chase animation state.
  private phase = 0;
  private freq = 0;
  /** 0 = standing, 1 = sitting. */
  private sit = 0;
  /** Head yaw relative to the body. */
  private headYaw = 0;
  private time = 0;
  private readonly gait = cloneRig(STAND);
  private readonly sitRig = cloneRig(SIT);
  private tailLag = 0;

  constructor() {
    if (!asset) throw new Error('loadCatAsset() first');
    const model = cloneSkinned(asset);
    const fur = this.mat(new THREE.MeshLambertMaterial({ color: FUR }));
    const eye = this.mat(new THREE.MeshBasicMaterial({ color: EYES }));
    const pupil = this.mat(new THREE.MeshBasicMaterial({ color: 0x050505 }));
    model.traverse((o) => {
      const b = o as THREE.Bone;
      if (b.isBone) this.bone[b.name] = b;
      const m = o as THREE.SkinnedMesh;
      if (m.isMesh) {
        const name = (m.material as THREE.Material).name;
        m.material = name === 'eye' ? eye : name === 'pupil' ? pupil : fur;
        m.frustumCulled = false;
      }
    });
    this.body.add(model);
    this.root.add(this.body);
    this.root.scale.setScalar(CAT_SCALE);

    // Legs, front right/left then hind right/left.
    const chain = (names: string[], front: boolean): Leg => {
      const bones = names.map((n) => this.bone[n]);
      const at: THREE.Vector3[] = [];
      let p = new THREE.Vector3();
      for (const b of bones) {
        p = p.clone().add(b.position);
        at.push(p);
      }
      const len: number[] = [];
      const theta0: number[] = [];
      for (let i = 0; i + 1 < at.length; i++) {
        len.push(Math.hypot(at[i + 1].y - at[i].y, at[i + 1].z - at[i].z));
        theta0.push(angleOf(at[i + 1].y - at[i].y, at[i + 1].z - at[i].z));
      }
      // Toes: point forward along the ground.
      theta0.push(angleOf(-0.004, 0.02));
      const toeWorld = new THREE.Vector3();
      this.root.updateMatrixWorld(true);
      bones[bones.length - 1].getWorldPosition(toeWorld);
      this.body.worldToLocal(toeWorld);
      return { front, bones, at, len, theta0, x: toeWorld.x };
    };
    for (const s of ['R', 'L']) this.legs.push(chain(['scapula', 'humerus', 'radius', 'carpus', 'toeF'].map((n) => n + s), true));
    for (const s of ['R', 'L']) this.legs.push(chain(['femur', 'tibia', 'tarsus', 'toeH'].map((n) => n + s), false));
    for (let i = 1; i <= 6; i++) this.tail.push(this.bone[`tail${i}`]);

    // The tongue, out of the mouth when lapping: rooted just inside the lips, between the nose
    // (head space y -0.010, z 0.080) and the chin (y -0.026, z 0.072).
    const tg = new THREE.BoxGeometry(0.012, 0.003, 0.024).translate(0, 0, 0.012);
    this.geometries.push(tg);
    this.tongue = new THREE.Mesh(tg, this.mat(new THREE.MeshLambertMaterial({ color: 0xc06a78 })));
    this.tongue.position.set(0, -0.019, 0.066);
    this.tongue.visible = false;
    this.bone.head.add(this.tongue);
    this.pose(STAND);
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  /**
   * Animate one step of the chase. `speed` in m/s (0 = still), `sitting` eases into a sitting pose,
   * `look` is the head's wanted yaw relative to the body (radians, + to the cat's left).
   *
   * Gaits after Muybridge's photographs of a cat (Animal Locomotion, plates 718–720): a walk (hind
   * then front on each side), a trot (diagonal pairs, the back level and still, the head low and
   * forward, the tail out behind and a little down), and past about 4 m/s a gallop: the back
   * flexing as the hind feet land ahead of where the front ones left, stretching out in flight,
   * the tail swept up behind. Paws on the ground stay put while the body goes over them.
   */
  animate(dt: number, speed: number, sitting: boolean, look = 0) {
    this.time += dt;
    this.sit += ((sitting ? 1 : 0) - this.sit) * Math.min(1, dt * 4);
    const s = this.sit;
    const v = speed;
    const vm = v / CAT_SCALE;
    const trot = smoothstep(1.0, 2.0, v);
    const gallop = smoothstep(3.7, 4.5, v);
    const moving = smoothstep(0.02, 0.35, v);
    // Stride frequency (Hz) and the share of the stride a paw is on the ground.
    const freq = mix(mix(1.1 + 1.1 * v, 1.8 + 0.8 * v, trot), 3.0 + 0.15 * v, gallop);
    this.freq += (freq - this.freq) * Math.min(1, dt * 6);
    if (v > 0.01) this.phase = (this.phase + dt * this.freq) % 1;
    const duty = mix(mix(0.64, 0.42, trot), 0.3, gallop);
    const stride = (vm * duty) / Math.max(0.5, this.freq);
    const p = this.phase;
    // Phase of each leg in the stride (front right, front left, hind right, hind left).
    const OFF = [
      [0.75, 0.25, 0.5, 0],
      [1.0, 0.5, 0.5, 0],
      [0.5, 0.6, 0.1, 0],
    ];
    const r = copyRig(this.gait, STAND);
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const off = mix(mix(OFF[0][i], OFF[1][i], trot), OFF[2][i], gallop);
      const ph = (((p + off) % 1) + 1) % 1;
      const home = STAND.paws[i * 2 + 1] + (front ? 0.01 + gallop * 0.02 : 0.01 - gallop * 0.01);
      const L = Math.min(stride, front ? 0.28 : 0.26);
      let y = STAND.paws[i * 2];
      let z: number;
      if (ph < duty) {
        const k = ph / duty;
        z = home + L / 2 - k * L;
        // Late in the stance the heel lifts: hind foot more upright, front wrist rising.
        const lift = smoothstep(0.6, 1, k) * moving;
        if (front) r.pastern[i] = STAND.pastern[i] - 0.35 * lift;
        else r.pastern[i] = STAND.pastern[i] - 0.3 * lift;
      } else {
        const k = (ph - duty) / (1 - duty);
        z = home - L / 2 + L * (k - Math.sin(2 * Math.PI * k) / (2 * Math.PI));
        const lift = (front ? 0.035 : 0.03) * (1 + trot * 0.4 + gallop * 0.6) * moving;
        // Front paws lift early and high with the wrist folded back; hind paws swing through low.
        const arc = front ? Math.sin(Math.PI * Math.min(1, k * 1.15)) : Math.sin(Math.PI * k);
        y += lift * Math.max(0, arc);
        const fold = Math.max(0, Math.sin(Math.PI * Math.min(1, k * 1.3))) * moving;
        if (front) {
          r.pastern[i] = STAND.pastern[i] - 1.5 * fold;
          r.toes[i] = 0.6 * fold;
        } else {
          r.pastern[i] = STAND.pastern[i] - 0.4 * fold;
          r.toes[i] = 0.7 * fold;
        }
      }
      r.paws[i * 2] = y;
      r.paws[i * 2 + 1] = z;
    }
    // The body: a gentle bob in the walk, level in the trot, rocking in the gallop.
    const beat = Math.cos(4 * Math.PI * p);
    r.hipY = STAND.hipY - 0.008 * trot + 0.003 * beat * moving * (1 - trot) * (1 - gallop);
    r.spinePitch = gallop * 0.22 * Math.cos(2 * Math.PI * (p - 0.9));
    r.pitch = gallop * 0.08 * Math.sin(2 * Math.PI * (p - 0.15));
    r.hipY += gallop * (0.012 * Math.cos(2 * Math.PI * (p - 0.3)) - 0.012);
    r.spineYaw = Math.sin(2 * Math.PI * p) * 0.04 * moving * (1 - trot);
    // Head: carried level with the back, lower and further forward in the trot and gallop.
    r.neckPitch = (0.1 + 0.15 * trot) * moving;
    r.headPitch = -r.spinePitch - r.pitch - r.neckPitch * 0.7;
    this.headYaw += (Math.max(-1.3, Math.min(1.3, look)) - this.headYaw) * Math.min(1, dt * 5);
    // Tail: up with the tip curled over at a walk, out behind and a little down at a trot, swept
    // up behind in the gallop.
    this.tailLag += (Math.sin(2 * Math.PI * p) - this.tailLag) * Math.min(1, dt * 8);
    r.tailPitch = mix(mix(-0.2, 1.1, moving), mix(-0.1, 0.35, gallop), trot);
    r.tailBend = mix(mix(-0.12, 0.08, moving), mix(-0.02, 0.08, gallop), trot) + gallop * this.tailLag * 0.1;
    r.tailTip = mix(0.45, 0.15, trot) * moving;
    r.tailCurl = Math.sin(this.time * (v > 0.1 ? 2.6 : 1.3)) * (v > 0.1 ? 0.05 : 0.1);
    r.tailYaw = Math.sin(this.time * (v > 0.1 ? 2.6 : 1.3) - 0.6) * (v > 0.1 ? 0.1 : 0.18);
    r.breathe = Math.sin(this.time * (v > 0.1 ? 9 : 3.4)) * (v > 0.1 ? 0.03 : 0.02);

    // Sitting: blend towards the sitting pose; the head turns to `look` either way.
    if (s > 0.001) {
      copyRig(this.sitRig, SIT);
      this.sitRig.tailTip = Math.sin(this.time * 1.3) * 0.25;
      this.sitRig.breathe = Math.sin(this.time * 3.4) * 0.02;
      lerpRig(r, this.sitRig, s);
    }
    const yaw = this.headYaw;
    r.neckYaw = Math.max(-0.95, Math.min(0.95, yaw * 0.65));
    r.headYaw = Math.max(-0.55, Math.min(0.55, yaw - r.neckYaw));
    this.pose(r);
  }

  /** Put the cat in a pose. */
  pose(r: CatRig) {
    const B = this.bone;
    this.body.position.set(r.shift, r.lift, 0);
    this.body.rotation.set(0, 0, r.roll);
    // Everything back to the bind pose, then bent.
    for (const b of Object.values(B)) {
      b.quaternion.identity();
      b.scale.set(1, 1, 1);
    }
    B.pelvis.position.set(0, r.hipY, r.hipZ);
    B.pelvis.rotation.set(r.pitch, 0, 0);
    for (const [n, w] of SPINE) B[n].rotation.set(r.spinePitch * w, r.spineYaw * w, 0, 'YXZ');
    B.neck1.rotation.set(r.neckPitch * 0.5, r.neckYaw * 0.5, 0, 'YXZ');
    B.neck2.rotation.set(r.neckPitch * 0.5, r.neckYaw * 0.5, 0, 'YXZ');
    B.head.rotation.set(r.headPitch, r.headYaw, r.headRoll, 'YXZ');
    this.tail.forEach((seg, i) => {
      if (i === 0) seg.rotation.set(r.tailPitch, r.tailYaw, 0, 'YXZ');
      else seg.rotation.set(r.tailBend + (i >= 4 ? r.tailTip : 0), r.tailCurl, 0, 'YXZ');
    });
    // Breathing: the ribs and belly swell (spine2 scaled, spine3 scaled back for what follows).
    const b = 1 + r.breathe;
    B.spine2.scale.set(1 + r.breathe * 0.6, b, 1);
    B.spine3.scale.set(1 / (1 + r.breathe * 0.6), 1 / b, 1);
    B.earL.rotation.set(0, r.earL * 0.9, -r.earL * 0.3, 'YXZ');
    B.earR.rotation.set(0, -r.earR * 0.9, r.earR * 0.3, 'YXZ');
    const open = Math.max(0.08, Math.min(1, r.eyes));
    B.eyeL.scale.set(1, open, 1);
    B.eyeR.scale.set(1, open, 1);
    this.tongue.visible = r.tongue > 0.05;
    this.tongue.scale.z = Math.max(0.05, r.tongue);
    this.tongue.rotation.x = 0.4 + r.tongue * 0.2;

    this.root.updateMatrixWorld(true);
    this.legs.forEach((l, i) => this.placeLeg(l, r, i));
    this.root.updateMatrixWorld(true);
  }

  /** The leg's bones from its paw target (body space), solved in the frame of its top bone's parent. */
  private placeLeg(l: Leg, r: CatRig, i: number) {
    const parent = l.bones[0].parent!;
    // Body space → the parent's frame, and the parent's pitch against the body (for angles to the ground).
    const toParent = new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(this.body.matrixWorld);
    const q = new THREE.Quaternion();
    toParent.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(q.clone().invert());
    // ρ: the parent's own pitch seen from the body (its -y axis' angle in body space).
    const rho = angleOf(down.y, down.z);
    const toe = new THREE.Vector3(l.x, r.paws[i * 2], r.paws[i * 2 + 1]);
    const ps = r.pastern[i];
    const B = l.bones;
    if (l.front) {
      // Wrist above and behind the toes by the pastern's length and angle.
      const c = l.len[3];
      const wrist = new THREE.Vector3(l.x, toe.y + c * Math.cos(ps), toe.z - c * Math.sin(ps)).applyMatrix4(toParent);
      const tP = toe.clone().applyMatrix4(toParent);
      // The shoulder blade swings with the upper arm (about 40% of its swing), moving the shoulder.
      let ds = 0;
      let th: [number, number] = [l.theta0[1], l.theta0[2]];
      for (let it = 0; it < 3; it++) {
        const sh = l.at[1].clone().sub(l.at[0]).applyAxisAngle(new THREE.Vector3(1, 0, 0), ds).add(l.at[0]);
        th = solveLeg(sh.y, sh.z, wrist.y, wrist.z, l.len[1], l.len[2], false);
        ds = Math.max(-0.45, Math.min(0.45, 0.4 * (th[0] - l.theta0[1])));
      }
      const tc = angleOf(tP.y - wrist.y, tP.z - wrist.z);
      const tt = l.theta0[4] - rho + r.toes[i];
      const side = Math.atan2(tP.x - l.at[1].x, Math.max(0.06, l.at[1].y - wrist.y));
      B[0].rotation.set(ds, 0, r.abduct[i] + side * 0.6, 'ZXY');
      B[1].rotation.set(th[0] - l.theta0[1] - ds, 0, 0);
      B[2].rotation.set(th[1] - l.theta0[2] - (th[0] - l.theta0[1]), 0, 0);
      B[3].rotation.set(tc - l.theta0[3] - (th[1] - l.theta0[2]), 0, 0);
      B[4].rotation.set(tt - l.theta0[4] - (tc - l.theta0[3]), 0, 0);
    } else {
      // Hock above and behind the toes by the foot's length and angle.
      const m = l.len[2];
      const hock = new THREE.Vector3(l.x, toe.y + m * Math.cos(ps), toe.z - m * Math.sin(ps)).applyMatrix4(toParent);
      const tP = toe.clone().applyMatrix4(toParent);
      const th = solveLeg(l.at[0].y, l.at[0].z, hock.y, hock.z, l.len[0], l.len[1], true);
      const tm = angleOf(tP.y - hock.y, tP.z - hock.z);
      const tt = l.theta0[3] - rho + r.toes[i];
      const side = Math.atan2(tP.x - l.at[0].x, Math.max(0.06, l.at[0].y - hock.y));
      B[0].rotation.set(th[0] - l.theta0[0], 0, r.abduct[i] + side * 0.6, 'ZXY');
      B[1].rotation.set(th[1] - l.theta0[1] - (th[0] - l.theta0[0]), 0, 0);
      B[2].rotation.set(tm - l.theta0[2] - (th[1] - l.theta0[1]), 0, 0);
      B[3].rotation.set(tt - l.theta0[3] - (tm - l.theta0[2]), 0, 0);
    }
  }

  /** Yaw and pitch (+ = down) from the neck to `target` (world), in the frame of the chest. */
  lookAngles(target: THREE.Vector3): { yaw: number; pitch: number } {
    this.root.updateMatrixWorld(true);
    const d = target.clone().sub(this.bone.neck1.getWorldPosition(new THREE.Vector3()));
    d.applyQuaternion(this.bone.chest.getWorldQuaternion(new THREE.Quaternion()).invert());
    return { yaw: Math.atan2(d.x, d.z), pitch: -Math.atan2(d.y, Math.hypot(d.x, d.z)) };
  }

  dispose() {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.root.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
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
    /** Moving walkways: they carry the cat while it sits and waits. */
    private readonly carryAt?: (x: number, z: number) => Vec2 | null,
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
        this.ride(dt);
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

  /** Carried along by a moving walkway; waypoints it is carried past are dropped. */
  private ride(dt: number) {
    const v = this.carryAt?.(this.pos.x, this.pos.z);
    if (!v) return;
    this.pos.x += v.x * dt;
    this.pos.z += v.z * dt;
    for (; this.next > 0 && this.next + 1 < this.path.length; this.next++) {
      const a = this.path[this.next - 1];
      const b = this.path[this.next];
      if ((b.x - a.x) * (b.x - this.pos.x) + (b.z - a.z) * (b.z - this.pos.z) > 0) break;
    }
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
