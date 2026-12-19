import * as THREE from 'three';
import * as P from '../core/poly';
import type { Vec2 } from '../gen/types';
import type { WallFrame } from './geom';

/**
 * Jiangnan water-town houses (周庄・西塘・乌镇): every house under a gabled roof of dark tiles whose
 * ridge runs with the canal; the upper floor stands back a little from the street, with a pent roof
 * (腰檐) along the step; some gable ends rise above the roof as stepped white firewalls (马头墙).
 *
 * Deep plans are cut into bands across the ridge, one gable each (a house of several bays and
 * courtyards reads as parallel roofs). Roof slopes are the plan, clipped and lifted onto their
 * planes, so any outline (canal-cut, wrapped round a plaza) gets a proper roof. Where houses (or the
 * bands of one) meet, each roof stops at the line between them instead of running on through the other.
 */

export const FLOOR = 3.2;
/** Upper floors stand back this far from the eaves sides. */
const SETBACK = 0.7;
const OVER = 0.45;
const PITCH = 0.55;
/** Pent roofs: fall per metre out from the wall. */
const PENT_PITCH = 0.5;
/** Thickness of the tiles, on main and pent roofs alike. */
const THICK = 0.12;
/** The border of tile ends along every open edge of a roof: its width, and how far it stands over and under the tiles. */
const RIM = { width: 0.16, over: 0.03, under: 0.08 };
/** Walls standing on others reach this far down over them: edge to edge, vertex snapping opens cracks. */
const LAP = 0.08;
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

/** The plan grown by `d` square out from every wall, the corners mitred. */
function grow(poly: P.Polygon, d: number): P.MultiPolygon {
  const bands: P.Polygon[] = [];
  poly.forEach((ring, r) => {
    // Corners only: points along a straight wall, or on top of each other, have no mitre to speak of.
    const all = ring.slice(0, -1).filter((p, i, o) => Math.hypot(p[0] - o[(i + 1) % o.length][0], p[1] - o[(i + 1) % o.length][1]) > 0.01);
    const pts = all.filter((q, i) => {
      const p = all[(i - 1 + all.length) % all.length];
      const n = all[(i + 1) % all.length];
      return Math.abs((q[0] - p[0]) * (n[1] - p[1]) - (q[1] - p[1]) * (n[0] - p[0])) > 0.005 * Math.hypot(n[0] - p[0], n[1] - p[1]);
    });
    if (pts.length < 3) return;
    // Out of the plan: outwards from the outline, into its holes.
    const turn = (P.ringArea(ring) > 0 ? 1 : -1) * (r === 0 ? 1 : -1);
    const out = pts.map((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return { x: (turn * (q[1] - p[1])) / l, z: (-turn * (q[0] - p[0])) / l };
    });
    const grown = pts.map((p, i): P.Pair => {
      const a = out[(i - 1 + pts.length) % pts.length];
      const b = out[i];
      const k = d / Math.max(0.5, 1 + a.x * b.x + a.z * b.z);
      return [p[0] + (a.x + b.x) * k, p[1] + (a.z + b.z) * k];
    });
    pts.forEach((p, i) => {
      const j = (i + 1) % pts.length;
      bands.push([[p, pts[j], grown[j], grown[i], p]]);
    });
  });
  return P.union(poly, ...bands);
}

/**
 * A tiled sheet with a body: the multipolygon lifted by y(x, z) on top, again `t` below it, and
 * its edges closed between the two (the tiles' thickness seen at the eaves and the ends).
 */
