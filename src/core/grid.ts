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
