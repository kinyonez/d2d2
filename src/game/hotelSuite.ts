import * as THREE from 'three';
import { Rng } from '../core/rng';
import { SUITE, faceToWorld, localRect, roomToWorld, suiteStairHeight, type HotelExtra, type HotelItem, type HotelSuite } from '../gen/hotel';
import type { StageLayout, Vec2 } from '../gen/types';
import type { Batch } from './batch';
import { glassBlock, memphisPrint, palmPrint } from './hotelTextures';
import { decal } from './ps1';

/**
 * The Miami suite (gen/hotel.ts SUITE) in 3D: a 1980s maisonette, synthetic and spotless. White
 * lacquer, pink marble, glass and gold; a two-storey glass bay out over the terrace; a loft bedroom
 * behind a glass balustrade lined with planters; a white spiral stair with a gold handrail; a sunken
 * conversation pit with a curved sofa round a glass table; a jacuzzi set in a stepped deck of the
 * floor's own stone; a mirrored bar and backlit glass blocks under the loft; palms everywhere, pink
 * neon along the top of the walls and under the pit's lips, a crystal chandelier in the void.
 */

export interface SuiteKit {
  batch: Batch;
  group: THREE.Group;
  track: <T extends { dispose(): void }>(x: T) => T;
  paint: THREE.Material;
  glow: THREE.Material;
  paintDecal: THREE.Material;
  /** Double-sided, vertex-coloured: leaves and the hand-built shapes. */
  leafMat: THREE.Material;
  /** The room's own floor (stone slabs): the pit's steps and the jacuzzi deck are of it. */
  floorMat: THREE.Material;
  /** Plain polished stone (the hotel's marble is the palace's chequerboard). */
  stoneMat: THREE.Material;
  glass: THREE.Material;
  tableGlass: THREE.Material;
  mapped: (tex: THREE.Texture) => THREE.Material;
  glowMapped: (tex: THREE.Texture) => THREE.Material;
  screens: THREE.Material[];
  palm: (c: Vec2, y: number, h: number, rng: Rng) => void;
}

const LACQUER = 0xfbf8f2;
const GOLD = 0xd4b060;
const PINK_MARBLE = 0xf6cfd2;
/** Indirect light from strips hidden under lips (the pit's steps, the jacuzzi deck, the bar top). */
const WASH = 0xffb070;
const SOFA = 0xfbf8f2;
/** The stone nosings on the pit's and the jacuzzi's lips (the floor's slabs, plain). */
const NOSING = 0xe8e0d6;
/** Where the stair's outer balustrade ends (degrees): clear of the way off at the top. */
const STAIR_RAIL_END = 222;

