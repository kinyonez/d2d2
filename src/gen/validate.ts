import { bfsDistance, reachableFor } from '../core/grid';
import type { StageLayout, Vec2 } from './types';

/** Design memo: 検証の条件 */
export interface ValidationOptions {
  /** Minimum entrance→exit path length as a fraction of the stage diagonal. */
  minExitRatio: number;
  /** Minimum path distance between any two key parts, in metres. */
  minKeySpacing: number;
  /**
   * The player's collision radius: the exit and every key part must be reachable by a circle this
   * size (a gap a cell or so wide joins the mask but lets nobody through).
   */
  playerRadius: number;
}

export const DEFAULT_VALIDATION: ValidationOptions = { minExitRatio: 0.8, minKeySpacing: 12, playerRadius: 0.3 };

export interface ValidationResult {
  ok: boolean;
  reasons: string[];
  /** Path distance (m) from spawn to the exit approach point, -1 if unreachable. */
  exitDistance: number;
}

export function validateLayout(layout: StageLayout, opts: ValidationOptions = DEFAULT_VALIDATION): ValidationResult {
  const w = layout.walkable;
  const reasons: string[] = [];
  const cellOf = (p: Vec2) => w.idx(w.cx(p.x), w.cz(p.z));
  const { spawn, exitApproach, keys } = layout.markers;

  const fromSpawn = bfsDistance(w, w.cx(spawn.pos.x), w.cz(spawn.pos.z));
  if (fromSpawn[cellOf(spawn.pos)] < 0) reasons.push('spawn not walkable');

  const exitCells = fromSpawn[cellOf(exitApproach)];
  const exitDistance = exitCells < 0 ? -1 : exitCells * w.cell;
  if (exitCells < 0) reasons.push('exit unreachable');
  keys.forEach((k) => {
    if (fromSpawn[cellOf(k.pos)] < 0) reasons.push(`key ${k.part} unreachable`);
  });
  // The same for the player's body: the mask can join through gaps too narrow to pass.
  const body = reachableFor(w, opts.playerRadius, spawn.pos);
  if (exitCells >= 0 && !body[cellOf(exitApproach)]) reasons.push('exit too narrow to reach');
  keys.forEach((k) => {
    if (fromSpawn[cellOf(k.pos)] >= 0 && !body[cellOf(k.pos)]) reasons.push(`key ${k.part} too narrow to reach`);
  });

  const b = layout.bounds;
  const diag = Math.hypot(b.x1 - b.x0, b.z1 - b.z0);
  if (exitDistance >= 0 && exitDistance < diag * opts.minExitRatio)
    reasons.push(`exit too close (${exitDistance.toFixed(1)}m < ${(diag * opts.minExitRatio).toFixed(1)}m)`);

  for (let i = 0; i < keys.length; i++) {
    const d = bfsDistance(w, w.cx(keys[i].pos.x), w.cz(keys[i].pos.z));
    for (let j = i + 1; j < keys.length; j++) {
      const c = d[cellOf(keys[j].pos)];
      if (c >= 0 && c * w.cell < opts.minKeySpacing) reasons.push(`keys ${keys[i].part}/${keys[j].part} too close`);
    }
  }
  return { ok: reasons.length === 0, reasons, exitDistance };
}
