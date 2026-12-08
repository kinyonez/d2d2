import * as THREE from 'three';
import { Rng } from '../core/rng';

/**
 * Canvas textures for the space port: lettering in an alphabet nobody can read (signs, boards,
 * screens, floor markings), and the planet the station circles.
 */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finish(c: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  if (repeat) tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** A glyph of an unknown script: a few strokes on a 3 × 5 grid, the same for the same code. */
function glyph(ctx: CanvasRenderingContext2D, code: number, x: number, y: number, px: number) {
  const r = new Rng(code * 7919 + 13);
  const strokes = r.int(2, 4);
  for (let k = 0; k < strokes; k++) {
    if (r.chance(0.5)) {
      const row = r.int(0, 4);
      const c0 = r.int(0, 1);
      ctx.fillRect(x + c0 * px, y + row * px, (r.int(c0 + 1, 2) - c0 + 1) * px, px);
    } else {
      const col = r.int(0, 2);
      const r0 = r.int(0, 2);
      ctx.fillRect(x + col * px, y + r0 * px, px, (r.int(r0 + 1, 4) - r0 + 1) * px);
    }
  }
  if (r.chance(0.3)) ctx.fillRect(x + px, y - px * 1.5, px, px);
}

/** A line of glyphs from (x, y), `n` characters with word gaps; returns the width used. */
function glyphLine(ctx: CanvasRenderingContext2D, rng: Rng, x: number, y: number, n: number, px: number): number {
  let cx = x;
  for (let i = 0; i < n; i++) {
    if (rng.chance(0.18) && i > 0) cx += px * 3;
    else {
      glyph(ctx, rng.int(0, 40), cx, y, px);
      cx += px * 4;
    }
  }
  return cx - x;
}

/** The scrolling LED band round the information sign: amber dots on black, wraps horizontally. */
export function ledBand(seed: number, width = 512, color = '#ffb030'): THREE.CanvasTexture {
  const W = Math.max(64, Math.min(1024, width));
  const [c, ctx] = canvas(W, 16);
  ctx.fillStyle = '#0a0806';
  ctx.fillRect(0, 0, W, 16);
  const rng = new Rng(seed);
  ctx.fillStyle = color;
  let x = 6;
  while (x < W - 22) {
    x += glyphLine(ctx, rng, x, 4, rng.int(4, 9), 2) + 14;
    // Separator dot.
    ctx.fillRect(x - 8, 8, 2, 2);
  }
  // LED grid: darken every other row and column a little.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let i = 0; i < W; i += 2) ctx.fillRect(i, 0, 1, 16);
  return finish(c, true);
}

/** A departures / arrivals board: a header and rows of destination, time and status in glyphs. */
export function departureBoard(seed: number, dirty = false): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 64);
  const rng = new Rng(seed);
  ctx.fillStyle = dirty ? '#020804' : '#05070c';
  ctx.fillRect(0, 0, 128, 64);
  const ink = dirty ? '#3cff70' : '#ffcf40';
  ctx.fillStyle = dirty ? '#1a6a2a' : '#2a4a8a';
  ctx.fillRect(0, 0, 128, 9);
  ctx.fillStyle = '#f0f0f0';
  glyphLine(ctx, rng, 3, 2, 7, 1);
  for (let row = 0; row < 7; row++) {
    const y = 12 + row * 7;
    ctx.fillStyle = ink;
    glyphLine(ctx, rng, 3, y, rng.int(5, 9), 1);
    // Time: four "digits".
    for (let d = 0; d < 4; d++) glyph(ctx, 50 + rng.int(0, 9), 70 + d * 4 + (d > 1 ? 2 : 0), y, 1);
    ctx.fillStyle = rng.chance(0.25) ? '#ff5040' : dirty ? '#a0ffb0' : '#9ad0ff';
    glyphLine(ctx, rng, 92, y, rng.int(3, 5), 1);
  }
  return finish(c);
}

/** Kiosk touch screen: a pale panel with blocks and a line of glyphs. */
export function kioskScreen(seed: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(32, 48);
  const rng = new Rng(seed);
  ctx.fillStyle = '#cfe6ff';
  ctx.fillRect(0, 0, 32, 48);
  ctx.fillStyle = '#2a6ad8';
  ctx.fillRect(0, 0, 32, 8);
  ctx.fillStyle = '#ffffff';
  glyphLine(ctx, rng, 2, 2, 5, 1);
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = ['#ff8a3a', '#2a6ad8', '#3ab0a0', '#9a9ab0'][k];
    ctx.fillRect(3 + (k % 2) * 14, 12 + Math.floor(k / 2) * 14, 12, 11);
  }
  ctx.fillStyle = '#304060';
  glyphLine(ctx, rng, 3, 41, 6, 1);
  return finish(c);
}

/** Floor marking: an arrow and a line of glyphs, dark grey on transparent, pointing up the texture. */
export function floorArrow(seed: number, color = '#4a5060'): THREE.CanvasTexture {
  const [c, ctx] = canvas(32, 64);
  const rng = new Rng(seed);
  ctx.fillStyle = color;
  // Arrow head and shaft.
  ctx.beginPath();
  ctx.moveTo(16, 2);
  ctx.lineTo(28, 16);
  ctx.lineTo(20, 16);
  ctx.lineTo(20, 34);
  ctx.lineTo(12, 34);
  ctx.lineTo(12, 16);
  ctx.lineTo(4, 16);
  ctx.closePath();
  ctx.fill();
  // Glyphs beneath, written along the arrow.
  for (let k = 0; k < 3; k++) glyph(ctx, rng.int(0, 40), 6 + k * 7, 42, 2);
  return finish(c);
}

