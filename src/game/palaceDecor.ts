import * as THREE from 'three';
import type { PalaceExtra } from '../gen/palace';
import type { StageLayout } from '../gen/types';
import { colorize, wallBox, wallFrame, type WallFrame } from './geom';

/**
 * Palace interior ornament (design memo: テーマ別の部品 — 壁パネル、柱、アーチ、室内扉の枠),
 * built from the wall grid: skirting, a dado rail and a crown moulding along every wall face,
 * pilasters with capitals along room walls, architraves round the doors, beams across room ceilings.
 */

export interface PalaceDecor {
  /** Cream stucco and marble: pilasters, mouldings, door surrounds, ceiling coffers. */
  trim: THREE.BufferGeometry[];
  /** Gilded: capitals, dado rail, frames, door cornices. */
  gold: THREE.BufferGeometry[];
  /** Dark marble skirting. */
  skirting: THREE.BufferGeometry[];
  /** Silk wall panels, vertex-coloured per room. */
  panels: THREE.BufferGeometry[];
  beams: THREE.BufferGeometry[];
}

/** Silk colours for the room panels (crimson, emerald, royal blue, gold, sage, rose, plum, teal). */
const SILKS = [0x8e2b2b, 0x2f5d46, 0x2b4a7a, 0xc9a24a, 0x7a8b5c, 0xb57a7a, 0x5b3f6e, 0x2f6a6a];

export interface WallRun {
  /** Wall face from p to q, facing `n` (into the floor side). */
  p: { x: number; z: number };
  q: { x: number; z: number };
  n: { x: number; z: number };
  region: number;
}

