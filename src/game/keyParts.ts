import * as THREE from 'three';
import { Rng } from '../core/rng';
import type { KeyPart } from '../gen/types';

/**
 * Procedural key parts (design memo: 鍵パーツ). Shape variant × dimensions × colour from a seed.
 * Every part shares the joint standard: the key axis is +y up, the handle sits above y=0 with its
 * socket at y=0, the shaft runs from y=0 down to y=-SHAFT_LEN, and the bit hangs off the shaft's lower end.
 */

export const SOCKET_RADIUS = 0.025;
export const SHAFT_LEN = 0.42;

interface Palette {
  metal: number;
  glow: number;
}

const PALETTES: Palette[] = [
  { metal: 0xc8a85a, glow: 0x40e8ff }, // gold / cyan
  { metal: 0xb8bcc8, glow: 0xff40c0 }, // silver / magenta
  { metal: 0x9a6a3a, glow: 0x60ff80 }, // bronze / green
  { metal: 0x5a6a8a, glow: 0xffa030 }, // blue steel / amber
  { metal: 0x303038, glow: 0xff3040 }, // black iron / red
  { metal: 0xe8e4dc, glow: 0x4080ff }, // white / blue
];

export interface KeyDesign {
  palette: Palette;
  handle: number;
  shaft: number;
  bit: number;
  seed: number;
}

export const HANDLE_VARIANTS = 5;
export const SHAFT_VARIANTS = 4;
export const BIT_VARIANTS = 4;

export function designKey(seed: number): KeyDesign {
  const rng = new Rng(seed);
  return {
    palette: rng.pick(PALETTES),
    handle: rng.int(0, HANDLE_VARIANTS - 1),
    shaft: rng.int(0, SHAFT_VARIANTS - 1),
    bit: rng.int(0, BIT_VARIANTS - 1),
    seed,
  };
}

