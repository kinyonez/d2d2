import * as THREE from 'three';
import { Rng } from '../core/rng';
import type { Vec2 } from '../gen/types';
import type { Batch } from './batch';
import { STICKERS, STICKER_COLS, STICKER_ROWS } from './spaceportTextures';

/**
 * The machine under the clean space port's white skin, shown only a little: moulded covers with
 * narrow joints (the textures of spaceportTextures.ts: panelSheet), small labels near their corners,
 * and here and there a slot between two covers with a piston, a rod and a cable behind it.
 */

/** Columns of covers in a panel sheet. */
export const PANEL_COLS = 8;

/** Give a lathe piece (see spaceportBuilder: lathe) panel UVs: u from its angle, v from its height. */
export function lathePanelUv(g: THREE.BufferGeometry, a0: number, a1: number, rows: number, uAt: (a: number) => number, vAt: (y: number) => number) {
  const pos = g.attributes.position;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const segs = pos.count / rows - 1;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, uAt(a1 - (Math.floor(i / rows) / segs) * (a1 - a0)) / PANEL_COLS, vAt(pos.getY(i)));
  return g;
}

/** Arc length along a (radius, height) profile at height y, as a share of the whole. */
export function arcShare(profile: [number, number][]): (y: number) => number {
  const at = [0];
  for (let i = 1; i < profile.length; i++) at.push(at[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  const total = at[at.length - 1];
  return (y) => {
    for (let i = 1; i < profile.length; i++) {
      const [ya, yb] = [profile[i - 1][1], profile[i][1]];
      if (y <= yb || i === profile.length - 1) return (at[i - 1] + (at[i] - at[i - 1]) * Math.max(0, Math.min(1, (y - ya) / (yb - ya || 1)))) / total;
    }
    return 1;
  };
}

/** A label from the sheet, its height `h` metres, centred at `c`, height y, facing `dir`. */
export function sticker(kind: number, c: Vec2, y: number, dir: Vec2, h: number): THREE.BufferGeometry {
  const s = STICKERS[kind];
  const g = new THREE.PlaneGeometry((h * s.w) / s.h, h);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const col = kind % STICKER_COLS;
  const row = Math.floor(kind / STICKER_COLS);
  // (Labels are drawn in the middle of their 64 px cells.)
  for (let i = 0; i < uv.count; i++) {
    const u = (32 + (uv.getX(i) - 0.5) * s.w) / 64;
    const v = (32 + (uv.getY(i) - 0.5) * s.h) / 64;
    uv.setXY(i, (col + u) / STICKER_COLS, (STICKER_ROWS - 1 - row + v) / STICKER_ROWS);
  }
  return g.rotateY(Math.atan2(dir.x, dir.z)).translate(c.x, y, c.z);
}

/**
 * What shows through a slot w wide, y0..y1 high, its back wall centred at `back` and `depth` behind
 * the face, looking out along `dir`: rods and a piston between two brackets, a cable, a tiny lamp.
 */
export function slotWorks(batch: Batch, paint: THREE.Material, glow: THREE.Material, back: Vec2, dir: Vec2, w: number, y0: number, y1: number, depth: number, rng: Rng) {
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(dir.z, 0, -dir.x), new THREE.Vector3(0, 1, 0), new THREE.Vector3(dir.x, 0, dir.z)).setPosition(back.x, y0, back.z);
  const H = y1 - y0;
  const add = (g: THREE.BufferGeometry, hex: number, mat = paint) => batch.add(mat, g.applyMatrix4(m), hex);
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
  const pipe = (x: number, z: number, ya: number, yb: number, r: number) => new THREE.CylinderGeometry(r, r, yb - ya, 8, 1, true).translate(x, (ya + yb) / 2, z);
  add(new THREE.PlaneGeometry(w, H).translate(0, H / 2, 0.012), 0x4a525c);
  const z = depth * 0.45;
  const side = rng.chance(0.5) ? 1 : -1;
  // The piston: a bright rod in a white sleeve.
  const px = side * w * 0.16;
  const split = H * rng.range(0.42, 0.58);
  add(pipe(px, z, 0, H, 0.011), 0xaab2bc);
  add(pipe(px, z, 0, split, 0.024), 0xe8ebee);
  add(pipe(px, z, split - 0.03, split, 0.028), 0x78828e);
  // A thin rod and a cable beside it.
  add(pipe(px - side * w * 0.36, z * 0.7, 0, H, 0.007), 0x9aa4b0);
  add(pipe(px - side * w * 0.56, z * 0.8, 0, H, 0.008), rng.pick([0xe8742a, 0x2a6ad8, 0x2a2e34]));
  // Brackets across, each with a pair of bolts.
  for (const y of [H * 0.17, H * 0.83]) {
    add(box(0, y, z * 0.75, w, 0.045, depth * 0.5), 0x8a949f);
    for (const s of [-1, 1]) add(box(s * w * 0.3, y, z * 0.75 + depth * 0.25 + 0.004, 0.014, 0.014, 0.008), 0x3a424c);
  }
  add(box(-side * w * 0.3, H * 0.83 - 0.06, z + 0.02, 0.016, 0.016, 0.012), 0x6ac8ff, glow);
}
