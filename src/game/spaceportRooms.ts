import * as THREE from 'three';
import { Rng } from '../core/rng';
import { BAR_LAMP_Y, BAR_R, HELM_R, POD_TIERS, SOFA_R, SOFA_SET, podSpans, sofaCentres, type PortCircle, type PortItem, type SpaceportParams } from '../gen/spaceport';
import type { Vec2 } from '../gen/types';
import type { Batch } from './batch';

/**
 * The dirty space port's rooms, furnished for what they are for, in the look of 1980s–90s
 * dirty-realist science fiction: worn dark plastic and metal, CRTs everywhere, panels of buttons
 * nobody could name, fluorescent tubes, things left lying about.
 *
 * - Control room: a column in the middle hung all round with screens of every size, a ring of
 *   consoles under them; racks and consoles round the wall.
 * - Mess: half-round sofas built into the wall, grey stained cushions, tables growing out of the
 *   floor; a ring counter round a column, lit by a ring of tubes; four screens high on the column
 *   showing pictures of other places (the game's own stages).
 * - Sleeping quarters: two tiers of pods in the wall, lying along it, unmade bedding, straps for
 *   weightlessness, magazines, gadgets; some pods' curtains drawn.
 */

type Track = <T extends { dispose(): void }>(x: T) => T;

export interface RoomKit {
  batch: Batch;
  group: THREE.Group;
  track: Track;
  animated: ((time: number) => void)[];
  seed: number;
  params: SpaceportParams;
  /** Vertex-coloured Lambert, and unlit vertex-coloured (lamps, LEDs). */
  paint: THREE.Material;
  glow: THREE.Material;
  /** Screens, control panels, gauge strips, stickers: mapped, drawn with their UVs (Batch.addUv). */
  screens: THREE.Material[];
  panels: THREE.Material[];
  gauges: THREE.Material[];
  stickers: THREE.Material[];
  /** The rooms' wall panelling and its colour, for what is built into the wall. */
  wall: THREE.Material;
  wallColour: number;
  /** Small switch panels: by the mess sofas (lights, screens), in the pods (clock, volume). */
  switches: { mess: THREE.Material[]; pod: THREE.Material[] };
  /** Grey stained vinyl, drawn with its UVs. */
  cushion: THREE.Material;
  /** Additive light falling on a surface; additive vertex-coloured glow (light washing a wall). */
  wash: THREE.Material;
  /** Additive light falling on a surface. */
  pool: THREE.Material;
  /** Where key parts lie on the furniture (nothing else is put there; a pod with one stays open). */
  keys: Vec2[];
  /** A screen for a mess, showing the pictures in turn. */
  tv: (seed: number) => THREE.Material;
}

const TAU = Math.PI * 2;
const polar = (c: Vec2, r: number, a: number): Vec2 => ({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r });
const out = (a: number): Vec2 => ({ x: Math.cos(a), z: Math.sin(a) });
const V = (p: Vec2, y: number) => new THREE.Vector3(p.x, y, p.z);

/** Turn local geometry (x across, y up, z along f) to face f, then move it to o. */
function place(g: THREE.BufferGeometry, o: Vec2, f: Vec2): THREE.BufferGeometry {
  return g.rotateY(Math.atan2(f.x, f.z)).translate(o.x, 0, o.z);
}

/** Box x0..x1 (across), y0..y1, z0..z1 (along f) in the frame at o facing f. */
function lbox(o: Vec2, f: Vec2, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  return place(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), o, f);
}

/** World point of local (x, y, z) in the frame at o facing f. */
function at(o: Vec2, f: Vec2, x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(o.x + f.z * x + f.x * z, y, o.z - f.x * x + f.z * z);
}

/** A quad through four points, UVs (0,0) (1,0) (1,1) (0,1) in order. */
function quad(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const P = [p0, p1, p2, p0, p2, p3];
  g.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.computeVertexNormals();
  return g;
}

/**
 * One facet of a polygonal ring round c, angles b0..b1, from (r0, y0) to (r1, y1); it faces the
 * way the profile turns right (outwards going up, upwards going in).
 */
function ringQuad(c: Vec2, b0: number, b1: number, [r0, y0]: [number, number], [r1, y1]: [number, number]): THREE.BufferGeometry {
  return quad(V(polar(c, r0, b1), y0), V(polar(c, r0, b0), y0), V(polar(c, r1, b0), y1), V(polar(c, r1, b1), y1));
}

/** Segment between two points as a thin cylinder. */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 5): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

const cyl = (p: Vec2, r: number, y0: number, y1: number, seg = 8) => new THREE.CylinderGeometry(r, r, y1 - y0, seg).translate(p.x, (y0 + y1) / 2, p.z);

const LAMPS = [0xff3020, 0xffa020, 0x30ff60, 0x40a0ff];

/**
 * A monitor: a CRT (a deep box, its tube tapering behind) or a thin flat panel, its screen on the
 * front. Local frame at o facing f; bottom at y; tipped forward by `pitch`.
 */
function monitor(kit: RoomKit, rng: Rng, o: Vec2, f: Vec2, y: number, w: number, h: number, d: number, pitch: number) {
  const { batch, paint } = kit;
  const shell = rng.pick([0x9a947e, 0x5a5c60, 0x2a2b2e, 0x7a786c, 0x3a3c40]);
  const pose = (g: THREE.BufferGeometry) => place(g.rotateX(pitch).translate(0, y + h / 2, 0), o, f);
  batch.add(paint, pose(new THREE.BoxGeometry(w, h, d)), shell);
  if (d > 0.15) batch.add(paint, pose(new THREE.BoxGeometry(w * 0.62, h * 0.6, d * 0.5).translate(0, -h * 0.05, -d * 0.7)), shell);
  const sw = w * (d > 0.15 ? 0.8 : 0.9);
  const sh = h * (d > 0.15 ? 0.74 : 0.84);
  const face = pose(new THREE.PlaneGeometry(sw, sh).translate(0, 0, d / 2 + 0.004));
  if (rng.chance(0.08)) batch.add(paint, face, 0x0e1012);
  else batch.addUv(rng.pick(kit.screens), face);
  // A lamp or two on the bezel.
  if (rng.chance(0.5)) batch.add(kit.glow, pose(new THREE.BoxGeometry(0.012, 0.012, 0.01).translate(w / 2 - 0.03, -h / 2 + 0.025, d / 2 + 0.004)), rng.pick(LAMPS));
}

// ---------------------------------------------------------------- control room

