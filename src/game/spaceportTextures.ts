import * as THREE from 'three';
import { Rng } from '../core/rng';

const TAU = Math.PI * 2;

/**
 * Canvas textures for the space port: lettering in an alphabet nobody can read (signs, boards,
 * screens, floor markings) and the dirty style's metal.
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

// ---------------------------------------------------------------- dirty rooms

/**
 * A control panel crammed with buttons, switches, slider tracks, tiny lamps and labels nobody can
 * read, on worn paint. `kind` 0..5 changes the base colour and the mix.
 */
export function controlPanel(seed: number, kind: number): THREE.CanvasTexture {
  const W = 64;
  const H = 32;
  const [c, ctx] = canvas(W, H);
  const rng = new Rng(seed * 31 + kind);
  const bases = ['#3a3d40', '#4a4a3e', '#2c3238', '#5a5848', '#3c3432', '#263028'];
  ctx.fillStyle = bases[kind % bases.length];
  ctx.fillRect(0, 0, W, H);
  // Wear: specks and smears.
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = rng.chance(0.5) ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(rng.int(0, W - 1), rng.int(0, H - 1), rng.int(1, 3), 1);
  }
  const lamp = ['#ff3020', '#ffa020', '#30ff60', '#40a0ff', '#ffe060'];
  const cap = ['#c8c0a8', '#a02a20', '#d8a030', '#2a2a2a', '#2a5a9a', '#e8e4d8', '#3a7a3a'];
  // Blocks of controls, laid in a loose grid.
  for (let by = 1; by < H - 2; ) {
    const bh = rng.int(6, 11);
    for (let bx = 1; bx < W - 2; ) {
      const bw = rng.int(8, 18);
      const w = Math.min(bw, W - 1 - bx);
      const h = Math.min(bh, H - 1 - by);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(bx, by, w, 1);
      ctx.fillRect(bx, by, 1, h);
      const mode = rng.int(0, 5);
      if (mode === 0) {
        // Square buttons.
        for (let y = by + 2; y < by + h - 1; y += 3) for (let x = bx + 2; x < bx + w - 1; x += 3) (ctx.fillStyle = rng.pick(cap)), ctx.fillRect(x, y, 2, 2);
      } else if (mode === 1) {
        // A row of lamps over a row of toggles.
        for (let x = bx + 2; x < bx + w - 1; x += 2) {
          ctx.fillStyle = rng.chance(0.6) ? rng.pick(lamp) : '#202020';
          ctx.fillRect(x, by + 2, 1, 1);
          ctx.fillStyle = '#d0d0d0';
          ctx.fillRect(x, by + 4 + (rng.chance(0.5) ? 0 : 1), 1, 2);
        }
      } else if (mode === 2) {
        // Slider tracks with knobs.
        for (let x = bx + 2; x < bx + w - 1; x += 3) {
          ctx.fillStyle = '#101010';
          ctx.fillRect(x, by + 2, 1, h - 3);
          ctx.fillStyle = rng.pick(cap);
          ctx.fillRect(x - 1 + 0, by + 2 + rng.int(0, h - 5), 2, 1);
        }
      } else if (mode === 3) {
        // A small readout.
        ctx.fillStyle = '#050805';
        ctx.fillRect(bx + 2, by + 2, w - 3, Math.min(4, h - 3));
        ctx.fillStyle = rng.pick(['#ff4020', '#40ff60', '#ffb030']);
        for (let x = bx + 3; x < bx + w - 2; x += 2) if (rng.chance(0.7)) ctx.fillRect(x, by + 3, 1, Math.min(2, h - 5));
      } else if (mode === 4) {
        // Labels.
        ctx.fillStyle = rng.chance(0.5) ? '#d8d4c0' : '#e8c040';
        for (let y = by + 2; y < by + h - 2; y += 4) for (let x = bx + 2; x < bx + w - 3; x += 4) if (rng.chance(0.7)) glyph(ctx, rng.int(0, 40), x, y, 1);
      } else {
        // Hazard stripes round a guarded switch.
        for (let x = bx + 1; x < bx + w; x++) {
          ctx.fillStyle = (x >> 1) % 2 ? '#e0b020' : '#181818';
          ctx.fillRect(x, by + 1, 1, 1);
          ctx.fillRect(x, by + h - 1, 1, 1);
        }
        ctx.fillStyle = '#c02818';
        ctx.fillRect(bx + (w >> 1) - 1, by + 3, 3, Math.max(1, h - 5));
      }
      bx += bw + rng.int(0, 2);
    }
    by += bh + rng.int(0, 1);
  }
  return finish(c);
}