function slab(sheet: P.MultiPolygon, y: (x: number, z: number) => number, t: number): THREE.BufferGeometry[] {
  const mp = sheet.filter((poly) => P.area([poly]) > 0.005);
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
  // No underside: it is never in view, but where the wall laps over the one below it would glint through.
  const normal = geo.getAttribute('normal');
  const keep: number[] = [];
  for (let i = 0; i < normal.count; i++) if (normal.getY(i) > -0.5) keep.push(i);
  const open = new THREE.BufferGeometry();
  for (const name of Object.keys(geo.attributes)) {
    const src = geo.getAttribute(name);
    const n = src.itemSize;
    const data = new Float32Array(keep.length * n);
    keep.forEach((v, k) => {
      for (let c = 0; c < n; c++) data[k * n + c] = src.array[v * n + c];
    });
    open.setAttribute(name, new THREE.Float32BufferAttribute(data, n));
  }
  return open;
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

/** A house to build (buildHouses). */
export interface JiangnanHouse {
  /** Its index among the stage's houses (-1: in the ring outside the map). */
  house: number;
  poly: P.Polygon;
  height: number;
  color: number;
  /** Direction of the ridge. */
  ax: Vec2;
  /** Stepped white walls over its gable ends. */
  firewall: boolean;
  out: JiangnanParts;
}

/** One gable's width of a house: its plan, and the plan of the upper storey on it. */
interface Band {
  c0: number;
  c1: number;
  /** Setback of the upper storey on either eaves side. */
  s: number;
  piece: P.Polygon;
  upper: P.Polygon[];
}

interface Plan extends JiangnanHouse {
  floors: number;
  mid: number;
  halfLen: number;
  bands: Band[];
}

/**
 * What a roof over `a` must leave to the one over `b` next to it: all that lies past the line between
 * the two plans, carried on outwards from where they part. Without it, the overhang that reaches out
 * further (the walls are seldom quite flush) would keep a tip beyond the end of the other.
 */
function pastSeams(a: P.Polygon, b: P.Polygon): P.Polygon[] {
  const out: P.Polygon[] = [];
  const ring = a[0];
  const n = ring.length - 1;
  const ccw = P.ringArea(ring) > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[i + 1];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.3) continue;
    const t = { x: (q[0] - p[0]) / len, z: (q[1] - p[1]) / len };
    // Out of `a`, onto the side of `b`.
    const o = { x: t.z * ccw, z: -t.x * ccw };
    for (let j = 0; j + 1 < b[0].length; j++) {
      const [u, v] = [b[0][j], b[0][j + 1]].map(([x, z]) => ({ u: (x - p[0]) * t.x + (z - p[1]) * t.z, d: (x - p[0]) * o.x + (z - p[1]) * o.z }));
      if (Math.abs(u.d) > 0.03 || Math.abs(v.d) > 0.03) continue;
      const u0 = Math.max(0, Math.min(u.u, v.u));
      const u1 = Math.min(len, Math.max(u.u, v.u));
      if (u1 - u0 < 0.3) continue;
      for (const e of [-1, 1]) {
        // How far `a` goes on alone past the end of `b`: a real length of wall keeps its own eaves.
        const run = e < 0 ? u0 : len - u1;
        if (run > 1) continue;
        // Nor where `a` turns the corner round `b`.
        const next = e < 0 ? ring[(i - 1 + n) % n] : ring[(i + 2) % n];
        const corner = e < 0 ? p : q;
        if ((next[0] - corner[0]) * o.x + (next[1] - corner[1]) * o.z > 0.05) continue;
        const c = e < 0 ? u0 - (run + 1.2) / 2 : u1 + (run + 1.2) / 2;
        out.push(P.orientedRect(p[0] + t.x * c + o.x * 0.75, p[1] + t.z * c + o.z * 0.75, t.x, t.z, (run + 1.2) / 2, 0.75));
      }
    }
  }
  return out;
}

/**
 * The border of a sheet along its open edges, whichever way they run (eaves, gable ends, edges cut
 * slanting along a canal): thicker than the tiles, and inside the sheet's own outline.
 */