/** The column of screens and the ring of consoles round it. */
export function helm(kit: RoomKit, c: PortCircle, it: PortItem) {
  const { batch, paint, glow, params } = kit;
  const rng = new Rng(kit.seed + c.id * 977);
  const o = it.c;
  const top = params.dome;
  const PR = 0.42;
  /** A key part on the consoles within `span` radians of angle a. */
  const overKey = (a: number, span: number) =>
    kit.keys.some((k) => Math.hypot(k.x - o.x, k.z - o.z) < HELM_R && angDist(Math.atan2(k.z - o.z, k.x - o.x), a) < span);
  // The column, banded, a blue lit ring near the top.
  batch.add(paint, cyl(o, PR, 0, top, 12), 0x2e3034);
  for (const y of [1.22, 2.85]) batch.add(paint, cyl(o, PR + 0.04, y, y + 0.08, 12), 0x4a4c50);
  batch.add(glow, new THREE.CylinderGeometry(PR + 0.005, PR + 0.005, 0.06, 12, 1, true).translate(o.x, 2.97, o.z), 0x3080ff);

  // The ring of consoles: an apron, a sloped panel of controls, an upright strip of dials.
  const N = 18;
  const ro = HELM_R;
  const ri = 0.55;
  const rot = rng.range(0, TAU);
  const slope = Math.atan2(0.2, ro - 0.1 - (ri + 0.15));
  for (let k = 0; k < N; k++) {
    const b0 = rot + (k / N) * TAU;
    const b1 = b0 + TAU / N;
    batch.add(paint, ringQuad(o, b0, b1, [ro - 0.1, 0], [ro - 0.1, 0.1]), 0x16171a);
    batch.add(paint, ringQuad(o, b0, b1, [ro - 0.1, 0.1], [ro, 0.1]), 0x24262a);
    batch.add(paint, ringQuad(o, b0, b1, [ro, 0.1], [ro, 0.76]), rng.pick([0x34363a, 0x303236, 0x3a3a36]));
    batch.add(paint, ringQuad(o, b0, b1, [ro, 0.76], [ro - 0.1, 0.8]), 0x1a1b1e);
    batch.addUv(rng.pick(kit.panels), ringQuad(o, b0, b1, [ro - 0.1, 0.8], [ri + 0.15, 1.0]));
    if (rng.chance(0.2)) {
      batch.add(paint, ringQuad(o, b0, b1, [ri + 0.15, 1.0], [ri + 0.15, 1.2]), 0x1a1b1e);
      batch.addUv(rng.pick(kit.screens), ringQuad(o, b0 + 0.06, b1 - 0.06, [ri + 0.145, 1.02], [ri + 0.145, 1.18]));
    } else batch.addUv(rng.pick(kit.gauges), ringQuad(o, b0, b1, [ri + 0.15, 1.0], [ri + 0.15, 1.2]));
    batch.add(paint, ringQuad(o, b0, b1, [ri + 0.15, 1.2], [ri, 1.2]), 0x24262a);
    batch.add(paint, ringQuad(o, b0, b1, [ri, 1.2], [ri, 0]), 0x24262a);
    // Things on the panel: knobs, toggles, lamps; now and then a keyboard, a mug, a sheet of paper.
    const onPanel = (s: number, t: number) => {
      const b = b0 + (b1 - b0) * s;
      const r = ro - 0.1 - (ro - 0.25 - ri) * t;
      return { p: polar(o, r, b), y: 0.8 + 0.2 * t, f: out(b) };
    };
    for (let i = rng.int(2, 6); i > 0; i--) {
      const { p, y, f } = onPanel(rng.range(0.1, 0.9), rng.range(0.15, 0.9));
      const kind = rng.int(0, 2);
      if (kind === 0) batch.add(paint, cyl(p, 0.018, y, y + 0.035, 6), rng.pick([0x1a1a1a, 0xc8c0a8, 0xa02a20]));
      else if (kind === 1) batch.add(paint, place(new THREE.BoxGeometry(0.008, 0.045, 0.008).rotateX(rng.range(-0.5, 0.5)).translate(0, y + 0.02, 0), p, f), 0xd0d0d0);
      else batch.add(glow, cyl(p, 0.012, y, y + 0.012, 5), rng.pick(LAMPS));
    }
    const mid = polar(o, 1.0, (b0 + b1) / 2);
    const keyHere = kit.keys.some((k) => Math.hypot(k.x - mid.x, k.z - mid.z) < 0.45);
    if (!keyHere && rng.chance(0.25)) {
      const { p, y, f } = onPanel(0.5, 0.25);
      batch.add(paint, place(new THREE.BoxGeometry(0.36, 0.025, 0.13).rotateX(slope).translate(0, y + 0.015, 0), p, f), rng.pick([0x2a2a2c, 0x8a8678]));
    }
    if (rng.chance(0.15)) batch.add(paint, cyl(polar(o, ro - 0.05, (b0 + b1) / 2), 0.04, 0.8, 0.9, 8), rng.pick([0xe8e4d8, 0x8a2a20, 0x2a4a7a]));
    if (rng.chance(0.15)) {
      const { p, y, f } = onPanel(rng.range(0.3, 0.7), 0.5);
      batch.add(paint, place(new THREE.BoxGeometry(0.21, 0.004, 0.28).rotateY(rng.range(-0.6, 0.6)).rotateX(slope).translate(0, y + 0.01, 0), p, f), 0xe8e6dc);
    }
  }

  // Screens all round the column, every size, in two layers: against it, and out on arms over the
  // consoles, tipped down. Placed at random, none overlapping another of its layer.
  const placed: { layer: number; a: number; half: number; y0: number; y1: number }[] = [];
  for (let tries = 0; tries < 220 && placed.length < 34; tries++) {
    const layer = rng.chance(0.6) ? 0 : 1;
    const crt = rng.chance(layer ? 0.5 : 0.75);
    const w = layer ? rng.range(0.2, 0.42) : rng.range(0.22, 0.6);
    const h = w * rng.range(0.68, 0.82);
    const d = crt ? Math.min(w * 0.75, layer ? 0.24 : 0.46) : 0.05;
    const rb = layer ? 0.95 : PR;
    const y0 = rng.range(layer ? 1.5 : 1.3, 2.78 - h);
    const a = rng.range(0, TAU);
    const half = (w / 2 + 0.02) / rb;
    if (placed.some((q) => q.layer === layer && angDist(a, q.a) < half + q.half && y0 < q.y1 + 0.03 && y0 + h > q.y0 - 0.03)) continue;
    // Nothing hung over a key part lying on the consoles (a long one stands a metre tall).
    if (overKey(a, half + 0.5 / (HELM_R - 0.3))) continue;
    placed.push({ layer, a, half, y0, y1: y0 + h });
    const yaw = a + rng.range(-0.1, 0.1);
    const f = out(yaw);
    const pitch = layer ? rng.range(0.12, 0.35) : y0 > 2.0 ? rng.range(0.05, 0.2) : 0;
    monitor(kit, rng, polar(o, rb + d / 2, a), f, y0, w, h, d, pitch);
    if (layer) batch.add(paint, rod(V(polar(o, PR, a), y0 + h / 2), V(polar(o, rb - 0.05, a), y0 + h / 2), 0.025, 5), 0x3a3c40);
  }
  // Cables hanging from the screens down into the consoles.
  for (let k = 0; k < 10; k++) {
    const q = rng.pick(placed);
    if (!q) break;
    if (overKey(q.a, 0.6)) continue;
    const r = q.layer ? 0.95 : PR + 0.1;
    let prev = V(polar(o, r, q.a), q.y0);
    const end = V(polar(o, ri + 0.08, q.a + rng.range(-0.2, 0.2)), 1.2);
    for (let s = 1; s <= 4; s++) {
      const t = s / 4;
      const pt = new THREE.Vector3().lerpVectors(prev, end, t);
      pt.y -= Math.sin(t * Math.PI) * 0.12;
      batch.add(paint, rod(prev, pt, 0.012, 4), 0x141416);
      prev = pt;
    }
  }
}

function angDist(a: number, b: number) {
  const d = Math.abs((((a - b) % TAU) + TAU) % TAU);
  return Math.min(d, TAU - d);
}

