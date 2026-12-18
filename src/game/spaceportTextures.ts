import * as THREE from 'three';
import { Rng } from '../core/rng';

const TAU = Math.PI * 2;

/**
 * Canvas textures for the space port: lettering in an alphabet nobody can read (signs, boards,
 * screens, floor markings) and the dirty style's metal.
 */

/** `read`: its pixels will be read back (finishFine), so it is kept off the GPU, where that is slow. */
function canvas(w: number, h: number, read = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: read })!];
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

/**
 * A band of adverts for the rings over the information counter: white and pearl, the future as the
 * early 2000s drew it. Pastel aqua, lilac and pink; a sliced sun over a grid, waves and bubbles,
 * pearly orbs in thin orbits, prisms, rays; headlines and small print in the unknown script.
 * Panels of a few layouts side by side, thin pale gaps between, many slots left blank, wrapping
 * horizontally.
 */
export function adBand(seed: number, width = 1024, height = 48): THREE.CanvasTexture {
  const W = Math.max(128, Math.min(2048, Math.round(width)));
  const H = height;
  const [c, ctx] = canvas(W, H);
  const rng = new Rng(seed);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  // Split the band into panels about 2.5 to 4.5 heights wide, filling it exactly.
  const n = Math.max(1, Math.round(W / (H * 3.4)));
  const cuts = [0];
  for (let i = 1; i < n; i++) cuts.push((W * i) / n + rng.range(-0.25, 0.25) * (W / n));
  cuts.push(W);
  let last = -1;
  let lastTone = '';
  // Most slots stand empty, plain white where nobody has bought the space. Always one advert.
  const vacant = Array.from({ length: n }, () => rng.chance(0.6));
  if (vacant.every(Boolean)) vacant[rng.int(0, n - 1)] = false;
  for (let i = 0; i < n; i++) {
    const x0 = Math.round(cuts[i]) + 2;
    const x1 = Math.round(cuts[i + 1]) - 2;
    if (vacant[i]) {
      lastTone = '';
      continue;
    }
    let kind = rng.int(0, 4);
    if (kind === last) kind = (kind + 1) % 5;
    last = kind;
    // Mostly pale panels, now and then one in loud colour; never two loud ones side by side.
    let tone: 'pastel' | 'accent' | 'vivid' = rng.pick(['pastel', 'pastel', 'accent', 'vivid'] as const);
    if (tone === 'vivid' && (lastTone === 'vivid' || i === n - 1)) tone = 'accent';
    lastTone = tone;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 2, x1 - x0, H - 4);
    ctx.clip();
    adPanel(ctx, rng, kind, x0, 2, x1 - x0, H - 4, rng.pick(AD_PALETTES[tone]));
    ctx.restore();
  }
  return finish(c, true);
}

/** A panel's colours: two accents, the lettering, and for the loud ones a ground of two colours. */
interface AdColours {
  a: string;
  b: string;
  ink: string;
  ground?: [string, string];
}

const AD_PALETTES: Record<'pastel' | 'accent' | 'vivid', AdColours[]> = {
  // Pale washes on white, each a different pair of hues.
  pastel: [
    { a: '#7fe6e0', b: '#ff9ad0', ink: '#4a6a88' },
    { a: '#9ff0c0', b: '#fff08a', ink: '#3a7a6a' },
    { a: '#ffc09a', b: '#9fd8ff', ink: '#8a5a4a' },
    { a: '#c8b0ff', b: '#8ac8ff', ink: '#5a4a98' },
    { a: '#ffb4c8', b: '#a6f0d8', ink: '#8a4a6a' },
    { a: '#fff08a', b: '#c8a6ff', ink: '#6a6a3a' },
  ],
  // White with saturated accents.
  accent: [
    { a: '#ff2a8a', b: '#1a8aff', ink: '#1a2a4a' },
    { a: '#ff7a1a', b: '#00b8c8', ink: '#2a2a3a' },
    { a: '#8a2aff', b: '#2ae0a0', ink: '#2a1a4a' },
    { a: '#00c8e8', b: '#ffd21a', ink: '#103a5a' },
  ],
  // A loud gradient ground, the pictures and lettering in white and a contrasting tint.
  vivid: [
    { a: '#fff04a', b: '#ffffff', ink: '#ffffff', ground: ['#ff2a8a', '#ff8a2a'] },
    { a: '#ff6ad8', b: '#c8fff8', ink: '#ffffff', ground: ['#1a4aff', '#00d0ff'] },
    { a: '#4af0ff', b: '#ffe84a', ink: '#ffffff', ground: ['#6a1aff', '#ff2ad0'] },
    { a: '#fff6a0', b: '#ffffff', ink: '#ffffff', ground: ['#00c890', '#00a0e0'] },
    { a: '#2a1a6a', b: '#ffffff', ink: '#2a1a6a', ground: ['#ffd21a', '#ff7a2a'] },
  ],
};

