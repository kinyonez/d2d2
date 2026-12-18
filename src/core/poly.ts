import * as pcNs from 'polygon-clipping';
import type { MultiPolygon, Pair, Polygon, Ring } from 'polygon-clipping';
import type { Grid } from './grid';

/**
 * Polygon helpers over polygon-clipping (x, z pairs). Shapes are MultiPolygons: a list of polygons,
 * each an outer ring followed by any holes.
 */

// The package ships a default export at runtime but types its functions as named exports.
const pc = ((pcNs as unknown as { default?: typeof pcNs }).default ?? pcNs) as typeof pcNs;

export type { MultiPolygon, Pair, Polygon, Ring };

type Geom = Polygon | MultiPolygon;

/**
 * Clip ops; geometry is rounded first (to 1 mm) so near-coincident edges don't trip the sweep. Should
 * one trip it all the same, it is tried again on coarser grids.
 */
function clip(op: (a: Geom, ...b: Geom[]) => MultiPolygon, geoms: Geom[]): MultiPolygon {
  for (const grid of [1000, 700, 450, 200]) {
    try {
      const [a, ...b] = geoms.map((g) => round(g, grid));
      return op(a, ...b);
    } catch (e) {
      if (grid === 200) throw e;
    }
  }
  return [];
}
export const union = (a: Geom, ...b: Geom[]): MultiPolygon => clip(pc.union, [a, ...b]);
export const intersection = (a: Geom, ...b: Geom[]): MultiPolygon => clip(pc.intersection, [a, ...b]);
export const difference = (a: Geom, ...b: Geom[]): MultiPolygon => (b.length ? clip(pc.difference, [a, ...b]) : asMulti(round(a)));

function asMulti(g: Geom): MultiPolygon {
  return isMulti(g) ? g : [g];
}
function isMulti(g: Geom): g is MultiPolygon {
  return Array.isArray(g[0]?.[0]?.[0]);
}
function round(g: Geom, grid = 1000): Geom {
  const r = (v: number) => Math.round(v * grid) / grid;
  const ring = (rg: Ring): Ring => rg.map(([x, z]) => [r(x), r(z)] as Pair);
  return isMulti(g) ? g.map((p) => p.map(ring)) : g.map(ring);
}

export function rect(x0: number, z0: number, x1: number, z1: number): Polygon {
  return [
    [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
      [x0, z0],
    ],
  ];
}

/** Rectangle centred on (cx, cz) with half extents hu along unit u and hv along u's left normal. */
export function orientedRect(cx: number, cz: number, ux: number, uz: number, hu: number, hv: number): Polygon {
  const vx = -uz;
  const vz = ux;
  const pt = (a: number, b: number): Pair => [cx + ux * a + vx * b, cz + uz * a + vz * b];
  const r: Ring = [pt(-hu, -hv), pt(hu, -hv), pt(hu, hv), pt(-hu, hv)];
  r.push(r[0]);
  return [r];
}

/** Regular polygon approximating a disc. */
export function disc(cx: number, cz: number, radius: number, sides = 10): Polygon {
  const r: Ring = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    r.push([cx + Math.cos(a) * radius, cz + Math.sin(a) * radius]);
  }
  r.push(r[0]);
  return [r];
}

/**
 * A polyline thickened to the given width: both sides offset along the averaged normal (mitred),
 * square ends. Meant for gently bending lines (bend radius well over half the width).
 */
export function bufferPolyline(pts: { x: number; z: number }[], width: number): MultiPolygon {
  const h = width / 2;
  const left: Pair[] = [];
  const right: Pair[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    // Mitre: scale the normal so each side stays h from both neighbouring segments.
    let k = 1;
    if (i > 0 && i < n - 1) {
      const sx = pts[i].x - a.x;
      const sz = pts[i].z - a.z;
      const sl = Math.hypot(sx, sz) || 1;
      k = 1 / Math.max(0.5, (sx * tx + sz * tz) / sl);
    }
    left.push([pts[i].x - tz * h * k, pts[i].z + tx * h * k]);
    right.push([pts[i].x + tz * h * k, pts[i].z - tx * h * k]);
  }
  const ring: Ring = [...left, ...right.reverse()];
  ring.push(ring[0]);
  // A union with itself tidies any small self-overlap at tight bends.
  return union([ring]);
}