export function buildPalaceDecor(layout: StageLayout): PalaceDecor {
  const extra = layout.extra as unknown as PalaceExtra;
  const wh = extra.wallHeight;
  const out: PalaceDecor = { trim: [], gold: [], skirting: [], panels: [], beams: [] };
  const ceilingOf = (region: number) => layout.regions[region]?.ceiling ?? 3.2;

  const runs = wallRuns(layout);
  const c = wh.cell;
  // Furniture standing with its back to a wall: no pilaster behind it.
  const backs = (extra.furniture ?? [])
    .filter((it) => it.blocks)
    .map((it) => ({ back: { x: it.pos.x - (it.face.x * it.d) / 2, z: it.pos.z - (it.face.z * it.d) / 2 }, face: it.face, half: it.w / 2, pos: it.pos }));

  for (const run of runs) {
    const { f, len } = wallFrame(run.p, run.q, run.n);
    const ceil = ceilingOf(run.region);
    const isRoom = layout.regions[run.region]?.kind === 'room';
    // Marble skirting, gilded dado rail, crown moulding (cream with a gilded band).
    out.skirting.push(wallBox(f, 0, len, 0, 0.24, 0, 0.06));
    out.gold.push(wallBox(f, 0, len, 0.94, 1.02, 0, 0.05));
    crown(f, 0, len, ceil);
    if (isRoom) {
      // Spans of this face with a piece of furniture against it.
      const hidden: [number, number][] = [];
      for (const b of backs) {
        if (b.face.x !== run.n.x || b.face.z !== run.n.z) continue;
        const off = (b.back.x - run.p.x) * run.n.x + (b.back.z - run.p.z) * run.n.z;
        if (off < 0 || off > 0.15) continue;
        const u = (b.pos.x - f.a.x) * f.t.x + (b.pos.z - f.a.z) * f.t.z;
        if (u + b.half < 0 || u - b.half > len) continue;
        hidden.push([u - b.half, u + b.half]);
      }
      const ps = len >= 2.4 ? pilasters(f, len, ceil, hidden) : [];
      silkPanels(f, len, ceil, ps, SILKS[(run.region * 5 + 3) % SILKS.length]);
    }
  }

  // ---------- door architraves, on both faces of every door
  for (const { f, len, ceil } of doorFaces(layout)) {
    const H = extra.doorHeight;
    // The wall runs stop at the opening; carry the crown moulding across above it, on the same
    // face and exactly as wide as the opening, so it meets the runs on either side.
    crown(f, 0, len, ceil);
    // The architrave laps a little into the opening, over the ends of the skirting and dado rail
    // (flush ends would show through in slivers).
    const lap = 0.03;
    out.trim.push(wallBox(f, -0.24, lap, 0, H + 0.24, 0, 0.1));
    out.trim.push(wallBox(f, len - lap, len + 0.24, 0, H + 0.24, 0, 0.1));
    out.trim.push(wallBox(f, -0.24, len + 0.24, H - lap, H + 0.24, 0, 0.1));
    // A small cornice over the door, if the room is tall enough.
    if (ceil - H > 1.2) {
      out.gold.push(wallBox(f, -0.4, len + 0.4, H + 0.34, H + 0.46, 0, 0.2));
      // A cartouche over the door.
      out.gold.push(wallBox(f, len / 2 - 0.3, len / 2 + 0.3, H + 0.5, H + 0.9, 0, 0.08));
    }
  }

  // ---------- beams across room ceilings, along the short side
  for (const r of layout.regions) {
    if (r.kind !== 'room' || r.ceiling === undefined || r.id === extra.courtyard?.region) continue;
    const xs = r.poly.map((v) => v.x);
    const zs = r.poly.map((v) => v.z);
    const x0 = Math.min(...xs) + c;
    const x1 = Math.max(...xs) - c;
    const z0 = Math.min(...zs) + c;
    const z1 = Math.max(...zs) - c;
    const alongX = x1 - x0 < z1 - z0; // beams span the short side
    const span0 = alongX ? z0 : x0;
    const span1 = alongX ? z1 : x1;
    const count = Math.floor((span1 - span0) / 2.6);
    for (let k = 1; k <= count; k++) {
      const s = span0 + ((span1 - span0) * k) / (count + 1);
      const g = new THREE.BoxGeometry(alongX ? x1 - x0 : 0.3, 0.32, alongX ? 0.3 : z1 - z0);
      g.translate(alongX ? (x0 + x1) / 2 : s, r.ceiling - 0.16, alongX ? s : (z0 + z1) / 2);
      out.beams.push(g);
    }
    // Cross ribs the other way, so the ceiling reads as coffers.
    const cross0 = alongX ? x0 : z0;
    const cross1 = alongX ? x1 : z1;
    const crossCount = Math.floor((cross1 - cross0) / 2.6);
    for (let k = 1; k <= crossCount; k++) {
      const s = cross0 + ((cross1 - cross0) * k) / (crossCount + 1);
      const g = new THREE.BoxGeometry(alongX ? 0.24 : x1 - x0, 0.24, alongX ? z1 - z0 : 0.24);
      g.translate(alongX ? s : (x0 + x1) / 2, r.ceiling - 0.12, alongX ? (z0 + z1) / 2 : s);
      out.beams.push(g);
    }
  }
  return out;

  /** Crown moulding along a wall face from u0 to u1: cream cornice, gilded band, cream frieze. */
  function crown(f: WallFrame, u0: number, u1: number, ceil: number) {
    out.trim.push(wallBox(f, u0, u1, ceil - 0.16, ceil, 0, 0.18));
    out.gold.push(wallBox(f, u0, u1, ceil - 0.24, ceil - 0.16, 0, 0.12));
    out.trim.push(wallBox(f, u0, u1, ceil - 0.42, ceil - 0.24, 0, 0.08));
  }

  /** Silk panels with gilded frames between the pilasters, above the dado. */
  function silkPanels(f: WallFrame, len: number, ceil: number, ps: number[], color: number) {
    const edges = [0, ...ps, len];
    const top = Math.min(ceil - 0.9, 4.6);
    for (let i = 0; i + 1 < edges.length; i++) {
      const s0 = edges[i] + (i === 0 ? 0.35 : 0.6);
      const s1 = edges[i + 1] - (i + 1 === edges.length - 1 ? 0.35 : 0.6);
      if (s1 - s0 < 0.8 || top - 1.25 < 0.8) continue;
      out.panels.push(colorize(wallBox(f, s0, s1, 1.25, top, 0, 0.02), color));
      const fw = 0.07;
      out.gold.push(wallBox(f, s0 - fw, s1 + fw, 1.25 - fw, 1.25, 0, 0.04));
      out.gold.push(wallBox(f, s0 - fw, s1 + fw, top, top + fw, 0, 0.04));
      out.gold.push(wallBox(f, s0 - fw, s0, 1.25, top, 0, 0.04));
      out.gold.push(wallBox(f, s1, s1 + fw, 1.25, top, 0, 0.04));
      // A lower panel in the dado.
      if (s1 - s0 > 1.2) out.trim.push(wallBox(f, s0 + 0.1, s1 - 0.1, 0.38, 0.8, 0, 0.03));
    }
  }

  /** Pilasters with a marble base, fluted shaft and gilded capital; returns their positions. */
  function pilasters(f: WallFrame, len: number, ceil: number, hidden: [number, number][]): number[] {
    const count = Math.floor((len - 1.2) / 3.2) + 1;
    const at: number[] = [];
    for (let k = 0; k < count; k++) {
      const u = len / 2 + (k - (count - 1) / 2) * 3.2;
      if (hidden.some(([a, b]) => u + 0.4 > a && u - 0.4 < b)) continue;
      at.push(u);
      out.skirting.push(wallBox(f, u - 0.34, u + 0.34, 0, 0.36, 0, 0.22));
      out.trim.push(wallBox(f, u - 0.25, u + 0.25, 0.36, ceil - 0.72, 0, 0.13));
      // Flutes.
      for (const o of [-0.13, 0, 0.13]) out.skirting.push(wallBox(f, u + o - 0.025, u + o + 0.025, 0.5, ceil - 0.86, 0.13, 0.135));
      out.gold.push(wallBox(f, u - 0.32, u + 0.32, ceil - 0.72, ceil - 0.58, 0, 0.2));
      out.gold.push(wallBox(f, u - 0.38, u + 0.38, ceil - 0.58, ceil - 0.42, 0, 0.24));
    }
    return at;
  }
}

