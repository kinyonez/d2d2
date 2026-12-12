import * as THREE from 'three';
import { Rng } from '../core/rng';
import type { FurnitureItem, PalaceStyle } from '../gen/furniture';
import { Batch } from './batch';
import { importedFurniture, type LoadedFurniture } from './furnitureCatalog';
import { makeTexture, type Ps1Texture } from './ps1';

/**
 * The palaces' furniture (gen/furniture.ts says what stands where), built from boxes and
 * cylinders in each piece's own frame: u across its front, v out of it (the back at v = -d/2),
 * y up. Baroque: gilt and walnut, silk upholstery, marble tops, candles. Nasrid: cedar and inlay,
 * brass, layered textiles and cushions, glazed tile.
 */

type Track = <T extends { dispose(): void }>(x: T) => T;

/** How far an imported model may be narrowed (per axis) to fit a piece's footprint. */
const SQUEEZE = 0.65;

/**
 * The imported model standing in for a piece, if any: one choice per kind for the whole stage
 * (so a library's bookcases match), the drawn version being one of the choices.
 */
function importedFor(it: FurnitureItem, style: PalaceStyle, seed: number, w: number, d: number): { model: LoadedFurniture; sx: number; sz: number } | null {
  const all = importedFurniture().filter((f) => f.entry.kind === it.kind && f.entry.style === style);
  if (!all.length) return null;
  let h = seed ^ 0x9e3779b9;
  for (const ch of it.kind) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  const pick = (h >>> 0) % (all.length + 1);
  if (pick === all.length) return null;
  const model = all[pick];
  const sx = Math.min(1, w / model.entry.size.width);
  const sz = Math.min(1, d / model.entry.size.depth);
  return sx >= SQUEEZE && sz >= SQUEEZE ? { model, sx, sz } : null;
}

const GOLD = 0xc9a24a;
const WALNUT = 0x5a3a24;
const CREAM = 0xefe6d2;
const MARBLE = 0xf0ece4;
const DARK = 0x2a2420;
const WAX = 0xf6f0e0;
const SILKS = [0x8e2b2b, 0x2b4a7a, 0x2f5d46, 0x9a7a3a, 0x6e3f5b, 0xb57a7a];
const BOOKS = [0x7a2a22, 0x2a3e6a, 0x2f5a3a, 0x8a6a2a, 0x4a2a1a, 0x6a2a4a, 0x9a8a6a, 0x3a3a3a];

const CEDAR = 0x6a4428;
const INLAY = 0xc8a878;
const BRASS = 0xb08a3a;
const COBALT = 0x1f3f7a;
const TEXTILES = [0x8e2b2b, 0x2b3f6e, 0xc9962a, 0x2f5d46, 0x7a2a4a, 0xa0522d];

