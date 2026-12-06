import * as THREE from 'three';
import type { Grid } from '../core/grid';
import * as P from '../core/poly';
import { Rng } from '../core/rng';
import type { CanalStyle } from '../gen/canal';
import { wallArch, wallBox, wallFrame, type WallFrame } from './geom';

/**
 * Facade ornament for the canal city (design memo: 様式の割り当て / 3D化 — ファサード), made from
 * the building outlines. One style per stage:
 * - venice: arched windows, string courses, a cornice, balconies, funnel chimneys, arched doors;
 * - chinese: lattice windows, a little eave at every floor and a deep sloping roof eave;
 * - levant: small windows, wooden oriel screens (mashrabiya), crenellated parapets.
 * Only walls that face open ground (street, plaza, water) are dressed.
 */

export interface FacadeParts {
  trim: THREE.BufferGeometry[];
  glass: THREE.BufferGeometry[];
  roof: THREE.BufferGeometry[];
  wood: THREE.BufferGeometry[];
}

const FLOOR = 3.2;

interface StyleSpec {
  spacing: number;
  winW: number;
  winH: number;
  arch: 'round' | 'pointed' | null;
  bands: boolean;
}

const SPECS: Record<CanalStyle, StyleSpec> = {
  venice: { spacing: 2.0, winW: 0.9, winH: 1.5, arch: 'round', bands: true },
  chinese: { spacing: 2.4, winW: 1.1, winH: 1.3, arch: null, bands: false },
  levant: { spacing: 2.6, winW: 0.7, winH: 1.0, arch: null, bands: true },
};