function adPanel(
  ctx: CanvasRenderingContext2D,
  rng: Rng,
  kind: number,
  x: number,
  y: number,
  w: number,
  h: number,
  col: AdColours,
) {
  // Ground: white, washing into a pastel at one side; or the loud gradient.
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  const wash = rng.chance(0.5) ? col.a : col.b;
  if (col.ground) {
    g.addColorStop(0, col.ground[0]);
    g.addColorStop(1, col.ground[1]);
  } else if (rng.chance(0.5)) {
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, wash + '66');
  } else {
    g.addColorStop(0, wash + '55');
    g.addColorStop(0.6, '#ffffff');
  }
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // Where the picture goes and where the lettering goes: one side or the other.
  const picLeft = rng.chance(0.5);
  const pw = Math.min(w * 0.5, h * 1.5);
  const px = picLeft ? x : x + w - pw;
  const tx = picLeft ? x + pw + 3 : x + 4;
  const tw = w - pw - 7;
  const cx = px + pw / 2;
  const cy = y + h / 2;
  ctx.lineWidth = 1;
  switch (kind) {
    case 0: {
      // A sun sliced by gaps, setting into a grid running away.
      const hz = y + h * 0.62;
      ctx.strokeStyle = col.b + 'aa';
      for (let k = 0; k <= 8; k++) {
        ctx.beginPath();
        ctx.moveTo(cx + (k - 4) * pw * 0.05, hz);
        ctx.lineTo(cx + (k - 4) * pw * 0.3, y + h);
        ctx.stroke();
      }
      for (let k = 0; k < 4; k++) {
        const yy = hz + (y + h - hz) * ((k + 1) / 4) ** 1.6;
        ctx.fillStyle = col.b + '99';
        ctx.fillRect(px, Math.round(yy), pw, 1);
      }
      const r = h * 0.34;
      const sg = ctx.createLinearGradient(0, hz - r, 0, hz);
      sg.addColorStop(0, col.b);
      sg.addColorStop(1, col.a);
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(cx, hz, r, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      for (let k = 1; k <= 3; k++) ctx.fillRect(cx - r, hz - k * r * 0.22, 2 * r, k * 0.8 + 0.4);
      break;
    }
    case 1: {
      // Waves and bubbles.
      for (let k = 0; k < 4; k++) {
        ctx.strokeStyle = (k % 2 ? col.a : col.b) + 'cc';
        ctx.lineWidth = k === 1 ? 2 : 1;
        ctx.beginPath();
        const base = y + h * (0.45 + k * 0.13);
        const ph = rng.range(0, TAU);
        for (let s = 0; s <= pw; s += 2) {
          const yy = base + Math.sin(s / (pw * 0.18) + ph) * h * 0.07;
          if (s === 0) ctx.moveTo(px + s, yy);
          else ctx.lineTo(px + s, yy);
        }
        ctx.stroke();
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = col.a;
      for (let k = 0; k < 6; k++) {
        ctx.beginPath();
        ctx.arc(px + rng.range(0.1, 0.9) * pw, y + rng.range(0.1, 0.45) * h, rng.range(1.2, 4.5), 0, TAU);
        ctx.stroke();
      }
      break;
    }
    case 2: {
      // A pearly orb in thin orbits.
      const r = h * 0.28;
      const og = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
      og.addColorStop(0, '#ffffff');
      og.addColorStop(0.55, col.a);
      og.addColorStop(1, col.b);
      ctx.fillStyle = og;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = col.ink + '88';
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, r * (1.5 + k * 0.35), r * (0.35 + k * 0.12), -0.3 + k * 0.25, 0, TAU);
        ctx.stroke();
      }
      ctx.fillStyle = col.b;
      ctx.beginPath();
      ctx.arc(cx + r * 1.6, cy - r * 0.3, 1.6, 0, TAU);
      ctx.fill();
      break;
    }
    case 3: {
      // Rays from a corner, a big thin ring over them.
      const ox = picLeft ? px : px + pw;
      for (let k = 0; k < 7; k++) {
        ctx.fillStyle = (k % 2 ? col.a : col.b) + '66';
        const a0 = (picLeft ? -0.9 : Math.PI - 0.6) + k * 0.22;
        ctx.beginPath();
        ctx.moveTo(ox, y + h);
        ctx.lineTo(ox + Math.cos(a0) * pw * 1.4, y + h + Math.sin(a0) * pw * 1.4);
        ctx.lineTo(ox + Math.cos(a0 + 0.1) * pw * 1.4, y + h + Math.sin(a0 + 0.1) * pw * 1.4);
        ctx.fill();
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, h * 0.3, 0, TAU);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = col.ink + '99';
      ctx.beginPath();
      ctx.arc(cx, cy, h * 0.36, 0, TAU);
      ctx.stroke();
      break;
    }
    default: {
      // A prism on a checked floor.
      const fy = y + h * 0.72;
      for (let i = 0; i * 4 < pw; i++)
        for (let j = 0; fy + j * 3 < y + h; j++)
          if ((i + j) % 2 === 0) {
            ctx.fillStyle = col.ink + '22';
            ctx.fillRect(px + i * 4, fy + j * 3, 4, 3);
          }
      const s = h * 0.32;
      const pg = ctx.createLinearGradient(cx - s, fy - s * 1.6, cx + s, fy);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.5, col.a);
      pg.addColorStop(1, col.b);
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.moveTo(cx, fy - s * 1.6);
      ctx.lineTo(cx + s, fy);
      ctx.lineTo(cx - s, fy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(cx, fy - s * 1.6);
      ctx.lineTo(cx + s * 0.2, fy);
      ctx.stroke();
      break;
    }
  }
  // The lettering: a headline in big wide glyphs, a rule, small print, now and then a mark.
  const big = h >= 40 ? 3 : 2;
  ctx.fillStyle = col.ink;
  const ty = y + Math.round(h * 0.18);
  glyphLine(ctx, rng, tx, ty, Math.max(2, Math.min(6, Math.floor(tw / (big * 4)) - 1)), big);
  ctx.fillStyle = col.b;
  ctx.fillRect(tx, ty + big * 5 + 3, Math.min(tw * 0.6, 30), 1);
  ctx.fillStyle = col.ink + 'aa';
  const rows = h >= 40 ? 3 : 2;
  for (let r = 0; r < rows; r++) glyphLine(ctx, rng, tx, ty + big * 5 + 7 + r * 6, Math.max(2, Math.floor(tw / 4) - 2 - rng.int(0, 6)), 1);
  if (rng.chance(0.6)) {
    // A small round mark in the far corner.
    const mx = picLeft ? x + w - 6 : x + 6;
    const my = y + h - 6;
    ctx.strokeStyle = col.ink;
    ctx.beginPath();
    ctx.arc(mx, my, 3.5, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = col.a;
    ctx.fillRect(mx - 3, my, 6, 1);
  }
}

