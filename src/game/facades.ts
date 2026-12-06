import * as THREE from 'three';
import type { Grid } from '../core/grid';
import * as P from '../core/poly';
import { Rng } from '../core/rng';
import type { CanalStyle } from '../gen/canal';
import { CANAL_LOOKS } from './canalStyles';
import { wallArch, wallBox, wallFrame, type WallFrame } from './geom';

/**
 * Facade detail for the canal city (design memo: 様式の割り当て / 3D化 — ファサード), built from the
 * building outlines in the stage's style (see canalStyles.ts):
 * - venice: Istrian-stone window surrounds with round or Gothic heads, green shutters, balconies
 *   with balusters, string courses and cornices, arched street doors and water doors with
 *   mooring poles, funnel chimneys;
 * - chinese: dark timber lattice windows over wooden aprons, plank shopfronts on the street, small
 *   eaves at each floor, red lanterns at the doors;
 * - levant: small pointed-arch windows, carved wooden oriels, arched blue doors in stone
 *   surrounds, a tile band under the cornice.
 * Only walls that face open ground (street, plaza, water) are dressed.
 */

export type FacadePart = 'trim' | 'plinth' | 'glass' | 'wood' | 'shutters' | 'accent' | 'eaves' | 'lantern' | 'poles';
export type FacadeParts = Record<FacadePart, THREE.BufferGeometry[]>;

const FLOOR = 3.2;