/** A console or a rack against the control room's wall (footprint 1.0 × 0.7, facing into the room). */
export function equipment(kit: RoomKit, it: PortItem) {
  const { batch, paint, glow } = kit;
  const rng = new Rng(Math.round(it.c.x * 131 + it.c.z * 17));
  const o = it.c;
  const f = it.face;
  const w = it.w / 2;
  const d = it.d / 2;
  if (it.kind === 'console') {
    // Desk with a sloped panel of controls, a hutch with dials behind it, monitors on top.
    batch.add(paint, lbox(o, f, -w, w, 0, 0.76, -d, d - 0.05), 0x34363a);
    batch.add(paint, lbox(o, f, -w, w, 0.76, 0.79, -d, d), 0x1a1b1e);
    const z0 = d - 0.08;
    const z1 = -d + 0.3;
    const wedge = new THREE.Shape([new THREE.Vector2(z0, 0.79), new THREE.Vector2(z1, 0.79), new THREE.Vector2(z1, 0.98), new THREE.Vector2(z0, 0.83)]);
    const wg = new THREE.ExtrudeGeometry(wedge, { depth: 2 * w, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(w, 0, 0);
    batch.add(paint, place(wg, o, f), 0x2e3034);
    batch.addUv(rng.pick(kit.panels), quad(at(o, f, -w + 0.03, 0.833, z0), at(o, f, w - 0.03, 0.833, z0), at(o, f, w - 0.03, 0.983, z1), at(o, f, -w + 0.03, 0.983, z1)));
    batch.add(paint, lbox(o, f, -w, w, 0.79, 1.5, -d, -d + 0.3), 0x2a2c30);
    batch.addUv(rng.pick(kit.gauges), quad(at(o, f, -w + 0.04, 1.05, -d + 0.303), at(o, f, w - 0.04, 1.05, -d + 0.303), at(o, f, w - 0.04, 1.3, -d + 0.303), at(o, f, -w + 0.04, 1.3, -d + 0.303)));
    const n = rng.int(1, 2);
    for (let k = 0; k < n; k++) {
      const mw = rng.range(0.32, n === 1 ? 0.55 : 0.42);
      const x = n === 1 ? rng.range(-0.15, 0.15) : (k ? 1 : -1) * 0.24;
      const md = Math.min(0.3, mw * 0.75);
      monitor(kit, rng, { x: o.x + f.z * x + f.x * (-d + 0.15), z: o.z - f.x * x + f.z * (-d + 0.15) }, f, 1.5, mw, mw * 0.75, md, rng.range(0, 0.15));
    }
    if (!kit.keys.some((k) => Math.hypot(k.x - o.x, k.z - o.z) < 0.5) && rng.chance(0.5)) {
      const p = at(o, f, rng.range(-0.25, 0.25), 0, d - 0.25);
      const sl = Math.atan2(0.15, z0 - z1);
      batch.add(paint, place(new THREE.BoxGeometry(0.36, 0.025, 0.13).rotateX(sl).translate(0, 0.925, 0), { x: p.x, z: p.z }, f), rng.pick([0x2a2a2c, 0x8a8678]));
    }
  } else {
    // A tall rack: panels of controls and dials down its front, tape reels, rows of lamps.
    const ht = rng.range(1.7, 2.15);
    batch.add(paint, lbox(o, f, -w, w, 0, ht, -d, d), rng.pick([0x2a2c30, 0x34363a, 0x2e3236, 0x3a3832]));
    let y = 0.25;
    while (y < ht - 0.25) {
      const kind = rng.int(0, 3);
      const fz = d + 0.003;
      if (kind === 0 && y + 0.5 < ht - 0.1) {
        // Two tape reels behind a smoked window.
        batch.add(paint, lbox(o, f, -w + 0.06, w - 0.06, y, y + 0.46, d, d + 0.01), 0x141416);
        for (const x of [-0.2, 0.2]) {
          const c = at(o, f, x, y + 0.24, d + 0.012);
          batch.add(paint, new THREE.CylinderGeometry(0.14, 0.14, 0.012, 14).rotateX(Math.PI / 2).rotateY(Math.atan2(f.x, f.z)).translate(c.x, c.y, c.z), 0x8a8c90);
          batch.add(paint, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8).rotateX(Math.PI / 2).rotateY(Math.atan2(f.x, f.z)).translate(c.x, c.y, c.z), 0x202022);
        }
        y += 0.52;
      } else if (kind === 1) {
        batch.addUv(rng.pick(kit.gauges), quad(at(o, f, -w + 0.05, y, fz), at(o, f, w - 0.05, y, fz), at(o, f, w - 0.05, y + 0.22, fz), at(o, f, -w + 0.05, y + 0.22, fz)));
        y += 0.26;
      } else if (kind === 2) {
        batch.addUv(rng.pick(kit.panels), quad(at(o, f, -w + 0.05, y, fz), at(o, f, w - 0.05, y, fz), at(o, f, w - 0.05, y + 0.42, fz), at(o, f, -w + 0.05, y + 0.42, fz)));
        y += 0.46;
      } else {
        batch.add(paint, lbox(o, f, -w + 0.08, w - 0.08, y, y + 0.14, d, d + 0.01), 0x1a1b1e);
        for (let k = 0; k < 6; k++) if (rng.chance(0.5)) batch.add(glow, lbox(o, f, -w + 0.12 + k * 0.13, -w + 0.16 + k * 0.13, y + 0.05, y + 0.09, d + 0.01, d + 0.02), rng.pick(LAMPS));
        y += 0.2;
      }
    }
  }
}

// ---------------------------------------------------------------- mess

/** The frame at angle a round c, radius r: x outwards, z along the wall (increasing angle). */
function onArc(c: Vec2, r: number, a: number): { o: Vec2; f: Vec2 } {
  return { o: polar(c, r, a), f: { x: -Math.sin(a), z: Math.cos(a) } };
}

/** Lathe of a (radius, height) profile round p over math angles a0..a1 (x = cos, z = sin). */
function latheAt(profile: [number, number][], p: Vec2, a0: number, a1: number, segs: number): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segs,
    Math.PI / 2 - a1,
    a1 - a0,
  ).translate(p.x, 0, p.z);
}

/** Plan shape (x, z) raised from y0 to y1 as a solid. */
function raise(pts: Vec2[], y0: number, y1: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts.map((q) => new THREE.Vector2(q.x, -q.z)));
  return new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2).translate(0, y0, 0);
}

/**
 * Light hidden along the top of the sofas' backs, behind a low lip: a tube on the mass by the wall,
 * and its glow washing up the wall, fading out by head height. The sofas stand dark against it.
 */
