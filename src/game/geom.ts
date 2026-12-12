import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Small geometry helpers shared by the theme builders. */

/** Box centred on (cx, cz) with half extents hu along unit (ux, uz) and hv across it. */
export function orientedBox(cx: number, cz: number, ux: number, uz: number, hu: number, hv: number, y0: number, y1: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(hu * 2, y1 - y0, hv * 2);
  geo.rotateY(-Math.atan2(uz, ux));
  geo.translate(cx, (y0 + y1) / 2, cz);
  return geo;
}

/**
 * A wall-local frame: origin `a` on the wall foot, `t` along the wall, `n` out of it (both unit, in
 * the ground plane). Positions are (u along, y up, d out).
 */
export interface WallFrame {
  a: { x: number; z: number };
  t: { x: number; z: number };
  n: { x: number; z: number };
}

/**
 * Frame for the wall from p to q facing `out`. The along-axis is picked so the frame is a proper
 * rotation (no mirroring, so faces keep their winding); returns the frame and the wall length.
 */
export function wallFrame(p: { x: number; z: number }, q: { x: number; z: number }, out: { x: number; z: number }): { f: WallFrame; len: number } {
  const len = Math.hypot(q.x - p.x, q.z - p.z);
  const t = { x: out.z, z: -out.x };
  const forward = (q.x - p.x) * t.x + (q.z - p.z) * t.z >= 0;
  return { f: { a: forward ? p : q, t, n: out }, len };
}

/** Matrix taking wall-local (u, y, d) to world. */
function frameMatrix(f: WallFrame): THREE.Matrix4 {
  return new THREE.Matrix4().set(f.t.x, 0, f.n.x, f.a.x, 0, 1, 0, 0, f.t.z, 0, f.n.z, f.a.z, 0, 0, 0, 1);
}

/** Box spanning u0..u1, y0..y1, d0..d1 in a wall frame; `tilt` (radians) drops its outer edge. */
export function wallBox(f: WallFrame, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, tilt = 0): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(u1 - u0, y1 - y0, d1 - d0);
  if (tilt) {
    // Hinge on the inner top edge.
    geo.translate(0, -(y1 - y0) / 2, (d1 - d0) / 2);
    geo.rotateX(tilt);
    geo.translate((u0 + u1) / 2, y1, d0);
  } else geo.translate((u0 + u1) / 2, (y0 + y1) / 2, (d0 + d1) / 2);
  geo.applyMatrix4(frameMatrix(f));
  return geo;
}

/**
 * A prism along a wall: the section (four (d, y) points round it) swept from u0 to u1, its ends cut
 * slanting: at depth d the start is at u0 + k0·d and the end at u1 + k1·d (mitres at corners).
 */
export function wallPrism(f: WallFrame, u0: number, k0: number, u1: number, k1: number, section: [number, number][]): THREE.BufferGeometry {
  const a = section.map(([d, y]) => [u0 + k0 * d, y, d]);
  const b = section.map(([d, y]) => [u1 + k1 * d, y, d]);
  const pos: number[] = [];
  const quad = (p: number[], q: number[], r: number[], s: number[]) => pos.push(...p, ...q, ...r, ...p, ...r, ...s);
  const n = section.length;
  for (let i = 0; i < n; i++) quad(a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]);
  quad(a[0], a[3], a[2], a[1]);
  quad(b[0], b[1], b[2], b[3]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.applyMatrix4(frameMatrix(f));
  geo.computeVertexNormals();
  return geo;
}

/** A flat half-disc (arch head) standing on the wall at (u, y), facing out, `d` proud of it. */
export function wallArch(f: WallFrame, u: number, y: number, d: number, radius: number, pointed = false): THREE.BufferGeometry {
  let geo: THREE.BufferGeometry;
  if (pointed) {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-radius, 0, 0, radius, 0, 0, 0, radius * 1.4, 0], 3));
    geo.computeVertexNormals();
  } else geo = new THREE.CircleGeometry(radius, 6, 0, Math.PI);
  // Circle faces +z; the frame's z is the wall's outward direction.
  geo.translate(u, y, d);
  geo.applyMatrix4(frameMatrix(f));
  return geo;
}

/** A flat panel of w × h centred at (u, y), `d` proud of the wall, facing out; uv covers `uv` [u0, v0, u1, v1]. */
export function wallPlane(f: WallFrame, u: number, y: number, d: number, w: number, h: number, uv?: [number, number, number, number]): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h);
  if (uv) {
    const a = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) a.setXY(i, uv[0] + a.getX(i) * (uv[2] - uv[0]), uv[1] + a.getY(i) * (uv[3] - uv[1]));
  }
  geo.translate(u, y, d);
  geo.applyMatrix4(frameMatrix(f));
  return geo;
}

/** Give every vertex one colour (for vertex-coloured materials: many tints, one draw call). */
export function colorize(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) (a[i * 3] = c.r), (a[i * 3 + 1] = c.g), (a[i * 3 + 2] = c.b);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

/**
 * Merge into one geometry with position and normal only (mixed sources, indexed or not); with
 * `colors`, vertex colours are kept too (uncoloured parts come out white).
 */
export function mergeAll(geos: THREE.BufferGeometry[], colors = false): THREE.BufferGeometry | null {
  if (!geos.length) return null;
  const flat = geos.map((g) => {
    const x = g.index ? g.toNonIndexed() : g;
    if (colors && !x.attributes.color) colorize(x, 0xffffff);
    for (const name of Object.keys(x.attributes)) if (name !== 'position' && name !== 'normal' && !(colors && name === 'color')) x.deleteAttribute(name);
    if (!x.attributes.normal) x.computeVertexNormals();
    x.clearGroups();
    return x;
  });
  const merged = mergeGeometries(flat);
  geos.forEach((g) => g.dispose());
  flat.forEach((g) => g.dispose());
  return merged;
}
