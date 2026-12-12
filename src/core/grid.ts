/** A rasterised 2D mask/label map in stage space. Cell (0,0) covers world x∈[ox,ox+cell), z∈[oz,oz+cell). */
export class Grid<T extends Uint8Array | Int16Array | Float32Array | Int32Array = Uint8Array> {
  constructor(
    readonly w: number,
    readonly h: number,
    readonly cell: number,
    readonly ox: number,
    readonly oz: number,
    readonly data: T,
  ) {}

  static u8(w: number, h: number, cell: number, ox = 0, oz = 0): Grid<Uint8Array> {
    return new Grid(w, h, cell, ox, oz, new Uint8Array(w * h));
  }
  static i16(w: number, h: number, cell: number, ox = 0, oz = 0): Grid<Int16Array> {
    return new Grid(w, h, cell, ox, oz, new Int16Array(w * h));
  }
  static i32(w: number, h: number, cell: number, ox = 0, oz = 0): Grid<Int32Array> {
    return new Grid(w, h, cell, ox, oz, new Int32Array(w * h));
  }

  /** New grid of the same shape. */
  like<U extends Uint8Array | Int16Array | Float32Array | Int32Array>(ctor: new (n: number) => U): Grid<U> {
    return new Grid(this.w, this.h, this.cell, this.ox, this.oz, new ctor(this.w * this.h));
  }

  inside(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.w && cz < this.h;
  }
  idx(cx: number, cz: number): number {
    return cz * this.w + cx;
  }
  get(cx: number, cz: number, outside = 0): number {
    return this.inside(cx, cz) ? this.data[cz * this.w + cx] : outside;
  }
  set(cx: number, cz: number, v: number): void {
    if (this.inside(cx, cz)) this.data[cz * this.w + cx] = v;
  }

  /** World coordinate → cell index (floor). */
  cx(x: number): number {
    return Math.floor((x - this.ox) / this.cell);
  }
  cz(z: number): number {
    return Math.floor((z - this.oz) / this.cell);
  }
  /** Cell centre in world space. */
  wx(cx: number): number {
    return this.ox + (cx + 0.5) * this.cell;
  }
  wz(cz: number): number {
    return this.oz + (cz + 0.5) * this.cell;
  }

  /** Fill an axis-aligned world rectangle [x0,x1)×[z0,z1) (cells whose centre lies inside). */
  fillRect(x0: number, z0: number, x1: number, z1: number, v: number): void {
    const a = Math.max(0, Math.ceil((x0 - this.ox) / this.cell - 0.5));
    const b = Math.min(this.w - 1, Math.ceil((x1 - this.ox) / this.cell - 0.5) - 1);
    const c = Math.max(0, Math.ceil((z0 - this.oz) / this.cell - 0.5));
    const d = Math.min(this.h - 1, Math.ceil((z1 - this.oz) / this.cell - 0.5) - 1);
    for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) this.data[z * this.w + x] = v;
  }
}

/**
 * 4-connected BFS distance (in cells) over cells where passable(i) is true.
 * Unreached cells get -1.
 */
export function bfsDistance(g: Grid<Uint8Array>, startCx: number, startCz: number): Int32Array {
  const dist = new Int32Array(g.w * g.h).fill(-1);
  if (!g.inside(startCx, startCz) || !g.data[g.idx(startCx, startCz)]) return dist;
  const queue = new Int32Array(g.w * g.h);
  let head = 0;
  let tail = 0;
  const s = g.idx(startCx, startCz);
  dist[s] = 0;
  queue[tail++] = s;
  while (head < tail) {
    const i = queue[head++];
    const x = i % g.w;
    const z = (i - x) / g.w;
    const d = dist[i] + 1;
    if (x > 0 && g.data[i - 1] && dist[i - 1] < 0) (dist[i - 1] = d), (queue[tail++] = i - 1);
    if (x < g.w - 1 && g.data[i + 1] && dist[i + 1] < 0) (dist[i + 1] = d), (queue[tail++] = i + 1);
    if (z > 0 && g.data[i - g.w] && dist[i - g.w] < 0) (dist[i - g.w] = d), (queue[tail++] = i - g.w);
    if (z < g.h - 1 && g.data[i + g.w] && dist[i + g.w] < 0) (dist[i + g.w] = d), (queue[tail++] = i + g.w);
  }
  return dist;
}

/**
 * Distance (in cells, 8-connected, so never more than the true distance) from each passable cell
 * to the nearest impassable cell or the grid edge. Impassable cells get 0.
 */