function coveLight(kit: RoomKit, c: PortCircle, a0: number, a1: number, y: number) {
  const { batch } = kit;
  const m = Math.max(2, Math.ceil(((a1 - a0) * c.R) / 0.4));
  const TUBE = 0xd8f4e8;
  const wash = new THREE.Color(0x30503f);
  const r = c.R - 0.04;
  const pos: number[] = [];
  const col: number[] = [];
  const Y1 = y + 0.85;
  for (let i = 0; i < m; i++) {
    const b0 = a0 + ((a1 - a0) * i) / m;
    const b1 = a0 + ((a1 - a0) * (i + 1)) / m;
    // The tube, and the lip in front of it, of the mass's own structure.
    batch.add(kit.glow, ringQuad(c.c, b0, b1, [c.R - 0.09, y + 0.04], [c.R - 0.09, y + 0.003]), TUBE);
    batch.add(kit.glow, ringQuad(c.c, b0, b1, [c.R - 0.05, y + 0.04], [c.R - 0.09, y + 0.04]), TUBE);
    batch.add(kit.wall, ringQuad(c.c, b0, b1, [c.R - 0.14, y + 0.08], [c.R - 0.14, y]), kit.wallColour);
    batch.add(kit.wall, ringQuad(c.c, b0, b1, [c.R - 0.1, y + 0.08], [c.R - 0.14, y + 0.08]), kit.wallColour);
    batch.add(kit.wall, ringQuad(c.c, b0, b1, [c.R - 0.1, y], [c.R - 0.1, y + 0.08]), kit.wallColour);
    // The wash: bright at the foot, falling off fast, nothing at the top.
    const p0 = polar(c.c, r, b0);
    const p1 = polar(c.c, r, b1);
    const bands: [number, number][] = [
      [y, 1],
      [y + 0.3, 0.4],
      [Y1, 0],
    ];
    for (let k = 0; k < bands.length - 1; k++) {
      const [ya, ka] = bands[k];
      const [yb, kb] = bands[k + 1];
      for (const [q, yy, kk] of [
        [p0, ya, ka],
        [p1, ya, ka],
        [p1, yb, kb],
        [p0, ya, ka],
        [p1, yb, kb],
        [p0, yb, kb],
      ] as [Vec2, number, number][]) {
        pos.push(q.x, yy, q.z);
        col.push(wash.r * kk, wash.g * kk, wash.b * kk);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  batch.add(kit.wash, g);
}

/** A small square light let into the sloping band of ceiling at the wall, at angle a. */
function downlight(kit: RoomKit, c: PortCircle, a: number, dead: boolean) {
  const { batch, paint, glow, params } = kit;
  const ch = params.dome - params.wallH;
  // On the slope from (R, wallH) up to (R - ch, dome), a little proud of it (its facets cut the
  // curve inside the circle).
  const at = (t: number, off: number): [number, number] => [c.R - ch * t - off, params.wallH + ch * t - off];
  const d = 0.2 / c.R;
  batch.add(paint, ringQuad(c.c, a - d, a + d, at(0.75, 0.045), at(0.25, 0.045)), 0x1a1b1e);
  batch.add(glow, ringQuad(c.c, a - d * 0.8, a + d * 0.8, at(0.68, 0.055), at(0.32, 0.055)), dead ? 0x4a4a44 : 0xf0e6c8);
}

/**
 * Half-round sofas along a sector of the mess wall, open towards the middle: the frame is the wall's
 * own structure, one mass with it, scooped out round each sofa; grey stained cushions sit in the
 * scoops; a table grows out of the floor in each.
 */
export function sofas(kit: RoomKit, c: PortCircle, it: PortItem) {
  const { batch, paint } = kit;
  const s = it.sector!;
  const rng = new Rng(kit.seed + c.id * 313 + Math.round(s.a0 * 100));
  const rs = c.R - SOFA_SET;
  const rb = SOFA_R;
  const centres = sofaCentres(c.R, s);
  if (!centres.length) return;
  const HB = 0.95;
  // The mass: in from the wall to the sofas' backs, scooped round each.
  const plan: Vec2[] = [polar(c.c, rs, s.a0)];
  for (const a of centres) {
    const S = polar(c.c, rs, a);
    const u = out(a);
    const t = { x: -u.z, z: u.x };
    for (let i = 0; i <= 16; i++) {
      const ph = (i / 16) * Math.PI;
      plan.push({ x: S.x + rb * (-t.x * Math.cos(ph) + u.x * Math.sin(ph)), z: S.z + rb * (-t.z * Math.cos(ph) + u.z * Math.sin(ph)) });
    }
  }
  plan.push(polar(c.c, rs, s.a1));
  const m = Math.max(2, Math.ceil(((s.a1 - s.a0) * c.R) / 0.4));
  for (let i = 0; i <= m; i++) plan.push(polar(c.c, c.R + 0.02, s.a1 - ((s.a1 - s.a0) * i) / m));
  batch.add(kit.wall, raise(plan, 0, HB), kit.wallColour);
  coveLight(kit, c, s.a0, s.a1, HB);
  // The run's ends, where it meets the aisles, are the mass's own faces.
  for (const a of centres) {
    const S = polar(c.c, rs, a);
    const back0 = a - Math.PI / 2;
    const back1 = a + Math.PI / 2;
    // The seat's base, of the same structure, and its ends at the tips.
    batch.add(kit.wall, latheAt([[rb - 0.62, 0], [rb - 0.62, 0.38], [rb, 0.38]], S, back0, back1, 12), kit.wallColour);
    for (const b of [back0, back1]) {
      const d = out(b);
      const p0 = { x: S.x + d.x * (rb - 0.62), z: S.z + d.z * (rb - 0.62) };
      const p1 = { x: S.x + d.x * rb, z: S.z + d.z * rb };
      batch.add(kit.wall, quad(V(p0, 0), V(p1, 0), V(p1, 0.38), V(p0, 0.38)), kit.wallColour);
    }
    // A long thin panel for the lights and the screens let into the top of the frame, following
    // its curve down one side. (Not round the back: the cove light runs there, by the wall.)
    {
      const side = rng.chance(0.5) ? 1 : -1;
      const p0 = a + side * 0.7;
      const p1 = a + side * 1.48;
      const [lo, hi] = p0 < p1 ? [p0, p1] : [p1, p0];
      batch.addUv(rng.pick(kit.switches.mess), latheAt([[rb + 0.1, HB + 0.006], [rb + 0.025, HB + 0.006]], S, lo, hi, 10));
      // Raised dark edges either side, so it sits sunk between them (and no face lies on another).
      for (const [r0, r1] of [
        [rb + 0.01, rb + 0.025],
        [rb + 0.1, rb + 0.115],
      ])
        batch.add(paint, latheAt([[r1, HB - 0.01], [r1, HB + 0.014], [r0, HB + 0.014], [r0, HB - 0.01]], S, lo - 0.015, hi + 0.015, 10), 0x1a1b1e);
    }
    // Cushions fitted into the scoop: three on the seat, three against the back.
    for (let k = 0; k < 3; k++) {
      const c0 = back0 + (k / 3) * Math.PI + 0.015;
      const c1 = back0 + ((k + 1) / 3) * Math.PI - 0.015;
      const seat: [number, number][] = [[rb - 0.6, 0.38], [rb - 0.6, 0.49], [rb - 0.58, 0.5], [rb - 0.08, 0.5], [rb - 0.08, 0.38]];
      batch.addUv(kit.cushion, latheAt(seat, S, c0, c1, 4));
      const back: [number, number][] = [[rb, 0.52], [rb - 0.13, 0.54], [rb - 0.13, 0.88], [rb - 0.04, 0.92], [rb, 0.92]];
      batch.addUv(kit.cushion, latheAt(back, S, c0, c1, 4));
    }
    // The table, grown out of the floor: a flared foot, a stem, the top.
    // (The stem has no top of its own: the top plate overlaps it, so no two faces share a plane.)
    batch.add(kit.wall, latheAt([[0.34, 0], [0.18, 0.06], [0.09, 0.22], [0.07, 0.5], [0.12, 0.64], [0.42, 0.69], [0.44, 0.72]], S, 0, TAU, 16), kit.wallColour);
    batch.add(paint, new THREE.CylinderGeometry(0.45, 0.45, 0.035, 16).translate(S.x, 0.7275, S.z), rng.pick([0x5a5c58, 0x56544e, 0x50545a]));
    const keyHere = kit.keys.some((k) => Math.hypot(k.x - S.x, k.z - S.z) < 0.5);
    for (let i = keyHere ? 0 : rng.int(1, 5); i > 0; i--) {
      const q = polar(S, rng.range(0, 0.32), rng.range(0, TAU));
      const k = rng.int(0, 4);
      if (k === 0) batch.add(paint, cyl(q, 0.04, 0.74, 0.84, 7), rng.pick([0xe8e4d8, 0xa83a2a, 0x3a5a8a]));
      else if (k === 1) batch.add(paint, cyl(q, 0.03, 0.74, 0.94, 6), rng.pick([0x2a5a2a, 0x6a3a1a, 0x8a8a8a]));
      else if (k === 2) batch.add(paint, place(new THREE.BoxGeometry(0.34, 0.02, 0.26).translate(0, 0.75, 0), q, out(rng.range(0, TAU))), rng.pick([0x8a6a3a, 0x4a5a6a, 0x6a6a64]));
      else if (k === 3) batch.add(paint, cyl(q, 0.1, 0.74, 0.76, 10), 0xd8d4c8);
      else batch.add(paint, place(new THREE.BoxGeometry(0.08, 0.1, 0.05).translate(0, 0.79, 0), q, out(rng.range(0, TAU))), 0xa8acb0);
    }
    // A downlight let into the sloping band of ceiling over it, its light lying on the table.
    downlight(kit, c, a, rng.chance(0.12));
    // (Its light 12 mm over the top: closer, the vertex snap at a distance flickers the two.)
    batch.add(kit.pool, new THREE.CircleGeometry(0.4, 16).rotateX(-Math.PI / 2).translate(S.x, 0.757, S.z));
  }
}

/** The ring counter round the column, stools, the ring of tubes over it, four screens up top. */
export function bar(kit: RoomKit, c: PortCircle, it: PortItem) {
  const { batch, paint, glow, params } = kit;
  const rng = new Rng(kit.seed + c.id * 571);
  const o = it.c;
  const top = params.dome;
  batch.add(paint, cyl(o, 0.3, 0, top, 10), 0x3a3c40);
  for (const y of [0.05, 1.6]) batch.add(paint, cyl(o, 0.33, y, y + 0.06, 10), 0x24262a);
  const lathe = (prof: [number, number][], seg = 32) => new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg).translate(o.x, 0, o.z);
  // The counter top, a band under its edge, an inner skirt; spokes and braces back to the column.
  const RI = BAR_R - 0.5;
  batch.add(
    paint,
    lathe([
      [RI - 0.02, 1.0],
      [RI - 0.02, 1.06],
      [BAR_R, 1.06],
      [BAR_R, 1.0],
      [RI - 0.02, 1.0],
    ]),
    0x7a7e80,
  );
  batch.add(paint, lathe([
    [BAR_R - 0.08, 1.0],
    [BAR_R - 0.08, 0.9],
    [BAR_R - 0.06, 0.9],
    [BAR_R - 0.06, 1.0],
  ]), 0x2a2c30);
  batch.add(paint, lathe([
    [RI, 1.0],
    [RI, 0.75],
    [RI + 0.02, 0.75],
    [RI + 0.02, 1.0],
  ]), 0x2a2c30);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + 0.2;
    const mid = (0.3 + RI) / 2;
    batch.add(paint, lbox(polar(o, mid, a), out(a + Math.PI / 2), -(RI - 0.3) / 2 - 0.02, (RI - 0.3) / 2 + 0.02, 0.9, 1.0, -0.04, 0.04), 0x4a4c50);
    batch.add(paint, rod(V(polar(o, 0.3, a), 0.35), V(polar(o, RI, a), 0.95), 0.025, 5), 0x4a4c50);
  }
  // Light from the tubes lying on the counter.
  batch.add(kit.pool, new THREE.RingGeometry(RI, BAR_R, 32).rotateX(-Math.PI / 2).translate(o.x, 1.072, o.z));
  // What's on it (clear of a key part lying there).
  for (let i = rng.int(5, 10); i > 0; i--) {
    const q = polar(o, rng.range(RI + 0.12, BAR_R - 0.1), rng.range(0, TAU));
    if (kit.keys.some((k) => Math.hypot(k.x - q.x, k.z - q.z) < 0.35)) continue;
    const k = rng.int(0, 4);
    if (k === 0) batch.add(paint, cyl(q, 0.04, 1.06, 1.16, 7), rng.pick([0xe8e4d8, 0xa83a2a, 0x3a5a8a]));
    else if (k === 1) batch.add(paint, cyl(q, 0.03, 1.06, 1.27, 6), rng.pick([0x2a5a2a, 0x6a3a1a, 0x8a8a8a]));
    else if (k === 2) batch.add(paint, place(new THREE.BoxGeometry(0.34, 0.02, 0.26).translate(0, 1.07, 0), q, out(rng.range(0, TAU))), rng.pick([0x8a6a3a, 0x4a5a6a, 0x6a6a64]));
    else if (k === 3) for (let j = 0; j < rng.int(1, 4); j++) batch.add(paint, cyl(q, 0.1, 1.06 + j * 0.02, 1.075 + j * 0.02, 10), 0xd8d4c8);
    else batch.add(paint, place(new THREE.BoxGeometry(0.08, 0.1, 0.05).translate(0, 1.11, 0), q, out(rng.range(0, TAU))), 0xa8acb0);
  }
  if (it.stools) {
    const n = Math.floor((TAU * (BAR_R + 0.3)) / 0.72);
    for (let k = 0; k < n; k++) {
      if (!rng.chance(0.85)) continue;
      const q = polar(o, BAR_R + 0.3 + rng.range(-0.04, 0.06), (k / n) * TAU + rng.range(-0.05, 0.05));
      batch.add(paint, cyl(q, 0.16, 0, 0.03, 8), 0x2a2c30);
      batch.add(paint, cyl(q, 0.035, 0.03, 0.72, 6), 0x6a6c70);
      batch.add(paint, cyl(q, 0.17, 0.72, 0.79, 10), rng.pick([0x5a2a26, 0x3a3c40, 0x4a2a24]));
    }
  }
  // The ring of tubes, hung on rods.
  const LY = BAR_LAMP_Y;
  const LR = BAR_R - 0.25;
  batch.add(paint, lathe([
    [LR - 0.07, LY],
    [LR - 0.07, LY + 0.045],
    [LR + 0.07, LY + 0.045],
    [LR + 0.07, LY],
    [LR - 0.07, LY],
  ]), 0x2a2c30);
  batch.add(glow, new THREE.RingGeometry(LR - 0.06, LR + 0.06, 32).rotateX(Math.PI / 2).translate(o.x, LY - 0.004, o.z), 0xd8f4e8);
  // (Held out from the column on arms, under the screens, so nothing hangs in front of them.)
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4;
    batch.add(paint, lbox(polar(o, (0.3 + LR) / 2, a), out(a + Math.PI / 2), -(LR - 0.3) / 2, (LR - 0.3) / 2, LY + 0.045, LY + 0.075, -0.02, 0.02), 0x4a4c50);
  }
  // Four large screens high on the column, tipped down. (Their backs stand further out than half
  // their width, so the four clear each other at the corners.)
  const tv = kit.tv(kit.seed + c.id * 53);
  const rot = rng.range(0, TAU);
  const TW = 1.12;
  const TH = 0.8;
  const back = TW / 2 + 0.1;
  for (let k = 0; k < 4; k++) {
    const a = rot + (k / 4) * TAU;
    const f = out(a);
    const pose = (g: THREE.BufferGeometry) => place(g.rotateX(0.24).translate(0, 2.5, back + 0.07), o, f);
    batch.add(paint, pose(new THREE.BoxGeometry(TW, TH, 0.14)), 0x1e1f22);
    batch.addUv(tv, pose(new THREE.PlaneGeometry(TW - 0.1, TH - 0.1).translate(0, 0.01, 0.074)));
    batch.add(paint, lbox(o, f, -0.07, 0.07, 2.42, 2.56, 0.29, back), 0x2a2c30);
  }
}

