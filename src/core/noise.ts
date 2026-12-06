import { hashInts } from './rng';

/** Seeded value noise. Deterministic, engine-free. Output in [-1, 1]. */

const lattice = (seed: number, ...c: number[]) => (hashInts(seed, ...c) / 4294967295) * 2 - 1;
const smooth = (t: number) => t * t * (3 - 2 * t);

export function noise1(seed: number, x: number): number {
  const i = Math.floor(x);
  const t = smooth(x - i);
  const a = lattice(seed, i);
  const b = lattice(seed, i + 1);
  return a + (b - a) * t;
}

export function noise2(seed: number, x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const tx = smooth(x - ix);
  const tz = smooth(z - iz);
  const a = lattice(seed, ix, iz);
  const b = lattice(seed, ix + 1, iz);
  const c = lattice(seed, ix, iz + 1);
  const d = lattice(seed, ix + 1, iz + 1);
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

/** Fractal sum of noise1, normalised to [-1, 1]. */
export function fbm1(seed: number, x: number, octaves = 3): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise1(seed + o * 101, x) * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2;
  }
  return sum / norm;
}

export function fbm2(seed: number, x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise2(seed + o * 101, x, z) * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2;
    z *= 2;
  }
  return sum / norm;
}