export function clearance(g: Grid<Uint8Array>): Int32Array {
  const n = g.w * g.h;
  const dist = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (let z = 0; z < g.h; z++)
    for (let x = 0; x < g.w; x++) {
      const i = g.idx(x, z);
      if (!g.data[i]) (dist[i] = 0), (queue[tail++] = i);
      else if (x === 0 || z === 0 || x === g.w - 1 || z === g.h - 1) (dist[i] = 1), (queue[tail++] = i);
    }
  while (head < tail) {
    const i = queue[head++];
    const x = i % g.w;
    const z = (i - x) / g.w;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const nz = z + dz;
        if (!g.inside(nx, nz)) continue;
        const j = g.idx(nx, nz);
        if (dist[j] >= 0) continue;
        dist[j] = dist[i] + 1;
        queue[tail++] = j;
      }
  }
  return dist;
}

/** Number of 4-connected components of non-zero cells. */
export function countComponents(g: Grid<Uint8Array>): number {
  const seen = new Uint8Array(g.w * g.h);
  const stack: number[] = [];
  let count = 0;
  for (let s = 0; s < seen.length; s++) {
    if (!g.data[s] || seen[s]) continue;
    count++;
    seen[s] = 1;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % g.w;
      const visit = (j: number) => {
        if (g.data[j] && !seen[j]) (seen[j] = 1), stack.push(j);
      };
      if (x > 0) visit(i - 1);
      if (x < g.w - 1) visit(i + 1);
      if (i >= g.w) visit(i - g.w);
      if (i < seen.length - g.w) visit(i + g.w);
    }
  }
  return count;
}

/** 4-connected component labels of non-zero cells (-1 elsewhere), with each component's size. */
export function labelComponents(g: Grid<Uint8Array>): { labels: Int32Array; sizes: number[] } {
  const labels = new Int32Array(g.w * g.h).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < labels.length; s++) {
    if (!g.data[s] || labels[s] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    labels[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % g.w;
      const visit = (j: number) => {
        if (g.data[j] && labels[j] < 0) (labels[j] = id), stack.push(j);
      };
      if (x > 0) visit(i - 1);
      if (x < g.w - 1) visit(i + 1);
      if (i >= g.w) visit(i - g.w);
      if (i + g.w < labels.length) visit(i + g.w);
    }
    sizes.push(size);
  }
  return { labels, sizes };
}

const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * Where a circle of radius r (< the cell size) can go on the passable cells of g (the player's
 * collision): 4-connected from the point nearest `from`, over the centres that overlap no
 * impassable cell. Cells with nothing blocked round them are taken whole; next to walls the centres
 * are tried on a lattice `div` times finer than the cells (a diagonal street needs fine steps: its
 * narrow band of centres falls between coarse points). Returns, per cell of g, whether the circle
 * reaches a point inside or on the edge of it.
 */