function rim(sheet: P.MultiPolygon, y: (x: number, z: number) => number, t: number, open: (x: number, z: number) => boolean): THREE.BufferGeometry[] {
  const strips: P.Polygon[] = [];
  for (const poly of sheet)
    poly.forEach((ring, r) => {
      const turn = (P.ringArea(ring) > 0 ? 1 : -1) * (r === 0 ? 1 : -1);
      for (let i = 0; i + 1 < ring.length; i++) {
        const [p, q] = [ring[i], ring[i + 1]];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 0.01) continue;
        const d = { x: (q[0] - p[0]) / len, z: (q[1] - p[1]) / len };
        const out = { x: turn * d.z, z: -turn * d.x };
        // Runs of the edge with nothing beyond it.
        const n = Math.ceil(len / 0.1);
        for (let k = 0, from = -1; k <= n; k++) {
          const u = ((k + 0.5) / n) * len;
          const free = k < n && open(p[0] + d.x * u + out.x * 0.04, p[1] + d.z * u + out.z * 0.04);
          if (free && from < 0) from = k;
          if (free || from < 0) continue;
          const [u0, u1] = [(from / n) * len, (k / n) * len];
          const c = (u0 + u1) / 2;
          // (Past the edge on the outside: the sheet's outline cuts it.)
          strips.push(P.orientedRect(p[0] + d.x * c, p[1] + d.z * c, d.x, d.z, (u1 - u0) / 2, RIM.width));
          from = -1;
        }
      }
    });
  if (!strips.length) return [];
  return slab(P.intersection(sheet, P.union(strips[0], ...strips.slice(1))), (x, z) => y(x, z) + RIM.over, t + RIM.over + RIM.under);
}

/** Plans and roofs already in place at one level, for new roofs to stop at. */
class Taken {
  /** The plans themselves. */
  private readonly plans: { poly: P.Polygon; b: ReturnType<typeof P.bounds> }[] = [];
  addPlan(poly: P.Polygon) {
    this.plans.push({ poly, b: P.bounds(poly) });
    this.add([poly], poly);
  }
  /** Whether a plan covers the point. */
  over(x: number, z: number): boolean {
    return this.plans.some(({ poly, b }) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && P.pointInPolygon(poly, x, z));
  }
  /** The plan grown by the overhang, up to the lines where its neighbours' roofs begin. */
  overhung(own: P.Polygon): P.MultiPolygon {
    const b = P.bounds(own);
    const cuts = this.plans.flatMap((o) =>
      o.poly !== own && o.b.x0 < b.x1 + 0.1 && o.b.x1 > b.x0 - 0.1 && o.b.z0 < b.z1 + 0.1 && o.b.z1 > b.z0 - 0.1 ? pastSeams(own, o.poly) : [],
    );
    return P.difference(grow(own, OVER), ...cuts);
  }
  /** The tiled sheets as built, for their borders. */
  private readonly sheets: { mp: P.MultiPolygon; b: ReturnType<typeof P.bounds>; y: (x: number, z: number) => number; roof: THREE.BufferGeometry[] }[] = [];
  /** Lays a tiled sheet (its top at y) into `roof`; its border follows with rims(). */
  tile(mp: P.MultiPolygon, y: (x: number, z: number) => number, roof: THREE.BufferGeometry[]) {
    if (!mp.length) return;
    roof.push(...slab(mp, y, THICK));
    this.sheets.push({ mp, b: P.bounds(mp), y, roof });
  }
  /** Borders on all the sheets, once they all lie: none where another sheet or a house carries on. */
  rims() {
    for (const { mp, b, y, roof } of this.sheets) {
      const near = [...this.plans.map((o) => ({ mp: [o.poly], b: o.b })), ...this.sheets].filter(
        (o) => o.b.x0 < b.x1 + 0.1 && o.b.x1 > b.x0 - 0.1 && o.b.z0 < b.z1 + 0.1 && o.b.z1 > b.z0 - 0.1,
      );
      const open = (x: number, z: number) => !near.some((o) => x > o.b.x0 && x < o.b.x1 && z > o.b.z0 && z < o.b.z1 && o.mp.some((poly) => P.pointInPolygon(poly, x, z)));
      roof.push(...rim(mp, y, THICK, open));
    }
  }
  private readonly items: { mp: P.MultiPolygon; b: ReturnType<typeof P.bounds>; own?: P.Polygon; within?: P.Polygon }[] = [];
  /** `within`: only roofs of the house with this plan keep off it. */
  add(mp: P.MultiPolygon, own?: P.Polygon, within?: P.Polygon) {
    if (mp.length) this.items.push({ mp, b: P.bounds(mp), own, within });
  }
  /** The part of `mp` that is still free (`own`: not counting what belongs to that plan). */
  rest(mp: P.MultiPolygon, own?: P.Polygon, house?: P.Polygon): P.MultiPolygon {
    if (!mp.length) return mp;
    const b = P.bounds(mp);
    const near = this.items.filter((o) => !(own && o.own === own) && (!o.within || o.within === house) && o.b.x0 < b.x1 && o.b.x1 > b.x0 && o.b.z0 < b.z1 && o.b.z1 > b.z0);
    return near.length ? P.difference(mp, ...near.map((o) => o.mp)) : mp;
  }
  /** The part of `mp`, the roof over `own`, that is still free and joined to `own`. */
  free(mp: P.MultiPolygon, own: P.Polygon, house: P.Polygon): P.MultiPolygon {
    const left = this.rest(mp, own, house);
    return left === mp ? mp : left.filter((part) => P.area(P.intersection(part, own)) > 0.02);
  }
}