export function ringArea(r: Ring): number {
  let s = 0;
  for (let i = 0; i + 1 < r.length; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return s / 2;
}

export function area(g: MultiPolygon): number {
  let s = 0;
  for (const p of g) p.forEach((r, i) => (s += i === 0 ? Math.abs(ringArea(r)) : -Math.abs(ringArea(r))));
  return s;
}

export function pointInPolygon(p: Polygon, x: number, z: number): boolean {
  let inside = false;
  for (const r of p)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, zi] = r[i];
      const [xj, zj] = r[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
  return inside;
}

/** Squared distance from (x, z) to the nearest edge of a polygon. */
export function edgeDist2(p: Polygon, x: number, z: number): number {
  let best = Infinity;
  for (const r of p)
    for (let i = 0; i + 1 < r.length; i++) best = Math.min(best, segDist2(x, z, r[i][0], r[i][1], r[i + 1][0], r[i + 1][1]));
  return best;
}

export function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  const x = ax + dx * t - px;
  const z = az + dz * t - pz;
  return x * x + z * z;
}

export function bounds(g: Geom): { x0: number; z0: number; x1: number; z1: number } {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const p of asMulti(g))
    for (const [x, z] of p[0]) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
  return { x0, z0, x1, z1 };
}

/** Range of the shape's projection onto the unit direction (nx, nz). */
export function project(g: Geom, nx: number, nz: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of asMulti(g))
    for (const [x, z] of p[0]) {
      const d = x * nx + z * nz;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
  return [lo, hi];
}

/**
 * Call fn for every cell whose centre lies inside the shape, or within `grow` metres of its outline
 * (grow > 0 rasterises a little generously, so collision never lets the player into a drawn wall).
 */
export function rasterize<T extends Uint8Array | Int16Array | Float32Array | Int32Array>(
  grid: Grid<T>,
  g: Geom,
  fn: (i: number) => void,
  grow = 0,
): void {
  const g2 = grow * grow;
  const xs: number[] = [];
  for (const p of asMulti(g)) {
    const b = bounds([p]);
    const cz0 = Math.max(0, grid.cz(b.z0 - grow));
    const cz1 = Math.min(grid.h - 1, grid.cz(b.z1 + grow));
    const hit = new Set<number>();
    // Scanlines through cell centres: fill between edge crossings (even-odd, holes included).
    for (let z = cz0; z <= cz1; z++) {
      const wz = grid.wz(z);
      xs.length = 0;
      for (const r of p)
        for (let i = 0; i + 1 < r.length; i++) {
          const [ax, az] = r[i];
          const [bx, bz] = r[i + 1];
          if (az > wz !== bz > wz) xs.push(ax + ((wz - az) / (bz - az)) * (bx - ax));
        }
      xs.sort((a, c) => a - c);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, Math.ceil((xs[k] - grid.ox) / grid.cell - 0.5));
        const x1 = Math.min(grid.w - 1, Math.ceil((xs[k + 1] - grid.ox) / grid.cell - 0.5) - 1);
        for (let x = x0; x <= x1; x++) hit.add(grid.idx(x, z));
      }
    }
    // Cells near the outline.
    if (grow > 0)
      for (const r of p)
        for (let i = 0; i + 1 < r.length; i++) {
          const [ax, az] = r[i];
          const [bx, bz] = r[i + 1];
          const x0 = Math.max(0, grid.cx(Math.min(ax, bx) - grow));
          const x1 = Math.min(grid.w - 1, grid.cx(Math.max(ax, bx) + grow));
          const z0 = Math.max(0, grid.cz(Math.min(az, bz) - grow));
          const z1 = Math.min(grid.h - 1, grid.cz(Math.max(az, bz) + grow));
          for (let z = z0; z <= z1; z++)
            for (let x = x0; x <= x1; x++) if (segDist2(grid.wx(x), grid.wz(z), ax, az, bx, bz) < g2) hit.add(grid.idx(x, z));
        }
    hit.forEach(fn);
  }
}
