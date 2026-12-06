import type { Grid } from '../core/grid';
import type { Vec2 } from '../gen/types';

/**
 * Visibility-driven map reveal (design memo: ミニマップ). Pure 2D, theme-independent:
 * every time the player moves a cell, cast rays in all directions on the occluder grid
 * and mark every cell they cross (and the occluder cell they hit) as explored.
 * View direction is ignored on purpose, so the player never has to turn around to fill the map.
 */

export const RAY_COUNT = 120;
export const RAY_RANGE = 35;

export class Exploration {
  readonly explored: Uint8Array;
  /** Cells newly explored since the last call to takeDirty(). */
  private dirty: number[] = [];
  private lastCell = -1;

  constructor(private readonly occluder: Grid<Uint8Array>) {
    this.explored = new Uint8Array(occluder.w * occluder.h);
  }

  /** Cast rays if the player has entered a new cell. Returns true if anything was revealed. */
  update(p: Vec2, force = false): boolean {
    const g = this.occluder;
    const cell = g.idx(g.cx(p.x), g.cz(p.z));
    if (!force && cell === this.lastCell) return false;
    this.lastCell = cell;
    const before = this.dirty.length;
    for (let i = 0; i < RAY_COUNT; i++) {
      const a = (i / RAY_COUNT) * Math.PI * 2;
      this.cast(p, Math.cos(a), Math.sin(a));
    }
    return this.dirty.length > before;
  }

  isExplored(p: Vec2): boolean {
    const g = this.occluder;
    return !!this.explored[g.idx(g.cx(p.x), g.cz(p.z))];
  }

  takeDirty(): number[] {
    const d = this.dirty;
    this.dirty = [];
    return d;
  }

  private mark(i: number) {
    if (!this.explored[i]) {
      this.explored[i] = 1;
      this.dirty.push(i);
    }
  }

  /** Amanatides–Woo grid traversal. */
  private cast(p: Vec2, dx: number, dz: number) {
    const g = this.occluder;
    let cx = g.cx(p.x);
    let cz = g.cz(p.z);
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const fx = (p.x - g.ox) / g.cell;
    const fz = (p.z - g.oz) / g.cell;
    const tdx = Math.abs(1 / dx);
    const tdz = Math.abs(1 / dz);
    let tmx = dx === 0 ? Infinity : (dx > 0 ? cx + 1 - fx : fx - cx) * tdx;
    let tmz = dz === 0 ? Infinity : (dz > 0 ? cz + 1 - fz : fz - cz) * tdz;
    const maxT = RAY_RANGE / g.cell;
    let t = 0;
    while (t <= maxT && g.inside(cx, cz)) {
      const i = g.idx(cx, cz);
      this.mark(i);
      if (g.data[i]) return;
      if (tmx < tmz) {
        t = tmx;
        tmx += tdx;
        cx += stepX;
      } else {
        t = tmz;
        tmz += tdz;
        cz += stepZ;
      }
    }
  }
}
