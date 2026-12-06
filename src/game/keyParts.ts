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
  { metal: 0x7a4a5a, glow: 0xffe040 }, // garnet / yellow
  { metal: 0x4a6a5a, glow: 0xa060ff }, // verdigris / violet
  { metal: 0xa0a0a8, glow: 0x30ffd0 }, // pewter / teal
  { metal: 0xb08850, glow: 0xff6060 }, // brass / coral
];

export interface KeyDesign {
  palette: Palette;
  handle: number;
  shaft: number;
  bit: number;
  seed: number;
}

export const HANDLE_VARIANTS = 10;
export const SHAFT_VARIANTS = 10;
export const BIT_VARIANTS = 10;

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
    case 4: {
      // Clover: three small rings
      const rr = r * 0.55;
      for (const [x, y] of [
        [-rr, rr * 0.9],
        [rr, rr * 0.9],
        [0, rr * 2.4],
      ])
        g.add(mesh(new THREE.TorusGeometry(rr, rr * 0.25, 5, 12), metal, x, 0.05 + y));
      g.add(mesh(new THREE.SphereGeometry(rr * 0.35, 6, 4), glow, 0, 0.05 + rr * 1.4));
      break;
    }
    case 5: {
      // Diamond frame: a square ring stood on its corner
      const frame = mesh(new THREE.TorusGeometry(r, r * 0.18, 4, 4), metal, 0, 0.05 + r * 1.05);
      g.add(frame);
      g.add(mesh(new THREE.OctahedronGeometry(r * 0.3, 0), glow, 0, 0.05 + r * 1.05));
      break;
    }
    case 6: {
      // Wings: two swept blades off a hub
      g.add(mesh(new THREE.SphereGeometry(r * 0.35, 6, 4), metal, 0, 0.05 + r * 0.5));
      for (const s of [-1, 1]) {
        const blade = mesh(new THREE.BoxGeometry(r * 1.3, r * 0.35, 0.025), metal, s * r * 0.7, 0.05 + r * 0.9);
        blade.rotation.z = s * 0.5;
        g.add(blade);
        const edge = mesh(new THREE.BoxGeometry(r * 1.1, 0.012, 0.03), glow, s * r * 0.75, 0.05 + r * 1.05);
        edge.rotation.z = s * 0.5;
        g.add(edge);
      }
      break;
    }
    case 7: {
      // Star: five points round a glowing centre
      const pts = 5;
      for (let i = 0; i < pts; i++) {
        const a = (i / pts) * Math.PI * 2;
        const ray = mesh(new THREE.ConeGeometry(r * 0.28, r * 0.9, 4), metal, Math.sin(a) * r * 0.55, 0.05 + r + Math.cos(a) * r * 0.55);
        ray.rotation.z = -a;
        g.add(ray);
      }
      const core = mesh(new THREE.CylinderGeometry(r * 0.32, r * 0.32, 0.05, 8), glow, 0, 0.05 + r);
      core.rotation.x = Math.PI / 2;
      g.add(core);
      break;
    }
    case 8: {
      // Caged orb: two crossed rings round a glowing sphere
      g.add(mesh(new THREE.SphereGeometry(r * 0.45, 8, 6), glow, 0, 0.05 + r));
      g.add(mesh(new THREE.TorusGeometry(r * 0.8, r * 0.08, 4, 16), metal, 0, 0.05 + r));
      const ring2 = mesh(new THREE.TorusGeometry(r * 0.8, r * 0.08, 4, 16), metal, 0, 0.05 + r);
      ring2.rotation.y = Math.PI / 2;
      g.add(ring2);
      break;
    }
    default: {
      // Crescent: a broken ring with a glowing bead in the gap
      const arc = mesh(new THREE.TorusGeometry(r, r * 0.2, 5, 14, Math.PI * 1.6), metal, 0, 0.05 + r);
      arc.rotation.z = -Math.PI * 0.3 + Math.PI / 2;
      g.add(arc);
      g.add(mesh(new THREE.SphereGeometry(r * 0.22, 6, 4), glow, 0, 0.05 + r * 2));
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
    case 3: {
      // Twisted bar
      const segs = 6;
      for (let i = 0; i < segs; i++) {
        const s = mesh(new THREE.BoxGeometry(t * 2, SHAFT_LEN / segs, t * 2), metal, 0, -(i + 0.5) * (SHAFT_LEN / segs));
        s.rotation.y = (i / segs) * Math.PI;
        g.add(s);
      }
      g.add(mesh(new THREE.SphereGeometry(t * 1.2, 6, 4), glow, 0, -SHAFT_LEN * 0.15));
      break;
    }
    case 4:
      // Tapered spike
      g.add(mesh(new THREE.CylinderGeometry(t * 1.4, t * 0.6, SHAFT_LEN, 6), metal, 0, mid));
      g.add(mesh(new THREE.CylinderGeometry(t * 1.6, t * 1.6, 0.012, 6), glow, 0, -SHAFT_LEN * 0.12));
      break;
    case 5:
      // Twin rods with a glowing rung
      for (const x of [-t, t]) g.add(mesh(new THREE.CylinderGeometry(t * 0.55, t * 0.55, SHAFT_LEN, 6), metal, x, mid));
      g.add(mesh(new THREE.BoxGeometry(t * 3, 0.012, t), glow, 0, mid));
      break;
    case 6: {
      // Ribbed
      g.add(mesh(new THREE.CylinderGeometry(t * 0.8, t * 0.8, SHAFT_LEN, 6), metal, 0, mid));
      const ribs = 7;
      for (let i = 1; i <= ribs; i++) g.add(mesh(new THREE.TorusGeometry(t * 1.05, t * 0.25, 3, 8), metal, 0, -(i / (ribs + 1)) * SHAFT_LEN, 0));
      g.children.slice(-ribs).forEach((c) => (c.rotation.x = Math.PI / 2));
      g.add(mesh(new THREE.BoxGeometry(0.006, SHAFT_LEN * 0.9, 0.006), glow, t * 0.85, mid));
      break;
    }
    case 7: {
      // Helix of wire round a thin core
      g.add(mesh(new THREE.CylinderGeometry(t * 0.4, t * 0.4, SHAFT_LEN, 5), glow, 0, mid));
      const n = 14;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 4;
        g.add(mesh(new THREE.BoxGeometry(t * 0.7, SHAFT_LEN / n + 0.004, t * 0.7), metal, Math.cos(a) * t, -(i + 0.5) * (SHAFT_LEN / n), Math.sin(a) * t));
      }
      break;
    }
    case 8: {
      // Segmented hex with glowing gaps
      const segs = 4;
      const len = SHAFT_LEN / segs;
      for (let i = 0; i < segs; i++) {
        g.add(mesh(new THREE.CylinderGeometry(t * 1.1, t * 1.1, len - 0.014, 6), metal, 0, -(i + 0.5) * len));
        if (i) g.add(mesh(new THREE.CylinderGeometry(t * 0.7, t * 0.7, 0.016, 6), glow, 0, -i * len));
      }
      break;
    }
    default:
      // Flat blade with a fuller
      g.add(mesh(new THREE.BoxGeometry(t * 2.6, SHAFT_LEN, t * 0.7), metal, 0, mid));
      g.add(mesh(new THREE.BoxGeometry(t * 0.6, SHAFT_LEN * 0.85, t * 0.8), glow, 0, mid));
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
    case 3: {
      // Wards: an L with a hook
      g.add(mesh(new THREE.BoxGeometry(w, 0.025, 0.02), metal, w / 2, top - 0.0125));
      g.add(mesh(new THREE.BoxGeometry(0.025, h, 0.02), metal, w - 0.0125, top - h / 2));
      g.add(mesh(new THREE.BoxGeometry(w * 0.6, 0.025, 0.02), metal, w - w * 0.3, top - h + 0.0125));
      g.add(mesh(new THREE.BoxGeometry(0.01, h * 0.8, 0.024), glow, w - 0.0125, top - h / 2));
      break;
    }
    case 4: {
      // Cross wards
      g.add(mesh(new THREE.BoxGeometry(w * 1.6, 0.024, 0.02), metal, 0, top - h * 0.45));
      g.add(mesh(new THREE.BoxGeometry(0.024, h, 0.02), metal, 0, top - h / 2));
      g.add(mesh(new THREE.BoxGeometry(0.03, 0.03, 0.026), glow, 0, top - h * 0.45));
      break;
    }
    case 5: {
      // Pin tumbler barrel
      g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, h, 8), metal, 0, top - h / 2));
      const pins = rng.int(3, 5);
      for (let i = 0; i < pins; i++)
        g.add(mesh(new THREE.BoxGeometry(0.012, 0.012, 0.03 + rng.range(0.01, 0.04)), i === 0 ? glow : metal, 0, top - (i + 0.5) * (h / pins), 0.03));
      break;
    }
    case 6: {
      // Skeleton bit: a plate with a round hole
      g.add(mesh(new THREE.TorusGeometry(w * 0.4, w * 0.16, 4, 10), metal, w * 0.45, top - h * 0.5));
      g.add(mesh(new THREE.BoxGeometry(w * 0.3, 0.02, 0.02), metal, w * 0.12, top - h * 0.5));
      g.add(mesh(new THREE.SphereGeometry(w * 0.12, 6, 4), glow, w * 0.45, top - h * 0.5));
      break;
    }
    case 7: {
      // Saw teeth
      const n = rng.int(3, 5);
      for (let i = 0; i < n; i++) {
        const tooth = mesh(new THREE.ConeGeometry(0.02, w, 3), metal, w / 2, top - (i + 0.5) * (h / n));
        tooth.rotation.z = -Math.PI / 2;
        g.add(tooth);
      }
      g.add(mesh(new THREE.BoxGeometry(0.012, h, 0.024), glow, 0.006, top - h / 2));
      break;
    }
    case 8: {
      // Blade: a long prism with a glowing edge
      const blade = mesh(new THREE.CylinderGeometry(0.0, w * 0.35, h * 1.4, 3), metal, 0, top - h * 0.7);
      blade.rotation.y = Math.PI / 6;
      g.add(blade);
      g.add(mesh(new THREE.BoxGeometry(0.008, h * 1.1, 0.008), glow, 0, top - h * 0.6, w * 0.18));
      break;
    }
    default: {
      // Tube bit with notches round it
      g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, h, 10, 1, true), metal, 0, top - h / 2));
      const n = rng.int(3, 6);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        g.add(mesh(new THREE.BoxGeometry(0.014, h * rng.range(0.3, 0.7), 0.014), metal, Math.cos(a) * 0.04, top - h * 0.4, Math.sin(a) * 0.04));
      }
      g.add(mesh(new THREE.TorusGeometry(0.035, 0.006, 3, 10), glow, 0, top - h + 0.01));
      g.children[g.children.length - 1].rotation.x = Math.PI / 2;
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
