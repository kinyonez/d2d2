import * as THREE from 'three';
import type { Grid } from '../core/grid';

/**
 * Coarse terrain mesh sampled from a heightfield (design memo: 砂漠の高さ場メッシュは粗い格子).
 * heightAt() interpolates over exactly the triangles the mesh draws, so feet stay on the drawn sand.
 */

export class Terrain {
  readonly cols: number;
  readonly rows: number;
  readonly heights: Float32Array;

  constructor(
    hf: Grid<Float32Array>,
    readonly x0: number,
    readonly z0: number,
    width: number,
    depth: number,
    readonly step: number,
  ) {
    this.cols = Math.round(width / step) + 1;
    this.rows = Math.round(depth / step) + 1;
    this.heights = new Float32Array(this.cols * this.rows);
    for (let j = 0; j < this.rows; j++)
      for (let i = 0; i < this.cols; i++) this.heights[j * this.cols + i] = sampleBilinear(hf, x0 + i * step, z0 + j * step);
  }

  private h(i: number, j: number): number {
    i = Math.max(0, Math.min(this.cols - 1, i));
    j = Math.max(0, Math.min(this.rows - 1, j));
    return this.heights[j * this.cols + i];
  }

  heightAt(x: number, z: number): number {
    const fx0 = (x - this.x0) / this.step;
    const fz0 = (z - this.z0) / this.step;
    const i = Math.max(0, Math.min(this.cols - 2, Math.floor(fx0)));
    const j = Math.max(0, Math.min(this.rows - 2, Math.floor(fz0)));
    const fx = Math.max(0, Math.min(1, fx0 - i));
    const fz = Math.max(0, Math.min(1, fz0 - j));
    const a = this.h(i, j);
    const b = this.h(i + 1, j);
    const c = this.h(i, j + 1);
    const d = this.h(i + 1, j + 1);
    // Same diagonal (a–d) as the index buffer below.
    return fx > fz ? a + (b - a) * fx + (d - b) * fz : a + (d - c) * fx + (c - a) * fz;
  }

  geometry(): THREE.BufferGeometry {
    const pos = new Float32Array(this.cols * this.rows * 3);
    for (let j = 0; j < this.rows; j++)
      for (let i = 0; i < this.cols; i++) {
        const k = (j * this.cols + i) * 3;
        pos[k] = this.x0 + i * this.step;
        pos[k + 1] = this.heights[j * this.cols + i];
        pos[k + 2] = this.z0 + j * this.step;
      }
    const idx: number[] = [];
    for (let j = 0; j < this.rows - 1; j++)
      for (let i = 0; i < this.cols - 1; i++) {
        const a = j * this.cols + i;
        const b = a + 1;
        const c = a + this.cols;
        const d = c + 1;
        idx.push(a, d, b, a, c, d); // upward-facing
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
}

export function sampleBilinear(g: Grid<Float32Array>, x: number, z: number): number {
  const fx = (x - g.ox) / g.cell - 0.5;
  const fz = (z - g.oz) / g.cell - 0.5;
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const at = (a: number, b: number) => g.data[Math.max(0, Math.min(g.h - 1, b)) * g.w + Math.max(0, Math.min(g.w - 1, a))];
  const top = at(i, j) * (1 - tx) + at(i + 1, j) * tx;
  const bot = at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx;
  return top * (1 - tz) + bot * tz;
}