export function buildFacades(
  buildings: { poly: P.Polygon; height: number }[],
  heights: Grid<Float32Array>,
  style: CanalStyle,
  seed: number,
  /** Keep windows and doors this side of the stage's entrance and exit doors. */
  keepClear: { x: number; z: number }[] = [],
): FacadeParts {
  const rng = new Rng(seed);
  const spec = SPECS[style];
  const out: FacadeParts = { trim: [], glass: [], roof: [], wood: [] };
  // Open ground beside a wall: inside the map and not under a building.
  const open = (x: number, z: number) => {
    const cx = heights.cx(x);
    const cz = heights.cz(z);
    return heights.inside(cx, cz) && heights.get(cx, cz) === 0;
  };

  for (const bd of buildings) {
    const ring = bd.poly[0];
    const H = bd.height;
    const floors = Math.max(1, Math.round(H / FLOOR));
    const pointed = style === 'venice' && rng.chance(0.35);
    let dressed = 0;
    for (let i = 0; i + 1 < ring.length; i++) {
      const p = { x: ring[i][0], z: ring[i][1] };
      const q = { x: ring[i + 1][0], z: ring[i + 1][1] };
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 1.2) continue;
      const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
      let n = { x: (q.z - p.z) / len, z: -(q.x - p.x) / len };
      if (P.pointInPolygon(bd.poly, mid.x + n.x * 0.05, mid.z + n.z * 0.05)) n = { x: -n.x, z: -n.z };
      if (!open(mid.x + n.x * 0.8, mid.z + n.z * 0.8)) continue;
      dressed++;
      const { f } = wallFrame(p, q, n);
      dressWall(f, len, H, floors, pointed);
    }
    // Venetian funnel chimneys on some roofs.
    if (style === 'venice' && dressed && rng.chance(0.45)) {
      const b = P.bounds(bd.poly);
      for (let k = 0; k < 6; k++) {
        const x = rng.range(b.x0 + 0.6, b.x1 - 0.6);
        const z = rng.range(b.z0 + 0.6, b.z1 - 0.6);
        if (!P.pointInPolygon(bd.poly, x, z) || P.edgeDist2(bd.poly, x, z) < 0.5) continue;
        const stack = new THREE.CylinderGeometry(0.22, 0.22, 1.4, 6);
        stack.translate(x, H + 0.7, z);
        const funnel = new THREE.CylinderGeometry(0.48, 0.2, 0.7, 6);
        funnel.translate(x, H + 1.75, z);
        out.trim.push(stack, funnel);
        break;
      }
    }
  }
  return out;

  function dressWall(f: WallFrame, len: number, H: number, floors: number, pointed: boolean) {
    const { trim, glass, roof, wood } = out;
    // Plinth.
    trim.push(wallBox(f, 0, len, 0, 0.45, 0, 0.07));
    // Floor lines.
    for (let k = 1; k < floors; k++) {
      const y = k * FLOOR;
      if (spec.bands) trim.push(wallBox(f, -0.05, len + 0.05, y - 0.08, y + 0.08, 0, 0.11));
      if (style === 'chinese') roof.push(wallBox(f, -0.3, len + 0.3, y - 0.1, y, 0, 0.7, 0.42));
    }
    // Roof line.
    if (style === 'venice') {
      trim.push(wallBox(f, -0.22, len + 0.22, H - 0.18, H, 0, 0.26));
      trim.push(wallBox(f, -0.12, len + 0.12, H - 0.36, H - 0.18, 0, 0.14));
    } else if (style === 'chinese') {
      roof.push(wallBox(f, -0.9, len + 0.9, H - 0.16, H, -0.2, 1.3, 0.45));
      roof.push(wallBox(f, -0.2, len + 0.2, H, H + 0.25, -0.25, 0.05));
    } else {
      trim.push(wallBox(f, -0.05, len + 0.05, H - 0.12, H, 0, 0.1));
      for (let u = 0.2; u + 0.45 <= len - 0.1; u += 0.9) trim.push(wallBox(f, u, u + 0.45, H, H + 0.55, -0.3, 0));
    }

    // Windows in columns, centred on the wall.
    const cols = Math.floor((len - 1.0) / spec.spacing) + 1;
    if (len < spec.winW + 0.8) return;
    const offsets = Array.from({ length: cols }, (_, j) => len / 2 + (j - (cols - 1) / 2) * spec.spacing);
    const door = style === 'venice' && len > 4 && rng.chance(0.6) ? rng.int(0, cols - 1) : -1;
    const balcony = style === 'venice' && floors > 1 && rng.chance(0.2) ? rng.int(0, cols - 1) : -1;
    offsets.forEach((u, j) => {
      const wx = f.a.x + f.t.x * u;
      const wz = f.a.z + f.t.z * u;
      const nearDoor = keepClear.some((p) => Math.hypot(p.x - wx, p.z - wz) < 2.2);
      for (let k = 0; k < floors; k++) {
        if (nearDoor && k * FLOOR < 3.2) continue;
        const ground = k === 0;
        if (ground && j === door) {
          // Arched water/street door.
          const w = 1.2;
          trim.push(wallBox(f, u - w / 2 - 0.15, u + w / 2 + 0.15, 0, 2.3, 0, 0.06));
          glass.push(wallBox(f, u - w / 2, u + w / 2, 0, 2.2, 0, 0.08));
          trim.push(wallArch(f, u, 2.3, 0.061, w / 2 + 0.15));
          glass.push(wallArch(f, u, 2.2, 0.081, w / 2));
          continue;
        }
        if (ground && rng.chance(0.5)) continue;
        const w = spec.winW * (ground ? 0.8 : 1);
        const h = spec.winH * (ground ? 0.8 : 1);
        const y0 = k * FLOOR + (ground ? 1.0 : 0.85);
        if (y0 + h + 0.6 > H) continue;
        if (style === 'levant' && !ground && rng.chance(0.25)) {
          // Mashrabiya: a closed wooden oriel with a little cap.
          wood.push(wallBox(f, u - w / 2 - 0.3, u + w / 2 + 0.3, y0 - 0.3, y0 + h + 0.4, 0, 0.5));
          trim.push(wallBox(f, u - w / 2 - 0.38, u + w / 2 + 0.38, y0 + h + 0.4, y0 + h + 0.52, 0, 0.58));
          continue;
        }
        // Frame, pane, sill.
        trim.push(wallBox(f, u - w / 2 - 0.12, u + w / 2 + 0.12, y0 - 0.12, y0 + h + 0.12, 0, 0.05));
        glass.push(wallBox(f, u - w / 2, u + w / 2, y0, y0 + h, 0, 0.07));
        trim.push(wallBox(f, u - w / 2 - 0.16, u + w / 2 + 0.16, y0 - 0.16, y0 - 0.04, 0, 0.14));
        if (spec.arch) {
          trim.push(wallArch(f, u, y0 + h + 0.12, 0.051, w / 2 + 0.12, pointed));
          glass.push(wallArch(f, u, y0 + h, 0.071, w / 2, pointed));
        }
        if (style === 'chinese') {
          // Lattice bars.
          trim.push(wallBox(f, u - 0.03, u + 0.03, y0, y0 + h, 0, 0.09));
          trim.push(wallBox(f, u - w / 2, u + w / 2, y0 + h / 2 - 0.03, y0 + h / 2 + 0.03, 0, 0.09));
        }
        if (j === balcony && k === 1) {
          trim.push(wallBox(f, u - w / 2 - 0.5, u + w / 2 + 0.5, y0 - 0.25, y0 - 0.1, 0, 0.75));
          trim.push(wallBox(f, u - w / 2 - 0.5, u + w / 2 + 0.5, y0 - 0.1, y0 + 0.75, 0.68, 0.75));
        }
      }
    });
  }
}
