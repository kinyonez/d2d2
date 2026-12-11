import * as THREE from 'three';
import * as P from '../core/poly';
import type { CanalBridge } from '../gen/canal';
import type { CanalLook } from './canalStyles';

/** Roofs and bridges for the canal city. */

// ------------------------------------------------------------ roofs

/** Smallest-area rectangle around a polygon, aligned with one of its edges. */
function orientedBounds(poly: P.Polygon) {
  const ring = poly[0];
  let best: { area: number; c: { x: number; z: number }; t: { x: number; z: number }; hl: number; hw: number } | null = null;
  for (let i = 0; i + 1 < ring.length; i++) {
    const dx = ring[i + 1][0] - ring[i][0];
    const dz = ring[i + 1][1] - ring[i][1];
    const l = Math.hypot(dx, dz);
    if (l < 0.5) continue;
    const t = { x: dx / l, z: dz / l };
    const [a0, a1] = P.project(poly, t.x, t.z);
    const [b0, b1] = P.project(poly, -t.z, t.x);
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) {
      const ca = (a0 + a1) / 2;
      const cb = (b0 + b1) / 2;
      best = { area, c: { x: t.x * ca - t.z * cb, z: t.z * ca + t.x * cb }, t, hl: (a1 - a0) / 2, hw: (b1 - b0) / 2 };
    }
  }
  return best;
}

/** Triangles from a flat list of [x, y, z] corners (three per triangle), normals computed. */
function tris(points: number[][]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  g.computeVertexNormals();
  return g;
}

export interface RoofParts {
  roof: THREE.BufferGeometry[];
  /** Gable-end triangles, in the building's wall colour. */
  gables: { geo: THREE.BufferGeometry; color: number }[];
  domes: { geo: THREE.BufferGeometry; color: number }[];
  trim: THREE.BufferGeometry[];
}

/**
 * A roof over each building: hipped (Venice) or gabled with raised ridge ends (Jiangnan) where the
 * outline is close to a rectangle, otherwise left flat behind the cornice; Levantine roofs are flat,
 * with a dome on some larger houses.
 */
