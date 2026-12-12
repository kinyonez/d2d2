import * as THREE from 'three';
import * as P from '../core/poly';
import type { Vec2 } from '../gen/types';

/**
 * Jiangnan water-town houses (周庄・西塘・乌镇): every house under a gabled roof of dark tiles whose
 * ridge runs with the canal; the upper floor stands back a little from the street, with a pent roof
 * (腰檐) along the step; some gable ends rise above the roof as stepped white firewalls (马头墙).
 *
 * Deep plans are cut into bands across the ridge, one gable each (a house of several bays and
 * courtyards reads as parallel roofs). Roof slopes are the plan, clipped and lifted onto their
 * planes, so any outline (canal-cut, wrapped round a plaza) gets a proper roof.
 */

export const FLOOR = 3.2;
/** Upper floors stand back this far from the eaves sides. */
const SETBACK = 0.7;
const OVER = 0.45;
const PITCH = 0.55;
/** Pent roofs: fall per metre out from the wall, and the tiles' thickness. */
const PENT_PITCH = 0.5;
const PENT_THICK = 0.12;
/** A band is at most this deep across the ridge. */
const MAX_BAND = 8.5;

export interface JiangnanPiece {
  poly: P.Polygon;
  base: number;
  height: number;
  /** Facade test distance: upper floors look past the pent roof below them. */
  reach: number;
  /** The ground floor of the house (doors, shopfronts) vs an upper storey. */
  ground: boolean;
  /** Index of the house it belongs to. */
  house: number;
}

export interface JiangnanParts {
  /** Wall volumes (in the house colour). */
  walls: { geo: THREE.BufferGeometry; color: number }[];
  /** Gable infill and firewalls (house colour). */
  gables: { geo: THREE.BufferGeometry; color: number }[];
  /** Tiled slopes, ridges, firewall copings. */
  roof: THREE.BufferGeometry[];
  pieces: JiangnanPiece[];
}

/** Axis of the ridge for a house: the house's own wall direction nearest the canal's, else its long side. */
export function ridgeAxis(poly: P.Polygon, canals: { pts: Vec2[] }[]): Vec2 {
  const ring = poly[0];
  // The house's own directions: its longest edge and the square to it.
  let best = { x: 1, z: 0 };
  let bestLen = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    const dx = ring[i + 1][0] - ring[i][0];
    const dz = ring[i + 1][1] - ring[i][1];
    const l = Math.hypot(dx, dz);
    if (l > bestLen) (bestLen = l), (best = { x: dx / l, z: dz / l });
  }
  const b = P.bounds(poly);
  const cx = (b.x0 + b.x1) / 2;
  const cz = (b.z0 + b.z1) / 2;
  let near: { d: number; t: Vec2 } | null = null;
  for (const c of canals)
    for (let i = 0; i + 1 < c.pts.length; i++) {
      const a = c.pts[i];
      const e = c.pts[i + 1];
      const d = P.segDist2(cx, cz, a.x, a.z, e.x, e.z);
      if (!near || d < near.d) {
        const l = Math.hypot(e.x - a.x, e.z - a.z) || 1;
        near = { d, t: { x: (e.x - a.x) / l, z: (e.z - a.z) / l } };
      }
    }
  const perp = { x: -best.z, z: best.x };
  if (near && near.d < 14 * 14) {
    const dot = (v: Vec2) => Math.abs(v.x * near!.t.x + v.z * near!.t.z);
    return dot(best) >= dot(perp) ? best : perp;
  }
  // Away from the water: ridge along the long side of the plan.
  const [a0, a1] = P.project(poly, best.x, best.z);
  const [b0, b1] = P.project(poly, perp.x, perp.z);
  return a1 - a0 >= b1 - b0 ? best : perp;
}

/** A strip between across-coordinates c0..c1 (across = dot with n), long enough to cover the plan. */
function strip(ax: Vec2, n: Vec2, c0: number, c1: number, mid: number, half: number): P.Polygon {
  const c = (c0 + c1) / 2;
  return P.orientedRect(n.x * c + ax.x * mid, n.z * c + ax.z * mid, n.x, n.z, (c1 - c0) / 2, half);
}

