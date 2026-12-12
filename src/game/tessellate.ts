import * as THREE from 'three';

/**
 * Split a geometry's triangles until no edge is longer than maxLen (in the geometry's own units).
 *
 * The PS1 look snaps vertices and warps textures per polygon; on a polygon many metres across the
 * error grows so large that the texture visibly swims as the camera moves. Real PS1 games kept
 * polygons small; so do we, after the fact.
 *
 * Edges are split at their midpoints, decided per edge (by position) rather than per triangle, so
 * both triangles sharing an edge split it alike: no T-junctions, hence no cracks once vertices
 * snap. All attributes are interpolated; groups (multi-material ranges) are kept.
 * At most about `budget` triangles are added: huge planes (ground, water) get coarser tiles.
 * Returns false (geometry untouched) when there was nothing to split.
 */
export function tessellate(g: THREE.BufferGeometry, maxLen: number, budget = 20000): boolean {
  const pos = g.getAttribute('position');
  if (!pos || Object.keys(g.morphAttributes).length) return false;
  const index = g.getIndex();
  const triCount = (index ? index.count : pos.count) / 3;
  const vi = (t: number, k: number) => (index ? index.getX(t * 3 + k) : t * 3 + k);
  const d2 = (a: number, b: number) => {
    const dx = pos.getX(a) - pos.getX(b);
    const dy = pos.getY(a) - pos.getY(b);
    const dz = pos.getZ(a) - pos.getZ(b);
    return dx * dx + dy * dy + dz * dz;
  };
  // The surface of the triangles to split; spread over at most about `budget` new triangles (huge
  // ground and water planes far out get coarser tiles rather than hundreds of thousands).
  let area = 0;
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  for (let t = 0; t < triCount; t++) {
    const a = vi(t, 0);
    const b = vi(t, 1);
    const c = vi(t, 2);
    if (Math.max(d2(a, b), d2(b, c), d2(c, a)) <= maxLen * maxLen) continue;
    ab.set(pos.getX(b) - pos.getX(a), pos.getY(b) - pos.getY(a), pos.getZ(b) - pos.getZ(a));
    ac.set(pos.getX(c) - pos.getX(a), pos.getY(c) - pos.getY(a), pos.getZ(c) - pos.getZ(a));
    area += ab.cross(ac).length() / 2;
  }
  if (!area) return false;
  // Edge-halving leaves triangles of about a sixteenth of L² each (measured).
  const L = Math.max(maxLen, Math.sqrt((16 * area) / budget));
  const max2 = L * L;

  // Vertices as records in one pool: every attribute, de-indexed, one triangle after another.
  const names = Object.keys(g.attributes);
  const attrs = names.map((n) => g.getAttribute(n) as THREE.BufferAttribute);
  const sizes = attrs.map((a) => a.itemSize);
  const stride = sizes.reduce((s, n) => s + n, 0);
  const pOff = sizes.slice(0, names.indexOf('position')).reduce((s, n) => s + n, 0);
  const pool: number[] = [];
  const plain = attrs.map((a) => !a.normalized && !(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute);
  const add = (src: number) => {
    const id = pool.length / stride;
    for (let k = 0; k < attrs.length; k++) {
      const a = attrs[k];
      const n = sizes[k];
      if (plain[k]) for (let j = 0; j < n; j++) pool.push(a.array[src * n + j] as number);
      else for (let j = 0; j < n; j++) pool.push(a.getComponent(src, j));
    }
    return id;
  };
  const mid = (p: number, q: number) => {
    const id = pool.length / stride;
    for (let j = 0; j < stride; j++) pool.push((pool[p * stride + j] + pool[q * stride + j]) / 2);
    return id;
  };
  const len2 = (a: number, b: number) => {
    let s = 0;
    for (let j = 0; j < 3; j++) {
      const d = pool[a * stride + pOff + j] - pool[b * stride + pOff + j];
      s += d * d;
    }
    return s;
  };
  const short = (a: number, b: number, c: number) => len2(a, b) <= max2 && len2(b, c) <= max2 && len2(c, a) <= max2;
  const groups = g.groups.length ? g.groups : [{ start: 0, count: index ? index.count : pos.count, materialIndex: 0 }];
  // Triangles (three vertex ids and their group): finished ones, and those still to split. A
  // triangle with no long edge is never touched again (any edge marked is long for both sides).
  const done: number[] = [];
  let tris: number[] = [];
  groups.forEach((gr, k) => {
    for (let t = gr.start / 3; t < (gr.start + gr.count) / 3; t++) {
      const v0 = add(vi(t, 0));
      const v1 = add(vi(t, 1));
      const v2 = add(vi(t, 2));
      (short(v0, v1, v2) ? done : tris).push(v0, v1, v2, k);
    }
  });

  const q = (v: number, j: number) => Math.round(pool[v * stride + pOff + j] * 1e4);
  const key = (v: number) => `${q(v, 0)},${q(v, 1)},${q(v, 2)}`;
  const edgeKey = (a: number, b: number) => {
    const ka = key(a);
    const kb = key(b);
    return ka < kb ? ka + '|' + kb : kb + '|' + ka;
  };

  for (let pass = 0; pass < 24 && tris.length; pass++) {
    // Mark every edge too long, by position: whichever triangle sees it first decides for all.
    const marked = new Set<string>();
    for (let i = 0; i < tris.length; i += 4)
      for (let e = 0; e < 3; e++) {
        const a = tris[i + e];
        const b = tris[i + ((e + 1) % 3)];
        if (len2(a, b) > max2) marked.add(edgeKey(a, b));
      }
    const next: number[] = [];
    for (let i = 0; i < tris.length; i += 4) {
      const v = [tris[i], tris[i + 1], tris[i + 2]];
      const grp = tris[i + 3];
      // m[e]: midpoint of edge e (v[e] → v[e+1]), if marked.
      const m = [0, 1, 2].map((e) => {
        const a = v[e];
        const b = v[(e + 1) % 3];
        return len2(a, b) > max2 && marked.has(edgeKey(a, b)) ? mid(a, b) : -1;
      });
      const n = m.filter((x) => x >= 0).length;
      const push = (a: number, b: number, c: number) => (short(a, b, c) ? done : next).push(a, b, c, grp);
      if (n === 0) push(v[0], v[1], v[2]);
      else if (n === 3) {
        push(v[0], m[0], m[2]);
        push(m[0], v[1], m[1]);
        push(m[2], m[1], v[2]);
        push(m[0], m[1], m[2]);
      } else {
        // Turn the triangle so the first split edge is edge 0 (and, for two, the second is edge 1).
        const gap = m.findIndex((x) => x < 0);
        const r = n === 1 ? m.findIndex((x) => x >= 0) : gap === 2 ? 0 : gap === 0 ? 1 : 2;
        const V = [v[r], v[(r + 1) % 3], v[(r + 2) % 3]];
        const M = [m[r], m[(r + 1) % 3], m[(r + 2) % 3]];
        if (n === 1) {
          push(V[0], M[0], V[2]);
          push(M[0], V[1], V[2]);
        } else {
          push(M[0], V[1], M[1]);
          push(V[0], M[0], M[1]);
          push(V[0], M[1], V[2]);
        }
      }
    }
    tris = next;
  }
  tris = done.concat(tris);

  // Back into the geometry, triangles grouped as before.
  const order = groups.map(() => [] as number[]);
  for (let i = 0; i < tris.length; i += 4) order[tris[i + 3]].push(tris[i], tris[i + 1], tris[i + 2]);
  const flat = order.flat();
  sizes.forEach((size, k) => {
    let off = 0;
    for (let j = 0; j < k; j++) off += sizes[j];
    const out = new Float32Array(flat.length * size);
    flat.forEach((v, i) => {
      for (let j = 0; j < size; j++) out[i * size + j] = pool[v * stride + off + j];
    });
    g.setAttribute(names[k], new THREE.BufferAttribute(out, size));
  });
  g.setIndex(null);
  if (g.groups.length) {
    g.clearGroups();
    let start = 0;
    order.forEach((o, k) => {
      g.addGroup(start, o.length, groups[k].materialIndex ?? 0);
      start += o.length;
    });
  }
  return true;
}
