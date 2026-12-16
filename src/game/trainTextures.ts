import * as THREE from 'three';
import { Rng } from '../core/rng';
import { canvasTexture } from './hotelTextures';

/**
 * Canvas textures for the train: the Orient Express's marquetry, upholstery, carpets and Lalique
 * glass; the subway's graffiti, ad cards and grimy floor. Small and unfiltered like everything else;
 * the tiling ones are laid on in world space (material.userData.ps1).
 */

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

// ---------------------------------------------------------------- Orient Express

/**
 * Mahogany veneer panel: book-matched grain, a pale boxwood stringing line round the edge and an
 * inlaid flower spray in the middle (the Wagons-Lits marquetry, after René Prou and Morison).
 */
export function marquetry(seed: number, flower = true): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(
    64,
    64,
    (ctx) => {
      for (let x = 0; x < 64; x++) {
        // Grain mirrored about the centre line (book-matched leaves).
        const m = Math.abs(x - 31.5);
        const g = 0.5 + 0.5 * Math.sin(m * 0.55 + Math.sin(m * 0.21) * 2.2);
        const r = Math.round(112 + g * 34);
        ctx.fillStyle = `rgb(${r},${Math.round(r * 0.42)},${Math.round(r * 0.22)})`;
        ctx.fillRect(x, 0, 1, 64);
      }
      for (let i = 0; i < 60; i++) {
        ctx.fillStyle = `rgba(40,12,4,${rng.range(0.08, 0.2)})`;
        ctx.fillRect(rng.int(0, 63), rng.int(0, 63), 1, rng.int(3, 12));
      }
      ctx.strokeStyle = '#e8c890';
      ctx.lineWidth = 1;
      ctx.strokeRect(3.5, 3.5, 57, 57);
      ctx.strokeStyle = '#3a1406';
      ctx.strokeRect(1.5, 1.5, 61, 61);
      if (!flower) return;
      // A stem with leaves and a round bloom, in light and dark woods.
      ctx.strokeStyle = '#d8b070';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(32, 50);
      ctx.bezierCurveTo(28, 40, 36, 30, 32, 20);
      ctx.stroke();
      ctx.fillStyle = '#c89a58';
      for (const [x, y, a] of [
        [28, 40, -0.6],
        [36, 34, 0.6],
        [29, 28, -0.5],
      ]) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.ellipse(0, 0, 5, 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        ctx.fillStyle = k % 2 ? '#f0d8a0' : '#e0b878';
        ctx.beginPath();
        ctx.ellipse(32 + Math.cos(a) * 4, 16 + Math.sin(a) * 4, 3.2, 1.8, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#5a2008';
      ctx.fillRect(31, 15, 3, 3);
    },
    true,
  );
}

/** Upholstery: 1st class blue-and-cream ikat, 2nd class olive and brown waves, lounge blue velvet stripe. */
export function upholstery(kind: 'ikat' | 'waves' | 'velvet' | 'tapestry', seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(
    32,
    32,
    (ctx) => {
      if (kind === 'ikat') {
        ctx.fillStyle = '#efe6d2';
        ctx.fillRect(0, 0, 32, 32);
        ctx.fillStyle = '#28306e';
        for (let y = 0; y < 32; y++) {
          const w = 6 + Math.round(4 * Math.sin((y / 32) * Math.PI * 2));
          ctx.fillRect(8 - w / 2 + rng.int(-1, 1), y, w, 1);
          ctx.fillRect(24 - (12 - w) / 2 + rng.int(-1, 1), (y + 16) % 32, 12 - w, 1);
        }
        ctx.fillStyle = '#b03028';
        ctx.fillRect(7, 15, 2, 2);
        ctx.fillRect(23, 31, 2, 1);
      } else if (kind === 'waves') {
        for (let y = 0; y < 32; y++)
          for (let x = 0; x < 32; x++) {
            const t = Math.sin((y + Math.sin(x * 0.4) * 3) * 0.8);
            ctx.fillStyle = t > 0.3 ? '#8a7a3a' : t > -0.4 ? '#5a4a22' : '#c8b878';
            ctx.fillRect(x, y, 1, 1);
          }
      } else if (kind === 'velvet') {
        for (let x = 0; x < 32; x++) {
          const t = Math.abs(Math.sin(x * 0.4));
          ctx.fillStyle = `rgb(${Math.round(40 + t * 30)},${Math.round(60 + t * 40)},${Math.round(110 + t * 50)})`;
          ctx.fillRect(x, 0, 1, 32);
        }
        // Zebra-ish figure, as on the lounge chairs.
        ctx.fillStyle = 'rgba(220,230,250,0.35)';
        for (let i = 0; i < 6; i++) ctx.fillRect(0, i * 6 + rng.int(0, 2), 32, 1);
      } else {
        // Russet tapestry with a small gold motif (dining chairs).
        ctx.fillStyle = '#7a2a20';
        ctx.fillRect(0, 0, 32, 32);
        ctx.fillStyle = '#c89a48';
        for (let y = 4; y < 32; y += 8) for (let x = (y / 8) % 2 ? 4 : 0; x < 32; x += 8) ctx.fillRect(x + 2, y - 1, 3, 3);
      }
    },
    true,
  );
}

/** Carpets: corridor red with gold diamonds; dining claret; lounge midnight blue with roses; bar art-deco fans. */
export function trainCarpet(kind: 'corridor' | 'dining' | 'lounge' | 'bar' | 'compartment'): THREE.CanvasTexture {
  return canvasTexture(
    32,
    32,
    (ctx) => {
      const base = { corridor: '#8a1c22', dining: '#6a1420', lounge: '#1a2450', bar: '#2a1418', compartment: '#7a5a3a' }[kind];
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, 32, 32);
      if (kind === 'corridor' || kind === 'dining') {
        ctx.fillStyle = kind === 'corridor' ? '#d8a848' : '#b07838';
        for (const [cx, cy] of [
          [8, 8],
          [24, 24],
        ]) {
          ctx.beginPath();
          ctx.moveTo(cx, cy - 4);
          ctx.lineTo(cx + 4, cy);
          ctx.lineTo(cx, cy + 4);
          ctx.lineTo(cx - 4, cy);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = base;
        ctx.fillRect(7, 7, 2, 2);
        ctx.fillRect(23, 23, 2, 2);
      } else if (kind === 'lounge') {
        ctx.fillStyle = '#c8b070';
        for (const [cx, cy] of [
          [8, 8],
          [24, 24],
        ]) {
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            ctx.fillRect(cx + Math.round(Math.cos(a) * 3) - 1, cy + Math.round(Math.sin(a) * 3) - 1, 2, 2);
          }
          ctx.fillStyle = '#e8e0c8';
          ctx.fillRect(cx - 1, cy - 1, 2, 2);
          ctx.fillStyle = '#c8b070';
        }
      } else if (kind === 'bar') {
        ctx.strokeStyle = '#c88a48';
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.arc(16, 32, 6 + k * 6, Math.PI, 0);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 16, 6 + k * 6, -Math.PI / 2, Math.PI / 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(32, 16, 6 + k * 6, Math.PI / 2, (Math.PI * 3) / 2);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#9a7a52';
        for (let y = 0; y < 32; y += 4) for (let x = (y / 4) % 2 ? 2 : 0; x < 32; x += 4) ctx.fillRect(x, y, 1, 1);
      }
    },
    true,
  );
}

