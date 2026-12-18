import * as THREE from 'three';
import type { Grid } from '../core/grid';
import * as P from '../core/poly';
import { Rng } from '../core/rng';
import type { CanalStyle } from '../gen/canal';
import { CANAL_LOOKS } from './canalStyles';
import type { HangEave } from './jiangnan';
import { wallArch, wallBox, wallFrame, wallPrism, type WallFrame } from './geom';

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
 * Only walls that face open ground (street, plaza, water) are dressed, and a house has street doors
 * on two of its sides at most: the others get windows (no shopfronts either). Where another building
 * stands against part of a wall, that part gets no door or window. Pieces standing on a
 * base (a passage over a street, a Jiangnan upper storey) are dressed from their base up.
 */

export type FacadePart = 'trim' | 'plinth' | 'glass' | 'wood' | 'shutters' | 'accent' | 'eaves' | 'lantern' | 'poles';
export type FacadeParts = Record<FacadePart, THREE.BufferGeometry[]>;

const FLOOR = 3.2;
/** Windows, doors and shopfronts keep this far from either end of their wall. */
const EDGE = 0.15;

export interface FacadeBuilding {
  poly: P.Polygon;
  height: number;
  /** Bottom of the piece (0 = on the street). */
  base?: number;
  /** How far in front of a wall to look for open ground (default 0.8). */
  reach?: number;
}