/** Ten figures of the unknown script for large lettering: polylines on a 2 x 4 grid, all joined up. */
const FIGURES: [number, number][][][] = [
  [[[2, 0], [0, 0], [0, 4], [2, 4], [2, 2]]],
  [[[0, 0], [2, 0], [2, 4]], [[1, 2], [2, 2]]],
  [[[0, 0], [0, 2], [2, 2], [2, 4], [0, 4]]],
  [[[0, 4], [0, 0], [2, 0], [2, 2]], [[2, 3], [2, 4]]],
  [[[0, 0], [0, 4], [2, 4]], [[0, 2], [2, 2], [2, 0]]],
  [[[2, 4], [2, 0], [0, 0], [0, 2], [1, 2]]],
  [[[0, 1], [0, 0], [2, 0], [2, 2], [0, 2], [0, 4], [2, 4]]],
  [[[0, 0], [2, 0]], [[1, 0], [1, 4], [2, 4]]],
  [[[0, 0], [0, 4], [2, 4], [2, 0]], [[1, 1], [1, 2]]],
  [[[2, 4], [0, 4], [0, 2], [2, 2], [2, 0], [0, 0]]],
];

/** One of them from (x, y), `u` to the grid, in strokes `t` thick with rounded turns. */
function figure(ctx: CanvasRenderingContext2D, n: number, x: number, y: number, u: number, t: number) {
  ctx.lineWidth = t;
  for (const line of FIGURES[n]) {
    const at = line.map(([px, py]) => [x + t / 2 + px * u, y + t / 2 + py * u]);
    ctx.beginPath();
    ctx.moveTo(at[0][0], at[0][1]);
    for (let i = 1; i < at.length - 1; i++) ctx.arcTo(at[i][0], at[i][1], at[i + 1][0], at[i + 1][1], u * 0.45);
    ctx.lineTo(at[at.length - 1][0], at[at.length - 1][1]);
    ctx.stroke();
  }
}