/** A Lalique glass panel: frosted, faintly blue, a classical figure among vines in relief. */
export function laliquePanel(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(32, 64, (ctx) => {
    ctx.fillStyle = '#c8d2d6';
    ctx.fillRect(0, 0, 32, 64);
    ctx.strokeStyle = '#eef4f6';
    ctx.lineWidth = 1.5;
    // Vines.
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      ctx.moveTo(4 + k * 24, 62);
      for (let y = 62; y > 2; y -= 6) ctx.lineTo(4 + k * 24 + Math.sin(y * 0.3) * 3, y);
      ctx.stroke();
    }
    // A standing figure holding up grapes.
    ctx.fillStyle = '#f2f6f8';
    ctx.beginPath();
    ctx.ellipse(16, 14, 3, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(12, 20);
    ctx.lineTo(20, 20);
    ctx.lineTo(22, 56);
    ctx.lineTo(10, 56);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a8b6bc';
    for (let i = 0; i < 7; i++) ctx.fillRect(21 + rng.int(0, 3), 6 + rng.int(0, 5), 2, 2);
    ctx.strokeStyle = '#8c9aa0';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, 31, 63);
  });
}

/** Rows of bottles on glass shelves, lit from behind (the bar). */
export function bottleShelves(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  const colours = ['#6a3a12', '#2a5a2a', '#c89a3a', '#e8e0c8', '#8a1a1a', '#3a6a7a', '#b06a1a', '#1a3a1a'];
  return canvasTexture(64, 32, (ctx) => {
    ctx.fillStyle = '#3a1a0a';
    ctx.fillRect(0, 0, 64, 32);
    for (let row = 0; row < 2; row++) {
      const base = 15 + row * 16;
      ctx.fillStyle = '#d8b878';
      ctx.fillRect(0, base, 64, 1);
      let x = 1;
      while (x < 62) {
        const w = rng.int(2, 4);
        const h = rng.int(8, 13);
        ctx.fillStyle = rng.pick(colours);
        ctx.fillRect(x, base - h + 3, w, h - 3);
        ctx.fillRect(x + Math.floor(w / 2), base - h, 1, 3);
        x += w + 1;
      }
    }
  });
}