/** Wall faces, as runs of floor cells with a wall on one side (split where the floor's region changes). */
export function wallRuns(layout: StageLayout): WallRun[] {
  const extra = layout.extra as unknown as PalaceExtra;
  const wh = extra.wallHeight;
  const door = extra.doorway;
  const regionMap = layout.regionMap;
  const c = wh.cell;
  const floor = (x: number, z: number) => wh.inside(x, z) && (wh.get(x, z) === 0 || door.get(x, z) === 1);
  const solid = (x: number, z: number) => wh.inside(x, z) && wh.get(x, z) > 0 && door.get(x, z) === 0;
  // ---------- wall faces, as runs of floor cells with a wall on one side
  const runs: WallRun[] = [];
  for (const [dx, dz] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ]) {
    const alongX = dz !== 0;
    const outer = alongX ? wh.h : wh.w;
    const inner = alongX ? wh.w : wh.h;
    for (let a = 0; a < outer; a++) {
      let start = -1;
      let reg = -1;
      for (let b = 0; b <= inner; b++) {
        const x = alongX ? b : a;
        const z = alongX ? a : b;
        const r = b < inner ? regionMap.get(x, z) : -2;
        const on = b < inner && floor(x, z) && !door.get(x, z) && solid(x + dx, z + dz);
        if (start >= 0 && (!on || r !== reg)) {
          // Face on the cell edge towards the wall.
          const line = alongX ? wh.oz + (dz < 0 ? a : a + 1) * c : wh.ox + (dx < 0 ? a : a + 1) * c;
          const s0 = (alongX ? wh.ox : wh.oz) + start * c;
          const s1 = (alongX ? wh.ox : wh.oz) + b * c;
          runs.push({
            p: alongX ? { x: s0, z: line } : { x: line, z: s0 },
            q: alongX ? { x: s1, z: line } : { x: line, z: s1 },
            n: { x: -dx, z: -dz },
            region: reg,
          });
          start = -1;
        }
        if (on && start < 0) ((start = b), (reg = r));
      }
    }
  }

  return runs;
}

/** Both wall faces of every door: a frame on the face (u along the opening from 0 to len), the region it faces and the ceiling height there. */
export function doorFaces(layout: StageLayout): { f: WallFrame; len: number; ceil: number; region: number }[] {
  const extra = layout.extra as unknown as PalaceExtra;
  const door = extra.doorway;
  const c = door.cell;
  const out: { f: WallFrame; len: number; ceil: number; region: number }[] = [];
  for (const portal of layout.portals) {
    if (portal.kind !== 'door') continue;
    const n = portal.normal;
    const t = { x: n.z, z: n.x };
    const hw = portal.width / 2;
    for (const s of [-1, 1]) {
      // March out of the doorway to the wall face on this side.
      let d = 0;
      while (d < 4 && door.get(door.cx(portal.pos.x + n.x * s * (d + 0.01)), door.cz(portal.pos.z + n.z * s * (d + 0.01)))) d += c / 2;
      const face = { x: portal.pos.x + n.x * s * d, z: portal.pos.z + n.z * s * d };
      const out2 = { x: n.x * s, z: n.z * s };
      const p = { x: face.x - t.x * hw, z: face.z - t.z * hw };
      const q = { x: face.x + t.x * hw, z: face.z + t.z * hw };
      const { f, len } = wallFrame(p, q, out2);
      const region = layout.regionMap.get(layout.regionMap.cx(face.x + out2.x * 0.3), layout.regionMap.cz(face.z + out2.z * 0.3));
      out.push({ f, len, ceil: layout.regions[region]?.ceiling ?? 3.2, region });
    }
  }
  return out;
}
