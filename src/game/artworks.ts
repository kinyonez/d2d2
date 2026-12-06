import * as THREE from 'three';
import { Rng } from '../core/rng';

/**
 * Procedural abstract paintings for the museum, drawn into one 512 px atlas of 64 slots (64 px each,
 * unfiltered — the PS1 look). In a white museum they are, with the keys and doors, where the colour is.
 * Styles: colour fields, geometric grids, stripes, circles, horizons, gestures, single shapes, op-art.
 */

export interface ArtAtlas {
  texture: THREE.Texture;
  /** uv rect [u0, v0, u1, v1] per slot. */
  slots: [number, number, number, number][];
}

const PALETTES: string[][] = [
  ['#c8372d', '#e8b33a', '#1f3f8a', '#f2efe6', '#151515'],
  ['#2e4a3f', '#a7c4a0', '#e9e1cf', '#c26a3d', '#1c1c1c'],
  ['#ff5c8a', '#ffd23f', '#3bceac', '#0ead69', '#540d6e'],
  ['#0b132b', '#1c2541', '#3a506b', '#5bc0be', '#f0f0f0'],
  ['#d9a5b3', '#1868ae', '#c6d7eb', '#f9e0d9', '#333333'],
  ['#8c2f39', '#b23a48', '#fcb9b2', '#fed0bb', '#461220'],
  ['#e07a5f', '#3d405b', '#81b29a', '#f2cc8f', '#f4f1de'],
  ['#111111', '#444444', '#888888', '#dddddd', '#c1121f'],
];

const N = 8;
const S = 64;

export function makeArtAtlas(seed: number): ArtAtlas {
  const canvas = document.createElement('canvas');
  canvas.width = N * S;
  canvas.height = N * S;
  const ctx = canvas.getContext('2d')!;
  const rng = new Rng(seed);
  const slots: ArtAtlas['slots'] = [];
  for (let k = 0; k < N * N; k++) {
    const ox = (k % N) * S;
    const oy = Math.floor(k / N) * S;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, S, S);
    ctx.clip();
    ctx.translate(ox, oy);
    paint(ctx, rng.fork(`art${k}`));
    ctx.restore();
    // Canvas y runs down, uv v runs up.
    slots.push([ox / (N * S), 1 - (oy + S) / (N * S), (ox + S) / (N * S), 1 - oy / (N * S)]);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  // Unfiltered up close; smaller copies far away so fine patterns don't sparkle as you move.
  texture.minFilter = THREE.NearestMipmapNearestFilter;
  texture.generateMipmaps = true;
  return { texture, slots };
}

function paint(ctx: CanvasRenderingContext2D, rng: Rng) {
  const pal = rng.shuffle([...rng.pick(PALETTES)]);
  const col = (i: number) => pal[i % pal.length];
  const r = (a: number, b: number) => rng.range(a, b);
  ctx.fillStyle = col(0);
  ctx.fillRect(0, 0, S, S);
  switch (rng.int(0, 7)) {
    case 0: {
      // Colour field: soft stacked rectangles.
      const n = rng.int(2, 3);
      let y = r(4, 8);
      for (let i = 0; i < n; i++) {
        const h = (S - 12) / n - r(2, 5);
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = col(i + 1);
        ctx.fillRect(r(4, 7), y, S - r(8, 14), h);
        y += h + r(3, 6);
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 1: {
      // Geometric grid: black bars, a few filled cells.
      ctx.fillStyle = '#f2efe6';
      ctx.fillRect(0, 0, S, S);
      const xs = [0, ...Array.from({ length: rng.int(2, 3) }, () => r(10, 54)).sort((a, b) => a - b), S];
      const ys = [0, ...Array.from({ length: rng.int(2, 3) }, () => r(10, 54)).sort((a, b) => a - b), S];
      for (let i = 0; i + 1 < xs.length; i++)
        for (let j = 0; j + 1 < ys.length; j++)
          if (rng.chance(0.3)) {
            ctx.fillStyle = col(rng.int(1, 3));
            ctx.fillRect(xs[i], ys[j], xs[i + 1] - xs[i], ys[j + 1] - ys[j]);
          }
      ctx.fillStyle = '#151515';
      for (const x of xs.slice(1, -1)) ctx.fillRect(x - 1.5, 0, 3, S);
      for (const y of ys.slice(1, -1)) ctx.fillRect(0, y - 1.5, S, 3);
      break;
    }
    case 2: {
      // Stripes, straight or tilted.
      const w = r(3, 8);
      ctx.save();
      ctx.translate(S / 2, S / 2);
      ctx.rotate(rng.chance(0.5) ? 0 : r(-0.8, 0.8));
      for (let x = -S, i = 0; x < S; x += w, i++) {
        ctx.fillStyle = col(i % 3);
        ctx.fillRect(x, -S, w, S * 2);
      }
      ctx.restore();
      break;
    }
    case 3: {
      // Circles: concentric, or a scatter of discs.
      if (rng.chance(0.5)) {
        for (let i = 5; i > 0; i--) {
          ctx.fillStyle = col(i);
          ctx.beginPath();
          ctx.arc(S / 2, S / 2, (i * S) / 11, 0, Math.PI * 2);
          ctx.fill();
        }
      } else
        for (let i = 0; i < rng.int(3, 7); i++) {
          ctx.fillStyle = col(rng.int(1, 4));
          ctx.beginPath();
          ctx.arc(r(8, 56), r(8, 56), r(4, 14), 0, Math.PI * 2);
          ctx.fill();
        }
      break;
    }
    case 4: {
      // Horizon: a graded sky over a band of ground, maybe a sun.
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, col(1));
      g.addColorStop(1, col(2));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      const hz = r(36, 50);
      ctx.fillStyle = col(3);
      ctx.fillRect(0, hz, S, S - hz);
      if (rng.chance(0.6)) {
        ctx.fillStyle = col(4);
        ctx.beginPath();
        ctx.arc(r(14, 50), hz - r(8, 22), r(4, 8), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 5: {
      // Gesture: a handful of thick strokes.
      ctx.lineCap = 'round';
      for (let i = 0; i < rng.int(4, 9); i++) {
        ctx.strokeStyle = col(rng.int(1, 4));
        ctx.lineWidth = r(2, 7);
        ctx.beginPath();
        ctx.moveTo(r(0, S), r(0, S));
        ctx.quadraticCurveTo(r(0, S), r(0, S), r(0, S), r(0, S));
        ctx.stroke();
      }
      break;
    }
    case 6: {
      // One shape on a plain ground.
      ctx.fillStyle = col(1);
      const t = rng.int(0, 2);
      ctx.beginPath();
      if (t === 0) ctx.arc(S / 2, S / 2, r(12, 22), 0, Math.PI * 2);
      else if (t === 1) ctx.rect(S / 2 - r(8, 18), S / 2 - r(8, 18), r(16, 36), r(16, 36));
      else {
        ctx.moveTo(S / 2, r(8, 16));
        ctx.lineTo(r(44, 56), r(48, 56));
        ctx.lineTo(r(8, 20), r(48, 56));
      }
      ctx.fill();
      break;
    }
    default: {
      // Op-art: a checkerboard bent by a wave.
      const c = rng.int(5, 9);
      const a = r(2, 6);
      for (let y = 0; y < S; y += 2)
        for (let x = 0; x < S; x += 2) {
          const wx = x + Math.sin(y / r(6, 10)) * a;
          ctx.fillStyle = (Math.floor(wx / c) + Math.floor(y / c)) % 2 ? col(4) : col(0);
          ctx.fillRect(x, y, 2, 2);
        }
    }
  }
}