/**
 * Hangs a small eave on a wall at height y (its frame and length; per end, how far it moves along the
 * wall for each metre out to meet the next wall's eave on the corner, null = a free end).
 */
export type HangEave = (f: WallFrame, len: number, y: number, mitre: [number | null, number | null]) => THREE.BufferGeometry[];

/**
 * The houses, with their roofs fitted to each other: walls, roofs and the pieces facades are dressed
 * on. Returns what hangs the small eaves on their walls, each fitted to what is there before it.
 */
export function buildHouses(houses: JiangnanHouse[]): HangEave {
  const plans = houses.map(planHouse);
  // Roofs on the ground floor (of low houses, and pent roofs) and those on the upper floor are two
  // levels that never meet. Each keeps off the plans of the others on its level, and off the eaves
  // that are there already.
  const low = new Taken();
  const high = new Taken();
  for (const h of plans)
    for (const band of h.bands) {
      low.addPlan(band.piece);
      if (h.floors > 1) for (const up of band.upper) high.addPlan(up);
    }
  for (const h of plans)
    for (const band of h.bands) {
      if (h.bands.length < 2) continue;
      // Between the bands of one house the overhang at the gable ends is parted on the line between
      // them too: the two slopes meet in a valley there.
      const { c0, c1, piece, upper } = band;
      const own = strip(h.ax, { x: -h.ax.z, z: h.ax.x }, c0, c1, h.mid, h.halfLen);
      low.add(P.intersection(low.overhung(piece), own), piece, h.poly);
      if (h.floors > 1) for (const up of upper) high.add(P.intersection(high.overhung(up), own), up, h.poly);
    }
  for (const h of plans) buildHouse(h, low, high);
  low.rims();
  high.rims();
  return (f, len, y, mitre) => hangEave(low, f, len, y, mitre);
}

/**
 * A small eave: a tiled slab falling away from the wall, with a border of tile ends. A free end
 * runs 0.3 past the wall, unless a neighbour's wall carries on from there; where a house or another
 * roof stands in the way, it stops there, with no tongue left in front of that.
 */
function hangEave(low: Taken, f: WallFrame, len: number, y: number, mitre: [number | null, number | null]): THREE.BufferGeometry[] {
  const out = 0.675;
  const fall = 0.483;
  const thick = 0.14;
  const at = (u: number, d: number): P.Pair => [f.a.x + f.t.x * u + f.n.x * d, f.a.z + f.t.z * u + f.n.z * d];
  const free = (u: number) => (low.over(...at(u, -0.12)) ? 0 : 0.3);
  const ends = [-free(-0.15), len + free(len + 0.15)];
  const from = (d: number) => (mitre[0] === null ? ends[0] : mitre[0] * d);
  const to = (d: number) => (mitre[1] === null ? ends[1] : len + mitre[1] * d);
  if (to(out) - from(out) < 0.2) return [];
  const quad = (d0: number, d1: number): P.Polygon => [[at(from(d0), d0), at(to(d0), d0), at(to(d1), d1), at(from(d1), d1), at(from(d0), d0)]];
  const dist = (x: number, z: number) => (x - f.a.x) * f.n.x + (z - f.a.z) * f.n.z;
  // Only what still hangs on the wall, not a scrap cut off beyond a neighbour's corner.
  const whole: P.MultiPolygon = [quad(0, out)];
  const left = low.rest(whole);
  const shadows = left === whole ? [] : P.difference(whole, left).filter((c) => P.area([c]) > 0.002).flatMap((c) => shadow(c, f.n, out));
  const sheet = (shadows.length ? P.difference(left, ...shadows) : left).filter((part) => P.area([part]) > 0.05 && part[0].some(([x, z]) => dist(x, z) < 0.02));
  if (!sheet.length) return [];
  low.add(sheet);
  const top = (x: number, z: number) => y - dist(x, z) * fall;
  // Open all round but at the wall and on the mitres, where the next wall's eave carries on.
  const open = (x: number, z: number) => {
    const d = dist(x, z);
    const u = (x - f.a.x) * f.t.x + (z - f.a.z) * f.t.z;
    return d > 0 && (d > out || ((mitre[0] === null || u > from(d)) && (mitre[1] === null || u < to(d)))) && !low.over(x, z);
  };
  return [...slab(sheet, top, thick), ...rim(sheet, top, thick, open)];
}