/**
 * The information sign's band, as spare as a console's system menu: white space, hairlines, a few
 * large thin figures over tiny captions, one colour to a panel. One pair of rules runs right round; on
 * it stand a short departure list, the port as a line map with a "you are here" dot, and way signs (a
 * gate's number, an arrow), all lettered in the unknown script. Wraps horizontally.
 */
export function infoBand(seed: number, width = 1024, height = 128): THREE.CanvasTexture {
  const W = Math.max(128, Math.min(2048, Math.round(width)));
  const H = height;
  const [c, ctx] = canvas(W, H, true);
  const rng = new Rng(seed);
  const INK = '#2a3a50';
  const GREY = '#7a8898';
  const PALE = '#c0cad6';
  const GATES = ['#1a6aff', '#ff7a1a', '#00b8a8', '#ff2a8a', '#8a3aff'];
  ctx.fillStyle = '#fbfcfd';
  ctx.fillRect(0, 0, W, H);
  // The rules, top and bottom, all the way round.
  const top = 20;
  const base = H - 22;
  ctx.fillStyle = PALE;
  ctx.fillRect(0, top, W, 2);
  ctx.fillRect(0, base, W, 2);
  // Panels in a repeating order: a list, a way sign, the map, a way sign.
  const order = [0, 1, 2, 1];
  const widths = [H * 2.5, H * 1.8, H * 2.4, H * 1.8];
  const cycle = widths.reduce((a, b) => a + b, 0);
  const k = Math.max(1, Math.round(W / cycle));
  const scale = W / (k * cycle);
  let x = 0;
  for (let i = 0; i < k * order.length; i++) {
    const kind = order[i % order.length];
    const x0 = Math.round(x) + 10;
    x += widths[i % order.length] * scale;
    const x1 = Math.round(x) - 26;
    const w = x1 - x0;
    const gate = rng.int(1, 12);
    const colour = GATES[gate % GATES.length];
    // Each panel hangs from a short heavy stroke on the top rule, its heading over it.
    ctx.fillStyle = kind === 1 ? colour : INK;
    ctx.fillRect(x0, top - 2, kind === 1 ? 64 : 32, 5);
    ctx.fillStyle = GREY;
    glyphLine(ctx, rng, x0, top - 14, 5, 2);
    // A tiny index under the bottom rule, and a row of small squares at the far end.
    glyphLine(ctx, rng, x0, base + 8, 4, 1);
    const at = rng.int(0, 4);
    for (let d = 0; d < 5; d++) {
      ctx.fillStyle = d === at ? (kind === 1 ? colour : INK) : PALE;
      ctx.fillRect(x1 - 38 + d * 8, base + 8, 5, 5);
    }
    if (kind === 0) {
      // Departures: three lines, the next one marked in its gate's colour.
      for (let r = 0; r < 3; r++) {
        const yy = top + 13 + r * 25;
        const g = r === 0 ? gate : rng.int(1, 12);
        if (r === 0) {
          ctx.fillStyle = colour;
          ctx.fillRect(x0, yy - 2, 6, 19);
        } else {
          ctx.fillStyle = '#e4eaf0';
          ctx.fillRect(x0, yy - 6, w, 1);
        }
        ctx.fillStyle = r === 0 ? INK : GREY;
        glyphLine(ctx, rng, x0 + 16, yy, rng.int(5, 8), 3);
        const tx = x0 + Math.round(w * 0.58);
        for (let d = 0; d < 4; d++) glyph(ctx, 50 + rng.int(0, 9), tx + d * 12 + (d > 1 ? 6 : 0), yy, 3);
        ctx.fillStyle = r === 0 ? colour : GREY;
        for (let d = 0; d < 2; d++) glyph(ctx, 50 + (d ? g % 10 : Math.floor(g / 10)), x1 - 22 + d * 12, yy, 3);
      }
    } else if (kind === 1) {
      // A way sign: the gate's number, large and thin, and a long thin arrow.
      ctx.strokeStyle = INK;
      for (let d = 0; d < 2; d++) figure(ctx, d ? gate % 10 : Math.floor(gate / 10), x0 + d * 42, top + 14, 14, 6);
      const ax = x0 + 100;
      const ay = top + 43;
      const len = Math.min(70, x1 - ax);
      const back = rng.chance(0.4);
      ctx.strokeStyle = colour;
      ctx.lineWidth = 5;
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      const tip = back ? ax : ax + len;
      const s = back ? 1 : -1;
      ctx.moveTo(tip + s * 15, ay - 15);
      ctx.lineTo(tip + s * 1, ay);
      ctx.lineTo(tip + s * 15, ay + 15);
      ctx.moveTo(tip + s * 2, ay);
      ctx.lineTo(tip + s * len, ay);
      ctx.stroke();
      ctx.fillStyle = GREY;
      glyphLine(ctx, rng, ax, base - 16, 7, 2);
    } else {
      // The port as a line map: one straight line, a branch off it at 45 degrees, stops as rings.
      const y = top + 52;
      const stops = 5;
      const sx = (n: number) => x0 + 8 + ((w - 16) * n) / (stops - 1);
      const here = rng.int(0, 2);
      const off = rng.int(1, 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = PALE;
      ctx.beginPath();
      ctx.moveTo(sx(0), y);
      ctx.lineTo(sx(stops - 1), y);
      ctx.moveTo(sx(off), y);
      ctx.lineTo(sx(off) + 28, y - 28);
      ctx.lineTo(sx(off + 1) + 24, y - 28);
      ctx.stroke();
      // The way on from here.
      ctx.strokeStyle = '#1a6aff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(sx(here), y);
      ctx.lineTo(sx(here + 1), y);
      ctx.stroke();
      ctx.lineWidth = 3;
      const ring = (cx: number, cy: number, r: number) => {
        ctx.fillStyle = '#fbfcfd';
        ctx.strokeStyle = INK;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.fill();
        ctx.stroke();
      };
      for (let n = 0; n < stops; n++) {
        ring(sx(n), y, n === here + 1 ? 8 : 5);
        ctx.fillStyle = n === here ? INK : GREY;
        glyphLine(ctx, rng, sx(n) - 8, y + 14, 2, 2);
      }
      ring(sx(off + 1) + 24, y - 28, 5);
      ctx.fillStyle = '#ff2a5a';
      ctx.beginPath();
      ctx.arc(sx(here), y, 8, 0, TAU);
      ctx.fill();
    }
  }
  return finishFine(c);
}

// ---------------------------------------------------------------- clean: covers, labels, walkways

/**
 * Hard pixels at every distance: the smaller copies for afar never mix colours (averaging would blur
 * every edge), and each is sampled unfiltered. See crispLevels, also for `line`.
 */
function finishFine(c: HTMLCanvasElement, line?: string): THREE.CanvasTexture {
  const tex = finish(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  (tex as THREE.Texture).mipmaps = [c, ...crispLevels(c, line)] as unknown as THREE.Texture['mipmaps'];
  return tex;
}

/** Share of a block that lines and lettering must cover to stand for it in a smaller copy. */
const DETAIL_SHARE = 0.34;
/** The same for the picture's `line` colour: thin lines that should run on unbroken into the distance. */
const LINE_SHARE = 0.15;

/**
 * Smaller copies of a picture, each half the size of the one before, every pixel a colour taken from
 * the block it stands for: the strongest of the details there (what differs from the picture's ground
 * colour) if they cover enough of it, else a plain one. So lines stay whole, in their own
 * colour, until they are too thin to show, and then go all at once.
 */
function crispLevels(c: HTMLCanvasElement, line?: string, levels = 5): ImageData[] {
  const W = c.width;
  const H = c.height;
  const src = new Uint32Array(c.getContext('2d')!.getImageData(0, 0, W, H).data.buffer);
  // Colours to 4 bits a channel, so near shades count together.
  const bins = new Uint16Array(src.length);
  const count = new Uint32Array(65536);
  for (let i = 0; i < src.length; i++) {
    const p = src[i];
    const b = ((p >>> 4) & 15) | ((p >>> 8) & 0xf0) | ((p >>> 12) & 0xf00) | ((p >>> 16) & 0xf000);
    bins[i] = b;
    count[b]++;
  }
  let ground = 0;
  for (let b = 1; b < 65536; b++) if (count[b] > count[ground]) ground = b;
  // How far each colour stands from the ground (0 = part of it).
  const contrast = new Float32Array(65536);
  for (let b = 0; b < 65536; b++) {
    if (!count[b]) continue;
    let d = 0;
    for (const s of [0, 4, 8, 12]) d += Math.abs(((b >> s) & 15) - ((ground >> s) & 15));
    contrast[b] = d > 5 ? d : 0;
  }
  const lineRgb = line ? parseInt(line.slice(1), 16) : -1;
  const lineBin = line ? ((lineRgb >> 20) & 15) | ((lineRgb >> 8) & 0xf0) | ((lineRgb << 4) & 0xf00) | 0xf000 : -1;
  // Summed areas of the details and of the line colour, to count either in a block at once.
  const area = (has: (b: number) => boolean) => {
    const sum = new Uint32Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++)
      for (let x = 0, row = 0; x < W; x++) {
        if (has(bins[y * W + x])) row++;
        sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row;
      }
    return (x0: number, y0: number, x1: number, y1: number) => sum[y1 * (W + 1) + x1] - sum[y0 * (W + 1) + x1] - sum[y1 * (W + 1) + x0] + sum[y0 * (W + 1) + x0];
  };
  const details = area((b) => contrast[b] > 0);
  const lines = line ? area((b) => b === lineBin) : null;
  const weight = new Float32Array(65536);
  const sample = new Uint32Array(65536);
  const seen: number[] = [];
  /** The first pixel of a block that `ok` takes. */
  const first = (x0: number, y0: number, x1: number, y1: number, ok: (b: number) => boolean) => {
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) if (ok(bins[v * W + u])) return src[v * W + u];
    return src[y0 * W + x0];
  };
  const isLine = (b: number) => b === lineBin;
  const isPlain = (b: number) => !contrast[b];
  const out: ImageData[] = [];
  for (let l = 1; l <= levels; l++) {
    const w = Math.max(1, W >> l);
    const h = Math.max(1, H >> l);
    const img = new ImageData(w, h);
    const dst = new Uint32Array(img.data.buffer);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor((x * W) / w);
        const x1 = Math.floor(((x + 1) * W) / w);
        const y0 = Math.floor((y * H) / h);
        const y1 = Math.floor(((y + 1) * H) / h);
        const size = (x1 - x0) * (y1 - y0);
        if (lines && lines(x0, y0, x1, y1) >= LINE_SHARE * size) {
          dst[y * w + x] = first(x0, y0, x1, y1, isLine);
          continue;
        }
        if (details(x0, y0, x1, y1) < DETAIL_SHARE * size) {
          dst[y * w + x] = first(x0, y0, x1, y1, isPlain);
          continue;
        }
        for (let v = y0; v < y1; v++)
          for (let u = x0; u < x1; u++) {
            const b = bins[v * W + u];
            if (!contrast[b]) continue;
            if (!weight[b]) {
              seen.push(b);
              sample[b] = src[v * W + u];
            }
            weight[b] += contrast[b];
          }
        let best = seen[0];
        for (const b of seen) if (weight[b] > weight[best]) best = b;
        dst[y * w + x] = sample[best];
        for (const b of seen) weight[b] = 0;
        seen.length = 0;
      }
    out.push(img);
  }
  return out;
}

