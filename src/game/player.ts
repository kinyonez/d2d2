import type { Grid } from '../core/grid';
import type { Vec2 } from '../gen/types';
import type { TouchInput } from './touch';

/**
 * First-person movement (design memo: 操作 / 当たり判定と移動). No jumping, no physics engine:
 * the player is a circle pushed out of blocked cells of the walkable mask.
 */

export const PLAYER_RADIUS = 0.3;
export const EYE_HEIGHT = 1.6;
export const WALK_SPEED = 2.8;
export const RUN_SPEED = 4.6;
const MOUSE_SENS = 0.0022;
const MAX_PITCH = (80 * Math.PI) / 180;

export class Player {
  pos: Vec2 = { x: 0, z: 0 };
  /** Yaw: 0 faces north (-z), increasing clockwise seen from above. */
  yaw = 0;
  pitch = 0;
  /** Distance walked, for footstep timing. */
  walked = 0;
  moving = false;
  running = false;
  /** Collision radius (smaller in the flat at the end). */
  radius = PLAYER_RADIUS;

  /** Velocity lent by a moving walkway, eased on and off. */
  private drift: Vec2 = { x: 0, z: 0 };

  private keys = new Set<string>();
  /** The on-screen stick, on phones. */
  touch: TouchInput | null = null;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.target) return;
      this.turn(e.movementX * MOUSE_SENS, -e.movementY * MOUSE_SENS);
    });
  }

  /** Look around by these angles (radians); pitch stays within ±80°. */
  turn(dyaw: number, dpitch: number): void {
    this.yaw += dyaw;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + dpitch));
  }

  place(pos: Vec2, yaw: number): void {
    this.pos = { ...pos };
    this.yaw = yaw;
    this.pitch = 0;
    this.drift = { x: 0, z: 0 };
  }

  get forward(): Vec2 {
    return { x: Math.sin(this.yaw), z: -Math.cos(this.yaw) };
  }

  /** Carry the player along at velocity v (a moving walkway; null = still floor). Not walking: no footsteps. */
  carry(dt: number, v: Vec2 | null, blocked: (cx: number, cz: number) => boolean, grid: Grid<Uint8Array>): void {
    const k = Math.min(1, dt * 6);
    this.drift.x += ((v?.x ?? 0) - this.drift.x) * k;
    this.drift.z += ((v?.z ?? 0) - this.drift.z) * k;
    if (Math.hypot(this.drift.x, this.drift.z) < 0.01) return;
    this.pos.x += this.drift.x * dt;
    this.pos.z += this.drift.z * dt;
    resolveCollision(this.pos, this.radius, blocked, grid);
  }

  update(dt: number, blocked: (cx: number, cz: number) => boolean, grid: Grid<Uint8Array>): void {
    const k = this.keys;
    let f = 0;
    let s = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) s += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) s -= 1;
    let run = k.has('ShiftLeft') || k.has('ShiftRight');
    // The stick: its tilt sets the speed (up to walking), pushed out to the outer ring it runs.
    const t = this.touch;
    let tilt = 1;
    if (t && (t.f !== 0 || t.s !== 0) && f === 0 && s === 0) {
      f = t.f;
      s = t.s;
      run = t.run;
      tilt = t.run ? 1 : Math.min(1, Math.hypot(f, s));
    }
    this.moving = f !== 0 || s !== 0;
    if (!this.moving) return;
    const len = Math.hypot(f, s) / tilt;
    this.running = run;
    const speed = this.running ? RUN_SPEED : WALK_SPEED;
    const fw = this.forward;
    const right = { x: Math.cos(this.yaw), z: Math.sin(this.yaw) };
    const dx = ((fw.x * f + right.x * s) / len) * speed * dt;
    const dz = ((fw.z * f + right.z * s) / len) * speed * dt;
    const before = { ...this.pos };
    this.pos.x += dx;
    this.pos.z += dz;
    resolveCollision(this.pos, this.radius, blocked, grid);
    this.walked += Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
  }
}

/** Push a circle out of every blocked cell it overlaps. */
export function resolveCollision(
  p: Vec2,
  r: number,
  blocked: (cx: number, cz: number) => boolean,
  grid: Grid<Uint8Array>,
): void {
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    const x0 = grid.cx(p.x - r);
    const x1 = grid.cx(p.x + r);
    const z0 = grid.cz(p.z - r);
    const z1 = grid.cz(p.z + r);
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        if (!blocked(cx, cz)) continue;
        const bx0 = grid.ox + cx * grid.cell;
        const bz0 = grid.oz + cz * grid.cell;
        const nx = Math.max(bx0, Math.min(p.x, bx0 + grid.cell));
        const nz = Math.max(bz0, Math.min(p.z, bz0 + grid.cell));
        let ddx = p.x - nx;
        let ddz = p.z - nz;
        const d2 = ddx * ddx + ddz * ddz;
        if (d2 >= r * r) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-6) {
          // Centre inside the cell: push out along the shallowest axis.
          const ex = [p.x - bx0, bx0 + grid.cell - p.x];
          const ez = [p.z - bz0, bz0 + grid.cell - p.z];
          const m = Math.min(...ex, ...ez);
          ddx = m === ex[0] ? -1 : m === ex[1] ? 1 : 0;
          ddz = ddx !== 0 ? 0 : m === ez[0] ? -1 : 1;
          d = 0;
          p.x += ddx * (r + m);
          p.z += ddz * (r + m);
        } else {
          const push = r - d;
          p.x += (ddx / d) * push;
          p.z += (ddz / d) * push;
        }
        moved = true;
      }
    if (!moved) break;
  }
}