export function reachableFor(g: Grid<Uint8Array>, r: number, from: { x: number; z: number }, div = 10): Uint8Array {
  const step = g.cell / div;
  const W = g.w;
  const Hh = g.h;
  const fw = W * div + 1;
  const fh = Hh * div + 1;
  const n = W * Hh;
  const cell = g.cell;
  const r2 = r * r;
  // Blocked cells with a one-cell border of blocked round the grid (outside counts as wall).
  const PW = W + 2;
  const B = new Uint8Array(PW * (Hh + 2)).fill(1);
  for (let cz = 0; cz < Hh; cz++) for (let cx = 0; cx < W; cx++) if (g.data[cz * W + cx]) B[(cz + 1) * PW + cx + 1] = 0;
  // Cells with no blocked cell round them: every centre in them (edges included) fits.
  const clear = new Uint8Array(n);
  for (let cz = 0; cz < Hh; cz++)
    for (let cx = 0; cx < W; cx++) {
      const b = (cz + 1) * PW + cx + 1;
      if (B[b - PW - 1] | B[b - PW] | B[b - PW + 1] | B[b - 1] | B[b] | B[b + 1] | B[b + PW - 1] | B[b + PW] | B[b + PW + 1]) continue;
      clear[cz * W + cx] = 1;
    }
  const fits = (i: number, j: number) => {
    const x = i * step;
    const z = j * step;
    const ci = Math.floor(i / div);
    const cj = Math.floor(j / div);
    for (let cz = cj - 1; cz <= cj + 1; cz++) {
      if (cz < -1 || cz > Hh) continue;
      const row = (cz + 1) * PW + 1;
      const z0 = cz * cell;
      const dz = z < z0 ? z - z0 : z > z0 + cell ? z - z0 - cell : 0;
      if (dz * dz >= r2) continue;
      for (let cx = ci - 1; cx <= ci + 1; cx++) {
        if (cx < -1 || cx > W || !B[row + cx]) continue;
        const x0 = cx * cell;
        const dx = x < x0 ? x - x0 : x > x0 + cell ? x - x0 - cell : 0;
        if (dx * dx + dz * dz < r2) return false;
      }
    }
    return true;
  };
  /** A clear cell the lattice point lies in or on the edge of, else -1. */
  const clearAt = (i: number, j: number) => {
    const ci = Math.floor(i / div);
    const cj = Math.floor(j / div);
    const zs = j % div ? 0 : 1;
    const xs = i % div ? 0 : 1;
    for (let cz = cj - zs; cz <= cj; cz++)
      for (let cx = ci - xs; cx <= ci; cx++) if (cx >= 0 && cz >= 0 && cx < W && cz < Hh && clear[cz * W + cx]) return cz * W + cx;
    return -1;
  };
  // Nodes: a clear cell (id < n) or a lattice point (n + its index). Lattice points seen are stamped
  // in a buffer kept between calls (the lattice is large, and only its points near walls are used).
  const seenCell = new Uint8Array(n);
  if (latticeSeen.length < fw * fh) latticeSeen = new Uint32Array(fw * fh);
  if (++latticeStamp === 0xffffffff) (latticeSeen.fill(0), (latticeStamp = 1));
  const seenPoint = latticeSeen;
  const stamp = latticeStamp;
  const out = new Uint8Array(n);
  const stack: number[] = [];
  const visit = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= fw || j >= fh) return;
    const c = clearAt(i, j);
    if (c >= 0) {
      if (!seenCell[c]) (seenCell[c] = 1), stack.push(c);
      return;
    }
    const k = j * fw + i;
    if (seenPoint[k] === stamp) return;
    seenPoint[k] = stamp;
    if (fits(i, j)) stack.push(n + k);
  };
  // Start from the fitting point nearest `from`.
  const si = Math.round((from.x - g.ox) / step);
  const sj = Math.round((from.z - g.oz) / step);
  let bi = -1;
  let bj = -1;
  let bd = Infinity;
  for (let j = sj - 2 * div; j <= sj + 2 * div; j++)
    for (let i = si - 2 * div; i <= si + 2 * div; i++) {
      if (i < 0 || j < 0 || i >= fw || j >= fh) continue;
      const d = (i - si) ** 2 + (j - sj) ** 2;
      if (d < bd && (clearAt(i, j) >= 0 || fits(i, j))) (bd = d), (bi = i), (bj = j);
    }
  if (bi < 0) return out;
  visit(bi, bj);
  while (stack.length) {
    const id = stack.pop()!;
    if (id < n) {
      // A clear cell: on into a clear neighbour whole, else out from each point of that side.
      out[id] = 1;
      const cx = id % W;
      const cz = (id - cx) / W;
      const i0 = cx * div;
      const j0 = cz * div;
      for (const [dx, dz] of SIDES) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx >= 0 && nz >= 0 && nx < W && nz < Hh && clear[nz * W + nx]) {
          const c = nz * W + nx;
          if (!seenCell[c]) (seenCell[c] = 1), stack.push(c);
          continue;
        }
        for (let k = 0; k <= div; k++) {
          if (dx) visit(dx > 0 ? i0 + div + 1 : i0 - 1, j0 + k);
          else visit(i0 + k, dz > 0 ? j0 + div + 1 : j0 - 1);
        }
      }
      continue;
    }
    const k = id - n;
    const i = k % fw;
    const j = (k - i) / fw;
    const ci = Math.floor(i / div);
    const cj = Math.floor(j / div);
    for (let cz = cj - (j % div ? 0 : 1); cz <= cj; cz++)
      for (let cx = ci - (i % div ? 0 : 1); cx <= ci; cx++) if (cx >= 0 && cz >= 0 && cx < W && cz < Hh && g.data[cz * W + cx]) out[cz * W + cx] = 1;
    visit(i + 1, j);
    visit(i - 1, j);
    visit(i, j + 1);
    visit(i, j - 1);
  }
  return out;
}

/** reachableFor's record of lattice points seen, by stamp (one per call), kept between calls. */
let latticeSeen = new Uint32Array(0);
let latticeStamp = 0;