export function buildFacades(
  buildings: FacadeBuilding[],
  heights: Grid<Float32Array>,
  style: CanalStyle,
  seed: number,
  /** Keep windows and doors this side of the stage's entrance and exit doors. */
  keepClear: { x: number; z: number }[] = [],
  isWater: (x: number, z: number) => boolean = () => false,
  /** Hangs the small eaves on Jiangnan walls (jiangnan.ts: buildHouses), which fit them to the roofs. */
  hangEave?: HangEave,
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

  const solids = buildings.map((bd) => ({ bd, b: P.bounds(bd.poly) }));
  /** Whether a building stands in front of the wall within u0..u1, y0..y1, up to `depth` out from it. */
  const covered = (f: WallFrame, u0: number, u1: number, y0: number, y1: number, depth: number) => {
    const m = Math.ceil((u1 - u0) / 0.15);
    for (let i = 0; i <= m; i++)
      for (const d of [0.06, depth / 2, depth]) {
        const u = u0 + ((u1 - u0) * i) / m;
        const x = f.a.x + f.t.x * u + f.n.x * d;
        const z = f.a.z + f.t.z * u + f.n.z * d;
        for (const { bd, b } of solids)
          if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && bd.height > y0 && (bd.base ?? 0) < y1 && P.pointInPolygon(bd.poly, x, z)) return true;
      }
    return false;
  };

  for (const bd of buildings) {
    const ring = bd.poly[0];
    const H = bd.height;
    const base = bd.base ?? 0;
    const reach = bd.reach ?? 0.8;
    const gothic = style === 'venice' && rng.chance(0.4);
    const shuttered = look.shutters !== null && rng.chance(0.6);
    // Jiangnan upper storeys: some all timber, some whitewashed with windows.
    const timber = style === 'chinese' && rng.chance(0.55);
    const walls: { p: { x: number; z: number }; q: { x: number; z: number }; n: { x: number; z: number }; len: number; water: boolean }[] = [];
    for (let i = 0; i + 1 < ring.length; i++) {
      const p = { x: ring[i][0], z: ring[i][1] };
      const q = { x: ring[i + 1][0], z: ring[i + 1][1] };
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 1.2) continue;
      const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
      let n = { x: (q.z - p.z) / len, z: -(q.x - p.x) / len };
      if (P.pointInPolygon(bd.poly, mid.x + n.x * 0.05, mid.z + n.z * 0.05)) n = { x: -n.x, z: -n.z };
      const front = { x: mid.x + n.x * reach, z: mid.z + n.z * reach };
      if (!open(front.x, front.z)) continue;
      walls.push({ p, q, n, len, water: isWater(front.x, front.z) });
    }
    // Street doors on two sides at most.
    const doorSides = new Set(
      base > 0
        ? []
        : rng
            .shuffle(walls.filter((w) => w.len > 2.4))
            .slice(0, 2)
            .map((w) => walls.indexOf(w)),
    );
    walls.forEach((w, i) => {
      const { f } = wallFrame(w.p, w.q, w.n);
      // Where the next dressed wall round a corner carries the same eaves, the two meet on the
      // corner's bisector: per end of the frame (u = 0, u = len), how far u moves per metre out.
      const mitre = [f.a, f.a === w.p ? w.q : w.p].map((v) => {
        const other = walls.find((o, j) => j !== i && [o.p, o.q].some((e) => Math.hypot(e.x - v.x, e.z - v.z) < 1e-6));
        if (!other) return null;
        const m = { x: w.n.x + other.n.x, z: w.n.z + other.n.z };
        const ml = Math.hypot(m.x, m.z);
        if (ml < 0.2) return null;
        const k = (m.x * f.t.x + m.z * f.t.z) / (m.x * w.n.x + m.z * w.n.z);
        return Math.max(-2.5, Math.min(2.5, k));
      }) as [number | null, number | null];
      dressWall(f, w.len, base, H, { gothic, shuttered, timber, onWater: w.water, doors: doorSides.has(i), flush: reach < 1, mitre });
    });
    const dressed = walls.length;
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

  function dressWall(
    f: WallFrame,
    len: number,
    base: number,
    H: number,
    o: { gothic: boolean; shuttered: boolean; timber: boolean; onWater: boolean; doors: boolean; flush: boolean; mitre: [number | null, number | null] },
  ) {
    const { gothic, shuttered, onWater } = o;
    const { trim, plinth, glass, wood, shutters, accent, eaves, lantern, poles } = out;
    const k0 = Math.round(base / FLOOR);
    const k1 = Math.max(k0 + 1, Math.round(H / FLOOR));
    // Doors cut the footing (their surround stands on the bare wall, not 1 cm proud of the band).
    const doorSpans: [number, number][] = [];
    const footing = () => {
      if (base !== 0) return;
      let from = 0;
      for (const [a, b] of doorSpans.sort((x, y) => x[0] - y[0])) {
        if (a > from + 0.02) plinth.push(wallBox(f, from, a, 0, look.plinthHeight, 0, 0.06));
        from = Math.max(from, b);
      }
      if (len > from + 0.02) plinth.push(wallBox(f, from, len, 0, look.plinthHeight, 0, 0.06));
    };
    if (base === 0) {
      // Footing / damp band: laid once the doors are placed (footing()).
    } else if (style !== 'chinese') {
      // The mouth of a passage: a stone lintel on timber beams.
      trim.push(wallBox(f, -0.02, len + 0.02, base - 0.05, base + 0.3, 0, 0.1));
      for (let u = 0.3; u < len - 0.1; u += 0.6) wood.push(wallBox(f, u - 0.07, u + 0.07, base - 0.16, base, -0.4, 0.04));
    } else if (o.flush) {
      // A Jiangnan upper storey flush with the street wall: a small eave at the floor line.
      if (hangEave) eaves.push(...hangEave(f, len, base, o.mitre));
    }
    // Floor lines.
    for (let k = k0 + 1; k < k1; k++) {
      const y = k * FLOOR;
      if (style === 'venice') trim.push(wallBox(f, -0.05, len + 0.05, y - 0.1, y + 0.06, 0, 0.12));
      if (style === 'levant') trim.push(wallBox(f, -0.05, len + 0.05, y - 0.06, y + 0.06, 0, 0.08));
      if (style === 'chinese' && hangEave) eaves.push(...hangEave(f, len, y, o.mitre));
    }
    if (style === 'chinese' && base > 0 && o.timber) {
      // A timber upper storey: plank wall, a continuous run of lattice windows, a rail below them.
      const y0 = base + 0.15;
      const y1 = H - 0.25;
      wood.push(wallBox(f, 0.05, len - 0.05, y0, y1, 0, 0.05));
      const wy0 = base + 1.0;
      const wy1 = Math.min(y1 - 0.2, base + 2.5);
      const bays = Math.max(1, Math.round((len - 0.4) / 1.1));
      const bw = (len - 0.4) / bays;
      for (let b = 0; b < bays; b++) {
        const u0 = 0.2 + b * bw + 0.06;
        const u1 = u0 + bw - 0.12;
        if (covered(f, u0 - 0.06, u1, wy0, wy1, 0.1)) continue;
        glass.push(wallBox(f, u0, u1, wy0, wy1, 0, 0.06));
        for (let x = 1; x < 3; x++) trim.push(wallBox(f, u0 + ((u1 - u0) * x) / 3 - 0.02, u0 + ((u1 - u0) * x) / 3 + 0.02, wy0, wy1, 0, 0.08));
        for (let y = 1; y < 4; y++) trim.push(wallBox(f, u0, u1, wy0 + ((wy1 - wy0) * y) / 4 - 0.02, wy0 + ((wy1 - wy0) * y) / 4 + 0.02, 0, 0.08));
        trim.push(wallBox(f, u0 - 0.06, u0, wy0, wy1, 0, 0.09));
      }
      trim.push(wallBox(f, 0.05, len - 0.05, wy0 - 0.1, wy0, 0, 0.1));
      trim.push(wallBox(f, 0.05, len - 0.05, wy1, wy1 + 0.1, 0, 0.1));
      // Rail of a little gallery under the windows. Round a corner whose next wall has one too, rail
      // and floor are mitred like the eaves, with a post on the corner (laid by the wall starting there).
      const [m0, m1] = o.mitre;
      const g0 = m0 === null ? 0.05 : 0;
      const g1 = m1 === null ? len - 0.05 : len;
      const box = (y0: number, y1: number, d0: number, d1: number): [number, number][] => [
        [d0, y1],
        [d1, y1],
        [d1, y0],
        [d0, y0],
      ];
      trim.push(wallPrism(f, g0, m0 ?? 0, g1, m1 ?? 0, box(wy0 - 0.55, wy0 - 0.48, 0.25, 0.32)));
      for (let u = 0.15; u < len - 0.1; u += 0.3) trim.push(wallBox(f, u - 0.02, u + 0.02, base + 0.2, wy0 - 0.5, 0.26, 0.3));
      if (m0 !== null) trim.push(wallBox(f, m0 * 0.285 - 0.035, m0 * 0.285 + 0.035, base + 0.2, wy0 - 0.48, 0.25, 0.32));
      wood.push(wallPrism(f, g0, m0 ?? 0, g1, m1 ?? 0, box(base + 0.15, base + 0.25, 0, 0.32)));
      return;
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
    // Every window and door stays on its own wall, EDGE short of either end (and so off the corner
    // and whatever stands on the next wall): columns are laid out inside that margin.
    const winHalf = spec.w / 2 + { venice: 0.2, chinese: 0.1, levant: 0.12 }[style];
    const fits = (u: number, half: number) => u - half >= EDGE - 1e-6 && u + half <= len - EDGE + 1e-6;
    const span = len - 2 * (winHalf + EDGE);
    if (span < 0) return footing();
    const cols = Math.floor(span / spec.spacing) + 1;
    const offsets = Array.from({ length: cols }, (_, j) => len / 2 + (j - (cols - 1) / 2) * spec.spacing);
    const doorFits = offsets.flatMap((u, j) => (fits(u, doorHalf()) && (base > 0 || !covered(f, u - doorHalf(), u + doorHalf(), 0, 3.2, 0.5)) ? [j] : []));
    const doorCol = o.doors && len > 2.4 && doorFits.length ? rng.pick(doorFits) : -1;
    const balcony = style === 'venice' && k1 > 1 && rng.chance(0.3) ? rng.int(0, cols - 1) : -1;
    // Jiangnan: red lanterns hung along some shop streets, under the pent roof.
    // (A door under them goes without its own pair, which would hang in the same places.)
    const streetLanterns = style === 'chinese' && base === 0 && o.doors && !onWater && H <= FLOOR + 0.6 && rng.chance(0.5);
    if (streetLanterns)
      for (let u = 0.8; u < len - 0.6; u += 2.4) {
        if (covered(f, u - 0.2, u + 0.2, FLOOR - 0.7, FLOOR - 0.3, 0.5)) continue;
        const at = { x: f.a.x + f.t.x * u + f.n.x * 0.32, z: f.a.z + f.t.z * u + f.n.z * 0.32 };
        lantern.push(new THREE.CylinderGeometry(0.16, 0.16, 0.32, 8).translate(at.x, FLOOR - 0.55, at.z));
        trim.push(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 6).translate(at.x, FLOOR - 0.36, at.z));
      }
    offsets.forEach((u, j) => {
      const wx = f.a.x + f.t.x * u;
      const wz = f.a.z + f.t.z * u;
      if (keepClear.some((p) => Math.hypot(p.x - wx, p.z - wz) < 2.4)) return;
      for (let k = k0; k < k1; k++) {
        const ground = k === 0;
        if (ground && j === doorCol) {
          door(f, u, onWater);
          doorSpans.push([u - doorHalf(), u + doorHalf()]);
          continue;
        }
        if (ground && style === 'chinese' && !onWater && o.doors) {
          // Shopfront: a run of vertical planks with a lintel beam, cut short of the wall's ends.
          const s0 = Math.max(EDGE, u - spec.spacing / 2);
          const s1 = Math.min(len - EDGE, u + spec.spacing / 2);
          if (covered(f, s0, s1, 0, 2.7, 0.3)) continue;
          wood.push(wallBox(f, s0 + 0.15, s1 - 0.15, look.plinthHeight, 2.5, 0, 0.06));
          for (let x = s0 + 0.4; x < s1 - 0.2; x += 0.4) trim.push(wallBox(f, x - 0.02, x + 0.02, look.plinthHeight, 2.5, 0, 0.08));
          trim.push(wallBox(f, s0, s1, 2.5, 2.7, 0, 0.14));
          continue;
        }
        if (ground && rng.chance(0.4)) continue;
        const w = spec.w * (ground ? 0.85 : 1);
        const h = spec.h * (ground ? 0.8 : 1);
        // Jiangnan ground-floor windows sit with their wooden apron (0.75 m below the sill) on the
        // stone footing, not across it.
        const jiangnanGround = ground && style === 'chinese';
        const y0 = k * FLOOR + (jiangnanGround ? look.plinthHeight + 0.8 : ground ? 1.1 : 0.85);
        if (y0 + h + (jiangnanGround ? 0.3 : 0.7) > H) continue;
        // (As wide as it can come out: with its shutters open, or as an oriel.)
        const half = style === 'venice' ? w / 2 + 0.2 + (shuttered && !ground ? w / 2 : 0) : w / 2 + (style === 'levant' ? 0.4 : 0.1);
        if (covered(f, u - half, u + half, y0 - 0.75, y0 + h + 0.7, style === 'levant' ? 0.6 : 0.2)) continue;
        window(f, u, y0, w, h, gothic, shuttered && !ground);
        if (j === balcony && k === 1 && fits(u, w / 2 + 0.5) && !covered(f, u - w / 2 - 0.5, u + w / 2 + 0.5, y0 - 0.3, y0 + 0.75, 0.7)) {
          // Stone balcony with balusters.
          trim.push(wallBox(f, u - w / 2 - 0.5, u + w / 2 + 0.5, y0 - 0.3, y0 - 0.12, 0, 0.7));
          for (let x = u - w / 2 - 0.42; x <= u + w / 2 + 0.42; x += 0.16) trim.push(wallBox(f, x - 0.03, x + 0.03, y0 - 0.12, y0 + 0.62, 0.58, 0.64));
          trim.push(wallBox(f, u - w / 2 - 0.5, u + w / 2 + 0.5, y0 + 0.62, y0 + 0.72, 0.52, 0.7));
          // Its two ends, back to the wall: balusters, a corner post and a rail each side.
          for (const e of [-1, 1]) {
            const x = u + e * (w / 2 + 0.44);
            for (let d = 0.1; d < 0.5; d += 0.16) trim.push(wallBox(f, x - 0.03, x + 0.03, y0 - 0.12, y0 + 0.62, d - 0.03, d + 0.03));
            trim.push(wallBox(f, x - 0.06, x + 0.06, y0 - 0.12, y0 + 0.72, 0.52, 0.66));
            trim.push(wallBox(f, x - 0.06, x + 0.06, y0 + 0.62, y0 + 0.72, 0, 0.6));
          }
        }
      }
    });
    footing();

    function window(f: WallFrame, u: number, y0: number, w: number, h: number, pointedHead: boolean, withShutters: boolean) {
      if (style === 'venice') {
        // Istrian stone surround, arched head, sill; shutters folded back either side.
        trim.push(wallBox(f, u - w / 2 - 0.14, u + w / 2 + 0.14, y0 - 0.1, y0 + h, 0, 0.06));
        trim.push(wallArch(f, u, y0 + h, 0.06, w / 2 + 0.14, pointedHead));
        // Layers that overlap stand 4-5 cm apart: closer, they fight in the depth buffer far off.
        glass.push(wallBox(f, u - w / 2, u + w / 2, y0, y0 + h, 0, 0.1));
        glass.push(wallArch(f, u, y0 + h, 0.1, w / 2, pointedHead));
        trim.push(wallBox(f, u - w / 2 - 0.2, u + w / 2 + 0.2, y0 - 0.2, y0 - 0.08, 0, 0.16));
        // Mullion.
        trim.push(wallBox(f, u - 0.03, u + 0.03, y0, y0 + h, 0, 0.14));
        if (withShutters)
          for (const s of [-1, 1]) {
            const a = u + s * (w / 2 + 0.18);
            shutters.push(wallBox(f, a - (s < 0 ? w / 2 : 0), a + (s > 0 ? w / 2 : 0), y0, y0 + h, 0, 0.05));
          }
      } else if (style === 'chinese') {
        // Timber frame, lattice and a wooden apron below.
        trim.push(wallBox(f, u - w / 2 - 0.1, u + w / 2 + 0.1, y0 - 0.1, y0 + h + 0.1, 0, 0.06));
        glass.push(wallBox(f, u - w / 2, u + w / 2, y0, y0 + h, 0, 0.1));
        for (let x = 1; x < 4; x++) trim.push(wallBox(f, u - w / 2 + (w * x) / 4 - 0.025, u - w / 2 + (w * x) / 4 + 0.025, y0, y0 + h, 0, 0.14));
        for (let y = 1; y < 3; y++) trim.push(wallBox(f, u - w / 2, u + w / 2, y0 + (h * y) / 3 - 0.025, y0 + (h * y) / 3 + 0.025, 0, 0.14));
        wood.push(wallBox(f, u - w / 2 - 0.1, u + w / 2 + 0.1, y0 - 0.75, y0 - 0.1, 0, 0.06));
      } else {
        if (rng.chance(0.25) && y0 > 2 && fits(u, w / 2 + 0.4)) {
          // Mashrabiya oriel: a wooden box with slatted front and a little roof.
          wood.push(wallBox(f, u - w / 2 - 0.3, u + w / 2 + 0.3, y0 - 0.4, y0 + h + 0.3, 0, 0.55));
          for (let y = y0 - 0.25; y < y0 + h + 0.2; y += 0.15) trim.push(wallBox(f, u - w / 2 - 0.25, u + w / 2 + 0.25, y, y + 0.03, 0.55, 0.58));
          trim.push(wallBox(f, u - w / 2 - 0.4, u + w / 2 + 0.4, y0 + h + 0.3, y0 + h + 0.42, 0, 0.65));
          wood.push(wallBox(f, u - 0.08, u + 0.08, y0 - 0.9, y0 - 0.4, 0, 0.35));
          return;
        }
        // Pointed arch window in a stone surround, wooden frame.
        trim.push(wallBox(f, u - w / 2 - 0.12, u + w / 2 + 0.12, y0 - 0.1, y0 + h, 0, 0.05));
        trim.push(wallArch(f, u, y0 + h, 0.05, w / 2 + 0.12, true));
        wood.push(wallBox(f, u - w / 2, u + w / 2, y0, y0 + h, 0, 0.09));
        glass.push(wallBox(f, u - w / 2 + 0.06, u + w / 2 - 0.06, y0 + 0.06, y0 + h, 0, 0.13));
        glass.push(wallArch(f, u, y0 + h, 0.1, w / 2 - 0.06, true));
      }
    }

    /** Half the width of a street door with its surround. */
    function doorHalf() {
      return style === 'chinese' ? 0.7 + 0.16 : 0.6 + 0.18;
    }

    function door(f: WallFrame, u: number, water: boolean) {
      const w = style === 'chinese' ? 1.4 : 1.2;
      const h = style === 'venice' ? 2.3 : 2.4;
      if (style === 'chinese') {
        // Double plank door in a heavy timber frame, a lantern either side.
        trim.push(wallBox(f, u - w / 2 - 0.16, u + w / 2 + 0.16, 0, h + 0.2, 0, 0.08));
        wood.push(wallBox(f, u - w / 2, u + w / 2, 0, h, 0, 0.12));
        trim.push(wallBox(f, u - 0.02, u + 0.02, 0, h, 0, 0.16));
        if (look.lanterns !== null && !streetLanterns)
          for (const s of [-1, 1]) {
            const lx = u + s * (w / 2 + 0.45);
            if (!fits(lx, 0.18)) continue;
            const body = new THREE.CylinderGeometry(0.18, 0.18, 0.36, 8);
            const cap = new THREE.CylinderGeometry(0.1, 0.1, 0.06, 6);
            const at = { x: f.a.x + f.t.x * lx + f.n.x * 0.35, z: f.a.z + f.t.z * lx + f.n.z * 0.35 };
            body.translate(at.x, h + 0.1, at.z);
            cap.translate(at.x, h + 0.31, at.z);
            lantern.push(body);
            trim.push(cap);
          }
        if (style === 'chinese' && water) {
          // Stone steps down to the water beside the door (河埠头), running along the wall.
          for (let k = 0; k < 6; k++) {
            const a = u + w / 2 + 0.3 + k * 0.32;
            if (a + 0.32 > len) break;
            plinth.push(wallBox(f, a, a + 0.34, -1.4, -0.12 - k * 0.2, 0, 1.0));
          }
          plinth.push(wallBox(f, Math.max(0, u - w / 2 - 0.3), Math.min(len, u + w / 2 + 0.3), -1.4, -0.05, 0, 1.0));
        }
        return;
      }
      // Stone surround with an arched (Venice) or pointed (Levant) head, wooden door.
      const pointed = style === 'levant';
      trim.push(wallBox(f, u - w / 2 - 0.18, u + w / 2 + 0.18, 0, h, 0, 0.07));
      trim.push(wallArch(f, u, h, 0.07, w / 2 + 0.18, pointed));
      const leaf = style === 'levant' ? accent : wood;
      leaf.push(wallBox(f, u - w / 2, u + w / 2, 0, h, 0, 0.11));
      leaf.push(wallArch(f, u, h, 0.11, w / 2, pointed));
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
