import { describe, expect, it } from 'vitest';
import { Grid, bfsDistance, clearance } from '../src/core/grid';
import { ROOM_PLAYER_RADIUS, generateRoom, wx, wz, type RoomExtra } from '../src/gen/room';

describe('room', () => {
  const layout = generateRoom();
  const x = layout.extra as unknown as RoomExtra;
  const w = layout.walkable;
  // Cells where the player's circle fits.
  const fits = Grid.u8(w.w, w.h, w.cell, w.ox, w.oz);
  const c = clearance(w);
  // A cell `k` cells (8-connected) from the nearest blocked cell has at least (k - 0.5) cells of room.
  const need = Math.ceil(ROOM_PLAYER_RADIUS / w.cell + 0.5);
  for (let i = 0; i < c.length; i++) fits.data[i] = c[i] >= need ? 1 : 0;
  const at = (p: { x: number; z: number }) => w.idx(w.cx(p.x), w.cz(p.z));
  const { spawn } = layout.markers;
  const dist = bfsDistance(fits, w.cx(spawn.pos.x), w.cz(spawn.pos.z));

  it('lets the player walk from the front door to the desk', () => {
    expect(dist[at(spawn.pos)]).toBe(0);
    let reached = false;
    const z = x.endZone;
    for (let cz = w.cz(z.z0); cz <= w.cz(z.z1); cz++) for (let cx = w.cx(z.x0); cx <= w.cx(z.x1); cx++) if (dist[w.idx(cx, cz)] >= 0) reached = true;
    expect(reached).toBe(true);
  });

  it('reaches the kitchen and the veranda door', () => {
    for (const [px, pz] of [
      [530, 300], // kitchen aisle, between the fridge and the counter
      [470, 670], // in front of the veranda door
      [580, 560], // by the east windows
    ]) expect(dist[at({ x: wx(px), z: wz(pz) })], `${px},${pz}`).toBeGreaterThan(0);
  });
});