/** The plan grown by `d` on every side. */
function grow(poly: P.Polygon, d: number): P.MultiPolygon {
  const rings = poly.map((r) => P.bufferPolyline(r.map(([x, z]) => ({ x, z })), 2 * d));
  return P.union(poly, ...rings);
}

/**
 * A tiled sheet with a body: the multipolygon lifted by y(x, z) on top, again `t` below it, and
 * its edges closed between the two (the tiles' thickness seen at the eaves and the ends).
 */
function slab(mp: P.MultiPolygon, y: (x: number, z: number) => number, t: number): THREE.BufferGeometry[] {
  const out = [...lifted(mp, y), ...lifted(mp, (x, z) => y(x, z) - t)];
  const pos: number[] = [];
  for (const poly of mp)
    for (const ring of poly)
      for (let i = 0; i + 1 < ring.length; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[i + 1];
        const ya = y(ax, az);
        const yb = y(bx, bz);
        pos.push(ax, ya, az, bx, ya - t + (yb - ya), bz, bx, yb, bz, ax, ya, az, ax, ya - t, az, bx, yb - t, bz);
      }
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    out.push(g);
  }
  return out;
}

/** A flat multipolygon triangulated, every vertex lifted by y(x, z). */
function lifted(mp: P.MultiPolygon, y: (x: number, z: number) => number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const poly of mp) {
    if (Math.abs(P.ringArea(poly[0])) < 0.05) continue;
    const pts = (r: P.Ring) => r.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, -z));
    const shape = new THREE.Shape(pts(poly[0]));
    for (const hole of poly.slice(1)) shape.holes.push(new THREE.Path(pts(hole)));
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, y(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    out.push(geo);
  }
  return out;
}

function extrude(poly: P.Polygon, y0: number, y1: number): THREE.BufferGeometry {
  const pts = (r: P.Ring) => r.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, -z));
  const shape = new THREE.Shape(pts(poly[0]));
  for (const hole of poly.slice(1)) shape.holes.push(new THREE.Path(pts(hole)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y0, 0);
  return geo;
}