/**
 * A row of moulded white covers: rounded corners, narrow grey joints between them, and on a few of
 * them fastenings, a small code in a corner, a hatch or a vent. One cover is 256 px wide; the sheet
 * repeats across. `h` is its height in pixels, `split` the chance of a column being in two covers, `joint` the colour between them.
 */
export function panelSheet(seed: number, cols: number, h: number, split: number, joint = '#7d8692'): THREE.CanvasTexture {
  const W = 256;
  const [c, ctx] = canvas(cols * W, h, true);
  const rng = new Rng(seed);
  ctx.fillStyle = joint;
  ctx.fillRect(0, 0, c.width, h);
  // Covers set a little right and down, so a joint lies whole on one side of the boundary between
  // them (in one pixel, not two halves, of the smaller copies).
  ctx.translate(1.5, 1.5);
  const cover = (x: number, y: number, w: number, hh: number) => {
    // The lower edge in shade, then the face, a hair lighter or darker than its neighbours.
    const round = (inset: number, dy: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x + inset, y + inset, w - 2 * inset, hh - 2 * inset - dy, 11);
      ctx.fill();
    };
    const v = rng.int(247, 255);
    round(1.5, 0, '#ccd2d9');
    round(2.5, 1.5, `rgb(${v - 2},${v - 1},${v})`);
    const x0 = x + 14;
    const y0 = y + 14;
    const x1 = x + w - 14;
    const y1 = y + hh - 14;
    if (rng.chance(0.45)) {
      ctx.fillStyle = '#98a1ac';
      for (const [px, py] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) ctx.fillRect(px - 1, py - 1, 3, 3);
    }
    if (rng.chance(0.4)) {
      // A code in a corner: a couple of big glyphs, or a short line of small ones.
      ctx.fillStyle = rng.pick(['#5a6472', '#5a6472', '#d8602a', '#2a6ad8']);
      const big = rng.chance(0.4);
      const n = big ? rng.int(2, 3) : rng.int(5, 8);
      const px = big ? 2 : 1;
      const gx = rng.chance(0.5) ? x0 + 8 : x1 - 8 - n * 4 * px;
      const gy = rng.chance(0.5) ? y0 + 6 : y1 - 6 - 5 * px;
      for (let i = 0; i < n; i++) glyph(ctx, rng.int(0, 40), gx + i * 4 * px, gy, px);
      if (!big) ctx.fillRect(gx, gy + 8, n * 4 - 1, 1);
    }
    if (hh > 110 && rng.chance(0.3)) {
      const ww = rng.int(44, 70);
      const bx = x + rng.int(72, W - 72 - ww);
      const by = y + rng.int(34, hh - 76);
      if (rng.chance(0.6)) {
        // A small hatch with a finger latch.
        ctx.strokeStyle = '#a4acb6';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(bx, by, ww, 42, 7);
        ctx.stroke();
        ctx.fillStyle = '#98a1ac';
        ctx.fillRect(bx + ww - 14, by + 18, 7, 6);
      } else {
        // A vent: short slots.
        ctx.fillStyle = '#8d96a2';
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.roundRect(bx, by + i * 8, ww, 3, 1.5);
          ctx.fill();
        }
      }
    }
  };
  for (let i = 0; i < cols; i++) {
    if (rng.chance(split)) {
      const cut = Math.round(h * rng.pick([0.3, 0.62, 0.7]));
      cover(i * W, 0, W, cut);
      cover(i * W, cut, W, h - cut);
    } else cover(i * W, 0, W, h);
  }
  return finishFine(c, joint);
}