// ---------------------------------------------------------------- sleeping quarters

/**
 * Pods in two tiers along a sector of the wall, lying along it: the face follows the room's curve
 * and is the wall's own panelling, the pods holes in it between pillars.
 */
export function pods(kit: RoomKit, c: PortCircle, it: PortItem) {
  const { batch, paint, glow } = kit;
  const s = it.sector!;
  const rng = new Rng(kit.seed + c.id * 727 + Math.round(s.a0 * 100));
  const rf = s.r0;
  const rw = c.R + 0.02;
  const rbk = c.R - 0.12;
  const TOP = kit.params.wallH;
  const TIERS = POD_TIERS;
  const { pods: spans } = podSpans(s);
  const wall = (a0: number, a1: number, y0: number, y1: number) => {
    const m = Math.max(1, Math.ceil(((a1 - a0) * rf) / 0.35));
    for (let i = 0; i < m; i++) batch.add(kit.wall, ringQuad(c.c, a0 + ((a1 - a0) * i) / m, a0 + ((a1 - a0) * (i + 1)) / m, [rf, y1], [rf, y0]), kit.wallColour);
  };
  // The run's ends, facing along the wall away from it.
  batch.add(kit.wall, quad(V(polar(c.c, rw, s.a0), 0), V(polar(c.c, rf, s.a0), 0), V(polar(c.c, rf, s.a0), TOP), V(polar(c.c, rw, s.a0), TOP)), kit.wallColour);
  batch.add(kit.wall, quad(V(polar(c.c, rf, s.a1), 0), V(polar(c.c, rw, s.a1), 0), V(polar(c.c, rw, s.a1), TOP), V(polar(c.c, rf, s.a1), TOP)), kit.wallColour);
  // The face: whole between the pods, cut round each pod's two tiers.
  let a = s.a0;
  for (const [b0, b1] of spans) {
    wall(a, b0, 0, TOP);
    wall(b0, b1, TIERS[1][1], TOP);
    wall(b0, b1, TIERS[0][1], TIERS[1][0]);
    wall(b0, b1, 0, TIERS[0][0]);
    const m = (b0 + b1) / 2;
    const keyed = kit.keys.some((k) => Math.hypot(k.x - polar(c.c, (rf + rbk) / 2, m).x, k.z - polar(c.c, (rf + rbk) / 2, m).z) < 0.5);
    TIERS.forEach(([y0, y1], t) => {
      pod(kit, rng, c.c, rf, rbk, b0, b1, y0, y1, keyed && t === 0);
      // A number plate and a status lamp on the pillar beside it.
      const { o, f } = onArc(c.c, rf - 0.004, b1 + 0.08 / rf);
      batch.add(paint, lbox(o, f, -0.006, 0, y1 - 0.14, y1 - 0.04, -0.05, 0.05), 0x1a1b1e);
      batch.add(glow, lbox(o, f, -0.01, -0.006, y1 - 0.12, y1 - 0.1, -0.01, 0.01), rng.pick([0x30ff60, 0x30ff60, 0xff3020, 0xffa020]));
    });
    // A ladder to the upper pod now and then.
    if (rng.chance(0.4)) {
      const la = rng.chance(0.5) ? b0 + 0.35 / rf : b1 - 0.35 / rf;
      const { o, f } = onArc(c.c, rf - 0.05, la);
      for (const z of [-0.15, 0.15]) batch.add(paint, rod(at(o, f, 0, 0, z), at(o, f, 0, TIERS[1][0] + 0.3, z), 0.015, 4), 0x8a8c90);
      for (let y = 0.3; y < TIERS[1][0] + 0.2; y += 0.3) batch.add(paint, rod(at(o, f, 0, y, -0.15), at(o, f, 0, y, 0.15), 0.012, 4), 0x8a8c90);
    }
    a = b1;
  }
  wall(a, s.a1, 0, TOP);
}