/** What lies in front of a shape, up to `d` along n: the shape swept that way, edge by edge. */
function shadow(poly: P.Polygon, n: Vec2, d: number): P.Polygon[] {
  const out: P.Polygon[] = [];
  const ring = poly[0];
  for (let i = 0; i + 1 < ring.length; i++) {
    const [p, q] = [ring[i], ring[i + 1]];
    const swept: P.Polygon = [[p, q, [q[0] + n.x * d, q[1] + n.z * d], [p[0] + n.x * d, p[1] + n.z * d], p]];
    if (Math.abs(P.ringArea(swept[0])) > 0.002) out.push(swept);
  }
  return out;
}

function planHouse(h: JiangnanHouse): Plan {
  const { poly, ax } = h;
  const n = { x: -ax.z, z: ax.x };
  const floors = Math.max(1, Math.round(h.height / FLOOR));
  const [lo, hi] = P.project(poly, n.x, n.z);
  const [alo, ahi] = P.project(poly, ax.x, ax.z);
  const mid = (alo + ahi) / 2;
  const halfLen = (ahi - alo) / 2 + 4;
  const count = Math.max(1, Math.ceil((hi - lo) / MAX_BAND - 0.15));
  const bw = (hi - lo) / count;
  const bands: Band[] = [];
  for (let k = 0; k < count; k++) {
    const c0 = lo + k * bw;
    const c1 = c0 + bw;
    // The upper storeys stand back from both eaves sides, if the band is deep enough.
    const s = floors > 1 && bw - 2 * SETBACK >= 2.4 ? SETBACK : 0;
    for (const piece of P.intersection(poly, strip(ax, n, c0, c1, mid, halfLen))) {
      if (Math.abs(P.ringArea(piece[0])) < 1.5) continue;
      const upper = (s > 0 ? P.intersection(piece, strip(ax, n, c0 + s, c1 - s, mid, halfLen)) : [piece]).filter((up) => Math.abs(P.ringArea(up[0])) >= 1);
      bands.push({ c0, c1, s, piece, upper });
    }
  }
  return { ...h, floors, mid, halfLen, bands };
}