export function buildFurniture(items: FurnitureItem[], style: PalaceStyle, group: THREE.Group, track: Track, seed: number): void {
  const tex = (kind: Parameters<typeof makeTexture>[0], k: number) => track(makeTexture(kind, seed + k));
  const mat = (t?: Ps1Texture, opts: THREE.MeshLambertMaterialParameters = {}) => {
    const m = track(new THREE.MeshLambertMaterial({ vertexColors: true, ...opts }));
    if (t) m.userData.ps1 = t;
    return m;
  };
  const wood = tex('wood', 41);
  const M = {
    wood: mat({ map: wood, size: 0.8 }),
    gilt: mat(undefined, { emissive: 0x2a1c00 }),
    cloth: mat({
      map: style === 'baroque' ? tex('damask', 42) : tex('arabesque', 42),
      size: 0.6,
    }),
    plain: mat(),
    stone: mat({ map: tex('marble', 43), size: 0.8 }),
    tile: mat({ map: tex('zellige', 44), size: 0.5 }),
    kilim: mat({ map: tex('kilim', 45), size: 0.5 }),
    glow: track(new THREE.MeshBasicMaterial({ vertexColors: true })),
    flat: mat(undefined, { side: THREE.DoubleSide }),
    glass: mat(undefined, { side: THREE.DoubleSide, transparent: true, opacity: 0.25, depthWrite: false }),
  };
  const batch = new Batch(group, track);

  for (const it of items) {
    const rng = new Rng(it.seed);
    const theta = Math.atan2(it.face.x, it.face.z);
    const W = it.w;
    const D = it.d;
    const put = (m: THREE.Material, g: THREE.BufferGeometry, hex: number) => batch.add(m, g.rotateY(theta).translate(it.pos.x, 0, it.pos.z), hex);
    /** Box over u0..u1, y0..y1, v0..v1 (v from the back, -D/2, to the front, +D/2). */
    const box = (m: THREE.Material, hex: number, u0: number, u1: number, y0: number, y1: number, v0: number, v1: number) =>
      put(m, new THREE.BoxGeometry(Math.abs(u1 - u0), Math.abs(y1 - y0), Math.abs(v1 - v0)).translate((u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2), hex);
    const cyl = (m: THREE.Material, hex: number, u: number, v: number, r0: number, r1: number, y0: number, y1: number, seg = 8) =>
      put(m, new THREE.CylinderGeometry(r1, r0, y1 - y0, seg).translate(u, (y0 + y1) / 2, v), hex);
    const ball = (m: THREE.Material, hex: number, u: number, y: number, v: number, r: number, sy = 1) =>
      put(m, new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1).translate(u, y, v), hex);
    /** A flat piece lying on the floor (carpets). */
    const rug = (hex: number, u0: number, u1: number, v0: number, v1: number, y: number) =>
      put(M.flat, new THREE.PlaneGeometry(Math.abs(u1 - u0), Math.abs(v1 - v0)).rotateX(-Math.PI / 2).translate((u0 + u1) / 2, y, (v0 + v1) / 2), hex);
    /** A flat ring of width b round u0..u1 × v0..v1, in four strips that do not overlap. */
    const frame = (hex: number, u0: number, u1: number, v0: number, v1: number, b: number) => {
      rug(hex, u0, u1, v0, v0 + b, 0.012);
      rug(hex, u0, u1, v1 - b, v1, 0.012);
      rug(hex, u0, u0 + b, v0 + b, v1 - b, 0.012);
      rug(hex, u1 - b, u1, v0 + b, v1 - b, 0.012);
    };
    const back = -D / 2;
    const front = D / 2;
    const silk = rng.pick(SILKS);
    const textile = rng.pick(TEXTILES);

    // ---------- shared small pieces
    const candle = (u: number, y: number, v: number) => {
      cyl(M.plain, WAX, u, v, 0.03, 0.03, y, y + 0.2, 5);
      ball(M.glow, 0xfff0b0, u, y + 0.25, v, 0.04, 1.6);
    };
    const chair = (u: number, v: number, facing: number, h = 1.0, col = silk) => {
      // A chair at (u, v) whose sitter looks along +v (facing 1) or -v (-1).
      const s = facing;
      for (const a of [-0.19, 0.19]) for (const b of [-0.19, 0.19]) box(M.wood, WALNUT, u + a - 0.025, u + a + 0.025, 0, 0.42, v + b - 0.025, v + b + 0.025);
      box(M.cloth, col, u - 0.23, u + 0.23, 0.42, 0.5, v - 0.23, v + 0.23);
      box(M.wood, WALNUT, u - 0.22, u + 0.22, 0.5, h, v - s * 0.25, v - s * 0.19);
      box(M.cloth, col, u - 0.17, u + 0.17, 0.58, h - 0.08, v - s * 0.19 - 0.005, v - s * 0.19 + 0.01 * s);
    };
    const chairSide = (u: number, v: number, facingU: number, col = silk) => {
      // A chair looking along ±u (for the ends of a sofa group).
      const s = facingU;
      for (const a of [-0.19, 0.19]) for (const b of [-0.19, 0.19]) box(M.gilt, GOLD, u + a - 0.025, u + a + 0.025, 0, 0.42, v + b - 0.025, v + b + 0.025);
      box(M.cloth, col, u - 0.26, u + 0.26, 0.42, 0.52, v - 0.26, v + 0.26);
      box(M.gilt, GOLD, u - s * 0.3, u - s * 0.22, 0.42, 1.0, v - 0.26, v + 0.26);
      box(M.cloth, col, u - s * 0.22, u - s * 0.2, 0.55, 0.92, v - 0.2, v + 0.2);
      for (const b of [-0.27, 0.27]) box(M.gilt, GOLD, u - 0.26, u + 0.26, 0.62, 0.68, v + b - 0.03, v + b + 0.03);
    };
    const books = (u0: number, u1: number, y: number, v0: number, v1: number, hMax: number) => {
      for (let u = u0; u < u1 - 0.03;) {
        const t = rng.range(0.035, 0.07);
        const h = rng.range(hMax * 0.7, hMax);
        box(M.plain, rng.pick(BOOKS), u, Math.min(u + t, u1), y, y + h, v0 + rng.range(0, 0.03), v1);
        u += t + 0.004;
      }
    };
    const foliage = (u: number, v: number, y0: number, h: number, pot: () => void) => {
      pot();
      cyl(M.wood, 0x5a4026, u, v, 0.05, 0.04, y0, y0 + h * 0.45, 5);
      ball(M.plain, 0x3e6a32, u, y0 + h * 0.7, v, 0.42, 0.95);
      ball(M.plain, 0x4a7a3a, u + 0.15, y0 + h * 0.82, v - 0.1, 0.28);
      for (let k = 0; k < 7; k++) {
        const a = rng.range(0, Math.PI * 2);
        const yy = y0 + h * rng.range(0.55, 0.9);
        ball(M.plain, 0xe08a1a, u + Math.cos(a) * 0.38, yy, v + Math.sin(a) * 0.38, 0.05);
      }
    };

    // An imported model, standing on the piece's footprint (its shared template's materials are
    // never disposed with the stage).
    const room = (u: number, v: number) => ({
      x: it.pos.x + Math.cos(theta) * u + Math.sin(theta) * v,
      z: it.pos.z - Math.sin(theta) * u + Math.cos(theta) * v,
    });
    const place = (f: { model: LoadedFurniture; sx: number; sz: number }, u: number, v: number, turn = 0, lean = 0) => {
      const o = f.model.template.clone(true);
      const at = room(u, v);
      o.position.set(at.x, 0, at.z);
      o.rotation.set(lean, theta + turn, 0, 'YXZ');
      o.scale.set(f.sx, 1, f.sz);
      group.add(o);
    };
    const imported = (() => {
      switch (it.kind) {
        case 'desk': {
          // Writing side towards the sitter, who has the wall behind him and the room before him.
          const f = importedFor(it, style, seed, 1.5, 0.8);
          if (!f) return false;
          place(f, 0, front - 0.42, Math.PI);
          chair(0, back + 0.45, 1, 1.05);
          return true;
        }
        case 'cello': {
          // Leant back on its endpin against the corner.
          const f = importedFor(it, style, seed, W, D);
          if (!f) return false;
          place(f, 0, 0.05, 0, -0.18);
          return true;
        }
        case 'bookcase':
        case 'secretary':
        case 'clock':
        case 'chaise':
        case 'armchair': {
          const f = importedFor(it, style, seed, W - 0.04, D - 0.04);
          if (!f) return false;
          // Back to the wall.
          place(f, 0, back + 0.02 + (f.model.entry.size.depth * f.sz) / 2);
          return true;
        }
      }
      return false;
    })();
    if (imported) continue;

    switch (it.kind) {
      // ==================================================== Baroque
      case 'throne': {
        // A two-step dais under a crimson cloth of state, the gilt chair at its back.
        box(M.stone, MARBLE, -W / 2, W / 2, 0, 0.16, back, front);
        box(M.cloth, 0x8e2b2b, -W / 2 + 0.3, W / 2 - 0.3, 0.16, 0.34, back, front - 0.45);
        box(M.gilt, GOLD, -W / 2 + 0.3, W / 2 - 0.3, 0.3, 0.34, front - 0.47, front - 0.43);
        const y = 0.34;
        const v = back + 0.55;
        for (const a of [-0.38, 0.38]) box(M.gilt, GOLD, a - 0.05, a + 0.05, y, y + 0.5, v - 0.3, v + 0.3);
        box(M.cloth, 0x8e2b2b, -0.42, 0.42, y + 0.45, y + 0.6, v - 0.32, v + 0.34);
        box(M.gilt, GOLD, -0.48, 0.48, y + 0.45, y + 2.0, v - 0.42, v - 0.3);
        box(M.cloth, 0x8e2b2b, -0.36, 0.36, y + 0.7, y + 1.85, v - 0.3, v - 0.28);
        ball(M.gilt, GOLD, 0, y + 2.12, v - 0.36, 0.14);
        for (const a of [-1, 1]) {
          box(M.gilt, GOLD, a * 0.48 - 0.06, a * 0.48 + 0.06, y + 0.6, y + 0.95, v - 0.3, v + 0.3);
          ball(M.gilt, GOLD, a * 0.48, y + 0.98, v + 0.3, 0.07);
        }
        // Cloth of state on the wall behind, and its canopy.
        box(M.cloth, 0x8e2b2b, -1.2, 1.2, y, 3.6, back, back + 0.04);
        box(M.gilt, GOLD, -1.3, 1.3, 3.6, 3.75, back, back + 1.1);
        box(M.cloth, 0x8e2b2b, -1.3, 1.3, 3.25, 3.6, back + 1.06, back + 1.12);
        for (const a of [-1, 1]) box(M.cloth, 0x8e2b2b, a * 1.3 - 0.03, a * 1.3 + 0.03, 3.25, 3.6, back, back + 1.1);
        break;
      }
      case 'runner': {
        // Red field, a gold stripe down each side: strips side by side at one height (stacked
        // layers this close fight in the depth buffer and flicker).
        for (const s of [-1, 1]) {
          rug(0x8e2b2b, s * (W / 2), s * (W / 2 - 0.08), back, front, 0.012);
          rug(GOLD, s * (W / 2 - 0.08), s * (W / 2 - 0.14), back, front, 0.012);
        }
        rug(0x8e2b2b, -W / 2 + 0.14, W / 2 - 0.14, back, front, 0.012);
        break;
      }
      case 'bench': {
        for (const a of [-W / 2 + 0.08, W / 2 - 0.08])
          for (const b of [back + 0.08, front - 0.08]) box(M.gilt, GOLD, a - 0.035, a + 0.035, 0, 0.36, b - 0.035, b + 0.035);
        box(M.gilt, GOLD, -W / 2 + 0.03, W / 2 - 0.03, 0.3, 0.38, back + 0.03, front - 0.03);
        box(M.cloth, silk, -W / 2 + 0.05, W / 2 - 0.05, 0.38, 0.5, back + 0.05, front - 0.05);
        break;
      }
      case 'candelabra': {
        // A gilt torchère: tripod foot, baluster shaft, a crown of candles.
        cyl(M.gilt, GOLD, 0, 0, 0.22, 0.12, 0, 0.12, 6);
        cyl(M.gilt, GOLD, 0, 0, 0.05, 0.04, 0.12, 1.45, 6);
        ball(M.gilt, GOLD, 0, 0.6, 0, 0.09);
        ball(M.gilt, GOLD, 0, 1.1, 0, 0.07);
        cyl(M.gilt, GOLD, 0, 0, 0.06, 0.2, 1.45, 1.52, 8);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          candle(Math.cos(a) * 0.16, 1.52, Math.sin(a) * 0.16);
        }
        candle(0, 1.6, 0);
        break;
      }
      case 'orangeTree': {
        // In a white Versailles box.
        foliage(0, 0, 0.62, 1.5, () => {
          box(M.wood, CREAM, -0.3, 0.3, 0.06, 0.62, -0.3, 0.3);
          for (const a of [-0.3, 0.3]) for (const b of [-0.3, 0.3]) box(M.wood, 0x2f4f3a, a - 0.04, a + 0.04, 0, 0.68, b - 0.04, b + 0.04);
          for (const a of [-0.3, 0.3]) for (const b of [-0.3, 0.3]) ball(M.gilt, GOLD, a, 0.72, b, 0.045);
        });
        break;
      }
      case 'diningTable': {
        const L = W - 0.3;
        box(M.wood, WALNUT, -L / 2, L / 2, 0.7, 0.76, -0.55, 0.55);
        box(M.plain, 0xf4f0e6, -L / 2 - 0.02, L / 2 + 0.02, 0.76, 0.775, -0.57, 0.57);
        for (const s of [-1, 1]) box(M.plain, 0xf4f0e6, -L / 2 - 0.02, L / 2 + 0.02, 0.5, 0.775, s * 0.57 - 0.005, s * 0.57 + 0.005);
        for (const a of [-L / 2 + 0.15, L / 2 - 0.15]) for (const b of [-0.4, 0.4]) box(M.wood, WALNUT, a - 0.05, a + 0.05, 0, 0.7, b - 0.05, b + 0.05);
        const seats = Math.max(2, Math.floor((L - 0.2) / 0.7));
        for (let k = 0; k < seats; k++) {
          const u = -L / 2 + 0.1 + (L - 0.2) * ((k + 0.5) / seats);
          for (const s of [-1, 1]) {
            chair(u, s * 0.85, -s, 1.05);
            cyl(M.plain, 0xfafafa, u, s * 0.36, 0.13, 0.13, 0.775, 0.79, 10);
          }
        }
        // Silver candelabra down the middle.
        const n = Math.max(1, Math.round(L / 2.2));
        for (let k = 0; k < n; k++) {
          const u = -L / 2 + L * ((k + 0.5) / n);
          cyl(M.gilt, 0xd8d8d8, u, 0, 0.1, 0.04, 0.775, 1.1, 6);
          for (const a of [-0.15, 0, 0.15]) candle(u + a, 1.1, 0);
          box(M.gilt, 0xd8d8d8, u - 0.17, u + 0.17, 1.06, 1.1, -0.02, 0.02);
        }
        break;
      }
      case 'sideboard':
      case 'commode': {
        const h = it.kind === 'sideboard' ? 0.92 : 0.86;
        for (const a of [-W / 2 + 0.08, W / 2 - 0.08])
          for (const b of [back + 0.08, front - 0.08]) box(M.gilt, GOLD, a - 0.04, a + 0.04, 0, 0.14, b - 0.04, b + 0.04);
        box(M.wood, WALNUT, -W / 2 + 0.04, W / 2 - 0.04, 0.12, h - 0.04, back, front - 0.02);
        // Drawer fronts with gilt pulls.
        const rows = it.kind === 'commode' ? 3 : 2;
        for (let r = 0; r < rows; r++) {
          const y0 = 0.16 + ((h - 0.24) * r) / rows;
          const y1 = 0.16 + ((h - 0.24) * (r + 1)) / rows - 0.03;
          box(M.wood, 0x6a4630, -W / 2 + 0.08, W / 2 - 0.08, y0, y1, front - 0.03, front);
          for (const a of [-W / 4, W / 4]) box(M.gilt, GOLD, a - 0.06, a + 0.06, (y0 + y1) / 2 - 0.015, (y0 + y1) / 2 + 0.015, front, front + 0.02);
        }
        box(M.stone, 0xd8cfc0, -W / 2, W / 2, h - 0.04, h, back, front + 0.02);
        // On top: a clock, a vase, or a pair of candlesticks.
        const top = rng.int(0, 2);
        if (top === 0) {
          box(M.gilt, GOLD, -0.18, 0.18, h, h + 0.42, back + 0.1, back + 0.3);
          cyl(M.plain, 0xf6f0e0, 0, back + 0.305, 0.1, 0.1, h + 0.22, h + 0.225, 10);
        } else if (top === 1) {
          cyl(M.plain, 0xe8eef4, 0, back + 0.25, 0.1, 0.13, h, h + 0.3, 8);
          cyl(M.plain, 0x2b4a7a, 0, back + 0.25, 0.13, 0.07, h + 0.3, h + 0.45, 8);
        } else
          for (const a of [-W / 3, W / 3]) {
            cyl(M.gilt, GOLD, a, back + 0.25, 0.07, 0.025, h, h + 0.3, 6);
            candle(a, h + 0.3, back + 0.25);
          }
        // A gilt mirror over it.
        box(M.gilt, GOLD, -W / 2 + 0.1, W / 2 - 0.1, h + 0.55, h + 1.95, back, back + 0.02);
        box(M.plain, 0xb8c8d0, -W / 2 + 0.18, W / 2 - 0.18, h + 0.63, h + 1.87, back + 0.04, back + 0.05);
        break;
      }
      case 'fireplace': {
        // Marble chimneypiece: jambs, frieze, shelf; dark hearth with andirons; the overmantel mirror.
        box(M.stone, MARBLE, -W / 2, -W / 2 + 0.28, 0, 1.05, back, front);
        box(M.stone, MARBLE, W / 2 - 0.28, W / 2, 0, 1.05, back, front);
        box(M.stone, MARBLE, -W / 2, W / 2, 0.85, 1.1, back, front);
        box(M.stone, MARBLE, -W / 2 - 0.06, W / 2 + 0.06, 1.1, 1.16, back, front + 0.06);
        box(M.plain, 0x1a1614, -W / 2 + 0.28, W / 2 - 0.28, 0, 0.85, back, back + 0.3);
        box(M.stone, 0x9a948a, -W / 2 - 0.1, W / 2 + 0.1, 0, 0.03, front, front + 0.35);
        for (const a of [-0.3, 0.3]) box(M.gilt, GOLD, a - 0.03, a + 0.03, 0, 0.3, back + 0.35, front - 0.05);
        box(M.wood, 0x3a2416, -0.35, 0.35, 0.08, 0.2, back + 0.15, back + 0.3);
        ball(M.glow, 0xff8a30, 0, 0.18, back + 0.25, 0.12, 0.8);
        box(M.gilt, GOLD, -W / 2 + 0.1, W / 2 - 0.1, 1.3, 2.9, back, back + 0.02);
        box(M.plain, 0xb8c8d0, -W / 2 + 0.2, W / 2 - 0.2, 1.4, 2.8, back + 0.04, back + 0.05);
        box(M.gilt, GOLD, -0.12, 0.12, 1.16, 1.46, back + 0.08, back + 0.24);
        break;
      }
      case 'sofaSet': {
        // A canapé against the wall, a marble-topped low table, two fauteuils at its ends.
        sofa(0, back + 0.42, 2.0);
        box(M.gilt, GOLD, -0.5, 0.5, 0, 0.4, back + 1.15, back + 1.65);
        box(M.stone, MARBLE, -0.55, 0.55, 0.4, 0.45, back + 1.1, back + 1.7);
        cyl(M.plain, 0xe8eef4, 0, back + 1.4, 0.06, 0.08, 0.45, 0.62, 6);
        chairSide(-W / 2 + 0.3, back + 1.4, 1);
        chairSide(W / 2 - 0.3, back + 1.4, -1);
        break;
      }
      case 'sofa':
        sofa(0, 0, W - 0.2);
        break;
      case 'armchair':
        chair(0, 0.05, 1, 1.05);
        for (const a of [-0.27, 0.27]) box(M.gilt, GOLD, a - 0.03, a + 0.03, 0.6, 0.66, -0.25, 0.25);
        break;
      case 'harpsichord': {
        // The case runs from the wall out to the keyboard; lid propped open; a stool before it.
        const kv = front - 0.6;
        const tail = back + 0.05;
        for (const [a, b] of [
          [-0.4, kv - 0.1],
          [0.4, kv - 0.1],
          [0.25, tail + 0.15],
        ])
          box(M.gilt, GOLD, a - 0.03, a + 0.03, 0, 0.72, b - 0.03, b + 0.03);
        box(M.wood, 0x2f5d46, -0.45, 0.45, 0.72, 0.95, kv - 0.9, kv);
        box(M.wood, 0x2f5d46, -0.45, 0.2, 0.72, 0.95, tail, kv - 0.9);
        box(M.gilt, GOLD, -0.46, 0.46, 0.94, 0.96, kv - 0.9, kv + 0.01);
        box(M.plain, 0xf2ead8, -0.4, 0.4, 0.8, 0.84, kv, kv + 0.16);
        for (let k = 0; k < 14; k++) box(M.plain, DARK, -0.38 + k * 0.055, -0.36 + k * 0.055, 0.84, 0.86, kv + 0.02, kv + 0.1);
        put(
          M.flat,
          new THREE.PlaneGeometry(0.85, kv - tail)
            .rotateX(-Math.PI / 2)
            .rotateZ(-0.6)
            .translate(-0.1, 1.15, (tail + kv) / 2),
          0xc8a06a,
        );
        box(M.cloth, silk, -0.22, 0.22, 0.45, 0.52, front - 0.4, front - 0.05);
        for (const a of [-0.18, 0.18]) for (const b of [front - 0.36, front - 0.09]) box(M.gilt, GOLD, a - 0.02, a + 0.02, 0, 0.45, b - 0.02, b + 0.02);
        break;
      }
      case 'gameTable': {
        // A card table with four chairs round it.
        box(M.wood, WALNUT, -0.45, 0.45, 0.68, 0.74, -0.45, 0.45);
        box(M.cloth, 0x2f5d46, -0.4, 0.4, 0.74, 0.745, -0.4, 0.4);
        for (const a of [-0.4, 0.4]) for (const b of [-0.4, 0.4]) box(M.gilt, GOLD, a - 0.03, a + 0.03, 0, 0.68, b - 0.03, b + 0.03);
        for (let k = 0; k < 4; k++) box(M.plain, 0xf4efe0, -0.3 + k * 0.12, -0.24 + k * 0.12, 0.745, 0.75, -0.05 + k * 0.03, 0.04 + k * 0.03);
        chair(0, 0.72, -1, 1.0);
        chair(0, -0.72, 1, 1.0);
        chairSide(0.72, 0, -1);
        chairSide(-0.72, 0, 1);
        break;
      }
      case 'chairRow': {
        // Gilt chairs in a row for the audience, facing the front.
        const n = Math.max(2, Math.floor(W / 0.65));
        for (let k = 0; k < n; k++) chair(-W / 2 + (W * (k + 0.5)) / n, 0, 1, 1.0);
        break;
      }
      case 'wallChairs': {
        // A pair of side chairs against the wall, as palace rooms were lined.
        for (const a of [-0.32, 0.32]) chair(a, back + 0.3, 1, 1.05);
        break;
      }
      case 'console': {
        // A gilt console table on scrolled legs, a pier glass above it.
        box(M.stone, 0xd8cfc0, -W / 2, W / 2, 0.82, 0.86, back, front);
        box(M.gilt, GOLD, -W / 2 + 0.03, W / 2 - 0.03, 0.66, 0.82, back, front - 0.03);
        for (const a of [-W / 2 + 0.1, W / 2 - 0.1]) put(M.gilt, new THREE.BoxGeometry(0.06, 0.7, 0.06).rotateX(-0.25).translate(a, 0.33, front - 0.15), GOLD);
        box(M.gilt, GOLD, -W / 2 + 0.08, W / 2 - 0.08, 1.05, 2.75, back, back + 0.02);
        box(M.plain, 0xb8c8d0, -W / 2 + 0.16, W / 2 - 0.16, 1.13, 2.67, back + 0.04, back + 0.05);
        cyl(M.plain, 0xe8eef4, 0, 0, 0.08, 0.11, 0.86, 1.12, 8);
        cyl(M.plain, 0x2b4a7a, 0, 0, 0.11, 0.06, 1.12, 1.24, 8);
        break;
      }
      case 'vase': {
        // A great porcelain vase on a marble pedestal.
        box(M.stone, 0x3c4a40, -0.22, 0.22, 0, 0.9, -0.22, 0.22);
        box(M.stone, MARBLE, -0.25, 0.25, 0.9, 0.95, -0.25, 0.25);
        const blue = rng.chance(0.5) ? 0x2b4a7a : 0xb03a2a;
        cyl(M.plain, 0xf2f0ea, 0, 0, 0.12, 0.2, 0.95, 1.2, 8);
        cyl(M.plain, blue, 0, 0, 0.2, 0.17, 1.2, 1.42, 8);
        cyl(M.plain, 0xf2f0ea, 0, 0, 0.17, 0.08, 1.42, 1.55, 8);
        cyl(M.plain, blue, 0, 0, 0.08, 0.11, 1.55, 1.62, 8);
        break;
      }
      case 'vitrine': {
        // A glazed cabinet of porcelain: plates stood on the shelves, a gilt crest.
        box(M.wood, WALNUT, -W / 2, W / 2, 0, 0.8, back, front);
        box(M.wood, 0x6a4630, -W / 2 + 0.06, W / 2 - 0.06, 0.1, 0.72, front, front + 0.01);
        box(M.wood, WALNUT, -W / 2, W / 2, 0.8, 2.1, back, back + 0.03);
        for (const a of [-W / 2, W / 2 - 0.05]) box(M.wood, WALNUT, a, a + 0.05, 0.8, 2.1, back, front - 0.08);
        for (let k = 0; k < 3; k++) {
          const y = 0.8 + k * 0.42;
          box(M.wood, WALNUT, -W / 2 + 0.05, W / 2 - 0.05, y, y + 0.03, back, front - 0.08);
          for (let j = 0; j < 4; j++) {
            const u = -W / 2 + 0.2 + ((W - 0.4) * j) / 3;
            put(M.plain, new THREE.CylinderGeometry(0.12, 0.12, 0.015, 10).rotateX(Math.PI / 2 - 0.25).translate(u, y + 0.15, back + 0.1), 0xf2f0ea);
            put(M.plain, new THREE.TorusGeometry(0.1, 0.012, 3, 10).rotateX(-0.25).translate(u, y + 0.15, back + 0.11), 0x2b4a7a);
          }
        }
        put(M.glass, new THREE.PlaneGeometry(W - 0.1, 1.27).translate(0, 1.45, front - 0.08), 0xd8e4ea);
        box(M.wood, WALNUT, -W / 2 - 0.03, W / 2 + 0.03, 2.1, 2.22, back, front);
        box(M.gilt, GOLD, -0.25, 0.25, 2.22, 2.42, back + 0.1, back + 0.14);
        break;
      }
      case 'clock': {
        // A longcase clock, 0.4 deep against the wall.
        const front = back + 0.4;
        box(M.wood, WALNUT, -0.27, 0.27, 0, 0.3, back, front);
        box(M.wood, WALNUT, -0.2, 0.2, 0.3, 1.5, back, front - 0.05);
        box(M.gilt, GOLD, -0.06, 0.06, 0.5, 1.2, front - 0.05, front - 0.04);
        box(M.wood, WALNUT, -0.26, 0.26, 1.5, 2.05, back, front);
        put(M.plain, new THREE.CircleGeometry(0.17, 12).translate(0, 1.78, front + 0.015), 0xf6f0e0);
        box(M.plain, DARK, -0.01, 0.01, 1.78, 1.9, front + 0.02, front + 0.025);
        box(M.plain, DARK, -0.01, 0.08, 1.77, 1.79, front + 0.02, front + 0.025);
        box(M.gilt, GOLD, -0.28, 0.28, 2.05, 2.15, back, front + 0.02);
        ball(M.gilt, GOLD, 0, 2.22, 0, 0.07);
        break;
      }
      case 'secretary': {
        // A secrétaire: drawers below, the writing flap let down, a bookcase top; its chair before it.
        box(M.wood, WALNUT, -W / 2, W / 2, 0, 0.75, back, back + 0.5);
        for (let r = 0; r < 3; r++) box(M.wood, 0x6a4630, -W / 2 + 0.06, W / 2 - 0.06, 0.06 + r * 0.23, 0.25 + r * 0.23, back + 0.5, back + 0.51);
        box(M.wood, WALNUT, -W / 2, W / 2, 0.75, 1.05, back, back + 0.4);
        box(M.cloth, 0x2f5d46, -W / 2 + 0.05, W / 2 - 0.05, 0.75, 0.78, back + 0.4, back + 0.75);
        box(M.plain, 0xf4efe0, -0.2, 0.15, 0.78, 0.79, back + 0.45, back + 0.65);
        box(M.wood, WALNUT, -W / 2, W / 2, 1.05, 2.15, back, back + 0.35);
        for (let k = 0; k < 2; k++) books(-W / 2 + 0.06, W / 2 - 0.06, 1.1 + k * 0.5, back + 0.03, back + 0.3, 0.4);
        box(M.gilt, GOLD, -W / 2 - 0.03, W / 2 + 0.03, 2.15, 2.25, back, back + 0.38);
        break;
      }
      case 'cello': {
        // A cello on its stand, a bow across the seat of a chair beside it.
        const body = (y: number, r: number) =>
          put(
            M.wood,
            new THREE.CylinderGeometry(r, r, 0.2, 10)
              .rotateX(Math.PI / 2)
              .scale(1, 1.25, 1)
              .translate(0, y, 0),
            0x8a4a1a,
          );
        body(0.32, 0.2);
        body(0.62, 0.17);
        put(M.wood, new THREE.BoxGeometry(0.2, 0.2, 0.2).translate(0, 0.47, 0), 0x8a4a1a);
        box(M.wood, DARK, -0.03, 0.03, 0.75, 1.25, 0.06, 0.1);
        box(M.wood, DARK, -0.035, 0.035, 1.25, 1.35, 0.04, 0.1);
        cyl(M.plain, 0x9a9a9a, 0, 0, 0.01, 0.01, 0, 0.12, 4);
        box(M.plain, DARK, -0.06, 0.06, 0.4, 0.55, 0.1, 0.11);
        box(M.wood, WALNUT, -0.15, 0.15, 0, 0.05, -0.2, 0.2);
        break;
      }
      case 'squarePiano': {
        // A square piano: a long mahogany case on turned legs, keyboard on the long side, its stool.
        const v1 = back + 0.65;
        for (const a of [-0.75, 0.75]) for (const b of [back + 0.06, v1 - 0.06]) cyl(M.wood, 0x5a2a1a, a, b, 0.035, 0.05, 0, 0.62, 6);
        box(M.wood, 0x5a2a1a, -0.82, 0.82, 0.62, 0.86, back, v1);
        box(M.plain, 0xf2ead8, -0.55, 0.45, 0.78, 0.8, v1 - 0.14, v1 + 0.01);
        for (let k = 0; k < 16; k++) box(M.plain, DARK, -0.53 + k * 0.062, -0.51 + k * 0.062, 0.8, 0.815, v1 - 0.13, v1 - 0.06);
        put(M.wood, new THREE.BoxGeometry(1.6, 0.02, 0.5).rotateX(-0.7).translate(0, 1.0, back + 0.12), 0x5a2a1a);
        box(M.plain, 0xf4efe0, -0.2, 0.2, 0.86, 1.12, v1 - 0.25, v1 - 0.23);
        cyl(M.cloth, silk, -0.05, front - 0.25, 0.2, 0.2, 0.42, 0.5, 8);
        cyl(M.wood, 0x5a2a1a, -0.05, front - 0.25, 0.05, 0.05, 0, 0.42, 6);
        break;
      }
      case 'ensemble': {
        // A string quartet's places: chairs facing the room, a music stand before each, a cello and violins.
        const n = W > 3 ? 4 : 3;
        for (let k = 0; k < n; k++) {
          const u = -W / 2 + (W * (k + 0.5)) / n;
          // Seated in a shallow arc.
          const v = -0.35 - Math.abs(u) * 0.15;
          chair(u, v, 1, 1.0);
          const sv = v + 0.75;
          cyl(M.wood, WALNUT, u, sv, 0.15, 0.03, 0, 0.05, 5);
          cyl(M.wood, WALNUT, u, sv, 0.02, 0.02, 0.05, 1.0, 4);
          put(M.wood, new THREE.BoxGeometry(0.45, 0.32, 0.02).rotateX(0.35).translate(u, 1.1, sv), WALNUT);
          box(M.plain, 0xf4efe0, u - 0.18, u + 0.18, 1.0, 1.22, sv - 0.04, sv - 0.03);
          if (k === n - 1) {
            // The cello stands before its chair, leaning back.
            const g = new THREE.CylinderGeometry(0.18, 0.18, 0.18, 10).rotateX(Math.PI / 2).scale(1, 1.3, 1);
            put(M.wood, g.rotateX(-0.25).translate(u, 0.45, v + 0.35), 0x8a4a1a);
            put(M.wood, new THREE.BoxGeometry(0.05, 0.55, 0.05).rotateX(-0.25).translate(u, 0.95, v + 0.25), DARK);
          } else {
            // A violin and its bow on the seat.
            put(M.wood, new THREE.BoxGeometry(0.2, 0.05, 0.36).translate(u, 0.53, v), 0x9a5a1a);
            box(M.wood, DARK, u - 0.02, u + 0.02, 0.53, 0.56, v + 0.18, v + 0.3);
          }
        }
        break;
      }
      case 'floorCushions': {
        // A low pile of floor cushions against the wall, a bolster behind.
        for (const a of [-0.35, 0.35]) box(M.cloth, rng.pick(TEXTILES), a - 0.32, a + 0.32, 0, 0.16, back + 0.1, front - 0.05);
        put(M.cloth, new THREE.CylinderGeometry(0.12, 0.12, W - 0.1, 8).rotateZ(Math.PI / 2).translate(0, 0.25, back + 0.13), textile);
        box(M.cloth, rng.pick(TEXTILES), -0.2, 0.2, 0.16, 0.26, back + 0.3, back + 0.65);
        break;
      }
      case 'musicians': {
        // A low carpeted dais; cushions for the players with an oud, a qanun, a goblet drum and a ney.
        box(M.wood, CEDAR, -W / 2, W / 2, 0, 0.18, back, front);
        box(M.cloth, textile, -W / 2 + 0.05, W / 2 - 0.05, 0.18, 0.2, back + 0.05, front - 0.05);
        box(M.cloth, 0xc9962a, -W / 2 + 0.05, W / 2 - 0.05, 0.18, 0.205, front - 0.12, front - 0.05);
        const seats = W > 3 ? 4 : 3;
        for (let k = 0; k < seats; k++) {
          const u = -W / 2 + (W * (k + 0.5)) / seats;
          box(M.cloth, rng.pick(TEXTILES), u - 0.28, u + 0.28, 0.2, 0.32, back + 0.25, back + 0.8);
          put(M.cloth, new THREE.BoxGeometry(0.5, 0.4, 0.14).rotateX(-0.2).translate(u, 0.5, back + 0.12), rng.pick(TEXTILES));
          const iv = back + 1.05;
          if (k === 0) {
            // Oud: a round-backed lute lying on the carpet, belly up, neck slanting away from the player.
            const lay = (g: THREE.BufferGeometry, hex: number, m: THREE.Material = M.wood) => put(m, g.rotateY(0.5).translate(u - 0.05, 0, iv - 0.05), hex);
            const bowl = 0.2 + 0.2 * 0.6;
            lay(new THREE.SphereGeometry(0.2, 8, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.25, 0.6, 0.85).translate(-0.1, bowl, 0), 0x9a5a1a);
            lay(
              new THREE.CircleGeometry(0.2, 10)
                .rotateX(-Math.PI / 2)
                .scale(1.25, 1, 0.85)
                .translate(-0.1, bowl + 0.002, 0),
              0xc89a5a,
            );
            lay(new THREE.CircleGeometry(0.035, 6).rotateX(-Math.PI / 2).translate(-0.05, bowl + 0.004, 0), DARK, M.plain);
            lay(new THREE.BoxGeometry(0.24, 0.03, 0.05).translate(0.27, bowl - 0.01, 0), DARK);
            // The pegbox bent back, its tip down on the carpet.
            lay(new THREE.BoxGeometry(0.13, 0.025, 0.045).rotateZ(-0.75).translate(0.43, 0.25, 0), DARK);
          } else if (k === 1) {
            // Qanun: a trapezoid zither lying on the carpet.
            const g = new THREE.CylinderGeometry(0.32, 0.45, 0.06, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.55);
            put(M.wood, g.translate(u, 0.23, iv), 0xa8783a);
            for (let s = 0; s < 6; s++) box(M.plain, 0xe8e0c8, u - 0.3 + s * 0.11, u - 0.29 + s * 0.11, 0.26, 0.265, iv - 0.15, iv + 0.15);
          } else if (k === 2) {
            // Darbuka: a goblet drum.
            cyl(M.tile, 0xffffff, u, iv, 0.05, 0.16, 0.2, 0.42, 8);
            cyl(M.tile, 0xffffff, u, iv, 0.08, 0.05, 0.2, 0.28, 8);
            cyl(M.plain, 0xe8dcc0, u, iv, 0.16, 0.16, 0.42, 0.43, 8);
          } else {
            // Ney: an end-blown reed flute lying on the carpet.
            put(
              M.wood,
              new THREE.CylinderGeometry(0.015, 0.015, 0.65, 5)
                .rotateZ(Math.PI / 2)
                .rotateY(0.3)
                .translate(u, 0.22, iv),
              0xc8a060,
            );
          }
        }
        break;
      }
      case 'lowDesk': {
        // A low writing desk (a sloped writing box on short legs), the scribe's cushion before it.
        const v = back + 0.3;
        for (const a of [-0.38, 0.38]) for (const b of [v - 0.2, v + 0.2]) box(M.wood, CEDAR, a - 0.03, a + 0.03, 0, 0.25, b - 0.03, b + 0.03);
        box(M.wood, CEDAR, -0.45, 0.45, 0.25, 0.32, v - 0.25, v + 0.25);
        put(M.wood, new THREE.BoxGeometry(0.85, 0.03, 0.45).rotateX(0.2).translate(0, 0.36, v), INLAY);
        box(M.plain, 0xf4efe0, -0.2, 0.15, 0.39, 0.4, v - 0.1, v + 0.12);
        cyl(M.gilt, BRASS, 0.3, v - 0.12, 0.04, 0.04, 0.38, 0.45, 6);
        box(M.plain, 0xc8a060, 0.27, 0.28, 0.42, 0.6, v - 0.12, v - 0.11);
        put(M.plain, new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6).rotateZ(Math.PI / 2).translate(-0.3, 0.41, v + 0.15), 0xe8dcc0);
        box(M.cloth, textile, -0.32, 0.32, 0, 0.15, front - 0.62, front - 0.05);
        break;
      }
      case 'harp': {
        box(M.gilt, GOLD, -0.22, 0.22, 0, 0.12, -0.25, 0.25);
        cyl(M.gilt, GOLD, 0, 0.18, 0.05, 0.04, 0.12, 1.75, 6);
        ball(M.gilt, GOLD, 0, 1.8, 0.18, 0.08);
        put(M.wood, new THREE.BoxGeometry(0.2, 1.55, 0.14).rotateX(0.42).translate(0, 0.86, -0.12), 0x8a5a2a);
        put(M.gilt, new THREE.BoxGeometry(0.08, 0.08, 0.62).rotateX(-0.25).translate(0, 1.6, -0.08), GOLD);
        for (let k = 0; k < 6; k++) {
          const v = -0.25 + k * 0.08;
          box(M.plain, 0xe8e0c8, -0.005, 0.005, 0.3 + k * 0.15, 1.55, v, v + 0.008);
        }
        break;
      }
      case 'bookcase': {
        box(M.wood, WALNUT, -W / 2, W / 2, 0, 0.12, back, front);
        box(M.wood, WALNUT, -W / 2, -W / 2 + 0.05, 0, 2.4, back, front);
        box(M.wood, WALNUT, W / 2 - 0.05, W / 2, 0, 2.4, back, front);
        box(M.wood, 0x4a3020, -W / 2, W / 2, 0, 2.4, back, back + 0.02);
        for (let k = 0; k < 5; k++) {
          const y = 0.12 + k * 0.44;
          box(M.wood, WALNUT, -W / 2 + 0.05, W / 2 - 0.05, y, y + 0.03, back, front);
          books(-W / 2 + 0.06, W / 2 - 0.06, y + 0.03, back + 0.03, front - 0.08, 0.36);
        }
        box(M.gilt, GOLD, -W / 2 - 0.04, W / 2 + 0.04, 2.32, 2.36, back, front + 0.04);
        box(M.wood, WALNUT, -W / 2 - 0.04, W / 2 + 0.04, 2.36, 2.5, back, front + 0.04);
        break;
      }
      case 'readingTable': {
        box(M.wood, WALNUT, -0.9, 0.9, 0.72, 0.78, -0.45, 0.45);
        box(M.cloth, 0x2f5d46, -0.8, 0.8, 0.78, 0.785, -0.35, 0.35);
        for (const a of [-0.8, 0.8]) for (const b of [-0.35, 0.35]) box(M.wood, WALNUT, a - 0.04, a + 0.04, 0, 0.72, b - 0.04, b + 0.04);
        for (const s of [-1, 1]) chair(s * 0.35, s * 0.8, -s, 1.0, 0x2f5d46);
        books(-0.5, -0.2, 0.785, -0.1, 0.1, 0.12);
        box(M.plain, 0xf4efe0, 0.1, 0.45, 0.785, 0.8, -0.15, 0.15);
        cyl(M.gilt, GOLD, 0.65, 0, 0.06, 0.02, 0.785, 1.0, 6);
        candle(0.65, 1.0, 0);
        break;
      }
      case 'globe': {
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2;
          put(
            M.wood,
            new THREE.BoxGeometry(0.05, 0.85, 0.05)
              .rotateZ(0.12)
              .rotateY(-a)
              .translate(Math.cos(a) * 0.2, 0.42, Math.sin(a) * 0.2),
            WALNUT,
          );
        }
        put(M.gilt, new THREE.TorusGeometry(0.3, 0.025, 4, 16).rotateX(Math.PI / 2).translate(0, 0.85, 0), GOLD);
        put(M.plain, new THREE.SphereGeometry(0.26, 10, 8).translate(0, 0.9, 0), 0xc8b88a);
        put(M.gilt, new THREE.TorusGeometry(0.28, 0.012, 4, 16).rotateY(Math.PI / 2).translate(0, 0.9, 0), GOLD);
        break;
      }
      case 'bed': {
        // A state bed: tall gilt headboard, posts, a tester with valances; nightstands either side.
        const bw = 1.8;
        const bl = 2.2;
        const v0 = back;
        const v1 = back + bl;
        box(M.wood, WALNUT, -bw / 2, bw / 2, 0.1, 0.4, v0, v1);
        box(M.plain, 0xf4f0e6, -bw / 2 + 0.05, bw / 2 - 0.05, 0.4, 0.62, v0 + 0.05, v1 - 0.03);
        box(M.cloth, silk, -bw / 2 + 0.02, bw / 2 - 0.02, 0.6, 0.66, v0 + 0.7, v1);
        box(M.cloth, silk, -bw / 2 - 0.01, bw / 2 + 0.01, 0.25, 0.66, v1, v1 + 0.02);
        for (const a of [-0.45, 0.45]) box(M.plain, 0xfafafa, a - 0.35, a + 0.35, 0.62, 0.78, v0 + 0.12, v0 + 0.55);
        box(M.gilt, GOLD, -bw / 2, bw / 2, 0.4, 1.9, v0, v0 + 0.08);
        box(M.cloth, silk, -bw / 2 + 0.12, bw / 2 - 0.12, 0.8, 1.75, v0 + 0.08, v0 + 0.1);
        for (const a of [-bw / 2, bw / 2]) for (const b of [v0 + 0.04, v1 - 0.04]) box(M.gilt, GOLD, a - 0.05, a + 0.05, 0, 2.7, b - 0.05, b + 0.05);
        box(M.gilt, GOLD, -bw / 2 - 0.08, bw / 2 + 0.08, 2.7, 2.82, v0 - 0.02, v1 + 0.08);
        box(M.cloth, silk, -bw / 2 - 0.1, bw / 2 + 0.1, 2.4, 2.7, v1 + 0.06, v1 + 0.1);
        for (const s of [-1, 1]) {
          box(M.cloth, silk, s * (bw / 2 + 0.06) - 0.02, s * (bw / 2 + 0.06) + 0.02, 2.4, 2.7, v0, v1 + 0.1);
          // Curtains tied back at the foot posts.
          box(M.cloth, silk, s * (bw / 2) - 0.12, s * (bw / 2) + 0.12, 0.3, 2.4, v1 - 0.12, v1 + 0.04);
          // Nightstand with a candlestick.
          const u = s * (W / 2 - 0.25);
          box(M.wood, WALNUT, u - 0.22, u + 0.22, 0, 0.62, back, back + 0.42);
          box(M.stone, 0xd8cfc0, u - 0.24, u + 0.24, 0.62, 0.66, back, back + 0.44);
          cyl(M.gilt, GOLD, u, back + 0.22, 0.06, 0.02, 0.66, 0.85, 6);
          candle(u, 0.85, back + 0.22);
        }
        break;
      }
      case 'wardrobe': {
        box(M.wood, WALNUT, -W / 2, W / 2, 0.1, 2.2, back, front - 0.02);
        for (const a of [-W / 2 + 0.06, W / 2 - 0.06])
          for (const b of [back + 0.06, front - 0.08]) box(M.wood, WALNUT, a - 0.05, a + 0.05, 0, 0.1, b - 0.05, b + 0.05);
        for (const s of [-1, 1]) {
          const u0 = s < 0 ? -W / 2 + 0.08 : 0.02;
          const u1 = s < 0 ? -0.02 : W / 2 - 0.08;
          box(M.wood, 0x6a4630, u0, u1, 0.2, 2.05, front - 0.02, front);
          box(M.gilt, GOLD, u0 + 0.08, u1 - 0.08, 0.35, 0.39, front, front + 0.01);
          box(M.gilt, GOLD, u0 + 0.08, u1 - 0.08, 1.86, 1.9, front, front + 0.01);
          box(M.gilt, GOLD, s * 0.06 - 0.015, s * 0.06 + 0.015, 1.0, 1.25, front, front + 0.03);
        }
        box(M.wood, WALNUT, -W / 2 - 0.05, W / 2 + 0.05, 2.2, 2.35, back, front + 0.05);
        box(M.gilt, GOLD, -W / 2 - 0.05, W / 2 + 0.05, 2.18, 2.22, back, front + 0.06);
        break;
      }
      case 'chaise': {
        // A chaise longue, its long side along the wall, the raised end to one side.
        for (const a of [-W / 2 + 0.1, W / 2 - 0.1])
          for (const b of [back + 0.1, front - 0.1]) box(M.gilt, GOLD, a - 0.03, a + 0.03, 0, 0.36, b - 0.03, b + 0.03);
        box(M.gilt, GOLD, -W / 2 + 0.04, W / 2 - 0.04, 0.3, 0.38, back + 0.04, front - 0.04);
        box(M.cloth, silk, -W / 2 + 0.06, W / 2 - 0.06, 0.38, 0.5, back + 0.06, front - 0.06);
        const e = rng.chance(0.5) ? 1 : -1;
        box(M.gilt, GOLD, e * (W / 2 - 0.1) - 0.06, e * (W / 2 - 0.1) + 0.06, 0.38, 0.95, back + 0.04, front - 0.04);
        put(M.cloth, new THREE.BoxGeometry(0.12, 0.55, D - 0.16).rotateZ(e * 0.35).translate(e * (W / 2 - 0.3), 0.7, 0), silk);
        box(M.gilt, GOLD, -W / 2 + 0.3, W / 2 - 0.3, 0.38, 0.7, back + 0.04, back + 0.1);
        break;
      }
      case 'screen': {
        // A four-leaf folding screen, zigzag.
        const leaf = W / 4;
        for (let k = 0; k < 4; k++) {
          const u = -W / 2 + leaf * (k + 0.5);
          const turn = k % 2 ? 0.35 : -0.35;
          put(M.gilt, new THREE.BoxGeometry(leaf, 1.7, 0.04).rotateY(turn).translate(u, 0.9, 0), GOLD);
          put(M.cloth, new THREE.BoxGeometry(leaf - 0.1, 1.5, 0.05).rotateY(turn).translate(u, 0.92, 0), silk);
        }
        break;
      }
      case 'desk': {
        // A bureau plat facing the room, its chair between it and the wall.
        const v = front - 0.42;
        box(M.wood, WALNUT, -0.75, 0.75, 0.68, 0.76, v - 0.38, v + 0.38);
        box(M.cloth, 0x2f5d46, -0.65, 0.65, 0.76, 0.765, v - 0.3, v + 0.3);
        box(M.wood, WALNUT, -0.72, 0.72, 0.56, 0.68, v - 0.36, v + 0.36);
        for (const a of [-0.68, 0.68]) for (const b of [v - 0.32, v + 0.32]) box(M.gilt, GOLD, a - 0.035, a + 0.035, 0, 0.56, b - 0.035, b + 0.035);
        chair(0, back + 0.45, 1, 1.05);
        box(M.plain, 0xf4efe0, -0.2, 0.15, 0.765, 0.775, v - 0.15, v + 0.1);
        cyl(M.plain, DARK, 0.35, v - 0.1, 0.04, 0.04, 0.765, 0.83, 6);
        box(M.plain, 0xf0f0f0, 0.36, 0.37, 0.83, 1.0, v - 0.1, v - 0.09);
        cyl(M.gilt, GOLD, -0.55, v - 0.15, 0.06, 0.02, 0.765, 0.95, 6);
        candle(-0.55, 0.95, v - 0.15);
        books(0.45, 0.68, 0.765, v + 0.05, v + 0.3, 0.2);
        break;
      }
      case 'dressingTable': {
        box(M.wood, CREAM, -0.55, 0.55, 0.68, 0.74, back, back + 0.5);
        for (const a of [-0.5, 0.5]) for (const b of [back + 0.05, back + 0.45]) box(M.gilt, GOLD, a - 0.03, a + 0.03, 0, 0.68, b - 0.03, b + 0.03);
        box(M.cloth, 0xf4e8e8, -0.58, 0.58, 0.45, 0.74, back + 0.48, back + 0.5);
        box(M.gilt, GOLD, -0.4, 0.4, 0.8, 1.9, back, back + 0.02);
        put(M.plain, new THREE.CircleGeometry(0.34, 10).scale(1, 1.45, 1).translate(0, 1.35, back + 0.04), 0xb8c8d0);
        cyl(M.plain, 0xe8d8f0, -0.3, back + 0.25, 0.04, 0.05, 0.74, 0.86, 6);
        cyl(M.gilt, GOLD, 0.3, back + 0.25, 0.08, 0.08, 0.74, 0.8, 8);
        cyl(M.cloth, silk, 0, front - 0.25, 0.2, 0.2, 0.3, 0.45, 8);
        for (const a of [-0.13, 0.13])
          for (const b of [-0.13, 0.13]) box(M.gilt, GOLD, a - 0.02, a + 0.02, 0, 0.3, front - 0.25 + b - 0.02, front - 0.25 + b + 0.02);
        break;
      }

      // ==================================================== Nasrid
      case 'takht': {
        // A raised platform under a hanging, spread with a mattress and a row of cushions.
        box(M.wood, CEDAR, -W / 2, W / 2, 0, 0.4, back, front);
        for (let k = 0; k < 6; k++) {
          const u = -W / 2 + 0.15 + ((W - 0.3) * (k + 0.5)) / 6;
          box(M.wood, INLAY, u - 0.2, u + 0.2, 0.08, 0.32, front, front + 0.01);
          box(M.gilt, BRASS, u - 0.04, u + 0.04, 0.16, 0.24, front + 0.01, front + 0.02);
        }
        box(M.gilt, BRASS, -W / 2, W / 2, 0.38, 0.41, front - 0.02, front + 0.01);
        box(M.cloth, textile, -W / 2 + 0.1, W / 2 - 0.1, 0.4, 0.55, back + 0.05, front - 0.1);
        for (let k = 0; k < 5; k++) {
          const u = -W / 2 + 0.3 + ((W - 0.6) * (k + 0.5)) / 5;
          put(M.cloth, new THREE.BoxGeometry(0.55, 0.5, 0.18).rotateX(-0.25).translate(u, 0.82, back + 0.18), rng.pick(TEXTILES));
        }
        for (const s of [-1, 1])
          put(
            M.cloth,
            new THREE.CylinderGeometry(0.14, 0.14, 0.9, 8).rotateX(Math.PI / 2).translate(s * (W / 2 - 0.25), 0.68, back + 0.75),
            rng.pick(TEXTILES),
          );
        // The hanging behind, with a cobalt border.
        box(M.cloth, COBALT, -1.5, 1.5, 0.55, 3.3, back + 0.01, back + 0.03);
        box(M.cloth, textile, -1.35, 1.35, 0.7, 3.15, back + 0.03, back + 0.045);
        box(M.gilt, BRASS, -1.6, 1.6, 3.3, 3.4, back + 0.005, back + 0.08);
        break;
      }
      case 'divan': {
        // A low bench of cushions along the wall: base, mattress, back cushions, bolsters at the ends.
        // Long ones are lived in: cushions of two or three cloths, none quite square to the next,
        // a few throw pillows and a shawl here and there.
        box(M.wood, CEDAR, -W / 2, W / 2, 0, 0.22, back, front);
        box(M.wood, INLAY, -W / 2 + 0.05, W / 2 - 0.05, 0.05, 0.17, front, front + 0.01);
        box(M.cloth, textile, -W / 2 + 0.03, W / 2 - 0.03, 0.22, 0.38, back + 0.02, front - 0.02);
        // A woven valance over the front of the mattress, tassels along its hem.
        box(M.kilim, rng.pick(TEXTILES), -W / 2 + 0.03, W / 2 - 0.03, 0.2, 0.38, front - 0.02, front);
        box(M.cloth, 0xc9962a, -W / 2 + 0.03, W / 2 - 0.03, 0.37, 0.39, front - 0.03, front + 0.005);
        const tassel = rng.chance(0.5) ? 0xc9962a : 0xe8dcc0;
        for (let u = -W / 2 + 0.12; u < W / 2 - 0.08; u += 0.16) box(M.plain, tassel, u - 0.012, u + 0.012, 0.14, 0.2, front + 0.002, front + 0.02);
        const n = Math.max(2, Math.round((W - 0.4) / 0.6));
        const cloths = [textile, rng.pick(TEXTILES), rng.pick(TEXTILES)];
        const span = (W - 0.4) / n;
        for (let k = 0; k < n; k++) {
          const u = -W / 2 + 0.2 + span * (k + 0.5) + rng.range(-0.03, 0.03);
          const hex = rng.chance(0.15) ? rng.pick(TEXTILES) : cloths[k % (W > 3 ? 3 : 2)];
          const m = rng.chance(0.5) ? M.kilim : M.cloth;
          put(
            m,
            new THREE.BoxGeometry(span * rng.range(0.86, 0.95), rng.range(0.42, 0.48), 0.16)
              .rotateX(-0.22 + rng.range(-0.06, 0.05))
              .rotateZ(rng.range(-0.05, 0.05))
              .translate(u, 0.61 + rng.range(-0.02, 0.02), back + 0.13 + rng.range(0, 0.03)),
            hex,
          );
          // Now and then a small pillow propped before it, set at a slant.
          if (rng.chance(0.3))
            put(
              M.kilim,
              new THREE.BoxGeometry(0.3, 0.28, 0.1)
                .rotateZ(rng.range(-0.35, 0.35))
                .rotateX(-0.35)
                .rotateY(rng.range(-0.25, 0.25))
                .translate(u + rng.range(-0.12, 0.12), 0.52, back + 0.3),
              rng.pick(TEXTILES),
            );
        }
        // A shawl thrown over the seat, hanging over its front.
        if (W > 2 && rng.chance(0.5)) {
          const u = rng.range(-W / 2 + 0.6, W / 2 - 0.6);
          const hex = rng.pick(TEXTILES);
          box(M.kilim, hex, u - 0.3, u + 0.3, 0.38, 0.395, back + 0.35, front - 0.02);
          box(M.kilim, hex, u - 0.3, u + 0.3, 0.2, 0.395, front, front + 0.012);
        }
        const bolster = rng.pick(TEXTILES);
        for (const s of [-1, 1])
          put(M.cloth, new THREE.CylinderGeometry(0.12, 0.12, D - 0.2, 8).rotateX(Math.PI / 2).translate(s * (W / 2 - 0.15), 0.5, 0.02), bolster);
        break;
      }
      case 'trayTable': {
        // A brass tray on a folding cedar stand, a coffee pot and cups on it.
        for (const s of [-1, 1]) put(M.wood, new THREE.BoxGeometry(0.06, 0.55, 0.5).rotateZ(s * 0.5).translate(0, 0.25, 0), CEDAR);
        for (const s of [-1, 1]) put(M.wood, new THREE.BoxGeometry(0.5, 0.55, 0.06).rotateX(s * 0.5).translate(0, 0.25, 0), CEDAR);
        cyl(M.gilt, BRASS, 0, 0, 0.42, 0.45, 0.48, 0.52, 12);
        cyl(M.gilt, BRASS, 0.1, -0.08, 0.08, 0.05, 0.52, 0.72, 8);
        put(M.gilt, new THREE.ConeGeometry(0.06, 0.08, 8).translate(0.1, 0.76, -0.08), BRASS);
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + 0.4;
          cyl(M.plain, 0xf2ead8, Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0.03, 0.04, 0.52, 0.58, 6);
        }
        break;
      }
      case 'fountain': {
        // A low octagonal marble basin in the floor, a fluted bowl on a column, a jet.
        cyl(M.stone, MARBLE, 0, 0, 1.0, 0.98, 0, 0.32, 8);
        cyl(M.plain, 0x3f7f9f, 0, 0, 0.88, 0.88, 0.32, 0.33, 8);
        cyl(M.tile, 0xffffff, 0, 0, 1.03, 1.03, 0, 0.08, 8);
        cyl(M.stone, MARBLE, 0, 0, 0.12, 0.09, 0.33, 0.8, 8);
        cyl(M.stone, MARBLE, 0, 0, 0.18, 0.4, 0.8, 0.92, 12);
        cyl(M.plain, 0x4f8fb0, 0, 0, 0.36, 0.36, 0.92, 0.925, 12);
        cyl(M.glow, 0xdff2ff, 0, 0, 0.025, 0.012, 0.92, 1.35, 4);
        break;
      }
      case 'citrus': {
        // In a glazed pot.
        foliage(0, 0, 0.55, 1.4, () => {
          cyl(M.tile, 0xffffff, 0, 0, 0.22, 0.3, 0, 0.5, 8);
          cyl(M.plain, COBALT, 0, 0, 0.3, 0.32, 0.5, 0.56, 8);
        });
        break;
      }
      case 'lampStand': {
        // A tall brass candlestand (shamadan) carrying a pierced lantern.
        cyl(M.gilt, BRASS, 0, 0, 0.22, 0.1, 0, 0.1, 8);
        cyl(M.gilt, BRASS, 0, 0, 0.04, 0.035, 0.1, 1.3, 6);
        ball(M.gilt, BRASS, 0, 0.5, 0, 0.08, 0.8);
        ball(M.gilt, BRASS, 0, 0.95, 0, 0.06, 0.8);
        cyl(M.gilt, BRASS, 0, 0, 0.05, 0.14, 1.3, 1.34, 8);
        put(M.gilt, new THREE.CylinderGeometry(0.1, 0.12, 0.26, 6, 1, true).translate(0, 1.47, 0), BRASS);
        cyl(M.glow, 0xffd890, 0, 0, 0.08, 0.08, 1.36, 1.58, 6);
        put(M.gilt, new THREE.ConeGeometry(0.13, 0.16, 6).translate(0, 1.68, 0), BRASS);
        break;
      }
      case 'brazier': {
        // A brass mangal: three legs, the bowl of embers, a domed pierced lid.
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2;
          box(M.gilt, BRASS, Math.cos(a) * 0.2 - 0.025, Math.cos(a) * 0.2 + 0.025, 0, 0.3, Math.sin(a) * 0.2 - 0.025, Math.sin(a) * 0.2 + 0.025);
        }
        cyl(M.gilt, BRASS, 0, 0, 0.18, 0.3, 0.28, 0.48, 10);
        cyl(M.gilt, BRASS, 0, 0, 0.33, 0.33, 0.46, 0.5, 10);
        ball(M.glow, 0xff7a20, 0, 0.5, 0, 0.2, 0.25);
        put(M.gilt, new THREE.SphereGeometry(0.24, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.52, 0), BRASS);
        ball(M.gilt, BRASS, 0, 0.8, 0, 0.05, 1.4);
        break;
      }
      case 'chest': {
        // A cedar chest with inlaid panels and brass straps, on bracket feet.
        for (const a of [-W / 2 + 0.06, W / 2 - 0.06])
          for (const b of [back + 0.06, front - 0.06]) box(M.wood, CEDAR, a - 0.05, a + 0.05, 0, 0.08, b - 0.05, b + 0.05);
        box(M.wood, CEDAR, -W / 2, W / 2, 0.08, 0.6, back, front);
        for (const a of [-W / 4, W / 4]) box(M.wood, INLAY, a - W / 6, a + W / 6, 0.18, 0.5, front, front + 0.01);
        for (const a of [-W / 2 + 0.12, 0, W / 2 - 0.12]) box(M.gilt, BRASS, a - 0.03, a + 0.03, 0.08, 0.62, back - 0.005, front + 0.015);
        box(M.gilt, BRASS, -0.06, 0.06, 0.44, 0.54, front + 0.01, front + 0.03);
        box(M.cloth, textile, -W / 2 + 0.1, W / 2 - 0.1, 0.6, 0.62, back + 0.05, front - 0.05);
        break;
      }
      case 'sofra': {
        // A wide brass tray on a low stand, dishes on it, floor cushions round it.
        cyl(M.wood, CEDAR, 0, 0, 0.35, 0.3, 0, 0.3, 8);
        cyl(M.gilt, BRASS, 0, 0, 0.7, 0.72, 0.3, 0.34, 14);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          cyl(M.plain, k % 2 ? 0x2b5f8a : 0xf2ead8, Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0.06, 0.12, 0.34, 0.42, 8);
        }
        cyl(M.plain, 0x2b5f8a, 0, 0, 0.1, 0.2, 0.34, 0.46, 10);
        ball(M.plain, 0xd8a050, 0, 0.47, 0, 0.12, 0.5);
        const seats = 7;
        for (let k = 0; k < seats; k++) {
          const a = (k / seats) * Math.PI * 2;
          put(M.cloth, new THREE.BoxGeometry(0.5, 0.14, 0.5).rotateY(-a).translate(Math.cos(a) * 1.05, 0.07, Math.sin(a) * 1.05), rng.pick(TEXTILES));
        }
        break;
      }
      case 'cupboard': {
        // A carved cedar book cupboard: closed below, open shelves under an arched head above.
        box(M.wood, CEDAR, -W / 2, W / 2, 0, 2.15, back, back + 0.03);
        box(M.wood, CEDAR, -W / 2, -W / 2 + 0.06, 0, 2.15, back, front);
        box(M.wood, CEDAR, W / 2 - 0.06, W / 2, 0, 2.15, back, front);
        box(M.wood, CEDAR, -W / 2, W / 2, 0, 0.95, back, front - 0.02);
        for (const s of [-1, 1]) {
          const u = (s * W) / 4;
          box(M.wood, INLAY, u - W / 4 + 0.08, u + W / 4 - 0.08, 0.12, 0.85, front - 0.02, front);
          put(M.wood, new THREE.BoxGeometry(0.22, 0.22, 0.02).rotateZ(Math.PI / 4).translate(u, 0.5, front + 0.015), CEDAR);
          box(M.gilt, BRASS, s * 0.05 - 0.015, s * 0.05 + 0.015, 0.45, 0.6, front, front + 0.03);
        }
        for (let k = 0; k < 2; k++) {
          const y = 0.95 + k * 0.45;
          box(M.wood, CEDAR, -W / 2 + 0.06, W / 2 - 0.06, y, y + 0.03, back, front);
          books(-W / 2 + 0.08, W / 2 - 0.08, y + 0.03, back + 0.04, front - 0.08, 0.32);
        }
        box(M.wood, CEDAR, -W / 2 + 0.06, W / 2 - 0.06, 1.85, 1.88, back, front);
        put(M.wood, new THREE.CircleGeometry(W / 2 - 0.08, 8, 0, Math.PI).translate(0, 1.88, front - 0.01), INLAY);
        box(M.wood, CEDAR, -W / 2 - 0.04, W / 2 + 0.04, 2.15, 2.25, back, front + 0.04);
        for (let k = 0; k < 7; k++) {
          const u = -W / 2 + ((W + 0.08) * (k + 0.5)) / 7 - 0.04;
          put(M.wood, new THREE.ConeGeometry(0.06, 0.14, 4).translate(u, 2.32, front - 0.02), CEDAR);
        }
        break;
      }
      case 'readingStand': {
        // A rahle (folding book rest) on the floor with an open book, the reader's cushion before it.
        const v = back + 0.35;
        for (const s of [-1, 1]) put(M.wood, new THREE.BoxGeometry(0.42, 0.04, 0.48).rotateX(s * 0.75).translate(0, 0.2, v + s * 0.08), CEDAR);
        for (const s of [-1, 1])
          put(
            M.plain,
            new THREE.BoxGeometry(0.2, 0.02, 0.28)
              .rotateX(-0.75)
              .rotateY(0)
              .translate(s * 0.1, 0.31, v + 0.1),
            0xf4efe0,
          );
        box(M.plain, 0x6a2a22, -0.2, 0.2, 0.3, 0.31, v + 0.02, v + 0.2);
        box(M.cloth, textile, -0.35, 0.35, 0, 0.16, front - 0.7, front - 0.05);
        box(M.cloth, 0xc9962a, -0.36, 0.36, 0.06, 0.1, front - 0.71, front - 0.04);
        break;
      }
      case 'kursi': {
        // A hexagonal inlaid stand with a great book on it.
        cyl(M.wood, CEDAR, 0, 0, 0.27, 0.24, 0, 0.75, 6);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
          put(M.wood, new THREE.PlaneGeometry(0.16, 0.5).rotateY(Math.PI / 2 - a).translate(Math.cos(a) * 0.236, 0.38, Math.sin(a) * 0.236), INLAY);
        }
        cyl(M.wood, CEDAR, 0, 0, 0.3, 0.3, 0.75, 0.8, 6);
        box(M.plain, 0x2f5d46, -0.18, 0.18, 0.8, 0.88, -0.13, 0.13);
        box(M.gilt, BRASS, -0.06, 0.06, 0.88, 0.885, -0.06, 0.06);
        break;
      }
      case 'lowBed': {
        // A low cedar platform, a thick mattress and quilt, bolster and pillows at the head.
        box(M.wood, CEDAR, -W / 2, W / 2, 0, 0.22, back, front);
        box(M.wood, INLAY, -W / 2 + 0.1, W / 2 - 0.1, 0.05, 0.17, front, front + 0.01);
        box(M.plain, 0xf2ead8, -W / 2 + 0.05, W / 2 - 0.05, 0.22, 0.4, back + 0.05, front - 0.05);
        box(M.cloth, textile, -W / 2 + 0.02, W / 2 - 0.02, 0.38, 0.44, back + 0.6, front - 0.02);
        box(M.cloth, 0xc9962a, -W / 2 + 0.02, W / 2 - 0.02, 0.2, 0.44, front - 0.04, front - 0.02);
        put(M.cloth, new THREE.CylinderGeometry(0.13, 0.13, W - 0.2, 8).rotateZ(Math.PI / 2).translate(0, 0.52, back + 0.2), rng.pick(TEXTILES));
        for (const a of [-0.45, 0.45]) box(M.plain, 0xfafafa, a - 0.3, a + 0.3, 0.4, 0.52, back + 0.3, back + 0.6);
        // A textile hung on the wall over the head.
        box(M.cloth, rng.pick(TEXTILES), -W / 2 + 0.1, W / 2 - 0.1, 0.6, 2.2, back + 0.01, back + 0.03);
        break;
      }
      case 'ewerStand': {
        // A basin and ewer on a low cedar stand, for washing hands.
        cyl(M.wood, CEDAR, 0, 0, 0.24, 0.2, 0, 0.45, 6);
        cyl(M.gilt, BRASS, 0, 0, 0.14, 0.26, 0.45, 0.55, 10);
        cyl(M.gilt, BRASS, 0, 0, 0.1, 0.1, 0.55, 0.6, 8);
        cyl(M.gilt, BRASS, 0, 0, 0.1, 0.05, 0.6, 0.82, 8);
        put(M.gilt, new THREE.BoxGeometry(0.03, 0.03, 0.2).rotateX(0.6).translate(0, 0.74, 0.1), BRASS);
        break;
      }
      case 'prayerRug': {
        const base = rng.pick(TEXTILES);
        // Border, band and field side by side at one height (no stacked layers to flicker).
        const band = rng.pick([0xe8dcc0, 0xc9962a, COBALT]);
        frame(base, -W / 2, W / 2, back, front, 0.07);
        frame(band, -W / 2 + 0.07, W / 2 - 0.07, back + 0.07, front - 0.07, 0.05);
        rug(base, -W / 2 + 0.12, W / 2 - 0.12, back + 0.12, front - 0.35, 0.012);
        rug(band, -W / 2 + 0.12, W / 2 - 0.12, front - 0.35, front - 0.12, 0.012);
        // The niche at the head, pointing towards the qibla (the piece's back).
        put(
          M.flat,
          new THREE.CircleGeometry(W / 2 - 0.12, 6, 0, Math.PI)
            .rotateX(-Math.PI / 2)
            .rotateY(Math.PI)
            .translate(0, 0.016, back + 0.48),
          base,
        );
        break;
      }
    }

    function sofa(u: number, v: number, L: number) {
      // A canapé: gilt frame, a long seat, an upholstered back, scrolled arms.
      for (const a of [-L / 2 + 0.06, L / 2 - 0.06])
        for (const b of [v - 0.32, v + 0.32]) box(M.gilt, GOLD, u + a - 0.03, u + a + 0.03, 0, 0.36, b - 0.03, b + 0.03);
      box(M.gilt, GOLD, u - L / 2, u + L / 2, 0.3, 0.38, v - 0.36, v + 0.36);
      box(M.cloth, silk, u - L / 2 + 0.06, u + L / 2 - 0.06, 0.38, 0.52, v - 0.3, v + 0.36);
      box(M.gilt, GOLD, u - L / 2, u + L / 2, 0.38, 1.05, v - 0.38, v - 0.3);
      box(M.cloth, silk, u - L / 2 + 0.1, u + L / 2 - 0.1, 0.5, 0.98, v - 0.3, v - 0.27);
      for (const s of [-1, 1]) {
        box(M.gilt, GOLD, u + s * (L / 2 - 0.05) - 0.05, u + s * (L / 2 - 0.05) + 0.05, 0.38, 0.72, v - 0.3, v + 0.34);
        box(M.cloth, silk, u + s * (L / 2 - 0.12) - 0.03, u + s * (L / 2 - 0.12) + 0.03, 0.5, 0.68, v - 0.28, v + 0.3);
      }
    }
  }
  batch.flush();
}