function materials(p: Palette) {
  return {
    metal: new THREE.MeshLambertMaterial({ color: p.metal }),
    glow: new THREE.MeshBasicMaterial({ color: p.glow }),
  };
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

function buildHandle(d: KeyDesign, rng: Rng): THREE.Group {
  const g = new THREE.Group();
  const { metal, glow } = materials(d.palette);
  const r = rng.range(0.1, 0.14);
  g.add(mesh(new THREE.CylinderGeometry(SOCKET_RADIUS * 1.6, SOCKET_RADIUS * 1.6, 0.05, 8), metal, 0, 0.025));
  switch (d.handle) {
    case 0: {
      // Ring
      g.add(mesh(new THREE.TorusGeometry(r, r * 0.22, 6, 16), metal, 0, 0.05 + r));
      g.add(mesh(new THREE.TorusGeometry(r, r * 0.05, 4, 16), glow, 0, 0.05 + r, r * 0.2));
      break;
    }
    case 1: {
      // Gear
      const disc = mesh(new THREE.CylinderGeometry(r, r, 0.04, 12), metal, 0, 0.05 + r);
      disc.rotation.x = Math.PI / 2;
      g.add(disc);
      const teeth = rng.int(6, 10);
      for (let i = 0; i < teeth; i++) {
        const a = (i / teeth) * Math.PI * 2;
        const t = mesh(new THREE.BoxGeometry(0.04, 0.05, 0.04), metal, Math.sin(a) * r * 1.1, 0.05 + r + Math.cos(a) * r * 1.1);
        t.rotation.z = -a;
        g.add(t);
      }
      g.add(mesh(new THREE.TorusGeometry(r * 0.5, r * 0.06, 4, 12), glow, 0, 0.05 + r, 0.025));
      break;
    }
    case 2: {
      // Crystal
      const c = mesh(new THREE.OctahedronGeometry(r * 1.1, 0), glow, 0, 0.05 + r * 1.1);
      c.scale.set(0.7, 1.2, 0.7);
      g.add(c);
      const collar = mesh(new THREE.TorusGeometry(r * 0.45, r * 0.12, 4, 8), metal, 0, 0.06);
      collar.rotation.x = Math.PI / 2;
      g.add(collar);
      break;
    }
    case 3: {
      // Emblem: hexagonal plate with a glowing core
      const plate = mesh(new THREE.CylinderGeometry(r, r, 0.03, 6), metal, 0, 0.05 + r);
      plate.rotation.x = Math.PI / 2;
      g.add(plate);
      const core = mesh(new THREE.CylinderGeometry(r * 0.35, r * 0.35, 0.04, 6), glow, 0, 0.05 + r);
      core.rotation.x = Math.PI / 2;
      g.add(core);
      break;
    }
    default: {
      // Clover: three small rings
      const rr = r * 0.55;
      for (const [x, y] of [
        [-rr, rr * 0.9],
        [rr, rr * 0.9],
        [0, rr * 2.4],
      ])
        g.add(mesh(new THREE.TorusGeometry(rr, rr * 0.25, 5, 12), metal, x, 0.05 + y));
      g.add(mesh(new THREE.SphereGeometry(rr * 0.35, 6, 4), glow, 0, 0.05 + rr * 1.4));
    }
  }
  return g;
}

function buildShaft(d: KeyDesign, rng: Rng): THREE.Group {
  const g = new THREE.Group();
  const { metal, glow } = materials(d.palette);
  const t = rng.range(0.022, 0.034);
  const mid = -SHAFT_LEN / 2;
  switch (d.shaft) {
    case 0:
      g.add(mesh(new THREE.CylinderGeometry(t, t, SHAFT_LEN, 8), metal, 0, mid));
      g.add(mesh(new THREE.BoxGeometry(0.006, SHAFT_LEN * 0.8, 0.006), glow, 0, mid, t));
      break;
    case 1: {
      g.add(mesh(new THREE.CylinderGeometry(t * 0.8, t * 0.8, SHAFT_LEN, 8), metal, 0, mid));
      const nodes = rng.int(2, 4);
      for (let i = 1; i <= nodes; i++)
        g.add(mesh(new THREE.CylinderGeometry(t * 1.5, t * 1.5, 0.025, 8), i === 1 ? glow : metal, 0, -(i / (nodes + 1)) * SHAFT_LEN));
      break;
    }
    case 2:
      g.add(mesh(new THREE.BoxGeometry(t * 2, SHAFT_LEN, t * 2), metal, 0, mid));
      g.add(mesh(new THREE.BoxGeometry(t * 0.5, SHAFT_LEN * 0.9, 0.004), glow, 0, mid, t + 0.002));
      break;
    default: {
      // Twisted bar
      const segs = 6;
      for (let i = 0; i < segs; i++) {
        const s = mesh(new THREE.BoxGeometry(t * 2, SHAFT_LEN / segs, t * 2), metal, 0, -(i + 0.5) * (SHAFT_LEN / segs));
        s.rotation.y = (i / segs) * Math.PI;
        g.add(s);
      }
      g.add(mesh(new THREE.SphereGeometry(t * 1.2, 6, 4), glow, 0, -SHAFT_LEN * 0.15));
    }
  }
  return g;
}

function buildBit(d: KeyDesign, rng: Rng): THREE.Group {
  const g = new THREE.Group();
  const { metal, glow } = materials(d.palette);
  const top = -SHAFT_LEN + 0.02;
  const h = 0.11;
  const w = rng.range(0.07, 0.11);
  switch (d.bit) {
    case 0: {
      // Comb teeth
      const n = rng.int(3, 5);
      for (let i = 0; i < n; i++) {
        const len = w * rng.range(0.4, 1);
        g.add(mesh(new THREE.BoxGeometry(len, h / n - 0.006, 0.02), metal, len / 2, top - (i + 0.5) * (h / n)));
      }
      g.add(mesh(new THREE.BoxGeometry(0.015, h, 0.024), glow, 0.005, top - h / 2));
      break;
    }
    case 1: {
      // Flag with notches
      g.add(mesh(new THREE.BoxGeometry(w, h, 0.02), metal, w / 2, top - h / 2));
      const notches = rng.int(1, 3);
      for (let i = 0; i < notches; i++)
        g.add(mesh(new THREE.BoxGeometry(0.02, 0.02, 0.022), glow, w * rng.range(0.3, 0.9), top - h * rng.range(0.2, 0.8)));
      break;
    }
    case 2: {
      // Double-sided
      for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(w * 0.8, h * 0.7, 0.02), metal, (s * w * 0.8) / 2, top - h * 0.4));
      g.add(mesh(new THREE.BoxGeometry(w * 1.7, 0.01, 0.024), glow, 0, top - h * 0.4));
      break;
    }
    default: {
      // Wards: an L with a hook
      g.add(mesh(new THREE.BoxGeometry(w, 0.025, 0.02), metal, w / 2, top - 0.0125));
      g.add(mesh(new THREE.BoxGeometry(0.025, h, 0.02), metal, w - 0.0125, top - h / 2));
      g.add(mesh(new THREE.BoxGeometry(w * 0.6, 0.025, 0.02), metal, w - w * 0.3, top - h + 0.0125));
      g.add(mesh(new THREE.BoxGeometry(0.01, h * 0.8, 0.024), glow, w - 0.0125, top - h / 2));
    }
  }
  // The bit meets the shaft's lower end.
  g.add(mesh(new THREE.CylinderGeometry(SOCKET_RADIUS, SOCKET_RADIUS, 0.03, 8), metal, 0, -SHAFT_LEN));
  return g;
}

/** One part in its joint-standard position (not centred). */
export function buildPart(d: KeyDesign, part: KeyPart): THREE.Group {
  const rng = new Rng(d.seed).fork(part);
  if (part === 'handle') return buildHandle(d, rng);
  if (part === 'shaft') return buildShaft(d, rng);
  return buildBit(d, rng);
}

/** The assembled key: all three parts in place. */
export function buildKey(d: KeyDesign): THREE.Group {
  const g = new THREE.Group();
  g.add(buildPart(d, 'handle'), buildPart(d, 'shaft'), buildPart(d, 'bit'));
  return g;
}

/** Wrap an object so its bounding-box centre sits at the origin (for display and spinning). */
export function centred(obj: THREE.Object3D): THREE.Group {
  const box = new THREE.Box3().setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3());
  obj.position.sub(c);
  const g = new THREE.Group();
  g.add(obj);
  return g;
}