/** The Wagons-Lits crest plate (lions and the initials) for the end walls. */
export function crest(): THREE.CanvasTexture {
  return canvasTexture(32, 32, (ctx) => {
    ctx.fillStyle = '#3a1406';
    ctx.fillRect(0, 0, 32, 32);
    ctx.strokeStyle = '#e0b860';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(16, 16, 12, 13, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e0b860';
    ctx.font = 'bold 11px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WL', 16, 17);
  });
}

// ---------------------------------------------------------------- New York subway

const SYLLABLES = ['ka', 'ze', 'ro', 'sto', 'mek', 'dux', 'vy', 'pha', 'nok', 'tre', 'qui', 'zor', 'bli', 'ske', 'rax', 'jo', 'lum', 'ty', 'vek', 'cha', 'sno', 'gri', 'fu', 'wiz', 'po', 'dre'];
const PAINT = ['#101010', '#101010', '#101010', '#181818', '#202020', '#2a2a2a', '#1a1a5a', '#a01818', '#3a2a5a', '#d8d8d8', '#c8a018'];

/** A made-up tag: a couple of syllables, sometimes with a number, like the writers' names of the day. */
function tagName(rng: Rng): string {
  let s = '';
  for (let i = rng.int(1, 2); i >= 0; i--) s += rng.pick(SYLLABLES);
  s = s.slice(0, rng.int(3, 6)).toUpperCase();
  if (rng.chance(0.4)) s += ` ${rng.int(1, 199)}`;
  return s;
}

/**
 * Graffiti on the steel: tags in marker and spray, stacked over one another, some outlined
 * throw-ups in colour, drips, and the odd scrawled crown or arrow. `base` is the colour under it all
 * (stainless sides, the cream ceiling, a door). Tiled in world space.
 */
export function graffiti(seed: number, base: number, density = 1, w = 128, h = 128, throwUps = 0.12): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(
    w,
    h,
    (ctx) => {
      ctx.fillStyle = hex(base);
      ctx.fillRect(0, 0, w, h);
      // Grime.
      for (let i = 0; i < 300; i++) {
        ctx.fillStyle = `rgba(60,50,40,${rng.range(0.03, 0.12)})`;
        ctx.fillRect(rng.int(0, w), rng.int(0, h), rng.int(1, 6), rng.int(1, 4));
      }
      const fonts = ['bold italic', 'bold', 'italic'];
      const draw = (x: number, y: number) => {
        const name = tagName(rng);
        const size = rng.int(10, 30);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rng.range(-0.35, 0.25));
        ctx.transform(1, 0, rng.range(-0.5, 0.2), 1, 0, 0);
        ctx.font = `${rng.pick(fonts)} ${size}px ${rng.pick(['Impact', 'Arial Black', 'Georgia', 'Comic Sans MS', 'sans-serif'])}`;
        ctx.textBaseline = 'middle';
        if (rng.chance(throwUps)) {
          // Throw-up: colour fill, black outline.
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#101010';
          ctx.strokeText(name, 0, 0);
          ctx.fillStyle = rng.pick(['#e0e0e8', '#c8c8d0', '#e8c818', '#d83a28', '#3878c8', '#e8e8e8']);
          ctx.fillText(name, 0, 0);
        } else {
          ctx.lineWidth = rng.range(1, 2.5);
          ctx.strokeStyle = rng.pick(PAINT);
          ctx.strokeText(name, 0, 0);
          if (rng.chance(0.5)) {
            ctx.fillStyle = ctx.strokeStyle;
            ctx.fillText(name, 0, 0);
          }
        }
        // Drips.
        ctx.fillStyle = ctx.strokeStyle as string;
        for (let k = rng.int(0, 4); k > 0; k--) ctx.fillRect(rng.int(0, size * 2), size / 3, 1, rng.int(3, 14));
        ctx.restore();
      };
      const n = Math.round(((w * h) / 900) * density);
      for (let i = 0; i < n; i++) {
        const x = rng.int(-20, w - 10);
        const y = rng.int(4, h - 4);
        draw(x, y);
        // Wrap round the edges so the tiling doesn't show a seam.
        if (x < 10) draw(x + w, y);
        if (x > w - 60) draw(x - w, y);
      }
      // Scrawls: crowns, arrows, stars, loops.
      ctx.lineWidth = 1;
      for (let i = 0; i < 12 * density; i++) {
        ctx.strokeStyle = rng.pick(PAINT);
        ctx.beginPath();
        let x = rng.int(0, w);
        let y = rng.int(0, h);
        ctx.moveTo(x, y);
        for (let k = 0; k < 6; k++) ctx.lineTo((x += rng.int(-12, 12)), (y += rng.int(-8, 8)));
        ctx.stroke();
      }
    },
    true,
  );
}