/** Round dials, bar meters and a strip of lamps, for the upright faces of consoles and racks. */
export function gaugePanel(seed: number, kind: number): THREE.CanvasTexture {
  const W = 64;
  const H = 16;
  const [c, ctx] = canvas(W, H);
  const rng = new Rng(seed * 17 + kind * 101);
  ctx.fillStyle = ['#34373a', '#45443a', '#2a2f34', '#3a3230'][kind % 4];
  ctx.fillRect(0, 0, W, H);
  for (let x = 1; x < W - 6; ) {
    const mode = rng.int(0, 3);
    if (mode <= 1) {
      // A dial: pale face, black rim, a needle.
      ctx.fillStyle = '#0a0a0a';
      ctx.fillRect(x, 2, 12, 12);
      ctx.fillStyle = rng.pick(['#e8e0c8', '#d8e8d0', '#f0d890']);
      ctx.fillRect(x + 1, 3, 10, 10);
      ctx.fillRect(x + 2, 2, 8, 12);
      ctx.fillStyle = '#202020';
      for (let k = 0; k < 5; k++) ctx.fillRect(x + 2 + k * 2, 4, 1, 1);
      const a = rng.range(-2.4, -0.7);
      ctx.fillStyle = '#c01810';
      for (let t = 0; t < 5; t++) ctx.fillRect(Math.round(x + 6 + Math.cos(a) * t), Math.round(10 + Math.sin(a) * t), 1, 1);
      x += 14;
    } else if (mode === 2) {
      // Bar meters.
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = '#080808';
        ctx.fillRect(x + k * 3, 2, 2, 12);
        const v = rng.int(2, 11);
        ctx.fillStyle = v > 9 ? '#ff3020' : v > 7 ? '#ffb020' : '#30e060';
        ctx.fillRect(x + k * 3, 14 - v, 2, v);
      }
      x += 14;
    } else {
      // A column of lamps and a label.
      for (let y = 2; y < 14; y += 3) {
        ctx.fillStyle = rng.chance(0.6) ? rng.pick(['#ff3020', '#ffa020', '#30ff60', '#40a0ff']) : '#181818';
        ctx.fillRect(x, y, 2, 2);
      }
      ctx.fillStyle = '#d0ccb8';
      glyph(ctx, rng.int(0, 40), x + 3, 4, 1);
      x += 8;
    }
    x += rng.int(0, 2);
  }
  return finish(c);
}

/** A poster or sticker: a few blocks of colour and glyphs, as from a magazine or an ad. */
export function stickerTex(seed: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(16, 20);
  const rng = new Rng(seed);
  ctx.fillStyle = rng.pick(['#e8d8b8', '#f04878', '#30a8d8', '#f0c020', '#202028', '#e86020']);
  ctx.fillRect(0, 0, 16, 20);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = rng.pick(['#ffffff', '#101010', '#ff2060', '#20e0ff', '#ffe040', '#8040c0']);
    if (rng.chance(0.5)) {
      ctx.beginPath();
      ctx.arc(rng.int(3, 13), rng.int(4, 16), rng.int(2, 5), 0, TAU);
      ctx.fill();
    } else ctx.fillRect(rng.int(0, 10), rng.int(0, 14), rng.int(3, 10), rng.int(2, 8));
  }
  ctx.fillStyle = rng.chance(0.5) ? '#ffffff' : '#101010';
  glyphLine(ctx, rng, 1, 15, 3, 1);
  return finish(c);
}

// ---------------------------------------------------------------- the mess screens

