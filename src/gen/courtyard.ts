import { labelComponents } from '../core/grid';
import { Rng } from '../core/rng';
import type { PalaceExtra } from './palace';
import { buildGraph, type Rect, type StageLayout, type Vec2 } from './types';

/**
 * A courtyard for the palace-plan stages (palace, museum, Islamic palace): one of the larger rooms
 * without a key loses its ceiling and gets a colonnade all round, a little way in from the walls,
 * carrying a roofed walk; the open middle gets a fountain or pool and planting. The plan is
 * unchanged — only the cells under columns, basin and beds are blocked, and each piece is kept
 * only while the floor stays connected.
 */

export type CourtyardStyle = 'palace' | 'museum' | 'islamic';

export interface Courtyard {
  region: number;
  /** Floor of the room inside its walls. */
  floor: Rect;
  /** The open middle, inside the colonnade. */
  open: Rect;
  /** Depth of the covered walk, wall to column line. */
  walk: number;
  /** Height of the walk's roof. */
  roof: number;
  columns: Vec2[];
  /** Basin or pool, centred in the open middle. */
  pool: Rect;
  round: boolean;
  /** Hedges, beds and planters. */
  beds: Rect[];
  /** Trees (trunk positions). */
  trees: Vec2[];
}

export function addCourtyard(layout: StageLayout, style: CourtyardStyle, seed: number): void {
  const extra = layout.extra as unknown as PalaceExtra & { courtyard?: Courtyard };
  const rng = new Rng(seed).fork('courtyard');
  const w = layout.walkable;
  const keyRooms = new Set(layout.markers.keys.map((k) => k.regionId));
  const rectOf = (poly: Vec2[]) => ({
    x0: Math.min(...poly.map((v) => v.x)),
    z0: Math.min(...poly.map((v) => v.z)),
    x1: Math.max(...poly.map((v) => v.x)),
    z1: Math.max(...poly.map((v) => v.z)),
  });
  // The largest key-free room with at least 9 m of floor each way.
  const cands = layout.regions
    .filter((r) => r.kind === 'room' && !keyRooms.has(r.id))
    .map((r) => {
      const b = rectOf(r.poly);
      return { r, floor: { x0: b.x0 + w.cell, z0: b.z0 + w.cell, x1: b.x1 - w.cell, z1: b.z1 - w.cell } };
    })
    .filter(({ floor }) => floor.x1 - floor.x0 >= 9 && floor.z1 - floor.z0 >= 9)
    .sort((a, b) => area(b.floor) - area(a.floor));
  if (!cands.length) return;
  const { r: room, floor } = cands[0];

  const minSide = Math.min(floor.x1 - floor.x0, floor.z1 - floor.z0);
  const walk = minSide >= 12 ? 2.2 : 1.8;
  const line: Rect = { x0: floor.x0 + walk, z0: floor.z0 + walk, x1: floor.x1 - walk, z1: floor.z1 - walk };
  // Doors into the room: keep the colonnade clear in front of them.
  const doors = layout.portals.filter((p) => (p.a === room.id || p.b === room.id) && p.kind !== 'opening').map((p) => p.pos);

  // A way in on every side that doesn't face the map edge: bore through the wall, door-wide,
  // to the floor beyond, as near the middle of the side as the far side allows.
  const bounds = layout.bounds;
  const hw = 0.75;
  const sides: { horizontal: boolean; line: number; out: number; lo: number; hi: number }[] = [
    { horizontal: true, line: floor.z0, out: -1, lo: floor.x0, hi: floor.x1 },
    { horizontal: true, line: floor.z1, out: 1, lo: floor.x0, hi: floor.x1 },
    { horizontal: false, line: floor.x0, out: -1, lo: floor.z0, hi: floor.z1 },
    { horizontal: false, line: floor.x1, out: 1, lo: floor.z0, hi: floor.z1 },
  ];
  for (const sd of sides) {
    const edge = sd.horizontal ? (sd.out < 0 ? bounds.z0 : bounds.z1) : sd.out < 0 ? bounds.x0 : bounds.x1;
    if (Math.abs(sd.line - edge) < 1.5) continue;
    // A side that already has a door is a way in already.
    const across = (d: Vec2) => (sd.horizontal ? d.z : d.x);
    const at = (d: Vec2) => (sd.horizontal ? d.x : d.z);
    if (doors.some((d) => Math.abs(across(d) - sd.line) < 1 && at(d) > sd.lo && at(d) < sd.hi)) continue;
    const mid = (sd.lo + sd.hi) / 2;
    const offsets = [0];
    for (let k = 1; k * 0.5 < (sd.hi - sd.lo) / 2 - hw - 0.8; k++) offsets.push(k * 0.5, -k * 0.5);
    for (const o of offsets) {
      // Jambs on cell lines, so the portal is the middle of the hole actually bored.
      const along = w.ox + Math.round((mid + o - hw - w.ox) / w.cell) * w.cell + hw;
      const pos = sd.horizontal ? { x: along, z: sd.line } : { x: sd.line, z: along };
      if (doors.some((d) => Math.hypot(d.x - pos.x, d.z - pos.z) < 2.5)) continue;
      const cut = bore(sd, along);
      if (!cut) continue;
      for (const i of cut.cells) {
        w.data[i] = 1;
        extra.doorway.data[i] = 1;
        layout.occluder.data[i] = 0;
        layout.ground.data[i] = layout.ground.data[cut.floorCell] || 1;
      }
      const normal = sd.horizontal ? { x: 0, z: sd.out } : { x: sd.out, z: 0 };
      layout.portals.push({ id: layout.portals.length, kind: 'door', a: room.id, b: layout.regionMap.data[cut.floorCell], pos, normal, width: 2 * hw, height: extra.doorHeight });
      doors.push(pos);
      break;
    }
  }
  layout.graph = buildGraph(layout.portals);

  /** Wall cells from the room's floor edge outwards, door-wide, until open floor on every column. */
  function bore(sd: (typeof sides)[number], along: number): { cells: number[]; floorCell: number } | null {
    const cells: number[] = [];
    let floorCell = -1;
    for (let t = along - hw + w.cell / 2; t < along + hw; t += w.cell) {
      let open = false;
      for (let k = 0; k < 10 && !open; k++) {
        const across = sd.line + sd.out * (k + 0.5) * w.cell;
        const x = sd.horizontal ? w.cx(t) : w.cx(across);
        const z = sd.horizontal ? w.cz(across) : w.cz(t);
        if (x <= 0 || z <= 0 || x >= w.w - 1 || z >= w.h - 1) return null;
        const i = w.idx(x, z);
        if (extra.wallHeight.data[i] > 0 && !extra.doorway.data[i]) cells.push(i);
        else if (w.data[i]) (open = true), (floorCell = i);
        else return null; // something placed on the floor (not a wall): don't bore into it
      }
      if (!open) return null;
    }
    return { cells, floorCell };
  }

  const cells = (r: Rect) => {
    const out: number[] = [];
    for (let cz = w.cz(r.z0 + 1e-6); cz <= w.cz(r.z1 - 1e-6); cz++) for (let cx = w.cx(r.x0 + 1e-6); cx <= w.cx(r.x1 - 1e-6); cx++) out.push(w.idx(cx, cz));
    return out;
  };
  /** Block a footprint if the floor stays in one piece; false (and nothing changed) otherwise. */
  const block = (r: Rect) => {
    const cs = cells(r).filter((i) => w.data[i]);
    for (const i of cs) w.data[i] = 0;
    if (labelComponents(w).sizes.length === 1) return true;
    for (const i of cs) w.data[i] = 1;
    return false;
  };

  // Columns round the open middle, evenly spaced along each side, corners included.
  const columns: Vec2[] = [];
  const along = (a: Vec2, b: Vec2) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.round(len / 2.4));
    for (let i = 0; i < n; i++) columns.push({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n });
  };
  along({ x: line.x0, z: line.z0 }, { x: line.x1, z: line.z0 });
  along({ x: line.x1, z: line.z0 }, { x: line.x1, z: line.z1 });
  along({ x: line.x1, z: line.z1 }, { x: line.x0, z: line.z1 });
  along({ x: line.x0, z: line.z1 }, { x: line.x0, z: line.z0 });
  const kept = columns.filter((c) => {
    // A door's way in runs straight from the wall: no column within a metre of that line.
    for (const d of doors) {
      const onX = Math.abs(d.z - floor.z0) < 1 || Math.abs(d.z - floor.z1) < 1;
      const onZ = Math.abs(d.x - floor.x0) < 1 || Math.abs(d.x - floor.x1) < 1;
      if (onX && Math.abs(c.x - d.x) < 1.1 && Math.abs(c.z - d.z) < walk + 1) return false;
      if (onZ && Math.abs(c.z - d.z) < 1.1 && Math.abs(c.x - d.x) < walk + 1) return false;
    }
    const s = 0.2;
    return block({ x0: c.x - s, z0: c.z - s, x1: c.x + s, z1: c.z + s });
  });

  // The open middle: a pool or basin and planting, each kept only if the floor stays connected.
  const open = { x0: line.x0 + 0.6, z0: line.z0 + 0.6, x1: line.x1 - 0.6, z1: line.z1 - 0.6 };
  const cx = (open.x0 + open.x1) / 2;
  const cz = (open.z0 + open.z1) / 2;
  const ow = open.x1 - open.x0;
  const od = open.z1 - open.z0;
  const longX = ow >= od;
  let pool: Rect;
  let round = false;
  if (style === 'palace') {
    const r = Math.min(1.8, Math.min(ow, od) / 5);
    pool = { x0: cx - r, z0: cz - r, x1: cx + r, z1: cz + r };
    round = true;
  } else {
    // A long reflecting pool down the middle.
    const len = (longX ? ow : od) * (style === 'islamic' ? 0.62 : 0.5);
    const wid = Math.min(style === 'islamic' ? 2.2 : 1.8, (longX ? od : ow) / 4);
    pool = longX ? { x0: cx - len / 2, z0: cz - wid / 2, x1: cx + len / 2, z1: cz + wid / 2 } : { x0: cx - wid / 2, z0: cz - len / 2, x1: cx + wid / 2, z1: cz + len / 2 };
  }
  if (!block(pool)) pool = { x0: cx, z0: cz, x1: cx, z1: cz };

  const beds: Rect[] = [];
  const trees: Vec2[] = [];
  const tryBed = (r: Rect) => {
    if (r.x1 - r.x0 < 0.5 || r.z1 - r.z0 < 0.5) return;
    if (block(r)) beds.push(r);
  };
  const path = 1.4;
  if (style === 'palace') {
    // Four parterre beds round the basin, cross paths between them.
    const gx = pool.x1 - cx + path;
    const gz = pool.z1 - cz + path;
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const ax = cx + sx * gx;
      const az = cz + sz * gz;
      const bx = sx < 0 ? open.x0 + path : open.x1 - path;
      const bz = sz < 0 ? open.z0 + path : open.z1 - path;
      tryBed({ x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz) });
    }
  } else if (style === 'islamic') {
    // Myrtle hedges along both long sides of the pool, orange trees at the corners.
    const gap = 1.2;
    const hedge = 0.9;
    if (longX) {
      tryBed({ x0: pool.x0, z0: pool.z0 - gap - hedge, x1: pool.x1, z1: pool.z0 - gap });
      tryBed({ x0: pool.x0, z0: pool.z1 + gap, x1: pool.x1, z1: pool.z1 + gap + hedge });
    } else {
      tryBed({ x0: pool.x0 - gap - hedge, z0: pool.z0, x1: pool.x0 - gap, z1: pool.z1 });
      tryBed({ x0: pool.x1 + gap, z0: pool.z0, x1: pool.x1 + gap + hedge, z1: pool.z1 });
    }
  }
  if (style !== 'palace') {
    // Trees in square planters near the corners of the open middle.
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const tx = sx < 0 ? open.x0 + 1.0 : open.x1 - 1.0;
      const tz = sz < 0 ? open.z0 + 1.0 : open.z1 - 1.0;
      const r = { x0: tx - 0.5, z0: tz - 0.5, x1: tx + 0.5, z1: tz + 0.5 };
      if (block(r)) {
        beds.push(r);
        trees.push({ x: tx, z: tz });
      }
    }
  } else if (rng.chance(0.8))
    // Potted citrus at the corners.
    for (const [sx, sz] of [
      [-1, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
    ]) {
      const tx = sx < 0 ? open.x0 + 0.5 : open.x1 - 0.5;
      const tz = sz < 0 ? open.z0 + 0.5 : open.z1 - 0.5;
      if (block({ x0: tx - 0.35, z0: tz - 0.35, x1: tx + 0.35, z1: tz + 0.35 })) trees.push({ x: tx, z: tz });
    }

  extra.courtyard = { region: room.id, floor, open, walk, roof: 3.8, columns: kept, pool, round, beds, trees };
}

function area(r: Rect): number {
  return (r.x1 - r.x0) * (r.z1 - r.z0);
}