/** The wall above the rest of the floor (H to 2H) round the suite, for the hotel's wall mesh. */
export function suiteShell(extra: HotelExtra): THREE.BufferGeometry[] {
  const s = extra.suite!;
  const H = extra.params.height;
  const W = s.width;
  const D = s.depth;
  const LB = (u0: number, u1: number, y0: number, y1: number, v0: number, v1: number) => {
    const r = localRect(s, u0, u1, v0, v1);
    return new THREE.BoxGeometry(r.x1 - r.x0, y1 - y0, r.z1 - r.z0).translate((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2);
  };
  const w = s.window;
  return [
    LB(-0.5, W + 0.5, H, 2 * H, -0.5, 0),
    LB(-0.5, 0, H, 2 * H, 0, D + 0.5),
    LB(W, W + 0.5, H, 2 * H, 0, D + 0.5),
    LB(0, w.u0, H, 2 * H, D, D + 0.5),
    LB(w.u1, W, H, 2 * H, D, D + 0.5),
    LB(w.u0, w.u1, w.head, 2 * H, D, D + 0.5),
    // Under the loft: the bathroom and closets, one solid block whose top is the loft floor.
    LB(SUITE.loftU, W, 0, H, 0, SUITE.loftV),
  ];
}

export function buildSuite(extra: HotelExtra, k: SuiteKit): void {
  const s: HotelSuite = extra.suite!;
  const H = extra.params.height;
  const H2 = 2 * H;
  const W = s.width;
  const D = s.depth;
  const { batch, paint, glow, paintDecal, leafMat, stoneMat: marbleMat } = k;
  const rng = new Rng(s.seed);
  const LB = (u0: number, u1: number, y0: number, y1: number, v0: number, v1: number) => {
    const r = localRect(s, u0, u1, v0, v1);
    return new THREE.BoxGeometry(r.x1 - r.x0, y1 - y0, r.z1 - r.z0).translate((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2);
  };
  const at = (u: number, v: number) => roomToWorld(s, u, v);
  const dir = (f: HotelItem['face']) => faceToWorld(s, f);
  const cyl = (u: number, v: number, rt: number, rb: number, y0: number, y1: number, seg = 10) => {
    const c = at(u, v);
    return new THREE.CylinderGeometry(rt, rb, y1 - y0, seg).translate(c.x, (y0 + y1) / 2, c.z);
  };
  const plane = (u: number, v: number, y: number, f: HotelItem['face'], w: number, h: number) => {
    const c = at(u, v);
    const d = dir(f);
    return new THREE.PlaneGeometry(w, h).rotateY(Math.atan2(d.x, d.z)).translate(c.x, y, c.z);
  };
  /** A prism y0…y1 over a ring of local points (any winding; holes optional). */
  const prism = (outer: [number, number][], y0: number, y1: number, hole?: [number, number][]) => {
    const pt = ([u, v]: [number, number]) => {
      const p = at(u, v);
      return new THREE.Vector2(p.x, -p.z);
    };
    const shape = new THREE.Shape(outer.map(pt));
    if (hole) shape.holes.push(new THREE.Path(hole.map(pt)));
    return new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2).translate(0, y0, 0);
  };
  /** Local points of an arc round (cu, cv), angles in degrees (du = r cos, dv = r sin). */
  const arc = (cu: number, cv: number, r: number, t0: number, t1: number, n: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const t = ((t0 + ((t1 - t0) * i) / n) * Math.PI) / 180;
      out.push([cu + r * Math.cos(t), cv + r * Math.sin(t)]);
    }
    return out;
  };
  /** A curved upright strip along an arc, seen from both sides (risers, neon lines). */
  const curtain = (cu: number, cv: number, r: number, t0: number, t1: number, y0: number, y1: number) => {
    const pts = arc(cu, cv, r, t0, t1, Math.max(2, Math.ceil(Math.abs(t1 - t0) / 8))).map(([u, v]) => at(u, v));
    const pos: number[] = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      pos.push(a.x, y0, a.z, b.x, y0, b.z, b.x, y1, b.z, a.x, y0, a.z, b.x, y1, b.z, a.x, y1, a.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  };
  /**
   * Indirect light: added on top of a surface, bright at a hidden source and fading to nothing,
   * so a riser or a counter front reads as washed by a strip tucked under the lip above it.
   */
  // (A decal: it lies a few millimetres off its surface, and vertex snapping would make it flicker.)
  const wash = k.track(decal(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), 2));
  const shade = (g: THREE.BufferGeometry, f: (p: THREE.Vector3) => number, hex: number) => {
    const c = new THREE.Color(hex);
    const pa = g.attributes.position;
    const col = new Float32Array(pa.count * 3);
    const p = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) {
      p.fromBufferAttribute(pa, i);
      // (A fraction just under 0 makes Math.pow NaN, which Math.max lets through and draws black.)
      const v = f(p);
      const t = v > 0 ? Math.min(1, v) : 0;
      col[i * 3] = c.r * t;
      col[i * 3 + 1] = c.g * t;
      col[i * 3 + 2] = c.b * t;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    batch.add(wash, g);
  };
  /** A wash down an upright arc, from y1 (the source) to y0 (dark), several bands for the falloff. */
  const washArc = (cu: number, cv: number, r: number, t0: number, t1: number, y0: number, y1: number) => {
    const n = 4;
    for (let i = 0; i < n; i++) {
      const a = y0 + ((y1 - y0) * i) / n;
      const b = y0 + ((y1 - y0) * (i + 1)) / n;
      shade(curtain(cu, cv, r, t0, t1, a, b), (q) => Math.pow((q.y - y0) / (y1 - y0), 1.6), WASH);
    }
  };
  /** The pool of that light on the floor at the riser's foot: from rA (bright) to rB (dark). */
  const washPool = (cu: number, cv: number, rA: number, rB: number, t0: number, t1: number, y: number, k0: number) => {
    const n = Math.max(2, Math.ceil(Math.abs(t1 - t0) / 8));
    const A = arc(cu, cv, rA, t0, t1, n).map(([u, v]) => at(u, v));
    const B = arc(cu, cv, rB, t0, t1, n).map(([u, v]) => at(u, v));
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color(WASH);
    for (let i = 0; i < n; i++) {
      for (const [p, t] of [
        [A[i], k0],
        [B[i], 0],
        [B[i + 1], 0],
        [A[i], k0],
        [B[i + 1], 0],
        [A[i + 1], k0],
      ] as [Vec2, number][]) {
        pos.push(p.x, y, p.z);
        col.push(c.r * t, c.g * t, c.b * t);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    batch.add(wash, g);
  };
  /** A lamp's own warm light on what is round it (a point light, short reach, no shadows). */
  const lampLight = (u: number, v: number, y: number, intensity: number, reach: number) => {
    const l = new THREE.PointLight(0xffc890, intensity, reach, 1.2);
    const p = at(u, v);
    l.position.set(p.x, y, p.z);
    k.group.add(l);
  };
  /** A tall white planter, soil just under its rim. */
  const planter = (u: number, v: number, y: number, r: number, h: number) => {
    batch.add(paint, cyl(u, v, r, r * 0.82, y, y + h, 14), LACQUER);
    batch.add(paint, cyl(u, v, r * 0.9, r * 0.9, y + h - 0.04, y + h - 0.03, 14), 0x3a2a1e);
  };
  const tri = (pos: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const flush = (pos: number[], color: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    batch.add(leafMat, g, color);
  };
  const stem = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, color: number) => {
    const g = new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), 6);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    batch.add(paint, g, color);
  };
  const GREENS = [0x3f8a3a, 0x4a9a44, 0x356f30, 0x2f7a3e];
  /** Kentia palm: slim stems and arching feathery fronds up high. */
  const tallPalm = (c: Vec2, y: number, h: number, r: Rng) => {
    const stems = h > 3 ? 3 : 2;
    for (let si = 0; si < stems; si++) {
      const hh = h * (si === 0 ? 1 : r.range(0.62, 0.85));
      const lean = r.range(0, Math.PI * 2);
      const base = new THREE.Vector3(c.x + Math.cos(lean) * (si ? 0.08 : 0), y, c.z + Math.sin(lean) * (si ? 0.08 : 0));
      const top = new THREE.Vector3(base.x + Math.cos(lean) * hh * 0.07, y + hh * 0.66, base.z + Math.sin(lean) * hh * 0.07);
      stem(base, top, 0.045, 0.03, 0x6a7a3a);
      const nf = 7;
      for (let f = 0; f < nf; f++) {
        const a = (f / nf) * Math.PI * 2 + r.range(-0.25, 0.25);
        const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
        const L = hh * r.range(0.42, 0.55);
        const rise = hh * r.range(0.22, 0.32);
        const P = (t: number) => top.clone().addScaledVector(out, L * t).add(new THREE.Vector3(0, rise * (1.7 * t - 1.9 * t * t), 0));
        const pos: number[] = [];
        const seg = 8;
        for (let i = 0; i < seg; i++) {
          const p0 = P(i / seg);
          const p1 = P((i + 1) / seg);
          const w = 0.34 * (1 - (i / seg) * 0.65) * Math.min(1, (i + 1) / 2);
          const mid = p0.clone().lerp(p1, 0.5);
          for (const sgn of [-1, 1]) {
            const tip = mid.clone().addScaledVector(side, sgn * w).add(new THREE.Vector3(0, -0.14 * w, 0)).addScaledVector(out, 0.05);
            tri(pos, p0, p1, tip);
          }
        }
        flush(pos, r.pick(GREENS));
      }
    }
  };
  /** Chamaerops (fan palm): a clump of short shaggy stems, each crowned with stiff fans. */
  const fanPalm = (c: Vec2, y: number, h: number, r: Rng) => {
    const stems = r.int(3, 5);
    for (let si = 0; si < stems; si++) {
      const lean = r.range(0, Math.PI * 2);
      const hh = h * r.range(0.45, 0.8);
      const base = new THREE.Vector3(c.x + Math.cos(lean) * 0.06, y, c.z + Math.sin(lean) * 0.06);
      const top = new THREE.Vector3(base.x + Math.cos(lean) * hh * 0.25, y + hh, base.z + Math.sin(lean) * hh * 0.25);
      stem(base, top, 0.07, 0.06, 0x5a4632);
      const leaves = 8;
      for (let f = 0; f < leaves; f++) {
        const a = (f / leaves) * Math.PI * 2 + r.range(-0.3, 0.3);
        const e = r.range(0.15, 1.1);
        const d = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
        const sd = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
        const pe = top.clone().addScaledVector(d, 0.32 * h);
        stem(top, pe, 0.012, 0.01, 0x6a7a3a);
        const R = h * r.range(0.26, 0.34);
        const pos: number[] = [];
        const blades = 12;
        for (let b = 0; b < blades; b++) {
          const f0 = (-0.55 + (1.1 * b) / blades) * Math.PI;
          const f1 = f0 + (1.1 * Math.PI) / blades - 0.05;
          const dir0 = d.clone().multiplyScalar(Math.cos(f0)).addScaledVector(sd, Math.sin(f0));
          const dir1 = d.clone().multiplyScalar(Math.cos(f1)).addScaledVector(sd, Math.sin(f1));
          tri(pos, pe, pe.clone().addScaledVector(dir0, R).add(new THREE.Vector3(0, -0.04, 0)), pe.clone().addScaledVector(dir1, R * 0.96));
        }
        flush(pos, r.pick(GREENS));
      }
    }
  };
  const sector = (cu: number, cv: number, r0: number, r1: number, t0: number, t1: number, y0: number, y1: number) => {
    const n = Math.max(2, Math.ceil(Math.abs(t1 - t0) / 12));
    if (Math.abs(t1 - t0) >= 360) return prism(arc(cu, cv, r1, 0, 360, n).slice(0, -1), y0, y1, r0 > 0 ? arc(cu, cv, r0, 0, 360, n).slice(0, -1) : undefined);
    const inner = r0 > 0 ? arc(cu, cv, r0, t1, t0, n) : [[cu, cv] as [number, number]];
    return prism([...arc(cu, cv, r1, t0, t1, n), ...inner], y0, y1);
  };

  // ---------------------------------------------------------------- shell
  // Loft floor (pale pink carpet) and its white fascia.
  batch.add(paintDecal, LB(SUITE.loftU, W, H, H + 0.004, 0, SUITE.loftV), 0xf4dede);
  batch.add(paint, LB(SUITE.loftU - 0.02, W, H - 0.32, H + 0.02, SUITE.loftV, SUITE.loftV + 0.03), LACQUER);
  batch.add(paint, LB(SUITE.loftU - 0.03, SUITE.loftU, H - 0.32, H + 0.02, 0, SUITE.loftV + 0.03), LACQUER);
  // Skirting round the floor of the void and the entry hall.
  batch.add(paint, LB(0, 0.015, 0, 0.1, 0, D), 0xe8ded4);
  batch.add(paint, LB(W - 0.015, W, 0, 0.1, SUITE.loftV, D), 0xe8ded4);
  batch.add(paint, LB(SUITE.loftU, W, 0, 0.1, SUITE.loftV, SUITE.loftV + 0.015), 0xe8ded4);

  // The door, swung open flat against the side wall.
  batch.add(paint, LB(s.door[0], s.door[0] + 0.04, 0, extra.doorHeight - 0.02, 0.04, 0.98), LACQUER);
  batch.add(paint, LB(s.door[0] + 0.04, s.door[0] + 0.09, 0.95, 0.99, 0.75, 0.88), GOLD);

  // Two-storey glazing: frame, mullions, a transom at the loft's level, glass; sheers at the far end.
  const w = s.window;
  const wv = D + 0.3;
  const frame = 0xf6f6f2;
  batch.add(paint, LB(w.u0, w.u1, w.head - 0.06, w.head, D, D + 0.5), frame);
  batch.add(paint, LB(w.u0, w.u1, 0, 0.05, D - 0.04, D + 0.5), frame);
  batch.add(paint, LB(w.u0, w.u1, H - 0.06, H + 0.06, wv - 0.05, wv + 0.05), frame);
  const bays = 7;
  for (let i = 0; i <= bays; i++) {
    const u = w.u0 + ((w.u1 - w.u0) * i) / bays;
    const a = i === 0 ? u : i === bays ? u - 0.06 : u - 0.03;
    batch.add(paint, LB(a, a + 0.06, 0, w.head, i === 0 || i === bays ? D : wv - 0.05, i === 0 || i === bays ? D + 0.5 : wv + 0.05), frame);
  }
  batch.add(k.glass, plane((w.u0 + w.u1) / 2, wv, w.head / 2, 'v-', w.u1 - w.u0, w.head));
  for (let u = W - 0.95, i = 0; u < W - 0.06; u += 0.1, i++)
    batch.add(paint, LB(u, u + 0.1, 0.02, H2 - 0.2, D - 0.16 + (i % 2) * 0.04, D - 0.08 + (i % 2) * 0.04), 0xf8f5ee);
  batch.add(paint, LB(W - 1.0, W - 0.02, H2 - 0.2, H2 - 0.16, D - 0.14, D - 0.06), 0xd8d4cc);

  // A big Memphis print over the tub chairs, in full view from the pit; a palm-and-sunset poster
  // facing it over the shelf on the far wall; pastel behind the bed on the loft.
  batch.add(paint, LB(0, 0.03, 1.15, 3.25, 5.7, 7.4), GOLD);
  k.group.add(new THREE.Mesh(k.track(plane(0.035, 6.55, 2.2, 'u+', 1.6, 2.0)), k.mapped(memphisPrint(s.seed + 3))));
  batch.add(paint, LB(W - 0.03, W, 1.3, 2.9, 7.95, 10.05), GOLD);
  k.group.add(new THREE.Mesh(k.track(plane(W - 0.035, 9.0, 2.1, 'u-', 2.0, 1.5)), k.mapped(palmPrint(s.seed + 5))));
  batch.add(paintDecal, plane(6.5, 0.004, (H + H2) / 2, 'v+', 4.2, H), rng.pick([0xf4b6c2, 0xc9b8ea, 0x9fdcd4]));

  // Light: recessed spots, and a tiered crystal chandelier over the pit.
  for (const [u, v] of [
    [1.3, 1.2],
    [1.3, 4.5],
    [4.5, 1.6],
    [7.5, 1.6],
    [10.3, 1.6],
    [2.0, 6.0],
    [8.2, 9.0],
    [10.5, 6.2],
    [1.6, 9.0],
    [9.6, 10.9],
    [5.5, 11.3],
  ])
    batch.add(glow, cyl(u, v, 0.09, 0.09, H2 - 0.015, H2, 8), 0xfff6ea);
  const ch = { u: SUITE.pit.u, v: SUITE.pit.v };
  batch.add(paint, cyl(ch.u, ch.v, 0.012, 0.012, H2 - 0.9, H2, 4), 0xd8d8d8);
  batch.add(paint, cyl(ch.u, ch.v, 0.5, 0.5, H2 - 0.95, H2 - 0.9, 16), 0xe4e4e4);
  [0.62, 0.48, 0.34, 0.2].forEach((r, t) => {
    const top = H2 - 0.95 - t * 0.28;
    const n = Math.round(r * 30);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      batch.add(glow, cyl(ch.u + Math.cos(a) * r, ch.v + Math.sin(a) * r, 0.018, 0.018, top - 0.45, top, 4), i % 2 ? 0xfdf4ff : 0xeaf6ff);
    }
  });
  batch.add(glow, new THREE.OctahedronGeometry(0.08, 0).translate(at(ch.u, ch.v).x, H2 - 2.2, at(ch.u, ch.v).z), 0xffffff);

  // ---------------------------------------------------------------- entry hall
  // Console with a marble top, a vase of flowers and a gold-framed mirror; the bathroom's louvred door.
  batch.add(marbleMat, LB(0, 0.45, 0.76, 0.82, 1, 2.5), 0xffffff);
  batch.add(paint, LB(0, 0.4, 0, 0.76, 1.1, 1.3), LACQUER);
  batch.add(paint, LB(0, 0.4, 0, 0.76, 2.2, 2.4), LACQUER);
  const vase = at(0.22, 1.25);
  batch.add(marbleMat, new THREE.CylinderGeometry(0.07, 0.11, 0.34, 8).translate(vase.x, 0.99, vase.z), PINK_MARBLE);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    batch.add(paint, new THREE.IcosahedronGeometry(0.06, 0).translate(vase.x + Math.cos(a) * 0.1, 1.3 + rng.range(-0.04, 0.08), vase.z + Math.sin(a) * 0.1), rng.pick([0xf0506e, 0xffffff, 0xf8a0c0]));
  }
  batch.add(paint, LB(0, 0.02, 1.1, 2.6, 1.05, 2.45), GOLD);
  batch.add(paint, LB(0.02, 0.025, 1.14, 2.56, 1.09, 2.41), 0xc4d8e0);
  const bu = SUITE.loftU;
  batch.add(paint, LB(bu - 0.03, bu, 0, 2.1, 1.5, 2.5), LACQUER);
  for (let y = 0.2; y < 1.9; y += 0.08) batch.add(paint, LB(bu - 0.045, bu - 0.03, y, y + 0.03, 1.6, 2.4), 0xe8e2d8);
  batch.add(paint, LB(bu - 0.1, bu - 0.03, 1.0, 1.03, 1.55, 1.68), GOLD);

  // ---------------------------------------------------------------- under the loft
  // Mirrored bar: a thick marble top far out over a white lacquer body set back under it, a strip
  // under the top's front washing the body; glasses; mirror and shelves behind.
  const fv = SUITE.loftV;
  const bf = fv + 0.3;
  batch.add(paint, LB(3.65, 6.35, 0.08, 0.98, fv, bf), 0xc4b8ac);
  batch.add(paint, LB(3.7, 6.3, 0, 0.08, fv, bf - 0.06), 0xc8c0b4);
  batch.add(marbleMat, LB(3.4, 6.6, 0.98, 1.06, fv, fv + 0.58), PINK_MARBLE);
  batch.add(paint, LB(3.4, 6.6, 0.95, 0.98, fv + 0.5, fv + 0.58), 0xe8d8d6);
  batch.add(glow, LB(3.7, 6.3, 0.935, 0.95, bf + 0.03, bf + 0.06), 0xffe2b8);
  shade(plane(5.0, bf + 0.004, 0.5, 'v+', 2.7, 0.9), (q) => 0.85 * Math.pow((q.y - 0.05) / 0.88, 2.2), WASH);
  for (const u of [3.65, 6.35]) shade(plane(u + (u < 5 ? -0.004 : 0.004), fv + 0.15, 0.5, u < 5 ? 'u-' : 'u+', 0.3, 0.9), (q) => 0.5 * Math.pow((q.y - 0.05) / 0.88, 1.6), WASH);
  {
    // Its pool of light on the floor in front.
    const g = plane(5.0, bf + 0.25, 0.003, 'v+', 2.7, 0.5).rotateX(0);
    const a = at(5.0, bf);
    const n = new THREE.Vector3(dir('v+').x, 0, dir('v+').z);
    const flat = new THREE.PlaneGeometry(2.7, 0.5).rotateX(-Math.PI / 2).rotateY(Math.atan2(n.x, n.z)).translate(a.x + n.x * 0.25, 0.003, a.z + n.z * 0.25);
    g.dispose();
    shade(flat, (q) => 0.35 * (1 - ((q.x - a.x) * n.x + (q.z - a.z) * n.z) / 0.5), WASH);
  }
  for (const u of [3.75, 4.0, 5.2, 6.2]) batch.add(k.tableGlass, cyl(u, fv + 0.35, 0.035, 0.03, 1.06, 1.2, 6));
  batch.add(paint, cyl(4.8, fv + 0.3, 0.09, 0.09, 1.06, 1.18, 8), 0xd8d8d8);
  batch.add(paint, LB(3.4, 6.6, 1.25, 2.85, fv, fv + 0.02), GOLD);
  batch.add(paint, LB(3.45, 6.55, 1.3, 2.8, fv + 0.02, fv + 0.025), 0xb4c8d4);
  for (const y of [1.6, 2.15]) {
    batch.add(k.tableGlass, LB(3.55, 6.45, y, y + 0.02, fv + 0.03, fv + 0.25));
    for (let u = 3.65; u < 6.4; u += rng.range(0.12, 0.22)) {
      const h = rng.range(0.22, 0.34);
      batch.add(paint, cyl(u, fv + 0.13, 0.035, 0.04, y + 0.02, y + 0.02 + h, 6), rng.pick([0x3a7a4a, 0x7a3a2a, 0xe8c880, 0xf0f0f0, 0x6a2a6a, 0xd84a6a]));
    }
  }
  // Backlit glass blocks behind the stair.
  const gb = k.glowMapped(glassBlock());
  const gbTex = (gb as THREE.MeshBasicMaterial).map!;
  gbTex.repeat.set(4 / 1.0, 2.6 / 1.0);
  batch.add(paint, LB(6.95, 11.3, 0.12, 2.92, fv, fv + 0.05), LACQUER);
  k.group.add(new THREE.Mesh(k.track(plane(9.125, fv + 0.055, 1.52, 'v+', 4.25, 2.7)), gb));

  // ---------------------------------------------------------------- loft
  // Planters along the glass balustrade, ferns in them; the glass, with a gold rail on top.
  const troughs: [number, number, number, number][] = [
    [bu, 9.5, 3.02, 3.48],
    [10.5, W, 3.02, 3.48],
    [bu + 0.02, bu + 0.48, 0, 3.02],
  ];
  for (const [u0, u1, v0, v1] of troughs) {
    batch.add(paint, LB(u0, u1, H, H + 0.42, v0, v1), LACQUER);
    batch.add(paint, LB(u0 + 0.04, u1 - 0.04, H + 0.42, H + 0.43, v0 + 0.04, v1 - 0.04), 0x4a3a2a);
    const along = u1 - u0 > v1 - v0;
    const len = along ? u1 - u0 : v1 - v0;
    for (let t = 0.4; t < len - 0.2; t += 0.75) {
      const c = along ? at(u0 + t, (v0 + v1) / 2) : at((u0 + u1) / 2, v0 + t);
      k.palm(c, H + 0.42, rng.range(0.55, 0.85), rng);
    }
  }
  const rail = (u0: number, u1: number, v0: number, v1: number) => {
    batch.add(k.glass, LB(u0, u1, H, H + 1.05, v0, v1));
    const r = localRect(s, u0, u1, v0, v1);
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    batch.add(paint, new THREE.BoxGeometry(Math.max(0.05, r.x1 - r.x0 + 0.02), 0.05, Math.max(0.05, r.z1 - r.z0 + 0.02)).translate(cx, H + 1.07, cz), GOLD);
  };
  rail(bu, 9.5, fv - 0.03, fv);
  rail(10.5, W, fv - 0.03, fv);
  rail(bu, bu + 0.03, 0, fv);
  // Landing: the slab carried out to the stair, glass on its open side.
  const st = SUITE.stair;
  batch.add(paint, LB(st.u, st.u + 1, H - 0.32, H, fv, fv + 0.45), LACQUER);
  batch.add(paintDecal, LB(st.u, st.u + 1, H, H + 0.004, fv - 0.5, fv + 0.45), 0xf4dede);
  rail(st.u + 1, st.u + 1.03, fv, fv + 0.4);

  // Bed: arched padded headboard, white lacquer base, pink satin; nightstands with lamps.
  const satin = rng.pick([0xf4a6c0, 0xf8c8d8, 0xc9b8ea]);
  batch.add(paint, LB(5.4, 7.6, H, H + 1.0, 0, 0.16), LACQUER);
  const hb = at(6.5, 0.08);
  const hbDir = dir('v+');
  batch.add(paint, new THREE.CylinderGeometry(1.1, 1.1, 0.16, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.atan2(hbDir.x, hbDir.z) + Math.PI / 2).translate(hb.x, H + 1.0, hb.z), LACQUER);
  batch.add(paint, LB(5.5, 7.5, H, H + 0.32, 0.16, 2.0), LACQUER);
  batch.add(paint, LB(5.55, 7.45, H + 0.32, H + 0.55, 0.18, 1.96), 0xfbfaf6);
  batch.add(paint, LB(5.5, 7.5, H + 0.5, H + 0.6, 0.6, 2.02), satin);
  batch.add(paint, LB(5.48, 7.52, H + 0.3, H + 0.58, 1.98, 2.02), satin);
  for (const u of [5.65, 6.55]) batch.add(paint, LB(u, u + 0.8, H + 0.55, H + 0.7, 0.22, 0.58), 0xffffff);
  for (const u of [5.25, 7.75]) {
    batch.add(paint, LB(u - 0.24, u + 0.24, H, H + 0.55, 0.02, 0.46), LACQUER);
    batch.add(paint, LB(u - 0.08, u + 0.08, H + 0.33, H + 0.35, 0.46, 0.48), GOLD);
    batch.add(paint, cyl(u, 0.24, 0.04, 0.08, H + 0.55, H + 0.8, 8), PINK_MARBLE);
    batch.add(glow, cyl(u, 0.24, 0.13, 0.17, H + 0.8, H + 1.02, 10), 0xfff4e4);
  }
  // Dresser with a CRT against the end wall, facing the bed; palms in tall white planters at the loft's corners.
  batch.add(paint, LB(W - 0.46, W - 0.02, H, H + 0.75, 0.25, 2.55), LACQUER);
  for (const v of [0.85, 1.95]) batch.add(paint, LB(W - 0.48, W - 0.46, H + 0.5, H + 0.52, v - 0.1, v + 0.1), GOLD);
  batch.add(paint, LB(W - 0.42, W - 0.05, H + 0.75, H + 1.35, 1.0, 1.8), 0x2a2a2e);
  k.batch.addUv(rng.pick(k.screens), plane(W - 0.43, 1.4, H + 1.05, 'u-', 0.62, 0.46));
  planter(3.5, 0.5, H, 0.36, 0.55);
  tallPalm(at(3.5, 0.5), H + 0.55, 2.3, rng);
  planter(10.0, 0.45, H, 0.3, 0.45);
  fanPalm(at(10.0, 0.45), H + 0.45, 1.6, rng);

  // ---------------------------------------------------------------- spiral stair
  // α in degrees from −u towards +v; local du = −r cos α, dv = r sin α.
  const pol = (a: number, r: number): [number, number] => [st.u - r * Math.cos((a * Math.PI) / 180), st.v + r * Math.sin((a * Math.PI) / 180)];
  const wedge = (a0: number, a1: number, r0: number, r1: number, y0: number, y1: number) => {
    const n = Math.max(2, Math.ceil((a1 - a0) / 6));
    const pts: [number, number][] = [];
    for (let i = 0; i <= n; i++) pts.push(pol(a0 + ((a1 - a0) * i) / n, r1));
    for (let i = n; i >= 0; i--) pts.push(pol(a0 + ((a1 - a0) * i) / n, r0));
    return prism(pts, y0, y1);
  };
  const da = (SUITE.a1 - SUITE.a0) / SUITE.steps;
  for (let i = 0; i < SUITE.steps; i++) {
    const top = (H * (i + 1)) / SUITE.steps;
    batch.add(marbleMat, wedge(SUITE.a0 + i * da, SUITE.a0 + (i + 1) * da + 0.5, 0.1, st.r - 0.02, Math.max(0, top - 0.3), top), 0xffffff);
    batch.add(paint, wedge(SUITE.a0 + i * da, SUITE.a0 + i * da + 1.2, 0.12, st.r - 0.02, top - 0.03, top + 0.005), GOLD);
  }
  batch.add(marbleMat, wedge(SUITE.a1, 270, 0.1, st.r - 0.02, H - 0.32, H), 0xffffff);
  batch.add(paintDecal, wedge(SUITE.a1, 270, 0.1, st.r - 0.02, H, H + 0.004), 0xf4dede);
  // Newel with a gold ball; glass on the open radius at the top.
  batch.add(paint, cyl(st.u, st.v, 0.11, 0.11, 0, H + 1.0, 10), LACQUER);
  batch.add(paint, new THREE.SphereGeometry(0.13, 10, 6).translate(at(st.u, st.v).x, H + 1.08, at(st.u, st.v).z), GOLD);
  rail(st.u - 0.015, st.u + 0.015, st.v - st.r, st.v - 0.12);
  // Outer balustrade: a solid white band following the climb, a gold handrail on it.
  const band = (r0: number, r1: number, lo: number, hi: number, a0: number, a1: number, color: number) => {
    const n = Math.ceil((a1 - a0) / 5);
    const pos: number[] = [];
    const P = (a: number, r: number, y: number) => {
      const [u, v] = pol(a, r);
      const p = at(u, v);
      return [p.x, y, p.z];
    };
    const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < n; i++) {
      const aa = a0 + ((a1 - a0) * i) / n;
      const ab = a0 + ((a1 - a0) * (i + 1)) / n;
      const ha = suiteStairHeight(aa, H);
      const hb2 = suiteStairHeight(ab, H);
      quad(P(aa, r1, ha + lo), P(ab, r1, hb2 + lo), P(ab, r1, hb2 + hi), P(aa, r1, ha + hi));
      quad(P(aa, r0, ha + lo), P(aa, r0, ha + hi), P(ab, r0, hb2 + hi), P(ab, r0, hb2 + lo));
      quad(P(aa, r0, ha + hi), P(aa, r1, ha + hi), P(ab, r1, hb2 + hi), P(ab, r0, hb2 + hi));
      quad(P(aa, r0, ha + lo), P(ab, r0, hb2 + lo), P(ab, r1, hb2 + lo), P(aa, r1, ha + lo));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    batch.add(leafMat, g, color);
  };
  // (It stops short of the top: the way off onto the landing crosses the outer edge past α ≈ 228°.)
  band(st.r - 0.06, st.r, -0.32, 0.92, SUITE.a0, STAIR_RAIL_END, LACQUER);
  band(st.r - 0.08, st.r + 0.02, 0.92, 0.97, SUITE.a0, STAIR_RAIL_END, GOLD);
  const endTop = suiteStairHeight(STAIR_RAIL_END, H);
  const [eu, ev] = pol(STAIR_RAIL_END, st.r - 0.04);
  batch.add(paint, cyl(eu, ev, 0.05, 0.05, endTop - 0.32, endTop + 0.97, 8), LACQUER);
  batch.add(paint, new THREE.SphereGeometry(0.07, 8, 6).translate(at(eu, ev).x, endTop + 1.0, at(eu, ev).z), GOLD);
  // A kentia palm in the quarter the stair leaves free, its fronds up by the loft.
  const pq = { u: st.u - 0.8, v: st.v - 0.8 };
  planter(pq.u, pq.v, 0, 0.42, 0.65);
  tallPalm(at(pq.u, pq.v), 0.65, 3.2, rng);

  // ---------------------------------------------------------------- sunken lounge
  // The pit: its window half steps down in the floor's own stone, lit from under the lips; its
  // back half a curved sofa built against the pit wall, the back's top just above the room's floor.
  const pit = SUITE.pit;
  const dp = pit.depth;
  const F = k.floorMat;
  batch.add(F, sector(pit.u, pit.v, pit.step, pit.r, 0, 180, -dp / 2 - 0.3, -dp / 2));
  batch.add(F, sector(pit.u, pit.v, 0, pit.r, 0, 360, -dp - 0.3, -dp));
  // The pit wall where the sofa does not hide it, and the step's riser (the floor's slabs, a shade down).
  batch.add(leafMat, curtain(pit.u, pit.v, pit.r, 0, 180, -dp / 2, 0), 0xcfc6ba);
  batch.add(leafMat, curtain(pit.u, pit.v, pit.step, 0, 180, -dp, -dp / 2), 0xcfc6ba);
  // Each lip a nosing a little proud of its riser; a strip tucked under it washes the riser and
  // throws a pool of warm light on the tread below.
  batch.add(paint, sector(pit.u, pit.v, pit.r - 0.05, pit.r, 0, 180, -0.05, -0.002), NOSING);
  batch.add(paint, sector(pit.u, pit.v, pit.step - 0.05, pit.step, 0, 180, -dp / 2 - 0.05, -dp / 2 - 0.002), NOSING);
  washArc(pit.u, pit.v, pit.r - 0.012, 0, 180, -dp / 2, -0.05);
  washArc(pit.u, pit.v, pit.step - 0.012, 0, 180, -dp, -dp / 2 - 0.05);
  washPool(pit.u, pit.v, pit.r - 0.012, pit.r - 0.4, 0, 180, -dp / 2 + 0.003, 0.4);
  washPool(pit.u, pit.v, pit.step - 0.012, pit.step - 0.45, 0, 180, -dp + 0.012, 0.4);
  // Shag rug on the pit floor.
  const rug = rng.pick([0xf2c2d0, 0xd6c8ee, 0xf6d2b8]);
  batch.add(paintDecal, sector(pit.u, pit.v, 0, pit.step - 0.12, 0, 360, -dp, -dp + 0.01), rug);
  // White sofa: a plinth, the frame against the pit wall, separate seat and back cushions.
  const sofa = SOFA;
  const n = 7;
  const span = 180 / n;
  batch.add(paint, sector(pit.u, pit.v, pit.seat + 0.04, pit.r, 180, 360, -dp, -dp + 0.07), 0xd8d2ca);
  batch.add(leafMat, curtain(pit.u, pit.v, pit.r + 0.02, 180, 360, -dp, 0.5), 0xf2eee6);
  batch.add(leafMat, sector(pit.u, pit.v, pit.r - 0.08, pit.r + 0.02, 180, 360, 0.42, 0.5), 0xf2eee6);
  for (let i = 0; i < n; i++) {
    const t0 = 180 + i * span;
    const t1 = t0 + span;
    // Seat cushion, its crown a little smaller and higher; back cushion leaning on the frame.
    batch.add(leafMat, sector(pit.u, pit.v, pit.seat, pit.r - 0.3, t0 + 0.7, t1 - 0.7, -dp + 0.07, -0.02), sofa);
    batch.add(leafMat, sector(pit.u, pit.v, pit.seat + 0.05, pit.r - 0.35, t0 + 1.6, t1 - 1.6, -0.02, 0.03), sofa);
    batch.add(leafMat, sector(pit.u, pit.v, pit.r - 0.3, pit.r - 0.08, t0 + 0.7, t1 - 0.7, 0.0, 0.4), sofa);
    batch.add(leafMat, sector(pit.u, pit.v, pit.r - 0.27, pit.r - 0.1, t0 + 1.6, t1 - 1.6, 0.4, 0.46), sofa);
  }
  // Its ends: rounded arms down at the step.
  for (const t of [180, 360]) {
    const cu = pit.u + Math.cos((t * Math.PI) / 180) * ((pit.seat + pit.r) / 2);
    batch.add(leafMat, sector(cu, pit.v, 0, (pit.r - pit.seat) / 2, 180, 360, -dp + 0.07, 0.2), 0xf2eee6);
  }
  const pillows = [0xffffff, 0xf4d8de, 0xe6dcf2, 0xffffff, 0xf4d8de];
  pillows.forEach((c, i) => {
    const t = 200 + i * 35;
    const a = (t * Math.PI) / 180;
    const rr = pit.r - 0.42;
    const p = at(pit.u + Math.cos(a) * rr, pit.v + Math.sin(a) * rr);
    const q = at(pit.u, pit.v);
    batch.add(paint, new THREE.BoxGeometry(0.42, 0.36, 0.14).rotateX(-0.25).rotateY(Math.atan2(q.x - p.x, q.z - p.z)).translate(p.x, 0.22, p.z), c);
  });
  // Round table: a plain glass disc on a pink marble drum; an orchid, a lacquer box, glasses.
  const tb = -dp + 0.38;
  batch.add(k.tableGlass, sector(pit.u, pit.v, 0, pit.table, 0, 360, tb - 0.03, tb));
  batch.add(marbleMat, cyl(pit.u, pit.v, 0.22, 0.3, -dp, tb - 0.04, 12), PINK_MARBLE);
  batch.add(paint, LB(pit.u - 0.3, pit.u - 0.02, tb, tb + 0.06, pit.v + 0.1, pit.v + 0.3), rng.pick([0x1d1d2a, 0xf4a6c0]));
  batch.add(paint, cyl(pit.u + 0.2, pit.v - 0.15, 0.07, 0.05, tb, tb + 0.12, 8), 0xf4f4f4);
  for (let i = 0; i < 5; i++) {
    const c = at(pit.u + 0.2 + rng.range(-0.04, 0.04), pit.v - 0.15 + rng.range(-0.04, 0.04));
    batch.add(paint, new THREE.IcosahedronGeometry(0.035, 0).translate(c.x, tb + 0.17 + i * 0.05, c.z), 0xf6e6f6);
  }
  for (const [u, v] of [
    [pit.u + 0.3, pit.v + 0.25],
    [pit.u - 0.1, pit.v - 0.32],
  ])
    batch.add(k.tableGlass, cyl(u, v, 0.035, 0.03, tb, tb + 0.14, 6));

  // ---------------------------------------------------------------- jacuzzi
  // Set in a quarter-round deck in the corner by the glass, deck and step of the floor's own stone
  // lit from under its lips, the tub flush with the deck and lit from within.
  const spa = SUITE.spa;
  const tub = spa.tub;
  const corner = { u: 0, v: D };
  const tubHole = arc(tub.u, tub.v, tub.r, 0, 360, 24).slice(0, -1);
  batch.add(F, prism([...arc(corner.u, corner.v, spa.r, 270, 360, 12), [corner.u, corner.v]], 0, spa.top / 2));
  batch.add(F, prism([...arc(corner.u, corner.v, spa.step, 270, 360, 12), [corner.u, corner.v]], spa.top / 2, spa.top, tubHole));
  // Nosings proud of the risers, each washed from a strip under it, a pool of light at its foot.
  const ht = spa.top / 2;
  batch.add(paint, sector(corner.u, corner.v, spa.r, spa.r + 0.05, 270, 360, ht - 0.05, ht), NOSING);
  batch.add(paint, sector(corner.u, corner.v, spa.step, spa.step + 0.05, 270, 360, spa.top - 0.05, spa.top), NOSING);
  washArc(corner.u, corner.v, spa.r + 0.012, 270, 360, 0, ht - 0.05);
  washArc(corner.u, corner.v, spa.step + 0.012, 270, 360, ht, spa.top - 0.05);
  washPool(corner.u, corner.v, spa.r + 0.012, spa.r + 0.45, 270, 360, 0.003, 0.4);
  washPool(corner.u, corner.v, spa.step + 0.012, spa.step + 0.4, 270, 360, ht + 0.003, 0.4);
  const tc = at(tub.u, tub.v);
  batch.add(leafMat, new THREE.CylinderGeometry(tub.r, tub.r * 0.92, spa.top - 0.06, 24, 1, true).translate(tc.x, 0.06 + (spa.top - 0.06) / 2, tc.z), 0x8fd8e4);
  batch.add(paint, sector(tub.u, tub.v, 0, tub.r, 0, 360, 0.05, 0.06), 0x9fe4ec);
  batch.add(glow, sector(tub.u, tub.v, 0, 0.35, 0, 360, 0.06, 0.065), 0xc8f8ff);
  const water = k.track(new THREE.MeshBasicMaterial({ color: 0x7fe6f0, transparent: true, opacity: 0.7, depthWrite: false }));
  k.batch.add(water, sector(tub.u, tub.v, 0, tub.r - 0.005, 0, 360, spa.top - 0.1, spa.top - 0.09));
  batch.add(paint, sector(tub.u, tub.v, tub.r, tub.r + 0.07, 0, 360, spa.top, spa.top + 0.015), LACQUER);
  // Gold spout on the side towards the corner.
  const fu = at(tub.u - 0.55, tub.v + 0.55);
  batch.add(paint, new THREE.CylinderGeometry(0.025, 0.025, 0.16, 6).translate(fu.x, spa.top + 0.08, fu.z), GOLD);
  batch.add(paint, new THREE.SphereGeometry(0.04, 6, 4).translate(fu.x, spa.top + 0.17, fu.z), GOLD);
  // Candles round the tub, rolled towels on the deck, palms in white planters at its ends.
  for (let i = 0; i < 6; i++) {
    const [u, v] = arc(tub.u, tub.v, tub.r + 0.3, 285 + i * 22, 285 + i * 22, 1)[0];
    if (Math.hypot(u - corner.u, v - corner.v) > spa.step - 0.1) continue;
    batch.add(paint, cyl(u, v, 0.035, 0.035, spa.top, spa.top + rng.range(0.08, 0.16), 6), 0xfff8ee);
    batch.add(glow, cyl(u, v, 0.012, 0.012, spa.top + 0.12, spa.top + 0.18, 4), 0xffc860);
  }
  for (const [u, v] of [
    [2.25, 10.5],
    [2.15, 10.25],
  ])
    batch.add(paint, cyl(u, v, 0.09, 0.09, spa.top, spa.top + 0.16, 8), 0xffffff);
  planter(0.4, D - 0.4, spa.top, 0.3, 0.55);
  tallPalm(at(0.4, D - 0.4), spa.top + 0.55, 4.6, rng);
  planter(2.45, D - 0.4, spa.top, 0.24, 0.4);
  fanPalm(at(2.45, D - 0.4), spa.top + 0.4, 1.4, rng);
  planter(0.4, D - 2.45, spa.top, 0.24, 0.4);
  fanPalm(at(0.4, D - 2.45), spa.top + 0.4, 1.3, rng);

  // ---------------------------------------------------------------- the rest
  // Two white tub chairs and a glass side table against the wall under the print, a palm by them.
  for (const v of [6.0, 7.1]) {
    batch.add(leafMat, sector(0.7, v, 0.38, 0.52, 90, 270, 0, 0.72), LACQUER);
    batch.add(leafMat, sector(0.7, v, 0, 0.42, 0, 360, 0, 0.42), 0xf2eee6);
  }
  batch.add(k.tableGlass, sector(0.5, 6.55, 0, 0.22, 0, 360, 0.5, 0.52));
  batch.add(paint, cyl(0.5, 6.55, 0.02, 0.02, 0, 0.5, 4), GOLD);
  planter(0.45, 4.25, 0, 0.34, 0.6);
  tallPalm(at(0.45, 4.25), 0.6, 2.9, rng);
  planter(3.0, 3.75, 0, 0.28, 0.5);
  fanPalm(at(3.0, 3.75), 0.5, 1.5, rng);
  planter(8.0, 11.5, 0, 0.36, 0.6);
  tallPalm(at(8.0, 11.5), 0.6, 4.4, rng);
  // By the glass past the pit: two white chaises facing the sea, a table between, palms in the corners.
  // Each: a white frame on four legs carried under the back too, the seat and back cushioned, the back
  // propped on a strut down to the frame, a headrest pillow.
  const sv = dir('v+').z;
  const tilt = 0.75;
  // The back's centre and its slope: down towards the seat (+v) by tan(tilt) a metre.
  const bkV = 10.45;
  const bkY = 0.6;
  const backAt = (v: number) => bkY - (v - bkV) * Math.tan(tilt);
  for (const u of [8.95, 10.15]) {
    const pad = rng.pick([0xf4a6c0, 0x9fdcd4, 0xf6efe4]);
    for (const du of [-0.3, 0.3]) batch.add(paint, LB(u + du - 0.025, u + du + 0.025, 0.26, 0.32, 10.18, 11.82), 0xffffff);
    for (const v of [10.25, 11.0]) batch.add(paint, LB(u - 0.3, u + 0.3, 0.27, 0.31, v - 0.02, v + 0.02), 0xffffff);
    batch.add(paint, LB(u - 0.31, u + 0.31, 0.31, 0.35, 10.7, 11.8), 0xffffff);
    batch.add(leafMat, LB(u - 0.29, u + 0.29, 0.35, 0.43, 10.72, 11.78), pad);
    const bk = at(u, bkV);
    batch.add(paint, new THREE.BoxGeometry(0.62, 0.04, 0.7).rotateX(tilt * sv).translate(bk.x, bkY, bk.z), 0xffffff);
    // The cushion on its seat side, sliding down to meet the seat's.
    const off = 0.06;
    const nY = Math.cos(tilt);
    const nV = Math.sin(tilt);
    const cp = at(u, bkV + off * nV);
    batch.add(leafMat, new THREE.BoxGeometry(0.58, 0.08, 0.7).rotateX(tilt * sv).translate(cp.x, bkY + off * nY, cp.z), pad);
    const hp = at(u, bkV - 0.2 + 0.1 * nV);
    batch.add(leafMat, new THREE.CylinderGeometry(0.08, 0.08, 0.5, 8).rotateZ(Math.PI / 2).rotateY(Math.atan2(dir('u+').x, dir('u+').z) - Math.PI / 2).translate(hp.x, backAt(bkV - 0.2) + 0.12, hp.z), 0xffffff);
    // Struts from the frame up under the back, near its top end.
    for (const du of [-0.24, 0.24]) {
      const a0 = at(u + du, 10.25);
      const a1 = at(u + du, 10.3);
      stem(new THREE.Vector3(a0.x, 0.3, a0.z), new THREE.Vector3(a1.x, backAt(10.3) - 0.04, a1.z), 0.014, 0.014, 0xffffff);
    }
    // Legs, and small wheels at the head end.
    for (const du of [-0.29, 0.29])
      for (const v of [10.25, 11.75]) batch.add(paint, cyl(u + du, v, 0.018, 0.018, 0.04, 0.28, 6), 0xffffff);
    for (const du of [-0.29, 0.29]) batch.add(paint, cyl(u + du, 10.25, 0.04, 0.04, 0, 0.06, 8), 0x9a9a9a);
    for (const du of [-0.29, 0.29]) batch.add(paint, cyl(u + du, 11.75, 0.025, 0.025, 0, 0.04, 6), 0xd8d8d8);
  }
  batch.add(k.tableGlass, sector(9.55, 11.5, 0, 0.2, 0, 360, 0.45, 0.47));
  batch.add(paint, cyl(9.55, 11.5, 0.02, 0.02, 0, 0.45, 4), GOLD);
  planter(11.0, D - 0.5, 0, 0.38, 0.65);
  tallPalm(at(11.0, D - 0.5), 0.65, 4.8, rng);
  planter(11.0, 7.5, 0, 0.32, 0.55);
  fanPalm(at(11.0, 7.5), 0.55, 1.8, rng);

  // The far wall, facing the tub chairs across the room: a low open shelf in white lacquer under the
  // poster, glass shelves with books, shells and coral; a pineapple lamp on it.
  const sh = { u0: W - 0.42, u1: W - 0.02, v0: 8.1, v1: 9.9, top: 0.72 };
  batch.add(paint, LB(sh.u0, sh.u1, sh.top - 0.04, sh.top, sh.v0, sh.v1), LACQUER);
  batch.add(paint, LB(sh.u0 + 0.02, sh.u1, 0, 0.06, sh.v0 + 0.02, sh.v1 - 0.02), 0xd8d0c4);
  batch.add(paint, LB(sh.u1 - 0.02, sh.u1, 0.06, sh.top - 0.04, sh.v0, sh.v1), LACQUER);
  for (const v of [sh.v0, (sh.v0 + sh.v1) / 2 - 0.02, sh.v1 - 0.04]) batch.add(paint, LB(sh.u0, sh.u1, 0.06, sh.top - 0.04, v, v + 0.04), LACQUER);
  batch.add(k.tableGlass, LB(sh.u0 + 0.02, sh.u1 - 0.02, 0.36, 0.38, sh.v0 + 0.04, sh.v1 - 0.04));
  batch.add(paint, LB(sh.u0, sh.u1, 0.06, 0.1, sh.v0, sh.v1), LACQUER);
  // Books on their sides and upright, a conch, a branch of pink coral.
  for (let v = sh.v0 + 0.1, i = 0; v < sh.v0 + 0.7; i++) {
    const w = rng.range(0.03, 0.06);
    batch.add(paint, LB(sh.u0 + 0.06, sh.u1 - 0.06, 0.1, 0.1 + rng.range(0.2, 0.25), v, v + w), rng.pick([0xf4b6c2, 0xffffff, 0x9fdcd4, 0xc9b8ea, 0xffd8a0]));
    v += w + 0.004;
  }
  for (let i = 0; i < 3; i++) batch.add(paint, LB(sh.u0 + 0.05, sh.u1 - 0.08, 0.38 + i * 0.04, 0.42 + i * 0.04, 9.25 - i * 0.01, 9.75 - i * 0.02), rng.pick([0xffffff, 0xf4b6c2, 0x9fdcd4]));
  const conch = at(sh.u0 + 0.2, 8.5);
  batch.add(paint, new THREE.ConeGeometry(0.06, 0.18, 7).rotateZ(Math.PI / 2.4).translate(conch.x, 0.43, conch.z), 0xf8dcc8);
  {
    const c = at(sh.u0 + 0.2, 9.3);
    const base = new THREE.Vector3(c.x, 0.1, c.z);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const tip = base.clone().add(new THREE.Vector3(Math.cos(a) * 0.06, 0.16 + (i % 2) * 0.06, Math.sin(a) * 0.06));
      stem(base, tip, 0.012, 0.008, 0xff8a8a);
    }
  }
  // Pineapple lamp: a gold fruit, criss-crossed, its leaves up into a pleated white shade lit within.
  {
    const lu = sh.u0 + 0.2;
    const lv = 9.45;
    const y0 = sh.top;
    const p = at(lu, lv);
    batch.add(paint, cyl(lu, lv, 0.09, 0.1, y0, y0 + 0.03, 10), GOLD);
    batch.add(paint, new THREE.SphereGeometry(0.11, 8, 8).scale(1, 1.45, 1).translate(p.x, y0 + 0.19, p.z), GOLD);
    // Its scales: rings of a darker gold just proud of the fruit's skin.
    for (let i = 1; i < 6; i++) {
      const t = -1 + (2 * i) / 6;
      const r = 0.11 * Math.sqrt(1 - t * t) + 0.003;
      batch.add(paint, cyl(lu, lv, r, r, y0 + 0.19 + t * 0.16 - 0.006, y0 + 0.19 + t * 0.16 + 0.006, 10), 0xa88030);
    }
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const b = new THREE.Vector3(p.x, y0 + 0.34, p.z);
      stem(b, b.clone().add(new THREE.Vector3(Math.cos(a) * 0.07, 0.14, Math.sin(a) * 0.07)), 0.014, 0.004, 0x5a9a4a);
    }
    batch.add(paint, cyl(lu, lv, 0.012, 0.012, y0 + 0.34, y0 + 0.5, 4), GOLD);
    // The shade: a frustum glowing from inside.
    batch.add(glow, new THREE.CylinderGeometry(0.13, 0.22, 0.26, 16, 1, true).translate(p.x, y0 + 0.63, p.z), 0xfff0d8);
    batch.add(paint, sector(lu, lv, 0.215, 0.23, 0, 360, y0 + 0.49, y0 + 0.51), GOLD);
    lampLight(lu - 0.3, lv, y0 + 0.6, 0.6, 2.5);
    shade(plane(W - 0.006, lv, y0 + 0.75, 'u-', 0.9, 0.9), (q) => 0.45 * Math.max(0, 1 - Math.hypot(q.y - (y0 + 0.75), (q.z - p.z) + (q.x - p.x) * 0) / 0.45), WASH);
  }

  // Tall floor lamps: a white disc foot, a slim gold pole and a frosted bowl throwing light up the
  // wall; one by the tub chairs, one by the chaises, two on the loft.
  const torchiere = (u: number, v: number, y: number, wallFace: HotelItem['face'] | null, wu: number, wv: number) => {
    const p = at(u, v);
    batch.add(paint, cyl(u, v, 0.16, 0.18, y, y + 0.03, 12), LACQUER);
    batch.add(paint, cyl(u, v, 0.014, 0.014, y + 0.03, y + 1.7, 6), GOLD);
    batch.add(paint, cyl(u, v, 0.03, 0.02, y + 1.0, y + 1.06, 6), GOLD);
    batch.add(glow, new THREE.SphereGeometry(0.2, 12, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.55, 1).translate(p.x, y + 1.83, p.z), 0xffe8c8);
    batch.add(glow, sector(u, v, 0, 0.19, 0, 360, y + 1.82, y + 1.83), 0xfff2dc);
    batch.add(paint, sector(u, v, 0.19, 0.21, 0, 360, y + 1.82, y + 1.84), GOLD);
    lampLight(u, v, y + 1.95, 1.4, 4.5);
    if (!wallFace) return;
    // Its fan of light up the wall behind.
    const c = at(wu, wv);
    const g = plane(wu, wv, y + 2.4, wallFace, 2.2, 1.6);
    shade(g, (q) => 0.4 * Math.max(0, 1 - Math.hypot(Math.abs(q.x - c.x) + Math.abs(q.z - c.z), (q.y - (y + 1.85)) * 0.9) / 1.0) * (q.y > y + 1.8 ? 1 : 0.2), WASH);
  };
  torchiere(0.35, 8.0, 0, 'u+', 0.006, 8.0);
  torchiere(W - 0.4, 10.75, 0, 'u-', W - 0.006, 10.75);
  torchiere(W - 0.35, 2.75, H, 'u-', W - 0.006, 2.75);
  torchiere(3.25, 2.75, H, null, 0, 0);
}