/** The labels of the sticker sheet: their size in pixels, in 64 px cells, left to right and down. */
export const STICKERS: { w: number; h: number }[] = [
  { w: 56, h: 24 }, // caution: yellow, a triangle and lines
  { w: 30, h: 44 }, // caution, upright
  { w: 44, h: 18 }, // prohibition: a red ring and lines
  { w: 26, h: 26 }, // blue square, white sign
  { w: 48, h: 22 }, // plain lettering
  { w: 40, h: 14 }, // orange code
  { w: 44, h: 20 }, // data matrix and code
  { w: 22, h: 34 }, // arrow and code
];
export const STICKER_COLS = 4;
export const STICKER_ROWS = 2;

/** Small labels as found on machine covers: cautions, codes, arrows. */
export function stickerSheet(seed: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(64 * STICKER_COLS, 64 * STICKER_ROWS, true);
  const rng = new Rng(seed);
  const INK = '#3a424e';
  const triangle = (x: number, y: number, s: number) => {
    ctx.fillStyle = '#20242a';
    ctx.beginPath();
    ctx.moveTo(x + s / 2, y);
    ctx.lineTo(x + s, y + s * 0.9);
    ctx.lineTo(x, y + s * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f4c430';
    ctx.fillRect(Math.round(x + s / 2) - 1, y + s * 0.35, 2, s * 0.25);
    ctx.fillRect(Math.round(x + s / 2) - 1, y + s * 0.68, 2, 2);
  };
  STICKERS.forEach((s, i) => {
    const x = (i % STICKER_COLS) * 64 + 32 - s.w / 2;
    const y = Math.floor(i / STICKER_COLS) * 64 + 32 - s.h / 2;
    const lines = (lx: number, ly: number, n: number, count: number, ink = INK) => {
      ctx.fillStyle = ink;
      for (let k = 0; k < count; k++) for (let j = 0; j < n - (k === count - 1 ? 2 : 0); j++) glyph(ctx, rng.int(0, 40), lx + j * 4, ly + k * 7, 1);
    };
    if (i === 0) {
      ctx.fillStyle = '#f4c430';
      ctx.fillRect(x, y, s.w, s.h);
      triangle(x + 3, y + 3, 18);
      lines(x + 25, y + 3, 7, 3, '#20242a');
    } else if (i === 1) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, s.w, s.h);
      ctx.fillStyle = '#f4c430';
      ctx.fillRect(x, y, s.w, 22);
      triangle(x + 6, y + 2, 18);
      lines(x + 3, y + 26, 6, 2);
      ctx.strokeStyle = '#9aa2ac';
      ctx.strokeRect(x + 0.5, y + 0.5, s.w - 1, s.h - 1);
    } else if (i === 2) {
      ctx.strokeStyle = '#d83a3a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + 9, y + 9, 7, 0, TAU);
      ctx.moveTo(x + 4, y + 4);
      ctx.lineTo(x + 14, y + 14);
      ctx.stroke();
      ctx.lineWidth = 1;
      lines(x + 20, y + 3, 6, 2);
    } else if (i === 3) {
      ctx.fillStyle = '#2a6ad8';
      ctx.fillRect(x, y, s.w, s.h);
      ctx.fillStyle = '#ffffff';
      for (let k = 0; k < 2; k++) glyph(ctx, 80 + k, x + 3 + k * 11, y + 5, 3);
    } else if (i === 4) lines(x, y + 1, 12, 3);
    else if (i === 5) {
      ctx.fillStyle = '#e0642a';
      for (let k = 0; k < 4; k++) glyph(ctx, rng.int(0, 40), x + k * 10, y + 4, 2);
    } else if (i === 6) {
      ctx.fillStyle = INK;
      ctx.fillRect(x, y, 2, 20);
      ctx.fillRect(x, y + 18, 20, 2);
      for (let v = 0; v < 9; v++) for (let u = 1; u < 10; u++) if (rng.chance(0.5)) ctx.fillRect(x + u * 2, y + v * 2, 2, 2);
      lines(x + 24, y + 2, 5, 2);
    } else {
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(x + 11, y);
      ctx.lineTo(x + 20, y + 10);
      ctx.lineTo(x + 2, y + 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(x + 8, y + 10, 6, 10);
      lines(x + 1, y + 25, 5, 1);
    }
  });
  const tex = finishFine(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return tex;
}

/** A moving walkway's belt: four ribbed pallets, a dark joint between them. */
export function beltTex(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 128, true);
  ctx.fillStyle = '#9aa2ad';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#8a929e';
  for (let x = 4; x < 60; x += 4) ctx.fillRect(x, 0, 2, 128);
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = '#555d69';
    ctx.fillRect(0, k * 32, 64, 2);
    ctx.fillStyle = '#b4bbc4';
    ctx.fillRect(0, k * 32 + 2, 64, 1);
  }
  const tex = finishFine(c);
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