/**
 * One pod between angles b0..b1 (from the face at rf back to rbk): its lining, and what's in it,
 * or a drawn curtain. The sleeper lies along the wall.
 */
function pod(kit: RoomKit, rng: Rng, cc: Vec2, rf: number, rbk: number, b0: number, b1: number, y0: number, y1: number, keyed = false) {
  const { batch, paint, glow } = kit;
  const lining = rng.pick([0x8a867a, 0x7a7a72, 0x6a6e70, 0x8a7e6a]);
  const m = Math.max(2, Math.ceil(((b1 - b0) * rbk) / 0.35));
  for (let i = 0; i < m; i++) {
    const a0 = b0 + ((b1 - b0) * i) / m;
    const a1 = b0 + ((b1 - b0) * (i + 1)) / m;
    batch.add(paint, ringQuad(cc, a0, a1, [rbk, y0], [rf, y0]), lining);
    batch.add(paint, ringQuad(cc, a0, a1, [rf, y1], [rbk, y1]), lining);
    batch.add(paint, ringQuad(cc, a0, a1, [rbk, y1], [rbk, y0]), lining);
  }
  batch.add(paint, quad(V(polar(cc, rf, b0), y0), V(polar(cc, rbk, b0), y0), V(polar(cc, rbk, b0), y1), V(polar(cc, rf, b0), y1)), lining);
  batch.add(paint, quad(V(polar(cc, rbk, b1), y0), V(polar(cc, rf, b1), y0), V(polar(cc, rf, b1), y1), V(polar(cc, rbk, b1), y1)), lining);
  // A dark lip along the sill and the head.
  for (const [ya, yb] of [
    [y0 - 0.03, y0],
    [y1, y1 + 0.03],
  ])
    for (let i = 0; i < m; i++) {
      const a0 = b0 + ((b1 - b0) * i) / m;
      const a1 = b0 + ((b1 - b0) * (i + 1)) / m;
      batch.add(paint, ringQuad(cc, a0, a1, [rf - 0.012, yb], [rf - 0.012, ya]), 0x2a2c30);
    }
  const rm = (rf + rbk) / 2;
  const D = rbk - rf;
  const span = b1 - b0;
  /** A box in the frame at angle a: x outwards from rm, z along the wall. */
  const B = (a: number, x0: number, x1: number, v0: number, v1: number, z0: number, z1: number, hex: number, turn = 0) => {
    const { o, f } = onArc(cc, rm, a);
    const g = new THREE.BoxGeometry(x1 - x0, v1 - v0, z1 - z0);
    if (turn) g.rotateY(turn);
    batch.add(paint, place(g.translate((x0 + x1) / 2, (v0 + v1) / 2, (z0 + z1) / 2), o, f), hex);
  };
  const angleAt = (t: number) => b0 + span * t;
  if (!keyed && rng.chance(0.28)) {
    // The curtain drawn: folds of cloth along the opening, on a rail.
    const col = rng.pick([0x5a2a2a, 0x2a3a5a, 0x5a5a4a, 0x3a4a3a, 0x6a5a40, 0x4a3a50]);
    const shade = new THREE.Color(col).multiplyScalar(0.75).getHex();
    const k = Math.ceil((span * rf) / 0.16);
    for (let i = 0; i < k; i++) {
      const ca = b0 + (span * (i + 0.5)) / k;
      const { o, f } = onArc(cc, rf + 0.05 + (i % 2 ? 0.015 : 0), ca);
      const w = (span * rf) / k + 0.01;
      batch.add(paint, lbox(o, f, -0.005, 0.005, y0 + 0.01, y1 - 0.03, -w / 2, w / 2), i % 2 ? shade : col);
    }
    return;
  }
  // Bedding along the pod: the mattress in pieces following the curve, a pillow at one end, a
  // blanket thrown about.
  const head = rng.chance(0.5) ? 0.08 : 0.92;
  for (let i = 0; i < 4; i++) {
    const a = angleAt(0.03 + (0.94 * (i + 0.5)) / 4);
    const len = (0.94 * span * rm) / 4 + 0.01;
    B(a, -D / 2 + 0.05, D / 2 - 0.05, y0, y0 + 0.09, -len / 2, len / 2, 0x4a5058);
  }
  B(angleAt(head), -0.25, 0.25, y0 + 0.09, y0 + 0.17, -0.17, 0.17, 0xa8a498, rng.range(-0.25, 0.25));
  {
    // A small panel on the end wall by the pillow: a clock, the lamp, the volume.
    const end = head < 0.5 ? b0 : b1;
    const sgn = head < 0.5 ? 1 : -1;
    const o = polar(cc, rm, end);
    const f = { x: -Math.sin(end) * sgn, z: Math.cos(end) * sgn };
    const y = y0 + 0.42;
    batch.add(paint, lbox(o, f, -0.1, 0.1, y - 0.065, y + 0.065, 0, 0.022), 0x24262a);
    batch.addUv(rng.pick(kit.switches.pod), quad(at(o, f, -0.09, y - 0.056, 0.025), at(o, f, 0.09, y - 0.056, 0.025), at(o, f, 0.09, y + 0.056, 0.025), at(o, f, -0.09, y + 0.056, 0.025)));
  }
  const blanket = rng.pick([0x8a3a2a, 0x3a4a6a, 0x6a6a3a, 0x5a3a5a, 0x7a6a4a, 0x2a4a4a]);
  for (let i = keyed ? 0 : rng.int(3, 6); i > 0; i--) {
    const a = angleAt(head < 0.5 ? rng.range(0.25, 0.85) : rng.range(0.15, 0.75));
    const w = rng.range(0.25, 0.42);
    const l = rng.range(0.2, 0.45);
    B(a, -w, w, y0 + 0.09, y0 + 0.09 + rng.range(0.03, 0.12), -l, l, new THREE.Color(blanket).multiplyScalar(rng.range(0.75, 1.1)).getHex(), rng.range(-0.35, 0.35));
  }
  // Straps across the bed, or hanging loose from the ceiling, to hold a sleeper without weight.
  for (let i = keyed ? 0 : rng.int(1, 3); i > 0; i--) {
    const a = angleAt(rng.range(0.25, 0.8));
    if (rng.chance(0.6)) {
      B(a, -D / 2 + 0.06, D / 2 - 0.06, y0 + 0.2, y0 + 0.215, -0.03, 0.03, 0x2a2a2c);
      B(a, -0.05, 0.05, y0 + 0.21, y0 + 0.235, -0.035, 0.035, 0x9a9c9e);
    } else B(a, D / 2 - 0.08, D / 2 - 0.06, y0 + 0.2, y1, -0.03, 0.03, 0x2a2a2c);
  }
  // A grab bar along the front, under the ceiling.
  batch.add(paint, rod(V(polar(cc, rf + 0.12, angleAt(0.3)), y1 - 0.05), V(polar(cc, rf + 0.12, angleAt(0.7)), y1 - 0.05), 0.012, 4), 0x8a8c90);
  // Belongings: magazines, books, a gadget, a small screen and a speaker on the back wall, stickers.
  // (A pod with a key part in it is tidier: the part lies in the middle.)
  for (let i = keyed ? 0 : rng.int(0, 3); i > 0; i--) B(angleAt(rng.range(0.15, 0.85)), -0.2, 0.15, y0 + 0.1, y0 + 0.11, -0.12, 0.12, rng.pick([0xe83060, 0x30a8e0, 0xf0d020, 0xf0f0e8, 0x40c060]), rng.range(-0.8, 0.8));
  if (rng.chance(0.5)) {
    const a = angleAt(1 - head);
    for (let i = rng.int(1, 4), y = y0 + 0.09; i > 0; i--, y += 0.035) B(a, D / 2 - 0.25, D / 2 - 0.08, y, y + 0.035, -0.1, 0.1, rng.pick([0x6a2a20, 0x2a3a5a, 0x3a5a3a, 0x8a7a5a, 0x1a1a1a]), rng.range(-0.3, 0.3));
  }
  if (!keyed && rng.chance(0.6)) {
    const a = angleAt(rng.range(0.2, 0.8));
    B(a, -0.1, 0.02, y0 + 0.1, y0 + 0.13, -0.06, 0.06, rng.pick([0x2a2a2c, 0x8a8a84, 0xc8302a]), rng.range(-1, 1));
  }
  const inward = (a: number) => ({ x: -Math.cos(a), z: -Math.sin(a) });
  const h = y1 - y0;
  if (rng.chance(0.5)) {
    const a = angleAt(rng.range(0.3, 0.7));
    const p = polar(cc, rbk - 0.026, a);
    batch.add(paint, place(new THREE.BoxGeometry(0.28, 0.2, 0.05), p, inward(a)).translate(0, y0 + h * 0.6, 0), 0x2a2b2e);
    batch.addUv(rng.pick(kit.screens), place(new THREE.PlaneGeometry(0.24, 0.16).translate(0, 0, 0.027), p, inward(a)).translate(0, y0 + h * 0.6, 0));
  }
  if (rng.chance(0.45)) {
    const a = angleAt(head);
    const p = polar(cc, rbk - 0.05, a);
    batch.add(paint, place(new THREE.BoxGeometry(0.12, 0.16, 0.1).translate(0, y0 + h * 0.62, 0), p, inward(a)), 0x1e1f22);
    batch.add(paint, place(new THREE.BoxGeometry(0.08, 0.1, 0.005).translate(0, y0 + h * 0.62, 0.052), p, inward(a)), 0x3a3a3c);
  }
  for (let i = rng.int(0, 3); i > 0; i--) {
    // Stickers and pin-ups on the back wall.
    const w = rng.range(0.1, 0.22);
    const ht = w * rng.range(0.8, 1.4);
    const a = angleAt(rng.range(0.1, 0.9));
    const y = rng.range(y0 + 0.25, y1 - 0.06 - ht / 2);
    batch.addUv(rng.pick(kit.stickers), place(new THREE.PlaneGeometry(w, ht).translate(0, y, 0.004), polar(cc, rbk, a), inward(a)));
  }
  // The pod's lamp along the front of the ceiling, on in most.
  const la = angleAt(0.5);
  B(la, -D / 2 + 0.1, -D / 2 + 0.2, y1 - 0.02, y1, -0.3, 0.3, 0x2a2c30);
  if (rng.chance(0.65)) {
    const { o, f } = onArc(cc, rm, la);
    batch.add(glow, lbox(o, f, -D / 2 + 0.11, -D / 2 + 0.19, y1 - 0.024, y1 - 0.02, -0.28, 0.28), rng.pick([0xffd8a0, 0xffe8c0, 0xc8e0ff]));
  }
}

