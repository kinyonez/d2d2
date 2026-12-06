import * as THREE from 'three';
import { Rng } from '../core/rng';

/**
 * Procedural Persian carpets (for the Islamic palace): a coloured field with an all-over pattern,
 * a central lobed medallion with pendants, quarter medallions in the corners, and a wide main
 * border between narrow guard stripes. Drawn small and unfiltered, as everything else.
 */

const PALETTES = [
  // field, main border, guards, light, gold, green/blue accent
  { field: '#8e1f24', border: '#1f2a4f', guard: '#e9dcc0', light: '#e9dcc0', gold: '#c49a45', accent: '#2f5a3e' },
  { field: '#1f2a4f', border: '#8e1f24', guard: '#c49a45', light: '#e9dcc0', gold: '#c49a45', accent: '#9c3a2a' },
  { field: '#e3d3b0', border: '#7a1d22', guard: '#1f2a4f', light: '#f3ead6', gold: '#b8862f', accent: '#2a4a6e' },
  { field: '#6e1a2c', border: '#e3d3b0', guard: '#2a1a1a', light: '#e9dcc0', gold: '#c49a45', accent: '#24506a' },
  { field: '#2f4a3a', border: '#8e1f24', guard: '#e9dcc0', light: '#e9dcc0', gold: '#c49a45', accent: '#7a1d22' },
];

/** A carpet texture, long side vertical (v), 96 × 144 px. */
export function makeRugTexture(seed: number): THREE.Texture {
  const W = 96;
  const H = 144;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const rng = new Rng(seed);
  const pal = rng.pick(PALETTES);

  // Borders: outer guard, main border, inner guard.
  ctx.fillStyle = pal.guard;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#2a1a1a';
  ctx.fillRect(1, 1, W - 2, H - 2);
  ctx.fillStyle = pal.guard;
  ctx.fillRect(3, 3, W - 6, H - 6);
  const b = 13;
  ctx.fillStyle = pal.border;
  ctx.fillRect(5, 5, W - 10, H - 10);
  // Rosettes and leaves along the main border.
  const rosette = (x: number, y: number, r: number, c1: string, c2: string) => {
    ctx.fillStyle = c1;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const rr = k % 2 ? r * 0.55 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.fill();
    ctx.fillStyle = c2;
    ctx.fillRect(x - 1, y - 1, 2, 2);
  };
  for (let x = 12; x < W - 8; x += 12) {
    rosette(x, 5 + b / 2 - 1, 4, pal.gold, pal.field);
    rosette(x, H - 5 - b / 2 + 1, 4, pal.gold, pal.field);
  }
  for (let y = 12; y < H - 8; y += 12) {
    rosette(5 + b / 2 - 1, y, 4, pal.gold, pal.field);
    rosette(W - 5 - b / 2 + 1, y, 4, pal.gold, pal.field);
  }
  ctx.fillStyle = pal.guard;
  ctx.fillRect(5 + b - 2, 5 + b - 2, W - 2 * (5 + b - 2), H - 2 * (5 + b - 2));

  // Field with an all-over pattern: a lattice of small lozenges, or scattered boteh-like drops.
  const fx0 = 5 + b;
  const fy0 = 5 + b;
  const fw = W - 2 * fx0;
  const fh = H - 2 * fy0;
  ctx.fillStyle = pal.field;
  ctx.fillRect(fx0, fy0, fw, fh);
  ctx.save();
  ctx.beginPath();
  ctx.rect(fx0, fy0, fw, fh);
  ctx.clip();
  const lattice = rng.chance(0.5);
  for (let y = fy0 + 4; y < fy0 + fh; y += 8)
    for (let x = fx0 + 4 + ((y / 8) % 2) * 4; x < fx0 + fw; x += 8) {
      ctx.fillStyle = (x + y) % 16 === 0 ? pal.accent : pal.gold;
      if (lattice) {
        ctx.beginPath();
        ctx.moveTo(x, y - 3);
        ctx.lineTo(x + 2, y);
        ctx.lineTo(x, y + 3);
        ctx.lineTo(x - 2, y);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y + 1, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x, y - 2, 1, 2);
      }
    }

  // Corner quarter-medallions.
  const lobed = (cx: number, cy: number, rx: number, ry: number, lobes: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let k = 0; k <= 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      const r = 1 + 0.12 * Math.cos(a * lobes);
      ctx.lineTo(cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r);
    }
    ctx.fill();
  };
  for (const [cx, cy] of [
    [fx0, fy0],
    [fx0 + fw, fy0],
    [fx0, fy0 + fh],
    [fx0 + fw, fy0 + fh],
  ]) {
    lobed(cx, cy, 16, 16, 8, pal.border);
    lobed(cx, cy, 10, 10, 8, pal.light);
  }

  // Central medallion with pendants along the long axis.
  const mx = W / 2;
  const my = H / 2;
  lobed(mx, my, 22, 30, 12, pal.border);
  lobed(mx, my, 17, 24, 12, pal.light);
  lobed(mx, my, 12, 17, 8, pal.field);
  lobed(mx, my, 6, 8, 8, pal.gold);
  for (const s of [-1, 1]) {
    ctx.fillStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(mx - 6, my + s * 27);
    ctx.lineTo(mx, my + s * 40);
    ctx.lineTo(mx + 6, my + s * 27);
    ctx.fill();
    ctx.fillStyle = pal.gold;
    ctx.fillRect(mx - 1.5, my + s * 34 - 1.5, 3, 3);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  // Unfiltered up close; smaller copies far away so fine patterns don't sparkle as you move.
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.generateMipmaps = true;
  return tex;
}