/** A strip of glyphs for the floor (thin, written across). */
export function floorGlyphs(seed: number, color = '#5a6070'): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 8);
  const rng = new Rng(seed);
  ctx.fillStyle = color;
  glyphLine(ctx, rng, 2, 1, 20, 1);
  return finish(c);
}

/** Gate number plate: big glyphs, white on a colour band. */
export function gatePlate(number: number, color: string, dirty = false): THREE.CanvasTexture {
  const [c, ctx] = canvas(48, 16);
  ctx.fillStyle = dirty ? '#141414' : color;
  ctx.fillRect(0, 0, 48, 16);
  if (dirty) {
    // Hazard stripes either side.
    ctx.fillStyle = '#e0b020';
    for (let x = -16; x < 48; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, 16);
      ctx.lineTo(x + 4, 16);
      ctx.lineTo(x + 8, 12);
      ctx.lineTo(x + 4, 12);
      ctx.fill();
    }
  }
  ctx.fillStyle = dirty ? '#e0b020' : '#ffffff';
  const rng = new Rng(number);
  glyph(ctx, 60 + rng.int(0, 5), 6, 2, 2);
  glyph(ctx, 50 + Math.floor(number / 10) % 10, 22, 2, 2);
  glyph(ctx, 50 + (number % 10), 32, 2, 2);
  return finish(c);
}

/** A green-on-black terminal screen (the dirty style). */
export function terminalScreen(seed: number, color = '#40ff80'): THREE.CanvasTexture {
  const [c, ctx] = canvas(32, 24);
  const rng = new Rng(seed);
  ctx.fillStyle = '#020602';
  ctx.fillRect(0, 0, 32, 24);
  ctx.fillStyle = color;
  if (rng.chance(0.35)) {
    // A trace.
    let y = 12;
    for (let x = 1; x < 31; x++) {
      y = Math.max(3, Math.min(20, y + rng.int(-2, 2)));
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.fillRect(1, 22, 30, 1);
  } else for (let row = 0; row < 4; row++) glyphLine(ctx, rng, 1, 1 + row * 6, rng.int(2, 6), 1);
  return finish(c);
}

/** Dark metal wall panelling with seams and rivets, for world-projected tiling. */
export function metalPanel(seed: number): THREE.CanvasTexture {
  const S = 64;
  const [c, ctx] = canvas(S, S);
  const rng = new Rng(seed);
  for (let y = 0; y < S; y += 4)
    for (let x = 0; x < S; x += 4) {
      const v = 200 + rng.int(-14, 14);
      ctx.fillStyle = `rgb(${v},${v},${v + 4})`;
      ctx.fillRect(x, y, 4, 4);
    }
  ctx.fillStyle = '#5a5a60';
  ctx.fillRect(0, 0, S, 2);
  ctx.fillRect(0, 31, S, 2);
  ctx.fillRect(0, 0, 2, S);
  ctx.fillRect(40, 0, 2, 31);
  ctx.fillStyle = '#e8e8f0';
  for (const [x, y] of [
    [5, 5],
    [59, 5],
    [5, 27],
    [59, 27],
    [5, 37],
    [59, 37],
    [5, 59],
    [59, 59],
  ])
    ctx.fillRect(x, y, 2, 2);
  const tex = finish(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Floor grating (the dirty style). */
export function grating(): THREE.CanvasTexture {
  const S = 64;
  const [c, ctx] = canvas(S, S);
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#7a7a80';
  for (let y = 2; y < S; y += 8) for (let x = 2; x < S; x += 8) ctx.fillRect(x, y, 5, 5);
  const tex = finish(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** The planet: banded seas and land, cloud swirls, equirectangular. */
export function planetTexture(seed: number): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const [c, ctx] = canvas(W, H);
  const rng = new Rng(seed);
  const img = ctx.createImageData(W, H);
  // Value noise on a coarse wrapping lattice.
  const G = 16;
  const lat = Array.from({ length: G * G }, () => rng.next());
  const val = (u: number, v: number) => {
    const x = u * G;
    const y = v * G;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const at = (i: number, j: number) => lat[(((j % G) + G) % G) * G + (((i % G) + G) % G)];
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
  };
  const kind = rng.int(0, 2);
  const palettes: [number, number, number][][] = [
    // Earth-like: deep sea, shallows, land, desert.
    [
      [18, 46, 110],
      [40, 92, 150],
      [70, 110, 60],
      [170, 150, 100],
    ],
    // Ochre desert world.
    [
      [120, 70, 40],
      [170, 110, 60],
      [210, 160, 100],
      [235, 210, 170],
    ],
    // Pale blue ice-and-ocean world.
    [
      [40, 80, 130],
      [90, 140, 180],
      [180, 210, 225],
      [240, 245, 250],
    ],
  ];
  const pal = palettes[kind];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const v = y / H;
      let n = 0;
      let amp = 0.5;
      let f = 1;
      for (let o = 0; o < 4; o++) {
        n += val(u * f, v * f * 0.5 + o * 0.37) * amp;
        amp *= 0.5;
        f *= 2;
      }
      const band = 0.08 * Math.sin(v * Math.PI * 7 + n * 3);
      const t = Math.max(0, Math.min(0.999, n + band));
      const k = Math.floor(t * pal.length);
      let [r, g, b] = pal[k];
      // Clouds and polar caps.
      const cloud = Math.max(0, val(u * 4 + 3.1, v * 3) - 0.62) * 3;
      const polar = Math.max(0, Math.abs(v - 0.5) * 2 - 0.82) * 6;
      const w = Math.min(1, cloud + polar);
      r = r * (1 - w) + 245 * w;
      g = g * (1 - w) + 245 * w;
      b = b * (1 - w) + 250 * w;
      const i = (y * W + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}