/** Pictures of the game's own stages, for the mess screens (public/tv, taken in the game). */
export const TV_VIEWS = ['oasis', 'deadvlei', 'venice', 'miami', 'palace'] as const;

let tvTextures: THREE.Texture[] | null = null;

/** The pictures as textures, loaded once and kept for every stage. */
export function tvViews(): THREE.Texture[] {
  if (!tvTextures) {
    const loader = new THREE.TextureLoader();
    tvTextures = TV_VIEWS.map((name) => {
      const tex = loader.load(`${import.meta.env.BASE_URL}tv/${name}.png`);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      return tex;
    });
  }
  return tvTextures;
}

let grains: HTMLCanvasElement[] | null = null;

/** Frames of film grain / snow: grey specks, partly see-through, to lay over a picture. */
function grainFrames(w: number, h: number): HTMLCanvasElement[] {
  if (!grains)
    grains = Array.from({ length: 6 }, (_, k) => {
      const [c, ctx] = canvas(w, h);
      const rng = new Rng(9001 + k * 7);
      const img = ctx.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const v = rng.int(0, 255);
        img.data.set([v, v, v, rng.chance(0.7) ? rng.int(40, 120) : 0], i * 4);
      }
      ctx.putImageData(img, 0, 0);
      return c;
    });
  return grains;
}

/**
 * A screen showing the pictures (tvViews) in turn, as an old set does: steady, but grainy, the snow
 * changing a dozen times a second, a faint flicker and scanlines. Call update(time) each frame.
 */
export function tvScreen(seed: number): { tex: THREE.CanvasTexture; update(time: number): void } {
  const W = 128;
  const H = 96;
  const views = new Rng(seed).shuffle([...tvViews()]);
  const [c, ctx] = canvas(W, H);
  const tex = finish(c);
  const grain = grainFrames(W, H);
  const noise = new Rng(seed ^ 0x5bd1e995);
  const phase = (seed % 89) * 0.37;
  let last = -1;
  const update = (time: number) => {
    const frame = Math.floor(time * 12);
    if (frame === last) return;
    last = frame;
    const view = views[Math.floor((time + phase) / 8) % views.length];
    const img = view.image as HTMLImageElement | undefined;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#0a0c0c';
    ctx.fillRect(0, 0, W, H);
    if (img && img.complete && img.naturalWidth) {
      ctx.globalAlpha = 0.86 + noise.range(0, 0.14);
      ctx.drawImage(img, 0, 0, W, H);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(noise.pick(grain), 0, 0);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = 0; y < H; y += 2) ctx.fillRect(0, y, W, 1);
    tex.needsUpdate = true;
  };
  update(0);
  return { tex, update };
}

