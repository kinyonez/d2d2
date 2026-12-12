import * as THREE from 'three';
import type { Vec2 } from '../gen/types';
import { CAT_SCALE, FRONT_X, SIT, STAND, cloneRig, copyRig, lerpRig, rigFrom, type CatModel, type CatRig } from './cat';
import type { CatSpot } from './catSpot';

/**
 * The black cat of normal mode where it rests on a map (catSpot.ts), alive enough to be believed:
 * - drink: crouched at the water, lapping with its tongue, now and then lifting its head;
 * - sleep: a loaf with its head down, breathing, an ear or the tail tip twitching;
 * - sit: upright, following the player with its head; past what the neck can turn it gets up and
 *   shuffles round to face them, front paws stepping, the hips staying where they are;
 * - groom: sat back with a hind leg raised, licking it in bouts.
 * Touched (game.ts), it stops and looks at the player for a few seconds.
 */

const smooth = (k: number) => k * k * (3 - 2 * k);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function wrap(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
const yawTo = (d: Vec2) => Math.atan2(d.x, d.z);

/**
 * Turn the neck and head to a target at `a` (from model.lookAngles, in the frame of the front of the
 * body): the neck takes most of the yaw, the head the rest and the pitch left over by the neck.
 */
function lookAt(r: CatRig, a: { yaw: number; pitch: number }) {
  const yaw = clamp(a.yaw, -1.5, 1.5);
  r.neckYaw = clamp(yaw * 0.65, -0.95, 0.95);
  r.headYaw = clamp(yaw - r.neckYaw, -0.55, 0.55);
  r.headPitch = clamp(a.pitch - r.neckPitch, -0.9, 0.9);
}

/**
 * The resting poses, each after photographs of cats doing it (side and three-quarter views).
 */
export const POSES: Record<CatSpot['pose'], CatRig> = {
  // Drinking at the edge: a crouch on folded hind legs (hocks low), the front legs bent at the
  // elbows so the shoulder blades stand up above the back, the neck stretched down and forward.
  drink: rigFrom({
    hipY: 0.19,
    hipZ: -0.18,
    pitch: 0.22,
    spinePitch: 0.12,
    neckPitch: 0.78,
    headPitch: 0.15,
    paws: [0.015, 0.2, 0.015, 0.2, 0.018, -0.12, 0.018, -0.12],
    pastern: [0.8, 0.8, 1.2, 1.2],
    tailPitch: -0.35,
    tailBend: 0.02,
  }),
  // A loaf: the belly down, front paws folded under the chest, hind feet tucked flat under the
  // haunches, the chin sunk, eyes shut, the tail along the side.
  sleep: rigFrom({
    hipY: 0.09,
    hipZ: -0.185,
    pitch: -0.05,
    spinePitch: 0.05,
    neckPitch: 0.35,
    headPitch: 0.35,
    headRoll: 0.12,
    neckYaw: 0.15,
    paws: [0.012, 0.08, 0.012, 0.08, 0.012, -0.07, 0.012, -0.07],
    abduct: [0.2, -0.2, -0.3, 0.3],
    pastern: [-1.45, -1.45, 1.55, 1.55],
    toes: [0.8, 0.8, 0, 0],
    tailPitch: -0.6,
    tailYaw: 0.5,
    tailBend: 0.05,
    tailCurl: 0.3,
    eyes: 0,
    earR: 0.1,
    earL: 0.1,
  }),
  // Sitting up (SIT in cat.ts), the tail round the front paws.
  sit: cloneRig(SIT),
  // Washing: sitting up, the left front paw raised and curled to the mouth, the head bent and
  // turned down to it.
  groom: {
    ...cloneRig(SIT),
    neckPitch: 1.05,
    headPitch: 0.45,
    neckYaw: 0.3,
    headRoll: -0.15,
    paws: [SIT.paws[0], SIT.paws[1], 0.27, 0.2, ...SIT.paws.slice(4)],
    abduct: [0, -0.15, SIT.abduct[2], SIT.abduct[3]],
    pastern: [SIT.pastern[0], -1.4, SIT.pastern[2], SIT.pastern[3]],
    toes: [0, 0.5, 0, 0],
  },
};

export class CatResting {
  /** The model's origin on the floor plan (moves when the sitting cat turns about its hips). */
  pos: Vec2;
  private heading: number;
  private readonly cur: CatRig;
  private readonly out: CatRig;
  private t = 0;
  /** Seconds left of watching the player after being touched. */
  private alert = 0;
  /** Drinking and grooming come in bouts with pauses between. */
  private pausing = false;
  private boutLeft = 3;
  private earTwitch = [0, 0];
  private twitchIn = 3;
  private tipFlick = 0;
  private blinkIn = 2.5;
  private blink = 0;
  /** Sitting: the hips (pivot of turning), how long the player has been out of the neck's reach, the turn in progress. */
  private hips: Vec2;
  private wantTurn = 0;
  private turn: { from: number; to: number; t: number; steps: number } | null = null;

  constructor(
    readonly model: CatModel,
    readonly spot: CatSpot,
    private readonly random: () => number = Math.random,
  ) {
    this.pos = { ...spot.pos };
    this.heading = spot.heading;
    const base = this.target(0, null);
    this.cur = cloneRig(base);
    this.out = cloneRig(base);
    const back = -STAND.hipZ * CAT_SCALE;
    this.hips = { x: this.pos.x - Math.sin(this.heading) * back, z: this.pos.z - Math.cos(this.heading) * back };
    this.boutLeft = 2 + this.random() * 3;
    this.place();
    model.pose(this.cur);
  }

  /** The player touched it: a pause to look at them. */
  notice() {
    this.alert = 3.2;
  }

  /** `eye`: the player's eye in the world. */
  update(dt: number, eye: THREE.Vector3) {
    this.t += dt;
    this.alert = Math.max(0, this.alert - dt);
    this.updateTwitches(dt);
    if (this.spot.pose === 'sit') this.updateTurn(dt, eye);
    const base = this.target(dt, eye);
    lerpRig(this.cur, base, Math.min(1, dt * (this.turn ? 9 : 4)));
    const o = copyRig(this.out, this.cur);
    this.addMotion(o, eye);
    this.place();
    this.model.pose(o);
  }

  private place() {
    this.model.root.position.set(this.pos.x, this.spot.y, this.pos.z);
    this.model.root.rotation.set(0, this.heading, 0);
  }

  /** Head yaw and pitch towards `eye`, in the frame of the front of the body (model.lookAngles). */
  private aim(eye: THREE.Vector3 | null): { yaw: number; pitch: number } {
    if (!eye) return { yaw: 0, pitch: 0 };
    return this.model.lookAngles(eye);
  }

  /** The pose aimed at now (eased into by update). */
  private target(dt: number, eye: THREE.Vector3 | null): CatRig {
    const pose = this.spot.pose;
    const r = cloneRig(POSES[pose]);
    const watching = this.alert > 0;
    switch (pose) {
      case 'drink': {
        const w = this.spot.water ?? 0;
        // The front of the body and the neck turn to the water at the side.
        r.spineYaw = clamp(w * 0.32, -0.5, 0.5);
        r.neckYaw = clamp(w - r.spineYaw, -1.1, 1.1);
        r.paws[1] += Math.abs(w) * -0.03;
        r.paws[3] += Math.abs(w) * -0.03;
        if (this.boutTick(dt, watching, [3, 6], [1.2, 2.6]) || watching) {
          // Head up from the water: a look round, or at the player.
          r.neckPitch = 0.35;
          r.headPitch = -0.05;
          r.spinePitch = 0.12;
          if (watching) lookAt(r, this.aim(eye));
        }
        break;
      }
      case 'sleep': {
        if (this.spot.narrow) {
          // On a narrow parapet the tail hangs down the side.
          r.tailPitch = -1.2;
          r.tailYaw = 0.2;
          r.tailBend = -0.1;
          r.tailCurl = 0.05;
        }
        if (watching) {
          // Head up, eyes half open, a look at who woke it.
          r.neckPitch = 0.05;
          r.headRoll = 0;
          lookAt(r, this.aim(eye));
          r.eyes = this.alert > 0.8 ? 0.45 : 0.1;
          r.earR = r.earL = 0;
        }
        break;
      }
      case 'sit': {
        // Head level, then turned to the player as far as the neck goes.
        lookAt(r, this.aim(eye));
        if (this.turn) {
          // Half up off the haunches while shuffling round.
          const k = Math.sin(Math.PI * Math.min(1, this.turn.t / (this.turn.steps * STEP)));
          r.hipY += 0.035 * k;
          r.pitch += 0.12 * k;
          r.tailPitch = 0.1;
          r.tailYaw = 0.2;
          r.tailCurl = 0.05;
          r.tailBend = -0.05;
        }
        break;
      }
      case 'groom': {
        if (this.boutTick(dt, watching, [2.5, 5], [1.5, 3]) || watching) {
          // Between bouts: the paw back down, sitting up, looking round or at the player.
          copyRig(r, SIT);
          r.neckYaw = 0.25;
          if (watching) lookAt(r, this.aim(eye));
        }
        break;
      }
    }
    return r;
  }

  /** Drinking and grooming: true while pausing between bouts. */
  private boutTick(dt: number, hold: boolean, bout: [number, number], pause: [number, number]): boolean {
    if (hold) return true;
    this.boutLeft -= dt;
    if (this.boutLeft <= 0) {
      this.pausing = !this.pausing;
      const [lo, hi] = this.pausing ? pause : bout;
      this.boutLeft = lo + this.random() * (hi - lo);
    }
    return this.pausing;
  }

  private updateTwitches(dt: number) {
    this.twitchIn -= dt;
    if (this.twitchIn <= 0) {
      // An ear flicks, or the tip of the tail.
      if (this.random() < 0.6) this.earTwitch[this.random() < 0.5 ? 0 : 1] = 1;
      else this.tipFlick = 1;
      this.twitchIn = 2.5 + this.random() * 5;
    }
    this.earTwitch = this.earTwitch.map((e) => Math.max(0, e - dt * 4));
    this.tipFlick = Math.max(0, this.tipFlick - dt * 1.6);
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      this.blink = 1;
      this.blinkIn = 2 + this.random() * 4;
    }
    this.blink = Math.max(0, this.blink - dt * 6);
  }

  /** Motion over the eased pose: lapping, licking, breathing, the tail, twitches, steps. */
  private addMotion(o: CatRig, eye: THREE.Vector3) {
    const t = this.t;
    const pose = this.spot.pose;
    const busy = !this.pausing && this.alert <= 0;
    o.breathe += Math.sin(t * (pose === 'sleep' ? 2.1 : 3.4)) * (pose === 'sleep' ? 0.05 : 0.025);
    o.earR += Math.sin(this.earTwitch[0] * Math.PI) * 0.8;
    o.earL += Math.sin(this.earTwitch[1] * Math.PI) * 0.8;
    o.tailTip += Math.sin(this.tipFlick * Math.PI * 3) * 0.5 * this.tipFlick;
    if (pose !== 'sleep') o.eyes *= 1 - Math.sin(this.blink * Math.PI);
    switch (pose) {
      case 'drink': {
        // Lapping: about four flicks of the tongue a second, the head bobbing with each.
        if (busy) {
          const lap = Math.sin(t * 2 * Math.PI * 3.6);
          o.tongue = Math.max(0, lap) ** 0.7;
          o.headPitch += lap * 0.07;
          o.neckPitch += lap * 0.03;
          o.tailCurl += Math.sin(t * 0.9) * 0.15;
        } else o.tailCurl += Math.sin(t * 1.6) * 0.25;
        break;
      }
      case 'sleep': {
        o.tailCurl += Math.sin(t * 0.5) * 0.04;
        o.neckPitch += Math.sin(t * 2.1) * 0.015;
        break;
      }
      case 'sit': {
        // The tail tip beats slowly against the desk.
        o.tailTip += Math.sin(t * 1.3) * 0.25;
        if (this.turn) this.stepPaws(o);
        break;
      }
      case 'groom': {
        if (busy) {
          // Licks across the paw, about three a second: the head dips and lifts, the tongue out on
          // the way down, the paw turning a little against it.
          const lick = Math.sin(t * 2 * Math.PI * 2.8);
          o.neckPitch += lick * 0.06;
          o.headPitch += lick * 0.1;
          o.tongue = Math.max(0, lick) * 0.8;
          o.pastern[1] += Math.sin(t * 2 * Math.PI * 2.8 + 0.8) * 0.08;
        }
        o.tailCurl += Math.sin(t * 0.7) * 0.3;
        break;
      }
    }
    void eye;
  }

  // ------------------------------------------------------------ sitting: turning round

  /** Start or advance a shuffle round to face the player (the neck reaches about 1.3 rad either way). */
  private updateTurn(dt: number, eye: THREE.Vector3) {
    const spot = this.spot;
    const limit = spot.turn ?? Math.PI;
    const want = yawTo({ x: eye.x - this.hips.x, z: eye.z - this.hips.z });
    const goal = spot.heading + clamp(wrap(want - spot.heading), -limit, limit);
    if (!this.turn) {
      const off = Math.abs(wrap(want - this.heading));
      const gain = Math.abs(wrap(goal - this.heading));
      // A moment's delay: cats don't spin round the instant you step aside.
      this.wantTurn = off > 1.15 && gain > 0.35 ? this.wantTurn + dt : 0;
      if (this.wantTurn > 0.5) {
        const by = wrap(goal - this.heading);
        this.turn = { from: this.heading, to: this.heading + by, t: 0, steps: Math.max(1, Math.ceil(Math.abs(by) / 0.75)) };
        this.wantTurn = 0;
        this.tipFlick = 1;
      }
      return;
    }
    const tr = this.turn;
    tr.t += dt;
    const total = tr.steps * STEP;
    // Each step turns the body by its share, eased; the hips stay put.
    const k = Math.min(1, tr.t / total);
    const step = Math.min(tr.steps, tr.t / STEP);
    const done = Math.floor(step);
    const within = smooth(Math.min(1, (step - done) / 0.85));
    const each = (tr.to - tr.from) / tr.steps;
    this.heading = tr.from + each * (Math.min(done, tr.steps) + (done < tr.steps ? within : 0));
    const back = -STAND.hipZ * CAT_SCALE;
    this.pos = { x: this.hips.x + Math.sin(this.heading) * back, z: this.hips.z + Math.cos(this.heading) * back };
    if (k >= 1) {
      this.heading = tr.to;
      this.turn = null;
    }
  }

  /**
   * Front paws while turning: the one on the side it turns to lifts and goes first, the other
   * follows; a paw on the ground stays where it was, turning against the body until it lifts.
   */
  private stepPaws(o: CatRig) {
    const tr = this.turn!;
    const step = Math.min(tr.steps - 1e-6, tr.t / STEP);
    const k = step - Math.floor(step);
    const each = (tr.to - tr.from) / tr.steps;
    const lead = each > 0 ? 1 : 0;
    for (const i of [0, 1]) {
      // Lead paw lifts over 0–0.5 of the step, the other over 0.35–0.85.
      const [a, b] = i === lead ? [0, 0.5] : [0.35, 0.85];
      const lifted = k > a && k < b ? Math.sin(((k - a) / (b - a)) * Math.PI) : 0;
      // How far the body has turned past where this paw was set down.
      const placed = k >= b ? 1 : k <= a ? 0 : smooth((k - a) / (b - a));
      const bodyTurned = smooth(Math.min(1, k / 0.85));
      const lag = (placed - bodyTurned) * each;
      // Rotate the paw about the hips in body space (planted paws swing back against the turn).
      const z = o.paws[i * 2 + 1] - o.hipZ;
      const x = (i === 1 ? 1 : -1) * FRONT_X;
      const nx = x * Math.cos(lag) + z * Math.sin(lag);
      const nz = -x * Math.sin(lag) + z * Math.cos(lag);
      o.paws[i * 2 + 1] = nz + o.hipZ + lifted * 0.03;
      o.paws[i * 2] += lifted * 0.06;
      o.abduct[i] += (nx - x) / 0.19;
    }
  }
}

/** Seconds per shuffle step of the sitting cat turning round. */
const STEP = 0.5;
