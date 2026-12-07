import { bfsDistance, type Grid } from '../core/grid';
import type { Rng } from '../core/rng';
import { GenerationError } from './palace';
import { KEY_PARTS, type KeyMarker, type Vec2 } from './types';

/**
 * Key parts for room-based stages, placed once the rooms are built: three different rooms picked
 * at random, and a random spot on each one's open floor — no bias by distance from the entrance, so
 * the route gives nothing away. A spot needs clear floor all round (its pedestal stands there) and
 * keeps off the given points (doorways, spawn, exit). The three must be `minSpacing` apart by path.
 */
export function placeKeysInRooms(
  walkable: Grid<Uint8Array>,
  regionMap: Grid<Int16Array>,
  rooms: number[],
  spawn: Vec2,
  rng: Rng,
  avoid: { p: Vec2; r: number }[] = [],
  minSpacing = 13,
): KeyMarker[] {
  const reach = bfsDistance(walkable, walkable.cx(spawn.x), walkable.cz(spawn.z));
  const roomSet = new Set(rooms);
  // Candidate cells per room.
  const cells = new Map<number, number[]>();
  const w = walkable;
  for (let z = 1; z < w.h - 1; z++)
    for (let x = 1; x < w.w - 1; x++) {
      const i = w.idx(x, z);
      const room = regionMap.data[i];
      if (!roomSet.has(room) || reach[i] < 0) continue;
      let clear = true;
      for (let dz = -1; dz <= 1 && clear; dz++) for (let dx = -1; dx <= 1 && clear; dx++) if (!w.data[i + dz * w.w + dx]) clear = false;
      if (!clear) continue;
      const px = w.wx(x);
      const pz = w.wz(z);
      if (avoid.some((a) => Math.hypot(a.p.x - px, a.p.z - pz) < a.r)) continue;
      let l = cells.get(room);
      if (!l) cells.set(room, (l = []));
      l.push(i);
    }
  const usable = [...cells.keys()];
  if (usable.length < 3) throw new GenerationError('too few rooms for keys');

  for (let attempt = 0; attempt < 60; attempt++) {
    const picked = rng.shuffle([...usable]).slice(0, 3);
    const spots = picked.map((room) => rng.pick(cells.get(room)!));
    let ok = true;
    for (let a = 0; a < 3 && ok; a++) {
      const d = bfsDistance(w, spots[a] % w.w, Math.floor(spots[a] / w.w));
      for (let b = a + 1; b < 3 && ok; b++) if (d[spots[b]] < 0 || d[spots[b]] * w.cell < minSpacing) ok = false;
    }
    if (!ok) continue;
    const parts = rng.shuffle([...KEY_PARTS]);
    return spots.map((i, n) => ({ pos: { x: w.wx(i % w.w), z: w.wz(Math.floor(i / w.w)) }, angle: 0, part: parts[n], regionId: picked[n] }));
  }
  throw new GenerationError('keys too close together');
}