/** A grey vinyl cushion, worn and stained, a seam across it. */
export function cushionTex(seed: number): THREE.CanvasTexture {
  const S = 32;
  const [c, ctx] = canvas(S, S);
  const rng = new Rng(seed);
  for (let y = 0; y < S; y += 2)
    for (let x = 0; x < S; x += 2) {
      const v = 112 + rng.int(-8, 8);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
      ctx.fillRect(x, y, 2, 2);
    }
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = rng.chance(0.6) ? 'rgba(40,34,26,0.28)' : 'rgba(20,20,24,0.22)';
    ctx.beginPath();
    ctx.ellipse(rng.int(0, S), rng.int(0, S), rng.int(2, 7), rng.int(1, 4), rng.range(0, TAU), 0, TAU);
    ctx.fill();
  }
  // Shine worn into it, a seam, a tear taped over.
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(4, 10, 24, 6);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, S / 2, S, 1);
  ctx.fillRect(S / 2, 0, 1, S);
  if (rng.chance(0.7)) {
    ctx.fillStyle = '#8a887c';
    const x = rng.int(4, 20);
    const y = rng.int(4, 22);
    ctx.fillRect(x, y, 8, 3);
    ctx.fillRect(x + 3, y - 2, 3, 7);
  }
  const tex = finish(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * A small panel of switches. `mess`: a long thin strip, for the top of a sofa's back: light and
 * screen buttons with little pictograms and lamps, a dimmer slider, a channel readout. `pod`: a
 * clock readout, a few buttons, a volume knob, an alarm lamp.
 */
export function switchPanel(seed: number, kind: 'mess' | 'pod'): THREE.CanvasTexture {
  const W = kind === 'mess' ? 64 : 32;
  const H = kind === 'mess' ? 8 : 20;
  const [c, ctx] = canvas(W, H);
  const rng = new Rng(seed * 13 + (kind === 'pod' ? 7 : 0));
  ctx.fillStyle = rng.pick(['#2c2e32', '#34322c', '#2a3034']);
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(0, 0, W, 1);
  ctx.fillRect(0, 0, 1, H);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, H - 1, W, 1);
  ctx.fillRect(W - 1, 0, 1, H);
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(rng.int(0, W - 1), rng.int(0, H - 1), rng.int(1, 3), 1);
  }
  const lcd = (x: number, y: number, w: number, colour: string, n: number) => {
    ctx.fillStyle = '#060806';
    ctx.fillRect(x, y, w, 5);
    ctx.fillStyle = colour;
    for (let i = 0; i < n; i++) {
      // Blocky digits: a few segments each.
      const dx = x + 1 + i * 4;
      if (rng.chance(0.8)) ctx.fillRect(dx, y + 1, 3, 1);
      if (rng.chance(0.7)) ctx.fillRect(dx, y + 2, 1, 1);
      if (rng.chance(0.7)) ctx.fillRect(dx + 2, y + 2, 1, 1);
      if (rng.chance(0.8)) ctx.fillRect(dx, y + 3, 3, 1);
    }
  };
  if (kind === 'mess') {
    // Buttons with pictograms (lights, screen, up, down), each with a lamp over it.
    for (let k = 0; k < 6; k++) {
      const x = 2 + k * 5;
      ctx.fillStyle = '#101112';
      ctx.fillRect(x, 2, 4, 5);
      ctx.fillStyle = rng.pick(['#c8c0a8', '#8a8a84', '#d8a030']);
      ctx.fillRect(x + 1, 3, 2, 3);
      ctx.fillStyle = '#202020';
      if (k % 4 === 1) ctx.fillRect(x + 1, 4, 2, 1);
      else if (k % 4 !== 0) ctx.fillRect(x + 1 + (k % 2), k % 4 === 2 ? 3 : 5, 1, 1);
      ctx.fillStyle = rng.chance(0.6) ? rng.pick(['#30ff60', '#ffa020']) : '#1a1a1a';
      ctx.fillRect(x + 1, 1, 2, 1);
    }
    // The dimmer: a track along the strip, its knob; the channel readout; a label.
    ctx.fillStyle = '#080808';
    ctx.fillRect(33, 4, 14, 1);
    ctx.fillStyle = '#d0ccc0';
    ctx.fillRect(34 + rng.int(0, 11), 2, 2, 5);
    lcd(49, 1, 13, '#40ff70', 3);
    ctx.fillStyle = 'rgba(200,196,176,0.6)';
    ctx.fillRect(33, 7, 14, 1);
  } else {
    // The clock, three buttons under it, the volume knob, the alarm lamp.
    lcd(2, 2, 18, '#ffb030', 4);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = '#101112';
      ctx.fillRect(2 + i * 6, 10, 5, 4);
      ctx.fillStyle = rng.pick(['#c8c0a8', '#8a8a84', '#a83a2a', '#3a6aa8']);
      ctx.fillRect(3 + i * 6, 11, 3, 2);
    }
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(22, 8, 8, 8);
    ctx.fillStyle = '#9a9890';
    ctx.fillRect(23, 9, 6, 6);
    ctx.fillStyle = '#202020';
    ctx.fillRect(25, 9, 2, 3);
    ctx.fillStyle = rng.chance(0.5) ? '#ff3020' : '#30ff60';
    ctx.fillRect(25, 3, 2, 2);
    ctx.fillStyle = '#c8c4b0';
    glyph(ctx, rng.int(0, 40), 3, 16, 1);
  }
  return finish(c);
}