/** Lockers round a column in the middle of the sleeping quarters. */
export function lockers(kit: RoomKit, c: PortCircle, it: PortItem) {
  const { batch, paint, glow, params } = kit;
  const rng = new Rng(kit.seed + c.id * 89);
  const o = it.c;
  const R = it.w / 2 - 0.05;
  const N = 8;
  for (let k = 0; k < N; k++) batch.add(paint, ringQuad(o, (k / N) * TAU, ((k + 1) / N) * TAU, [R, 0], [R, 2.0]), 0x5a6068);
  batch.add(paint, cyl(o, R + 0.03, 2.0, 2.06, 16), 0x3a3c40);
  batch.add(paint, cyl(o, 0.2, 2.06, params.dome, 8), 0x3a3c40);
  const apothem = R * Math.cos(Math.PI / N);
  for (let k = 0; k < N; k++) {
    const a = ((k + 0.5) / N) * TAU;
    const f = out(a);
    const p = polar(o, apothem, a);
    const side = 2 * R * Math.sin(Math.PI / N);
    for (const [ya, yb] of [
      [0.06, 0.98],
      [1.02, 1.94],
    ]) {
      batch.add(paint, lbox(p, f, -side / 2 + 0.03, side / 2 - 0.03, ya, yb, 0, 0.008), rng.pick([0x6a7078, 0x5e646c, 0x707468]));
      batch.add(paint, lbox(p, f, side / 2 - 0.09, side / 2 - 0.06, (ya + yb) / 2 - 0.06, (ya + yb) / 2 + 0.06, 0.008, 0.025), 0x2a2a2c);
      for (let v = 0; v < 3; v++) batch.add(paint, lbox(p, f, -0.08, 0.08, yb - 0.12 - v * 0.03, yb - 0.11 - v * 0.03, 0.008, 0.01), 0x2a2c30);
    }
    if (rng.chance(0.4)) {
      const w = rng.range(0.08, 0.16);
      const y = rng.range(0.4, 1.7);
      batch.addUv(rng.pick(kit.stickers), quad(at(p, f, -w / 2, y, 0.012), at(p, f, w / 2, y, 0.012), at(p, f, w / 2, y + w * 1.2, 0.012), at(p, f, -w / 2, y + w * 1.2, 0.012)));
    }
  }
  batch.add(glow, new THREE.CylinderGeometry(R + 0.035, R + 0.035, 0.02, 16, 1, true).translate(o.x, 2.03, o.z), 0xffa020);
}