export function buildFacades(
  buildings: { poly: P.Polygon; height: number }[],
  heights: Grid<Float32Array>,
  style: CanalStyle,
  seed: number,
  /** Keep windows and doors this side of the stage's entrance and exit doors. */
  keepClear: { x: number; z: number }[] = [],
  isWater: (x: number, z: number) => boolean = () => false,
): FacadeParts {
  const rng = new Rng(seed);
  const look = CANAL_LOOKS[style];
  const out: FacadeParts = { trim: [], plinth: [], glass: [], wood: [], shutters: [], accent: [], eaves: [], lantern: [], poles: [] };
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
    const gothic = style === 'venice' && rng.chance(0.4);
    const shuttered = look.shutters !== null && rng.chance(0.6);
    let dressed = 0;
    for (let i = 0; i + 1 < ring.length; i++) {
      const p = { x: ring[i][0], z: ring[i][1] };
      const q = { x: ring[i + 1][0], z: ring[i + 1][1] };
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 1.2) continue;
      const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
      let n = { x: (q.z - p.z) / len, z: -(q.x - p.x) / len };
      if (P.pointInPolygon(bd.poly, mid.x + n.x * 0.05, mid.z + n.z * 0.05)) n = { x: -n.x, z: -n.z };
      const front = { x: mid.x + n.x * 0.8, z: mid.z + n.z * 0.8 };
      if (!open(front.x, front.z)) continue;
      dressed++;
      const { f } = wallFrame(p, q, n);
      dressWall(f, len, H, floors, gothic, shuttered, isWater(front.x, front.z));
    }
    // Venetian funnel chimneys on some roofs.
    if (style === 'venice' && dressed && rng.chance(0.5)) {
      const b = P.bounds(bd.poly);
      for (let k = 0; k < 6; k++) {
        const x = rng.range(b.x0 + 0.6, b.x1 - 0.6);
        const z = rng.range(b.z0 + 0.6, b.z1 - 0.6);
        if (!P.pointInPolygon(bd.poly, x, z) || P.edgeDist2(bd.poly, x, z) < 0.5) continue;
        const stack = new THREE.CylinderGeometry(0.22, 0.22, 2.2, 6);
        stack.translate(x, H + 1.1, z);
        const funnel = new THREE.CylinderGeometry(0.5, 0.2, 0.8, 6);
        funnel.translate(x, H + 2.6, z);
        out.trim.push(stack, funnel);
        break;
      }
    }
  }
  return out;

  function dressWall(f: WallFrame, len: number, H: number, floors: number, gothic: boolean, shuttered: boolean, onWater: boolean) {
    const { trim, plinth, glass, wood, shutters, accent, eaves, lantern, poles } = out;
    // Footing / damp band.
    plinth.push(wallBox(f, 0, len, 0, look.plinthHeight, 0, 0.06));
    // Floor lines.
    for (let k = 1; k < floors; k++) {
      const y = k * FLOOR;
      if (style === 'venice') trim.push(wallBox(f, -0.05, len + 0.05, y - 0.1, y + 0.06, 0, 0.12));
      if (style === 'levant') trim.push(wallBox(f, -0.05, len + 0.05, y - 0.06, y + 0.06, 0, 0.08));
      if (style === 'chinese') eaves.push(wallBox(f, -0.3, len + 0.3, y - 0.1, y, 0, 0.75, 0.45));
    }
    // Roof line (pitched roofs are added over it by the builder).
    if (style === 'venice') {
      trim.push(wallBox(f, -0.24, len + 0.24, H - 0.2, H, 0, 0.3));
      trim.push(wallBox(f, -0.14, len + 0.14, H - 0.38, H - 0.2, 0, 0.16));
      // Dentils under the cornice.
      for (let u = 0.15; u < len - 0.1; u += 0.32) trim.push(wallBox(f, u, u + 0.14, H - 0.5, H - 0.38, 0, 0.12));
    } else if (style === 'levant') {
      accent.push(wallBox(f, 0, len, H - 0.75, H - 0.5, 0, 0.03));
      trim.push(wallBox(f, -0.08, len + 0.08, H - 0.14, H, 0, 0.14));
    }

    const spec = {
      venice: { spacing: 2.0, w: 0.9, h: 1.7 },
      chinese: { spacing: 2.4, w: 1.2, h: 1.2 },
      levant: { spacing: 2.6, w: 0.75, h: 1.1 },
    }[style];
    if (len < spec.w + 0.8) return;
    const cols = Math.floor((len - 1.0) / spec.spacing) + 1;
    const offsets = Array.from({ length: cols }, (_, j) => len / 2 + (j - (cols - 1) / 2) * spec.spacing);
    const doorCol = len > 2.4 ? rng.int(0, cols - 1) : -1;
    const balcony = style === 'venice' && floors > 1 && rng.chance(0.3) ? rng.int(0, cols - 1) : -1;
    offsets.forEach((u, j) => {
      const wx = f.a.x + f.t.x * u;
      const wz = f.a.z + f.t.z * u;
      if (keepClear.some((p) => Math.hypot(p.x - wx, p.z - wz) < 2.4)) return;
      for (let k = 0; k < floors; k++) {
        const ground = k === 0;
        if (ground && j === doorCol) {
          door(f, u, onWater);
          continue;
        }
        if (ground && style === 'chinese' && !onWater) {
          // Shopfront: a run of vertical planks with a lintel beam.
          wood.push(wallBox(f, u - spec.spacing / 2 + 0.15, u + spec.spacing / 2 - 0.15, look.plinthHeight, 2.5, 0, 0.06));
          for (let x = u - spec.spacing / 2 + 0.4; x < u + spec.spacing / 2 - 0.2; x += 0.4) trim.push(wallBox(f, x - 0.02, x + 0.02, look.plinthHeight, 2.5, 0, 0.08));
          trim.push(wallBox(f, u - spec.spacing / 2, u + spec.spacing / 2, 2.5, 2.7, 0, 0.14));
          continue;
        }
        if (ground && rng.chance(0.4)) continue;
        const w = spec.w * (ground ? 0.85 : 1);
        const h = spec.h * (ground ? 0.8 : 1);
        const y0 = k * FLOOR + (ground ? 1.1 : 0.85);
        if (y0 + h + 0.7 > H) continue;
        window(f, u, y0, w, h, gothic, shuttered && !ground);
        if (j === balcony && k === 1) {
          // Stone balcony with balusters.
          trim.push(wallBox(f, u - w / 2 - 0.5, u + w / 2 + 0.5, y0 - 0.3, y0 - 0.12, 0, 0.7));
          for (let x = u - w / 2 - 0.42; x <= u + w / 2 + 0.42; x += 0.16) trim.push(wallBox(f, x - 0.03, x + 0.03, y0 - 0.12, y0 + 0.62, 0.58, 0.64));
          trim.push(wallBox(f, u - w / 2 - 0.5, u + w / 2 + 0.5, y0 + 0.62, y0 + 0.72, 0.52, 0.7));
        }
      }
    });

    function window(f: WallFrame, u: number, y0: number, w: number, h: number, pointedHead: boolean, withShutters: boolean) {
      if (style === 'venice') {
        // Istrian stone surround, arched head, sill; shutters folded back either side.
        trim.push(wallBox(f, u - w / 2 - 0.14, u + w / 2 + 0.14, y0 - 0.1, y0 + h, 0, 0.06));
        trim.push(wallArch(f, u, y0 + h, 0.061, w / 2 + 0.14, pointedHead));
        glass.push(wallBox(f, u - w / 2, u + w / 2, y0, y0 + h, 0, 0.07));
        glass.push(wallArch(f, u, y0 + h, 0.071, w / 2, pointedHead));
        trim.push(wallBox(f, u - w / 2 - 0.2, u + w / 2 + 0.2, y0 - 0.2, y0 - 0.08, 0, 0.16));
        // Mullion.
        trim.push(wallBox(f, u - 0.03, u + 0.03, y0, y0 + h, 0, 0.09));
        if (withShutters)
          for (const s of [-1, 1]) {
            const a = u + s * (w / 2 + 0.18);
            shutters.push(wallBox(f, a - (s < 0 ? w / 2 : 0), a + (s > 0 ? w / 2 : 0), y0, y0 + h, 0, 0.05));
          }
      } else if (style === 'chinese') {
        // Timber frame, lattice and a wooden apron below.
        trim.push(wallBox(f, u - w / 2 - 0.1, u + w / 2 + 0.1, y0 - 0.1, y0 + h + 0.1, 0, 0.06));
        glass.push(wallBox(f, u - w / 2, u + w / 2, y0, y0 + h, 0, 0.07));
        for (let x = 1; x < 4; x++) trim.push(wallBox(f, u - w / 2 + (w * x) / 4 - 0.025, u - w / 2 + (w * x) / 4 + 0.025, y0, y0 + h, 0, 0.09));
        for (let y = 1; y < 3; y++) trim.push(wallBox(f, u - w / 2, u + w / 2, y0 + (h * y) / 3 - 0.025, y0 + (h * y) / 3 + 0.025, 0, 0.09));
        wood.push(wallBox(f, u - w / 2 - 0.1, u + w / 2 + 0.1, y0 - 0.75, y0 - 0.1, 0, 0.06));
      } else {
        if (rng.chance(0.25) && y0 > 2) {
          // Mashrabiya oriel: a wooden box with slatted front and a little roof.
          wood.push(wallBox(f, u - w / 2 - 0.3, u + w / 2 + 0.3, y0 - 0.4, y0 + h + 0.3, 0, 0.55));
          for (let y = y0 - 0.25; y < y0 + h + 0.2; y += 0.15) trim.push(wallBox(f, u - w / 2 - 0.25, u + w / 2 + 0.25, y, y + 0.03, 0.55, 0.58));
          trim.push(wallBox(f, u - w / 2 - 0.4, u + w / 2 + 0.4, y0 + h + 0.3, y0 + h + 0.42, 0, 0.65));
          wood.push(wallBox(f, u - 0.08, u + 0.08, y0 - 0.9, y0 - 0.4, 0, 0.35));
          return;
        }
        // Pointed arch window in a stone surround, wooden frame.
        trim.push(wallBox(f, u - w / 2 - 0.12, u + w / 2 + 0.12, y0 - 0.1, y0 + h, 0, 0.05));
        trim.push(wallArch(f, u, y0 + h, 0.051, w / 2 + 0.12, true));
        wood.push(wallBox(f, u - w / 2, u + w / 2, y0, y0 + h, 0, 0.06));
        glass.push(wallBox(f, u - w / 2 + 0.06, u + w / 2 - 0.06, y0 + 0.06, y0 + h, 0, 0.07));
        glass.push(wallArch(f, u, y0 + h, 0.071, w / 2 - 0.06, true));
      }
    }

    function door(f: WallFrame, u: number, water: boolean) {
      const w = style === 'chinese' ? 1.4 : 1.2;
      const h = style === 'venice' ? 2.3 : 2.4;
      if (style === 'chinese') {
        // Double plank door in a heavy timber frame, a lantern either side.
        trim.push(wallBox(f, u - w / 2 - 0.16, u + w / 2 + 0.16, 0, h + 0.2, 0, 0.08));
        wood.push(wallBox(f, u - w / 2, u + w / 2, 0, h, 0, 0.1));
        trim.push(wallBox(f, u - 0.02, u + 0.02, 0, h, 0, 0.12));
        if (look.lanterns !== null)
          for (const s of [-1, 1]) {
            const lx = u + s * (w / 2 + 0.45);
            const body = new THREE.CylinderGeometry(0.18, 0.18, 0.36, 8);
            const cap = new THREE.CylinderGeometry(0.1, 0.1, 0.06, 6);
            const at = { x: f.a.x + f.t.x * lx + f.n.x * 0.35, z: f.a.z + f.t.z * lx + f.n.z * 0.35 };
            body.translate(at.x, h + 0.1, at.z);
            cap.translate(at.x, h + 0.31, at.z);
            lantern.push(body);
            trim.push(cap);
          }
        return;
      }
      // Stone surround with an arched (Venice) or pointed (Levant) head, wooden door.
      const pointed = style === 'levant';
      trim.push(wallBox(f, u - w / 2 - 0.18, u + w / 2 + 0.18, 0, h, 0, 0.07));
      trim.push(wallArch(f, u, h, 0.071, w / 2 + 0.18, pointed));
      const leaf = style === 'levant' ? accent : wood;
      leaf.push(wallBox(f, u - w / 2, u + w / 2, 0, h, 0, 0.09));
      leaf.push(wallArch(f, u, h, 0.091, w / 2, pointed));
      if (style === 'venice' && water) {
        // Striped mooring poles in the water before a water door.
        for (const s of [-1, 1]) {
          const at = { x: f.a.x + f.t.x * (u + s * 1.1) + f.n.x * 1.3, z: f.a.z + f.t.z * (u + s * 1.1) + f.n.z * 1.3 };
          for (let k = 0; k < 6; k++) {
            const seg = new THREE.CylinderGeometry(0.1, 0.1, 0.5, 6);
            seg.translate(at.x, -1.0 + k * 0.5 + 0.25, at.z);
            (k % 2 ? trim : poles).push(seg);
          }
        }
      }
    }
  }
}
