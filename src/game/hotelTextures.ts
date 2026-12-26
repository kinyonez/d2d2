import * as THREE from 'three';
import { Rng } from '../core/rng';

/**
 * Small canvas textures for the hotel: carpets, the city at night, neon signs, a vending machine,
 * the bedside control panel, room number plates, the exit sign and Memphis-style prints.
 * Drawn small and unfiltered, as everything else.
 */

export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, wrap = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.generateMipmaps = true;
  if (wrap) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** Corridor carpet. Tokyo: maroon with a small gold lattice; Miami: teal with pastel confetti. */
export function carpetTexture(style: 'tokyo' | 'miami', seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(
    64,
    64,
    (ctx) => {
      if (style === 'tokyo') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 64, 64);
        for (let i = 0; i < 400; i++) {
          ctx.fillStyle = rng.chance(0.5) ? '#ece4e4' : '#f8f2f2';
          ctx.fillRect(rng.int(0, 63), rng.int(0, 63), 1, 1);
        }
        ctx.fillStyle = '#e0b860';
        for (let y = 0; y < 64; y += 16)
          for (let x = 0; x < 64; x += 16) {
            ctx.fillRect(x + 7, y + 3, 2, 2);
            ctx.fillRect(x + 3, y + 7, 2, 2);
            ctx.fillRect(x + 11, y + 7, 2, 2);
            ctx.fillRect(x + 7, y + 11, 2, 2);
          }
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 64, 64);
        const cols = ['#ff7fb0', '#ffd35c', '#6fd6e8', '#b48cff', '#1d1d2a'];
        for (let i = 0; i < 26; i++) {
          ctx.fillStyle = rng.pick(cols);
          const x = rng.int(0, 60);
          const y = rng.int(0, 60);
          const k = rng.int(0, 2);
          if (k === 0) ctx.fillRect(x, y, rng.int(3, 7), 2);
          else if (k === 1) {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + 5, y + 1);
            ctx.lineTo(x + 2, y + 5);
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.arc(x + 2, y + 2, 1.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    },
    true,
  );
}

/** Office and flat windows at night: a facade lattice, some lit. */
export function nightWindows(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(
    64,
    64,
    (ctx) => {
      ctx.fillStyle = '#34363f';
      ctx.fillRect(0, 0, 64, 64);
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          const lit = rng.chance(0.38);
          ctx.fillStyle = lit ? rng.pick(['#ffe3a0', '#f4f6ff', '#bfe6ff', '#ffd08a']) : rng.pick(['#1a1c24', '#20222b', '#262833']);
          ctx.fillRect(x * 8 + 1, y * 8 + 2, 6, 5);
        }
    },
    true,
  );
}