function buildHouse(plan: Plan, low: Taken, high: Taken): void {
  const { house, poly, color, ax, firewall, out, floors, mid, halfLen } = plan;
  const n = { x: -ax.z, z: ax.x };
  const H = plan.height;
  const across = (v: Vec2) => v.x * n.x + v.z * n.z;

  if (floors === 1) {
    out.walls.push({ geo: extrude(poly, 0, H), color });
    out.pieces.push({ poly, base: 0, height: H, reach: 0.8, ground: true, house });
  } else {
    out.walls.push({ geo: extrude(poly, 0, FLOOR), color });
    out.pieces.push({ poly, base: 0, height: FLOOR, reach: 0.8, ground: true, house });
  }

  for (const { c0, c1, s, piece, upper } of plan.bands) {
    const e0 = c0 + s;
    const e1 = c1 - s;
    const roofBase = H;
    const ridge = (e0 + e1) / 2;
    const half = (e1 - e0) / 2;
    const roofY = (x: number, z: number) => roofBase + (half - Math.abs(x * n.x + z * n.z - ridge)) * PITCH;
    for (const up of upper) {
      if (floors > 1) {
        out.walls.push({ geo: extrude(up, FLOOR - LAP, H), color });
        out.pieces.push({ poly: up, base: FLOOR, height: H, reach: s + 0.8, ground: false, house });
      }
      // Main gable: the plan grown by the overhang, cut to the eaves, each slope a tiled slab lying on
      // its plane (roofY, where the walls end).
      const level = floors > 1 ? high : low;
      const reach = level.free(level.overhung(up), up, poly);
      level.add(reach, up);
      for (const side of [-1, 1]) {
        const half0 = side < 0 ? strip(ax, n, e0 - OVER, ridge, mid, halfLen) : strip(ax, n, ridge, e1 + OVER, mid, halfLen);
        const sheet = P.intersection(reach, half0);
        level.tile(sheet, (x, z) => roofY(x, z) + THICK, out.roof);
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
        const g = infill(p, q, H - LAP, (v) => Math.max(H, roofY(v.x, v.z)), bends);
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
      const thread = strip(ax, n, ridge - 0.05, ridge + 0.05, mid, halfLen);
      const line = P.intersection(up, thread);
      const roofed = P.intersection(reach, thread).map((seg) => P.project([seg], ax.x, ax.z));
      for (const seg of line) {
        const [u0, u1] = P.project([seg], ax.x, ax.z);
        if (u1 - u0 < 0.5) continue;
        // Out over the gable ends as far as the tiles go.
        const under = roofed.filter(([a, b]) => a < u1 && b > u0);
        const r0 = Math.max(u0 - OVER, Math.min(u0, ...under.map((x) => x[0])));
        const r1 = Math.min(u1 + OVER, Math.max(u1, ...under.map((x) => x[1])));
        const cm = (r0 + r1) / 2;
        const c = { x: ax.x * cm + n.x * ridge, z: ax.z * cm + n.z * ridge };
        const top = roofBase + half * PITCH + THICK;
        out.roof.push(beam(c, ax, r1 - r0, 0.26, top - 0.08, top + 0.22));
        for (const e of [-1, 1]) {
          // No upturned end where the ridge runs up against a neighbour.
          if ((e < 0 ? u0 - r0 : r1 - u1) < OVER * 0.8) continue;
          const g = new THREE.BoxGeometry(0.7, 0.16, 0.2);
          g.translate(e * 0.25, 0, 0);
          g.rotateZ(e * 0.5);
          g.rotateY(-Math.atan2(ax.z, ax.x));
          const tip = { x: c.x + ax.x * e * ((r1 - r0) / 2), z: c.z + ax.z * e * ((r1 - r0) / 2) };
          g.translate(tip.x, top + 0.3, tip.z);
          out.roof.push(g);
        }
      }
    }
    // Pent roof along each eaves side where the upper storey stands back: a tiled slab, the ground-floor walls carried up to meet its underside.
    if (s > 0) {
      const reach = low.free(low.overhung(piece), piece, poly);
      low.add(reach, piece);
      const yTop = FLOOR + 0.55;
      for (const side of [-1, 1]) {
        // Distance out from the upper wall, and the slope falling away from it.
        const wall = side < 0 ? e0 : e1;
        const out1 = (x: number, z: number) => (wall - (x * n.x + z * n.z)) * -side;
        const y = (x: number, z: number) => yTop - out1(x, z) * PENT_PITCH;
        const sheet = P.intersection(reach, side < 0 ? strip(ax, n, c0 - OVER, e0, mid, halfLen) : strip(ax, n, e1, c1 + OVER, mid, halfLen));
        low.tile(sheet, y, out.roof);
        // The ground floor's walls under the slab, up to its underside (no gap at the wall head).
        for (const under of P.intersection(piece, side < 0 ? strip(ax, n, c0 - 1, e0, mid, halfLen) : strip(ax, n, e1, c1 + 1, mid, halfLen))) {
          const ring = under[0];
          for (let i = 0; i + 1 < ring.length; i++) {
            const p = { x: ring[i][0], z: ring[i][1] };
            const q = { x: ring[i + 1][0], z: ring[i + 1][1] };
            const g = infill(p, q, FLOOR - LAP, (v) => y(v.x, v.z) - THICK + 0.01, []);
            if (g) out.gables.push({ geo: g, color });
          }
        }
      }
    }
  }
}