/** The suite's floor: one plane over it with the pit cut out. */
export function suiteFloor(extra: HotelExtra): THREE.BufferGeometry {
  const s = extra.suite!;
  const r = s.rect;
  const shape = new THREE.Shape([new THREE.Vector2(r.x0, -r.z0), new THREE.Vector2(r.x1, -r.z0), new THREE.Vector2(r.x1, -r.z1), new THREE.Vector2(r.x0, -r.z1)]);
  const pit = SUITE.pit;
  const hole: THREE.Vector2[] = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const p = roomToWorld(s, pit.u + Math.cos(a) * pit.r, pit.v + Math.sin(a) * pit.r);
    hole.push(new THREE.Vector2(p.x, -p.z));
  }
  shape.holes.push(new THREE.Path(hole));
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

/**
 * The suite's sunset out over the sea: a sun sitting on the horizon in front of its glass, a haze
 * round it and its glitter on the water. Shown only as the eye comes into the suite (`set(t)`, 0…1).
 */
export function buildSunset(extra: HotelExtra, layout: StageLayout, group: THREE.Group, track: <T extends { dispose(): void }>(x: T) => T): { set(t: number): void } {
  const s = extra.suite!;
  const side = s.top ? -1 : 1;
  const face = s.top ? layout.bounds.z0 : layout.bounds.z1;
  const floor = Math.floor(extra.rooms[0].number / 100);
  const sea = -(floor - 1) * 3.4 - 0.5 - 0.6;
  const cx = (s.rect.x0 + s.rect.x1) / 2;
  const root = new THREE.Group();
  const basic = (color: number, opacity: number) => track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false }));
  const dist = 178;
  const facing = side > 0 ? Math.PI : 0;
  const disc = (r: number, y: number, mat: THREE.Material) => new THREE.Mesh(track(new THREE.CircleGeometry(r, 24).rotateY(facing).translate(cx, y, face + side * dist)), mat);
  const haze = basic(0xff9a5a, 0.3);
  const halo = basic(0xffb070, 0.5);
  const core = basic(0xffe0a0, 1);
  root.add(disc(46, sea + 8, haze), disc(22, sea + 7, halo), disc(11, sea + 6, core));
  // Glitter: a wedge of light on the water, widening towards the sun, in a few broken bands.
  const glint = basic(0xffc080, 0.55);
  const pos: number[] = [];
  for (let d = 98; d < dist - 4; d += 6) {
    const w0 = 1 + (d - 98) * 0.09;
    const w1 = w0 + 0.4;
    const z0 = face + side * d;
    const z1 = face + side * (d + 3.2);
    const y = sea + 0.06;
    pos.push(cx - w0, y, z0, cx + w0, y, z0, cx + w1, y, z1, cx - w0, y, z0, cx + w1, y, z1, cx - w1, y, z1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const gm = new THREE.Mesh(track(g), glint);
  glint.side = THREE.DoubleSide;
  root.add(gm);
  root.visible = false;
  group.add(root);
  const mats: [THREE.MeshBasicMaterial, number][] = [
    [haze, 0.3],
    [halo, 0.5],
    [core, 1],
    [glint, 0.55],
  ];
  return {
    set(t) {
      root.visible = t > 0.01;
      for (const [m, o] of mats) m.opacity = o * t;
    },
  };
}