/** Ad cards over the windows: a strip of small posters, half of them tagged over. */
export function adCards(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  const lines = ['SKIN DOCTOR', 'LEARN TO TYPE', 'CIGARETTES', 'ENGLISH NOW', 'BOWLING', 'CALL NOW', 'LOTTO', 'DENTIST', 'GET A JOB', 'RADIO', 'FIGHT CRIME', 'COLLEGE'];
  return canvasTexture(128, 16, (ctx) => {
    for (let i = 0; i < 4; i++) {
      const x = i * 32;
      ctx.fillStyle = rng.pick(['#f0e8d0', '#e83a28', '#2a5aa8', '#f0c828', '#e8e8e8', '#28a858']);
      ctx.fillRect(x + 1, 1, 30, 14);
      ctx.fillStyle = rng.pick(['#101010', '#ffffff', '#1a1a5a']);
      ctx.font = 'bold 6px sans-serif';
      ctx.fillText(rng.pick(lines).slice(0, 9), x + 3, 9);
      ctx.fillStyle = '#101010';
      if (rng.chance(0.6)) {
        ctx.strokeStyle = rng.pick(PAINT);
        ctx.beginPath();
        ctx.moveTo(x + rng.int(2, 10), rng.int(2, 14));
        for (let k = 0; k < 5; k++) ctx.lineTo(x + rng.int(2, 30), rng.int(2, 14));
        ctx.stroke();
      }
    }
  });
}

/** The route sign in the end window: a coloured disc with the line letter or number. */
export function routeSign(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  const route = rng.pick([
    ['2', '#e8302a'],
    ['4', '#00933c'],
    ['6', '#00933c'],
    ['A', '#2850ad'],
    ['D', '#ff6319'],
    ['N', '#d8b818'],
    ['J', '#996633'],
    ['7', '#b933ad'],
  ]);
  return canvasTexture(32, 32, (ctx) => {
    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = route[1];
    ctx.beginPath();
    ctx.arc(16, 16, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(route[0], 16, 17);
  });
}

/** Ribbed rubber floor tiles, scuffed and littered. */
export function subwayFloor(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(
    64,
    64,
    (ctx) => {
      ctx.fillStyle = '#6a665c';
      ctx.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 500; i++) {
        const v = rng.int(70, 120);
        ctx.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
        ctx.fillRect(rng.int(0, 63), rng.int(0, 63), 1, 1);
      }
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = `rgba(30,24,16,${rng.range(0.1, 0.35)})`;
        ctx.beginPath();
        ctx.ellipse(rng.int(0, 63), rng.int(0, 63), rng.range(1, 5), rng.range(1, 3), rng.range(0, 3), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, 0, 64, 1);
      ctx.fillRect(0, 0, 1, 64);
    },
    true,
  );
}

/** Newspaper page lying on the floor or a seat. */
export function newspaper(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(16, 24, (ctx) => {
    ctx.fillStyle = '#d8d2c0';
    ctx.fillRect(0, 0, 16, 24);
    ctx.fillStyle = '#202020';
    ctx.fillRect(1, 1, 14, 3);
    for (let y = 6; y < 23; y += 2) ctx.fillRect(1, y, rng.int(5, 14), 1);
    ctx.fillStyle = '#707070';
    ctx.fillRect(9, 7, 6, 5);
  });
}

/** Tunnel wall: sooty concrete with a stripe of grime and the odd sprayed track-worker mark. */
export function tunnelWall(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(
    64,
    64,
    (ctx) => {
      ctx.fillStyle = '#6a645a';
      ctx.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 400; i++) {
        const v = rng.int(50, 120);
        ctx.fillStyle = `rgb(${v},${v - 3},${v - 6})`;
        ctx.fillRect(rng.int(0, 63), rng.int(0, 63), rng.int(1, 3), 1);
      }
      // Soot running down from the top, panel joints.
      for (let y = 0; y < 64; y++) {
        ctx.fillStyle = `rgba(10,8,6,${0.55 * (1 - y / 64)})`;
        ctx.fillRect(0, y, 64, 1);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      for (let x = 0; x < 64; x += 16) ctx.fillRect(x, 0, 1, 64);
      if (rng.chance(0.7)) {
        ctx.fillStyle = rng.pick(['#c8c8c8', '#d8b018']);
        ctx.fillRect(rng.int(4, 40), rng.int(20, 40), rng.int(6, 16), 2);
      }
    },
    true,
  );
}