export function buildRoofs(buildings: { poly: P.Polygon; height: number; color: number }[], look: CanalLook, rand: () => number): RoofParts {
  const out: RoofParts = { roof: [], gables: [], domes: [], trim: [] };
  for (const bd of buildings) {
    const ob = orientedBounds(bd.poly);
    if (!ob) continue;
    const fill = Math.abs(P.ringArea(bd.poly[0])) / (ob.hl * ob.hw * 4);
    const H = bd.height;
    if (look.roofKind === 'flat') {
      if (look.domes.length && ob.hl > 2.5 && ob.hw > 2.5 && fill > 0.8 && rand() < 0.3) {
        const r = Math.min(ob.hl, ob.hw) * 0.55;
        const dome = new THREE.SphereGeometry(r, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
        dome.translate(ob.c.x, H + 0.35, ob.c.z);
        const drum = new THREE.CylinderGeometry(r, r, 0.35, 10);
        drum.translate(ob.c.x, H + 0.175, ob.c.z);
        out.domes.push({ geo: dome, color: look.domes[Math.floor(rand() * look.domes.length)] });
        out.trim.push(drum);
      }
      continue;
    }
    if (fill < 0.82 || ob.hw < 1.2) continue;
    const { c, t } = ob;
    // Long axis along t.
    let hl = ob.hl;
    let hw = ob.hw;
    let ax = t;
    if (hw > hl) {
      [hl, hw] = [hw, hl];
      ax = { x: -t.z, z: t.x };
    }
    const n = { x: -ax.z, z: ax.x };
    const over = look.roofKind === 'gable' ? 0.6 : 0.35;
    const L = hl + over;
    const Wd = hw + over;
    const pitch = look.roofKind === 'gable' ? 0.6 : 0.45;
    const rise = hw * pitch;
    const at = (a: number, b: number, y: number) => [c.x + ax.x * a + n.x * b, y, c.z + ax.z * a + n.z * b];
    const y0 = H - over * pitch;
    if (look.roofKind === 'hip') {
      const r = Math.max(0, L - Wd);
      out.roof.push(
        tris([
          // Two long slopes (trapezoids) and two hipped ends.
          at(-L, -Wd, y0), at(L, -Wd, y0), at(r, 0, H + rise),
          at(-L, -Wd, y0), at(r, 0, H + rise), at(-r, 0, H + rise),
          at(L, Wd, y0), at(-L, Wd, y0), at(-r, 0, H + rise),
          at(L, Wd, y0), at(-r, 0, H + rise), at(r, 0, H + rise),
          at(L, -Wd, y0), at(L, Wd, y0), at(r, 0, H + rise),
          at(-L, Wd, y0), at(-L, -Wd, y0), at(-r, 0, H + rise),
        ]),
      );
    } else {
      // Gable roof; the slopes overhang the gable walls a little.
      const Lg = hl + 0.3;
      out.roof.push(
        tris([
          at(-Lg, -Wd, y0), at(Lg, -Wd, y0), at(Lg, 0, H + rise),
          at(-Lg, -Wd, y0), at(Lg, 0, H + rise), at(-Lg, 0, H + rise),
          at(Lg, Wd, y0), at(-Lg, Wd, y0), at(-Lg, 0, H + rise),
          at(Lg, Wd, y0), at(-Lg, 0, H + rise), at(Lg, 0, H + rise),
        ]),
      );
      // Gable triangles in the wall colour (both windings, seen from either side).
      for (const s of [-1, 1]) {
        const a = s * hl;
        out.gables.push({
          geo: tris([at(a, -hw, H), at(a, hw, H), at(a, 0, H + rise * (hw / Wd) + 0.01), at(a, hw, H), at(a, -hw, H), at(a, 0, H + rise * (hw / Wd) + 0.01)]),
          color: bd.color,
        });
      }
      // Ridge beam with upturned ends.
      const ridge = new THREE.BoxGeometry(2 * Lg, 0.22, 0.26);
      ridge.rotateY(-Math.atan2(ax.z, ax.x));
      ridge.translate(c.x, H + rise + 0.08, c.z);
      out.roof.push(ridge);
      for (const s of [-1, 1]) {
        const horn = new THREE.BoxGeometry(0.7, 0.16, 0.2);
        horn.translate(s * 0.25, 0, 0);
        horn.rotateZ(s * 0.5);
        horn.rotateY(-Math.atan2(ax.z, ax.x));
        const p = at(s * Lg, 0, H + rise + 0.25);
        horn.translate(p[0], p[1], p[2]);
        out.roof.push(horn);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------ bridges

/** Deck height above street level at t ∈ [-1, 1] along the bridge (smooth; steps are drawn). */
export function bridgeProfile(t: number, rise: number): number {
  const a = Math.max(0, 1 - t * t);
  return rise * a;
}

export interface BridgeParts {
  stone: THREE.BufferGeometry[];
  rail: THREE.BufferGeometry[];
}

/**
 * An arched masonry bridge: the side profile (deck on top, the arch cut out below, down into the
 * water) extruded across the width, with steps where the style has them, and parapet walls,
 * balustrades or crenellated parapets along both sides.
 */
export function buildBridge(br: CanalBridge, look: CanalLook, waterY: number, clear?: { x: number; side: number }): BridgeParts {
  const out: BridgeParts = { stone: [], rail: [] };
  const L = br.halfLength;
  const W = br.halfWidth;
  const rise = Math.min(look.bridge.rise, L * 0.45);
  const steps = look.bridge.steps;
  const deck = (x: number) => {
    const h = bridgeProfile(x / L, rise);
    return steps ? Math.round(h / 0.16) * 0.16 : h;
  };
  // Outline: from the left foot along the deck to the right foot, then the arch underneath.
  const top: [number, number][] = [];
  const N = steps ? Math.ceil((2 * L) / 0.1) : 24;
  let prevH = -1;
  for (let i = 0; i <= N; i++) {
    const x = -L + (2 * L * i) / N;
    const h = deck(x);
    if (steps && prevH >= 0 && Math.abs(h - prevH) > 1e-6) top.push([x, prevH]);
    top.push([x, h]);
    prevH = h;
  }
  const bottom = waterY - 0.6;
  const archHalf = Math.max(0.5, L - 1.0);
  const crown = rise - 0.35;
  const shape = new THREE.Shape();
  shape.moveTo(-L, bottom);
  for (const [x, y] of top) shape.lineTo(x, y);
  shape.lineTo(L, bottom);
  shape.lineTo(archHalf, bottom);
  // Elliptical arch from the right springing over to the left.
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI;
    shape.lineTo(archHalf * Math.cos(a), waterY + (crown - waterY) * Math.sin(a));
  }
  shape.lineTo(-archHalf, bottom);
  shape.lineTo(-L, bottom);
  const body = new THREE.ExtrudeGeometry(shape, { depth: 2 * W, bevelEnabled: false, curveSegments: 1 });
  body.translate(0, 0, -W);
  out.stone.push(place(body, br));

  // Sides.
  const kind = look.bridge.rail;
  for (const s of [-1, 1]) {
    const z = s * (W + 0.12);
    if (kind === 'balustrade') {
      // Posts with a top rail.
      for (let x = -L + 0.2; x <= L - 0.2; x += 0.8) {
        const post = new THREE.BoxGeometry(0.16, 0.95, 0.16);
        post.translate(x, deck(x) + 0.47, z);
        out.rail.push(place(post, br));
      }
      for (let x = -L + 0.2; x < L - 0.2; x += 0.4) {
        const h = deck(x + 0.2);
        const rail = new THREE.BoxGeometry(0.42, 0.08, 0.1);
        rail.translate(x + 0.2, h + 0.85, z);
        out.rail.push(place(rail, br));
        const low = new THREE.BoxGeometry(0.42, 0.06, 0.08);
        low.translate(x + 0.2, h + 0.3, z);
        out.rail.push(place(low, br));
      }
    } else {
      // A solid parapet following the deck; crenellated on Levantine bridges.
      const band = new THREE.Shape();
      band.moveTo(-L, deck(-L));
      for (const [x, y] of top) band.lineTo(x, y + 0.9);
      band.lineTo(L, deck(L));
      for (let i = top.length - 1; i >= 0; i--) band.lineTo(top[i][0], top[i][1]);
      const wall = new THREE.ExtrudeGeometry(band, { depth: 0.24, bevelEnabled: false, curveSegments: 1 });
      wall.translate(0, 0, z - 0.12);
      out.rail.push(place(wall, br));
      if (kind === 'parapet')
        for (let x = -L + 0.3; x < L - 0.2; x += 0.7) {
          // A gap left in the crenellation for a cat to sleep in.
          if (clear && clear.side === s && Math.abs(x - clear.x) < 0.65) continue;
          const m = new THREE.BoxGeometry(0.3, 0.3, 0.26);
          m.translate(x, deck(x) + 1.05, z);
          out.rail.push(place(m, br));
        }
      else {
        const cap = new THREE.Shape();
        cap.moveTo(-L, deck(-L) + 0.9);
        for (const [x, y] of top) cap.lineTo(x, y + 1.0);
        for (let i = top.length - 1; i >= 0; i--) cap.lineTo(top[i][0], top[i][1] + 0.9);
        const c = new THREE.ExtrudeGeometry(cap, { depth: 0.34, bevelEnabled: false, curveSegments: 1 });
        c.translate(0, 0, z - 0.17);
        out.stone.push(place(c, br));
      }
    }
  }
  return out;
}

/** Bridge-local (x along, y up, z across) to world. */
function place(geo: THREE.BufferGeometry, br: CanalBridge): THREE.BufferGeometry {
  const d = br.dir;
  const m = new THREE.Matrix4().set(d.x, 0, -d.z, br.centre.x, 0, 1, 0, 0, d.z, 0, d.x, br.centre.z, 0, 0, 0, 1);
  geo.applyMatrix4(m);
  return geo;
}

/** Walking height on a bridge deck, or null when (x, z) isn't on one. */
export function bridgeHeightAt(bridges: CanalBridge[], look: CanalLook, x: number, z: number): number | null {
  for (const br of bridges) {
    const dx = x - br.centre.x;
    const dz = z - br.centre.z;
    const a = dx * br.dir.x + dz * br.dir.z;
    const b = -dx * br.dir.z + dz * br.dir.x;
    if (Math.abs(a) <= br.halfLength && Math.abs(b) <= br.halfWidth + 0.3) return bridgeProfile(a / br.halfLength, Math.min(look.bridge.rise, br.halfLength * 0.45));
  }
  return null;
}