// ---------------------------------------------------------------- floor runs

/**
 * Cables, and now and then a low duct, laid on the floor from every corridor mouth and airlock to
 * the room's central column, each run sweeping round a little as it goes in, so the floor reads as
 * flowing to the middle. All low enough to step over.
 */
export function floorRuns(kit: RoomKit, c: PortCircle) {
  const { batch, paint } = kit;
  const rng = new Rng(kit.seed + c.id * 4111);
  // Where the runs end: the console ring's foot, the column under the counter, the lockers.
  const rEnd = c.role === 'control' ? HELM_R - 0.08 : c.role === 'mess' ? 0.32 : 0.56;
  const starts = [
    ...c.openings.map((o) => ({ a: o.angle, r: c.R + 0.3, side: 0.55 })),
    ...c.gates.map((g) => ({ a: g.angle, r: c.R - 0.55, side: 0.75 })),
  ];
  const CABLE = [0x141416, 0x1e1e22, 0x2a2420, 0x3a3a1e, 0x7a3a24, 0x24303a, 0x8a7a3a, 0x6a6c64];
  let ducts = 0;
  for (const s of starts) {
    const sides = rng.chance(0.5) ? [-1, 1] : [rng.chance(0.5) ? -1 : 1];
    for (const side of sides) {
      // From beside the way in, round to the middle.
      const inw = { x: -Math.cos(s.a), z: -Math.sin(s.a) };
      const tan = { x: -Math.sin(s.a), z: Math.cos(s.a) };
      const lat = side * s.side;
      const P0 = { x: c.c.x + Math.cos(s.a) * s.r + tan.x * lat, z: c.c.z + Math.sin(s.a) * s.r + tan.z * lat };
      const aEnd = s.a + side * rng.range(0.15, 0.6);
      const P3 = polar(c.c, rEnd, aEnd);
      const L = Math.hypot(P3.x - P0.x, P3.z - P0.z);
      const P1 = { x: P0.x + inw.x * L * 0.4, z: P0.z + inw.z * L * 0.4 };
      const P2 = polar(c.c, rEnd + L * 0.35, aEnd);
      const curve = new THREE.CubicBezierCurve(new THREE.Vector2(P0.x, P0.z), new THREE.Vector2(P1.x, P1.z), new THREE.Vector2(P2.x, P2.z), new THREE.Vector2(P3.x, P3.z));
      const N = Math.max(4, Math.ceil(L / 0.35));
      const pts = curve.getSpacedPoints(N);
      const normalAt = (i: number) => {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(N, i + 1)];
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return { x: -(b.y - a.y) / d, z: (b.x - a.x) / d };
      };
      // A low ribbed duct down the middle of some runs, cables beside it.
      const duct = ducts < 2 && rng.chance(0.45);
      if (duct) {
        ducts++;
        for (let i = 0; i < N; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const d = { x: b.x - a.x, z: b.y - a.y };
          const len = Math.hypot(d.x, d.z) || 1;
          const u = { x: d.x / len, z: d.z / len };
          const m = { x: (a.x + b.x) / 2, z: (a.y + b.y) / 2 };
          // (A little longer than the step, so the pieces overlap at the bends.)
          batch.add(paint, place(new THREE.BoxGeometry(0.3, 0.1, len + 0.04).translate(0, 0.05, 0), m, u), 0x3a3c40);
          batch.add(paint, place(new THREE.BoxGeometry(0.34, 0.11, 0.05).translate(0, 0.055, 0), m, u), 0x2a2c30);
        }
      }
      const n = rng.int(2, 5);
      for (let k = 0; k < n; k++) {
        const r = rng.range(0.015, 0.035);
        const off = (duct ? 0.22 : 0) + k * 0.075 + rng.range(-0.01, 0.01);
        const sgn = duct && k % 2 ? -1 : 1;
        const wob = rng.range(0, TAU);
        const colour = rng.pick(CABLE);
        let prev: THREE.Vector3 | null = null;
        for (let i = 0; i <= N; i++) {
          const nm = normalAt(i);
          const w = sgn * (off + Math.sin(i * 0.9 + wob) * 0.025);
          const p = new THREE.Vector3(pts[i].x + nm.x * w, r + 0.004, pts[i].y + nm.z * w);
          if (prev) batch.add(paint, rod(prev, p, r, 5), colour);
          prev = p;
        }
      }
    }
  }
}