/** A neon sign: glowing letters on a dark board, vertical (one character per row) or horizontal. */
export function neonSign(text: string, color: string, vertical: boolean): THREE.CanvasTexture {
  const chars = [...text];
  const cell = 24;
  const w = vertical ? cell + 8 : chars.length * cell + 12;
  const h = vertical ? chars.length * cell + 12 : cell + 10;
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = '#100c14';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#fff6fb';
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    ctx.font = `bold ${cell - 4}px "Hiragino Sans", "Noto Sans JP", "Yu Gothic", "MS Gothic", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    chars.forEach((c, i) => {
      const x = vertical ? w / 2 : 6 + cell * (i + 0.5);
      const y = vertical ? 6 + cell * (i + 0.5) : h / 2 + 1;
      ctx.fillStyle = color;
      ctx.fillText(c, x, y);
      ctx.fillStyle = '#ffffffaa';
      ctx.fillText(c, x, y);
    });
  });
}

/** Front of a drinks vending machine: lit sample row, buttons, the slot and the flap. */
export function vendingFront(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  const body = rng.pick(['#d8282c', '#2a62c8', '#f2f2f2', '#1e8a4a']);
  return canvasTexture(32, 64, (ctx) => {
    ctx.fillStyle = body;
    ctx.fillRect(0, 0, 32, 64);
    ctx.fillStyle = '#f6f8ff';
    ctx.fillRect(2, 4, 28, 30);
    for (let row = 0; row < 3; row++)
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = rng.pick(['#c82020', '#f0c020', '#2050c0', '#20a050', '#f07020', '#7a4a20', '#e0e0e0', '#202020']);
        ctx.fillRect(3 + i * 4 + 1, 6 + row * 10, 3, 6);
        ctx.fillStyle = '#30ff60';
        ctx.fillRect(3 + i * 4 + 1, 13 + row * 10, 3, 1);
      }
    ctx.fillStyle = '#202024';
    ctx.fillRect(22, 38, 6, 10);
    ctx.fillStyle = '#ff4040';
    ctx.fillRect(23, 40, 4, 2);
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(4, 38, 14, 8);
    ctx.fillStyle = '#101014';
    ctx.fillRect(4, 52, 24, 8);
  });
}

/** The bedside control panel: clock, radio dial, switches. */
export function bedPanel(): THREE.CanvasTexture {
  return canvasTexture(64, 16, (ctx) => {
    ctx.fillStyle = '#3a2e26';
    ctx.fillRect(0, 0, 64, 16);
    ctx.fillStyle = '#111';
    ctx.fillRect(3, 3, 18, 9);
    ctx.fillStyle = '#ff5030';
    ctx.font = 'bold 8px monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText('2:47', 4, 8);
    ctx.fillStyle = '#d8c8a0';
    ctx.fillRect(24, 4, 16, 7);
    ctx.fillStyle = '#c02020';
    ctx.fillRect(30, 4, 1, 7);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = '#c8c0b0';
      ctx.fillRect(43 + i * 5, 5, 3, 6);
    }
  });
}

/** A room number plate. */
export function numberPlate(n: number, style: 'tokyo' | 'miami'): THREE.CanvasTexture {
  return canvasTexture(32, 16, (ctx) => {
    ctx.fillStyle = style === 'tokyo' ? '#2a2420' : '#f4f0e8';
    ctx.fillRect(0, 0, 32, 16);
    ctx.fillStyle = style === 'tokyo' ? '#e8dcc0' : '#c9a24a';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), 16, 9);
  });
}

/** 非常口: the green running-figure exit sign. */
export function exitSign(): THREE.CanvasTexture {
  return canvasTexture(48, 16, (ctx) => {
    ctx.fillStyle = '#1aa050';
    ctx.fillRect(0, 0, 48, 16);
    ctx.fillStyle = '#f4fff4';
    ctx.fillRect(30, 2, 15, 12);
    ctx.fillStyle = '#1aa050';
    ctx.fillRect(34, 3, 8, 11);
    ctx.fillStyle = '#f4fff4';
    // Running figure.
    ctx.beginPath();
    ctx.arc(14, 4, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(12, 6, 3, 5);
    ctx.fillRect(8, 7, 5, 2);
    ctx.fillRect(14, 8, 5, 2);
    ctx.fillRect(9, 11, 4, 2);
    ctx.fillRect(14, 11, 2, 4);
    ctx.fillRect(22, 7, 6, 2);
    ctx.beginPath();
    ctx.moveTo(29, 8);
    ctx.lineTo(25, 5);
    ctx.lineTo(25, 11);
    ctx.fill();
  });
}

/** A Memphis-style print: pastel ground, squiggles, triangles, dots, a stripe. */
export function memphisPrint(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  const pal = ['#ff7fb0', '#ffd35c', '#6fd6e8', '#b48cff', '#1d1d2a', '#ff8a5c', '#3fbf9f'];
  return canvasTexture(48, 64, (ctx) => {
    ctx.fillStyle = rng.pick(['#fdf1e6', '#f6e6f4', '#e6f6f4']);
    ctx.fillRect(0, 0, 48, 64);
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = rng.pick(pal);
      ctx.strokeStyle = rng.pick(pal);
      const x = rng.int(0, 40);
      const y = rng.int(0, 56);
      switch (rng.int(0, 3)) {
        case 0:
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + rng.int(8, 18), y + rng.int(-4, 4));
          ctx.lineTo(x + rng.int(2, 10), y + rng.int(8, 16));
          ctx.fill();
          break;
        case 1:
          ctx.beginPath();
          ctx.arc(x, y, rng.int(4, 9), 0, Math.PI * 2);
          ctx.fill();
          break;
        case 2:
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) ctx.lineTo(x + k * 4, y + (k % 2 ? 4 : 0));
          ctx.stroke();
          break;
        default:
          ctx.fillRect(x, y, rng.int(10, 24), rng.int(3, 6));
      }
    }
    ctx.fillStyle = '#1d1d2a';
    for (let i = 0; i < 12; i++) ctx.fillRect(rng.int(0, 46), rng.int(0, 62), 1, 1);
  });
}

/** A pastel poster: a striped sun going down behind palm silhouettes, a wide white border. */
export function palmPrint(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(64, 48, (ctx) => {
    ctx.fillStyle = '#fbf7f0';
    ctx.fillRect(0, 0, 64, 48);
    const g = ctx.createLinearGradient(0, 5, 0, 43);
    g.addColorStop(0, rng.pick(['#8fd0e8', '#b8a8f0']));
    g.addColorStop(0.6, '#ffc0c8');
    g.addColorStop(1, '#ffd8a0');
    ctx.fillStyle = g;
    ctx.fillRect(5, 5, 54, 38);
    // The sun, cut by bands of the sky.
    ctx.fillStyle = '#ff8a7a';
    ctx.beginPath();
    ctx.arc(32, 32, 11, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#ffc8b0';
    for (let y = 24; y < 32; y += 3) ctx.fillRect(20, y, 24, 1);
    ctx.fillStyle = '#6fc8c8';
    ctx.fillRect(5, 32, 54, 11);
    ctx.fillStyle = '#9fe0dc';
    for (let y = 34; y < 43; y += 3) ctx.fillRect(5 + ((y * 7) % 9), y, 40, 1);
    // Palms: a curved trunk and a few drooping fronds each.
    ctx.strokeStyle = '#2a3a4a';
    ctx.fillStyle = '#2a3a4a';
    for (const [x, h, lean] of [
      [13, 30, 3],
      [50, 26, -4],
      [19, 20, 5],
    ]) {
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 43);
      ctx.quadraticCurveTo(x, 43 - h / 2, x + lean, 43 - h);
      ctx.stroke();
      const tx = x + lean;
      const ty = 43 - h;
      ctx.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(tx + Math.cos(a) * 6, ty - 3, tx + Math.cos(a) * 9, ty + 2 + Math.abs(Math.sin(a)) * 3);
        ctx.stroke();
      }
    }
  });
}

/** Closet doors: pale wood veneer with vertical grain and two grooves. */
export function closetTexture(color: number): THREE.CanvasTexture {
  const rng = new Rng(color);
  return canvasTexture(32, 64, (ctx) => {
    ctx.fillStyle = hex(color);
    ctx.fillRect(0, 0, 32, 64);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = rng.chance(0.5) ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(rng.int(0, 31), 0, 1, 64);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(15, 0, 2, 64);
    ctx.fillRect(0, 0, 1, 64);
    ctx.fillRect(31, 0, 1, 64);
    ctx.fillStyle = '#c8c0b0';
    ctx.fillRect(12, 30, 2, 6);
    ctx.fillRect(18, 30, 2, 6);
  });
}

/** CRT screen: a dim blue glow with scan lines (or the test card on Miami afternoons). */
export function crtScreen(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  const bars = rng.chance(0.4);
  return canvasTexture(32, 24, (ctx) => {
    if (bars) {
      const cols = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
      cols.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(Math.floor((i * 32) / 7), 0, 5, 24);
      });
    } else {
      ctx.fillStyle = '#20304a';
      ctx.fillRect(0, 0, 32, 24);
      for (let y = 0; y < 24; y += 2) {
        ctx.fillStyle = 'rgba(120,160,220,0.18)';
        ctx.fillRect(0, y, 32, 1);
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(3, 3, 6, 2);
  });
}

/** Backlit glass blocks (the suite): a grid of pale squares, each brighter towards a corner. */
export function glassBlock(): THREE.CanvasTexture {
  return canvasTexture(32, 32, (ctx) => {
    ctx.fillStyle = '#c8d8e4';
    ctx.fillRect(0, 0, 32, 32);
    for (let y = 0; y < 32; y += 8)
      for (let x = 0; x < 32; x += 8) {
        const g = ctx.createLinearGradient(x, y, x + 8, y + 8);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.5, '#e4eef6');
        g.addColorStop(1, '#f6d8ec');
        ctx.fillStyle = g;
        ctx.fillRect(x + 1, y + 1, 6, 6);
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillRect(x + 3, y + 1, 1, 6);
        ctx.fillRect(x + 1, y + 3, 6, 1);
      }
  }, true);
}

/** The suite's plate on the corridor: gold, "SUITE" over the number. */
export function suitePlate(n: number): THREE.CanvasTexture {
  return canvasTexture(32, 24, (ctx) => {
    ctx.fillStyle = '#c9a24a';
    ctx.fillRect(0, 0, 32, 24);
    ctx.fillStyle = '#f8f0dc';
    ctx.fillRect(1, 1, 30, 22);
    ctx.fillStyle = '#b08a34';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 7px sans-serif';
    ctx.fillText('SUITE', 16, 7);
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(String(n), 16, 16);
  });
}