/** Vertical quad strip from (p, y=base) up to (p, top(p)) along an edge, split where top bends. */
function infill(p: Vec2, q: Vec2, base: number, top: (v: Vec2) => number, bends: Vec2[]): THREE.BufferGeometry | null {
  const pts = [p, ...bends, q];
  const pos: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const ya = top(a);
    const yb = top(b);
    if (ya - base < 0.01 && yb - base < 0.01) continue;
    pos.push(a.x, base, a.z, b.x, base, b.z, b.x, yb, b.z, a.x, base, a.z, b.x, yb, b.z, a.x, ya, a.z);
    // And the other winding, so it shows from both sides.
    pos.push(a.x, base, a.z, b.x, yb, b.z, b.x, base, b.z, a.x, base, a.z, a.x, ya, a.z, b.x, yb, b.z);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Box centred on c, `len` along unit t, `w` across, from y0 to y1. */
function beam(c: Vec2, t: Vec2, len: number, w: number, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(len, y1 - y0, w);
  g.rotateY(-Math.atan2(t.z, t.x));
  g.translate(c.x, (y0 + y1) / 2, c.z);
  return g;
}

/**
 * One house: its walls, roofs and the pieces its facades are dressed on.
 * `rand` decides the firewalls.
 */
export function buildHouse(house: number, poly: P.Polygon, height: number, color: number, ax: Vec2, rand: () => number, out: JiangnanParts): void {
  const n = { x: -ax.z, z: ax.x };
  const floors = Math.max(1, Math.round(height / FLOOR));
  const H = height;
  const [lo, hi] = P.project(poly, n.x, n.z);
  const [alo, ahi] = P.project(poly, ax.x, ax.z);
  const mid = (alo + ahi) / 2;
  const halfLen = (ahi - alo) / 2 + 4;
  const bands = Math.max(1, Math.ceil((hi - lo) / MAX_BAND - 0.15));
  const bw = (hi - lo) / bands;
  const firewall = rand() < 0.4;
  const across = (v: Vec2) => v.x * n.x + v.z * n.z;

  if (floors === 1) {
    out.walls.push({ geo: extrude(poly, 0, H), color });
    out.pieces.push({ poly, base: 0, height: H, reach: 0.8, ground: true, house });
  } else {
    out.walls.push({ geo: extrude(poly, 0, FLOOR), color });
    out.pieces.push({ poly, base: 0, height: FLOOR, reach: 0.8, ground: true, house });
  }

  for (let k = 0; k < bands; k++) {
    const c0 = lo + k * bw;
    const c1 = c0 + bw;
    const band = P.intersection(poly, strip(ax, n, c0, c1, mid, halfLen));
    for (const piece of band) {
      if (Math.abs(P.ringArea(piece[0])) < 1.5) continue;
      // The upper storeys stand back from both eaves sides, if the band is deep enough.
      const s = floors > 1 && bw - 2 * SETBACK >= 2.4 ? SETBACK : 0;
      const e0 = c0 + s;
      const e1 = c1 - s;
      const upper = s > 0 ? P.intersection(piece, strip(ax, n, e0, e1, mid, halfLen)) : [piece];
      const roofBase = H;
      const ridge = (e0 + e1) / 2;
      const half = (e1 - e0) / 2;
      const roofY = (x: number, z: number) => roofBase + (half - Math.abs(x * n.x + z * n.z - ridge)) * PITCH;
      for (const up of upper) {
        if (Math.abs(P.ringArea(up[0])) < 1) continue;
        if (floors > 1) {
          out.walls.push({ geo: extrude(up, FLOOR, H), color });
          out.pieces.push({ poly: up, base: FLOOR, height: H, reach: s + 0.8, ground: false, house });
        }
        // Main gable: the plan grown by the overhang, cut to the eaves, each slope lifted onto its plane.
        const reach = grow(up, OVER);
        for (const side of [-1, 1]) {
          const half0 = side < 0 ? strip(ax, n, e0 - OVER, ridge, mid, halfLen) : strip(ax, n, ridge, e1 + OVER, mid, halfLen);
          out.roof.push(...lifted(P.intersection(reach, half0), roofY));
        }
        // Gable infill under the slopes, and the ridge with upturned ends.
        const ring = up[0];
        for (let i = 0; i + 1 < ring.length; i++) {
          const p = { x: ring[i][0], z: ring[i][1] };
          const q = { x: ring[i + 1][0], z: ring[i + 1][1] };
          const ap = across(p) - ridge;
          const aq = across(q) - ridge;
          const bends: Vec2[] = [];
          if (ap * aq < 0) {
            const f = ap / (ap - aq);
            bends.push({ x: p.x + (q.x - p.x) * f, z: p.z + (q.z - p.z) * f });
          }
          const g = infill(p, q, H, (v) => Math.max(H, roofY(v.x, v.z)), bends);
          if (g) out.gables.push({ geo: g, color });
          // Firewall on a full-width gable end: stepped white wall above the roof, tile-capped.
          const len = Math.hypot(q.x - p.x, q.z - p.z);
          const t = { x: (q.x - p.x) / (len || 1), z: (q.z - p.z) / (len || 1) };
          if (firewall && len > 2 * half * 0.85 && Math.abs(t.x * n.x + t.z * n.z) > 0.95) {
            const c = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
            const rise = half * PITCH;
            for (let st = 0; st < 3; st++) {
              const w = len * (1 - st / 3) + 0.2;
              const top = H + rise * ((st + 1) / 3) + 0.55;
              out.gables.push({ geo: beam(c, t, w, 0.3, H, top), color });
              out.roof.push(beam(c, t, w + 0.24, 0.5, top, top + 0.14));
              // Little upturned "horse heads" at each step's ends.
              for (const e of [-1, 1]) {
                const tip = { x: c.x + t.x * e * (w / 2 + 0.1), z: c.z + t.z * e * (w / 2 + 0.1) };
                out.roof.push(beam(tip, t, 0.4, 0.4, top + 0.1, top + 0.32));
              }
            }
          }
        }
        // Ridge: where the ridge line crosses this piece.
        const line = P.intersection(up, strip(ax, n, ridge - 0.05, ridge + 0.05, mid, halfLen));
        for (const seg of line) {
          const [r0, r1] = P.project([seg], ax.x, ax.z);
          if (r1 - r0 < 0.5) continue;
          const cm = (r0 + r1) / 2;
          const c = { x: ax.x * cm + n.x * ridge, z: ax.z * cm + n.z * ridge };
          const top = roofBase + half * PITCH;
          out.roof.push(beam(c, ax, r1 - r0 + 2 * OVER, 0.26, top - 0.02, top + 0.22));
          for (const e of [-1, 1]) {
            const g = new THREE.BoxGeometry(0.7, 0.16, 0.2);
            g.translate(e * 0.25, 0, 0);
            g.rotateZ(e * 0.5);
            g.rotateY(-Math.atan2(ax.z, ax.x));
            const tip = { x: c.x + ax.x * e * ((r1 - r0) / 2 + OVER), z: c.z + ax.z * e * ((r1 - r0) / 2 + OVER) };
            g.translate(tip.x, top + 0.3, tip.z);
            out.roof.push(g);
          }
        }
      }
      // Pent roof along each eaves side where the upper storey stands back: a tiled slab with a roll
      // of tile ends along its eave, the ground-floor walls carried up to meet its underside.
      if (s > 0) {
        const reach = grow(piece, OVER);
        const yTop = FLOOR + 0.55;
        for (const side of [-1, 1]) {
          // Distance out from the upper wall, and the slope falling away from it.
          const wall = side < 0 ? e0 : e1;
          const out1 = (x: number, z: number) => (wall - (x * n.x + z * n.z)) * -side;
          const y = (x: number, z: number) => yTop - out1(x, z) * PENT_PITCH;
          const sheet = P.intersection(reach, side < 0 ? strip(ax, n, c0 - OVER, e0, mid, halfLen) : strip(ax, n, e1, c1 + OVER, mid, halfLen));
          out.roof.push(...slab(sheet, y, PENT_THICK));
          // Tile ends: a roll along the eave line, as long as the sheet is there.
          const eave = side < 0 ? c0 - OVER : c1 + OVER;
          const lip = P.intersection(sheet, strip(ax, n, eave - 0.06 * side - 0.03, eave - 0.06 * side + 0.03, mid, halfLen));
          for (const seg of lip) {
            const [r0, r1] = P.project([seg], ax.x, ax.z);
            if (r1 - r0 < 0.3) continue;
            const c = { x: ax.x * ((r0 + r1) / 2) + n.x * eave, z: ax.z * ((r0 + r1) / 2) + n.z * eave };
            const yl = yTop - (s + OVER) * PENT_PITCH - PENT_THICK / 2;
            const roll = new THREE.CylinderGeometry(0.075, 0.075, r1 - r0, 6);
            roll.rotateZ(Math.PI / 2);
            roll.rotateY(-Math.atan2(ax.z, ax.x));
            roll.translate(c.x, yl, c.z);
            out.roof.push(roll);
          }
          // The ground floor's walls under the slab, up to its underside (no gap at the wall head).
          for (const under of P.intersection(piece, side < 0 ? strip(ax, n, c0 - 1, e0, mid, halfLen) : strip(ax, n, e1, c1 + 1, mid, halfLen))) {
            const ring = under[0];
            for (let i = 0; i + 1 < ring.length; i++) {
              const p = { x: ring[i][0], z: ring[i][1] };
              const q = { x: ring[i + 1][0], z: ring[i + 1][1] };
              const g = infill(p, q, FLOOR, (v) => y(v.x, v.z) - PENT_THICK + 0.01, []);
              if (g) out.gables.push({ geo: g, color });
            }
          }
        }
      }
    }
  }
}
