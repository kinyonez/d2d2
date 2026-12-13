import * as THREE from 'three';
import { Rng } from '../core/rng';
import { COLUMN, DESK_H, OFFICE_WALL, PANEL_T, cubeRect, cubeToWorld, type Cubicle, type OfficeExtra, type OfficeItem } from '../gen/office';
import type { Rect, StageLayout, Vec2 } from '../gen/types';
import { Batch } from './batch';
import type { CatSpot } from './catSpot';
import { canvasTexture, crtScreen } from './hotelTextures';
import type { BuiltLevel } from './level';
import { decal, makeTexture, type Ps1Texture } from './ps1';

/**
 * Office (gen/office.ts) in 3D: a 1990s American open-plan floor. Fabric partitions with dark
 * (or light) trim, white laminate desks, beige CRT PCs on desktop cases, desk phones, overhead bins
 * of binders, side wagons and red task chairs; grey-blue carpet, a lay-in tile ceiling with
 * fluorescent troffers, square columns, and along the south side a curtain wall with venetian
 * blinds half down over a daytime city.
 */

interface Palette {
  panel: number;
  /** A band low on the panels (the mint of the light scheme); null = none. */
  band: number | null;
  trim: number;
  desk: number;
  deskEdge: number;
  carpet: number;
  wall: number;
  chair: number;
}

const PALETTES: Palette[] = [
  { panel: 0x56707a, band: null, trim: 0x1f2326, desk: 0xe9e7e1, deskEdge: 0x2a2d30, carpet: 0x5c6472, wall: 0xc9ccc8, chair: 0xa4362c },
  { panel: 0xdcdcd6, band: 0x9cc2b4, trim: 0xbfc2c0, desk: 0xd9d6cc, deskEdge: 0x8a8a86, carpet: 0x6a6e74, wall: 0xdcdad2, chair: 0xb0263a },
];

const BEIGE = 0xd8d0b8;
const BINDERS = [0x2b4a8a, 0x8a2b2b, 0x2b6a44, 0x222222, 0xd8c04a, 0xe8e4da];

function box(r: Rect, y0: number, y1: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(Math.max(0.001, r.x1 - r.x0), y1 - y0, Math.max(0.001, r.z1 - r.z0)).translate((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2);
}

/** Plane w × h centred at (c, y), facing `dir`. */
function plane(c: Vec2, y: number, dir: Vec2, w: number, h: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(w, h).rotateY(Math.atan2(dir.x, dir.z)).translate(c.x, y, c.z);
}

function carpetTex(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(
    32,
    32,
    (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 32, 32);
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle = rng.pick(['#e4e6ec', '#f4f4f8', '#d8dce4', '#ece6ee']);
        ctx.fillRect(rng.int(0, 31), rng.int(0, 31), 1, 1);
      }
    },
    true,
  );
}

/** Lay-in ceiling: 0.6 m tiles in a white grid, a 1.2 × 0.6 troffer drawn on some (repeat 2.4 m). */
function ceilingTex(): THREE.CanvasTexture {
  return canvasTexture(
    32,
    32,
    (ctx) => {
      ctx.fillStyle = '#e8e6e0';
      ctx.fillRect(0, 0, 32, 32);
      ctx.fillStyle = '#d6d4ce';
      for (let i = 0; i < 40; i++) ctx.fillRect((i * 7) % 32, (i * 13) % 32, 1, 1);
      ctx.fillStyle = '#b8b8b4';
      for (let k = 0; k < 32; k += 8) {
        ctx.fillRect(k, 0, 1, 32);
        ctx.fillRect(0, k, 32, 1);
      }
    },
    true,
  );
}

/** Fabric of the partitions: a fine weave. */
function fabricTex(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(
    16,
    16,
    (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 16, 16);
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) if ((x + y) % 2 === 0 || rng.chance(0.15)) (ctx.fillStyle = rng.chance(0.5) ? '#e6e6e6' : '#efefef'), ctx.fillRect(x, y, 1, 1);
    },
    true,
  );
}

/** Venetian blinds, seen from inside: slats over a bright sky. */
function blindsTex(): THREE.CanvasTexture {
  return canvasTexture(16, 32, (ctx) => {
    for (let y = 0; y < 32; y++) {
      ctx.fillStyle = y % 2 === 0 ? '#e8e8e2' : '#bfc3c2';
      ctx.fillRect(0, y, 16, 1);
    }
  });
}

/** A daytime city through the windows: sky, hazy towers, a band of nearer roofs. */
function cityTex(seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed);
  return canvasTexture(256, 64, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, '#8fb6dc');
    g.addColorStop(1, '#dfe8ee');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 64);
    for (const [far, base, tone] of [
      [true, 40, ['#a9b4c0', '#b6c0ca', '#9eaab8']],
      [false, 50, ['#7c8592', '#8b8478', '#6e7884', '#9a9286']],
    ] as const) {
      for (let x = 0; x < 256; ) {
        const w = rng.int(6, far ? 18 : 14);
        const h = rng.int(far ? 10 : 6, far ? 34 : 22);
        ctx.fillStyle = rng.pick([...tone]);
        ctx.fillRect(x, base - h, w, 64);
        // Window rows.
        ctx.fillStyle = far ? 'rgba(220,230,240,0.35)' : 'rgba(40,50,60,0.35)';
        for (let y = base - h + 2; y < 64; y += 3) ctx.fillRect(x + 1, y, w - 2, 1);
        x += w + rng.int(0, 3);
      }
    }
  });
}

export function buildOffice(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as OfficeExtra;
  const p = extra.params;
  const H = p.height;
  const PH = p.partition;
  const pal = PALETTES[extra.palette] ?? PALETTES[0];
  const b = layout.bounds;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const batch = new Batch(group, track);
  const rng = new Rng(layout.seed).fork('office3d');

  const textured = (m: THREE.MeshLambertMaterial, tex: Ps1Texture) => ((m.userData.ps1 = tex), track(m));
  const paint = track(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const paintDecal = decal(track(new THREE.MeshLambertMaterial({ vertexColors: true })));
  // Lamps laid on the ceiling: drawn as decals so vertex snapping doesn't sink them into it.
  const glow = decal(track(new THREE.MeshBasicMaterial({ vertexColors: true })), 2);
  const fabric = textured(new THREE.MeshLambertMaterial({ vertexColors: true }), { map: track(fabricTex(layout.seed)), size: 0.3 });
  const plaster = track(makeTexture('paint', layout.seed + 3));
  const wallMat = textured(new THREE.MeshLambertMaterial({ color: pal.wall }), { map: plaster, size: 2.5 });
  const screens = [0, 1, 2, 3].map((i) => decal(track(new THREE.MeshBasicMaterial({ map: track(crtScreen(layout.seed * 7 + i)) }))));

  // ---------------------------------------------------------------- shell
  const W = b.x1;
  const D = b.z1;
  const wz = extra.windowZ;
  // North, east and west walls; the south wall is glass from a low sill to the ceiling.
  batch.add(wallMat, box({ x0: 0, z0: 0, x1: W, z1: OFFICE_WALL }, 0, H));
  batch.add(wallMat, box({ x0: 0, z0: 0, x1: OFFICE_WALL, z1: D }, 0, H));
  batch.add(wallMat, box({ x0: W - OFFICE_WALL, z0: 0, x1: W, z1: D }, 0, H));
  const SILL = 0.45;
  batch.add(wallMat, box({ x0: 0, z0: wz, x1: W, z1: D }, 0, SILL));
  batch.add(paint, box({ x0: OFFICE_WALL, z0: wz - 0.12, x1: W - OFFICE_WALL, z1: wz }, SILL - 0.04, SILL), 0x9a9c9a);
  // Skirting (vinyl cove base).
  for (const r of [
    { x0: OFFICE_WALL, z0: OFFICE_WALL, x1: W - OFFICE_WALL, z1: OFFICE_WALL + 0.012 },
    { x0: OFFICE_WALL, z0: OFFICE_WALL, x1: OFFICE_WALL + 0.012, z1: wz },
    { x0: W - OFFICE_WALL - 0.012, z0: OFFICE_WALL, x1: W - OFFICE_WALL, z1: wz },
  ])
    batch.add(paintDecal, box(r, 0, 0.1), 0x34363a);

  // Floor and ceiling.
  const carpet = textured(new THREE.MeshLambertMaterial({ color: pal.carpet }), { map: track(carpetTex(layout.seed)), size: 0.8 });
  batch.add(carpet, new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2).translate(W / 2, 0, D / 2));
  const ceil = textured(new THREE.MeshLambertMaterial({ color: 0xf0eee8, emissive: 0x8c8c88 }), { map: track(ceilingTex()), size: 2.4 });
  // Left as one polygon: split into tiles, the affine warp bends the grid lines into waves.
  ceil.userData.ps1Whole = true;
  batch.add(ceil, new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2).translate(W / 2, H, D / 2));
  // Fluorescent troffers: 1.2 × 0.6 m on a 2.4 m grid, over the aisles and the cubicles alike.
  for (let x = OFFICE_WALL + 1.2; x < W - OFFICE_WALL - 0.6; x += 2.4)
    for (let z = OFFICE_WALL + 1.2; z < wz - 0.4; z += 2.4) {
      batch.add(glow, new THREE.PlaneGeometry(1.16, 0.56).rotateX(Math.PI / 2).translate(x, H - 0.01, z), 0xfbfbf4);
      for (const o of [-0.19, 0, 0.19]) batch.add(glow, new THREE.PlaneGeometry(1.1, 0.03).rotateX(Math.PI / 2).translate(x, H - 0.02, z + o), 0xd8dcd8);
    }

  // Curtain wall: mullions, glass onto the city, blinds lowered to different heights.
  const city = track(new THREE.MeshBasicMaterial({ map: track(cityTex(layout.seed)) }));
  // Facing north, towards the room.
  group.add(new THREE.Mesh(track(new THREE.PlaneGeometry(W + 60, 26).rotateY(Math.PI).translate(W / 2, 6, D + 18)), city));
  group.add(new THREE.Mesh(track(new THREE.PlaneGeometry(W + 80, 80).rotateX(-Math.PI / 2).translate(W / 2, -8, D + 40)), track(new THREE.MeshBasicMaterial({ color: 0x8a8e88 }))));
  const blinds = decal(track(new THREE.MeshLambertMaterial({ map: track(blindsTex()), emissive: 0x6c6c66, side: THREE.DoubleSide })));
  const MULL = 1.5;
  const bays = Math.round((W - 2 * OFFICE_WALL) / MULL);
  const bw = (W - 2 * OFFICE_WALL) / bays;
  for (let k = 0; k <= bays; k++) {
    const x = OFFICE_WALL + k * bw;
    batch.add(paint, box({ x0: x - 0.04, z0: wz, x1: x + 0.04, z1: wz + 0.12 }, SILL, H), 0x2c2e30);
  }
  batch.add(paint, box({ x0: OFFICE_WALL, z0: wz, x1: W - OFFICE_WALL, z1: wz + 0.12 }, H - 0.12, H), 0x2c2e30);
  for (let k = 0; k < bays; k++) {
    const x = OFFICE_WALL + (k + 0.5) * bw;
    const drop = rng.pick([0.35, 0.6, 0.6, 0.9, 1.3, 1.6]);
    const top = H - 0.14;
    batch.add(blinds, plane({ x, z: wz + 0.02 }, top - drop / 2, { x: 0, z: -1 }, bw - 0.1, drop));
    batch.add(paint, box({ x0: x - bw / 2 + 0.05, z0: wz + 0.005, x1: x + bw / 2 - 0.05, z1: wz + 0.05 }, top - drop - 0.03, top - drop), 0xd8d8d0);
    batch.add(paint, box({ x0: x - bw / 2 + 0.05, z0: wz + 0.005, x1: x + bw / 2 - 0.05, z1: wz + 0.06 }, top - 0.08, top), 0xd8d8d0);
  }

  // Columns: square, with a vinyl base.
  for (const c of extra.columns) {
    const r = { x0: c.x - COLUMN / 2, z0: c.z - COLUMN / 2, x1: c.x + COLUMN / 2, z1: c.z + COLUMN / 2 };
    batch.add(wallMat, box(r, 0, H));
    batch.add(paint, box({ x0: r.x0 - 0.01, z0: r.z0 - 0.01, x1: r.x1 + 0.01, z1: r.z1 + 0.01 }, 0, 0.1), 0x34363a);
  }

  // ---------------------------------------------------------------- partitions
  const T = PANEL_T / 2;
  for (const { a, b: e } of extra.partitions) {
    const r = { x0: Math.min(a.x, e.x) - T, z0: Math.min(a.z, e.z) - T, x1: Math.max(a.x, e.x) + T, z1: Math.max(a.z, e.z) + T };
    // Fabric panel on a dark base rail, a capped top; posts at the ends.
    // A band is its own slice of the panel, flush with it: laid 4 mm proud it z-fought the panel under the vertex snap.
    if (pal.band === null) batch.add(fabric, box(r, 0.08, PH - 0.05), pal.panel);
    else {
      batch.add(fabric, box(r, 0.08, 0.5), pal.panel);
      batch.add(fabric, box(r, 0.5, 0.95), pal.band);
      batch.add(fabric, box(r, 0.95, PH - 0.05), pal.panel);
    }
    batch.add(paint, box({ x0: r.x0 - 0.005, z0: r.z0 - 0.005, x1: r.x1 + 0.005, z1: r.z1 + 0.005 }, 0, 0.08), pal.trim);
    batch.add(paint, box({ x0: r.x0 - 0.012, z0: r.z0 - 0.012, x1: r.x1 + 0.012, z1: r.z1 + 0.012 }, PH - 0.05, PH), pal.trim);
    for (const q of [a, e]) batch.add(paint, box({ x0: q.x - 0.04, z0: q.z - 0.04, x1: q.x + 0.04, z1: q.z + 0.04 }, 0, PH + 0.01), pal.trim);
  }

  // ---------------------------------------------------------------- cubicles
  const keyRegions = new Set(layout.markers.keys.map((k) => k.regionId));
  const catSpot = layout.extra.catSpot as CatSpot | undefined;
  for (const c of extra.cubicles) furnish(c);

  function furnish(c: Cubicle) {
    const rr = new Rng(c.seed);
    const R = (it: OfficeItem, du0 = 0, du1 = 0, dv0 = 0, dv1 = 0) => cubeRect(c, it.u0 + du0, it.u1 + du1, it.v0 + dv0, it.v1 + dv1);
    // The wall an item stands against, and which way its front looks: towards the free floor.
    const facing = (it: OfficeItem): Vec2 => (it.face === 'u' ? { x: c.su, z: 0 } : { x: 0, z: c.sv });
    for (const it of c.items) {
      const r = R(it);
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      switch (it.kind) {
        case 'desk': {
          batch.add(paint, box(r, DESK_H - 0.035, DESK_H), pal.desk);
          batch.add(paint, box({ x0: r.x0 - 0.008, z0: r.z0 - 0.008, x1: r.x1 + 0.008, z1: r.z1 + 0.008 }, DESK_H - 0.04, DESK_H - 0.02), pal.deskEdge);
          // Modesty panel against the partition.
          const back = R(it, 0, 0, 0, 0);
          const alongU = r.x1 - r.x0 > r.z1 - r.z0;
          const bp = alongU
            ? { x0: back.x0, x1: back.x1, z0: c.sv > 0 ? back.z0 : back.z1 - 0.03, z1: c.sv > 0 ? back.z0 + 0.03 : back.z1 }
            : { z0: back.z0, z1: back.z1, x0: c.su > 0 ? back.x0 : back.x1 - 0.03, x1: c.su > 0 ? back.x0 + 0.03 : back.x1 };
          batch.add(paint, box(bp, 0.1, DESK_H - 0.04), pal.trim);
          break;
        }
        case 'pc': {
          const f = facing(it);
          const t = { x: -f.z, z: f.x };
          const at = (along: number, out: number) => ({ x: cx + t.x * along + f.x * out, z: cz + t.z * along + f.z * out });
          const sq = (p: Vec2, hw: number, hd: number): Rect => ({ x0: p.x - Math.abs(t.x * hw + f.x * hd), x1: p.x + Math.abs(t.x * hw + f.x * hd), z0: p.z - Math.abs(t.z * hw + f.z * hd), z1: p.z + Math.abs(t.z * hw + f.z * hd) });
          // Desktop case, the CRT on it, a keyboard in front.
          batch.add(paint, box(sq(at(0, 0), 0.22, 0.2), DESK_H, DESK_H + 0.14), BEIGE);
          batch.add(paint, box(sq(at(0.12, 0.19), 0.05, 0.012), DESK_H + 0.05, DESK_H + 0.07), 0x3a3a3a);
          batch.add(paint, box(sq(at(0, -0.04), 0.17, 0.15), DESK_H + 0.14, DESK_H + 0.46), BEIGE);
          batch.add(paint, box(sq(at(0, 0.11), 0.2, 0.04), DESK_H + 0.14, DESK_H + 0.5), BEIGE);
          batch.add(paint, box(sq(at(0, 0.03), 0.12, 0.07), DESK_H + 0.14, DESK_H + 0.17), 0xc4bca4);
          batch.add(rr.pick(screens), plane(at(0, 0.152), DESK_H + 0.33, f, 0.3, 0.23));
          batch.add(paint, box(sq(at(0, 0.36), 0.22, 0.08), DESK_H, DESK_H + 0.035), 0xcfc8b2);
          batch.add(paint, box(sq(at(0, 0.36), 0.2, 0.06), DESK_H + 0.035, DESK_H + 0.045), 0x8a8676);
          break;
        }
        case 'chair': {
          // Seat and back, the back on the side away from the desk; the chair the black cat sits on
          // is turned round to face the room the way the cat does (catSpot.ts).
          const f = facing(it);
          const cat = catSpot?.seat && Math.hypot(catSpot.seat.x - cx, catSpot.seat.z - cz) < 0.01 ? catSpot : null;
          const yaw = cat ? cat.heading + Math.PI : Math.atan2(f.x, f.z);
          const part = (w: number, d: number, h: number, back: number, y: number) =>
            new THREE.BoxGeometry(w, h, d).translate(0, y + h / 2, back).rotateY(yaw).translate(cx, 0, cz);
          batch.add(paint, part(0.54, 0.54, 0.08, 0, 0.42), pal.chair);
          batch.add(paint, part(0.48, 0.08, 0.45, 0.24, 0.55), pal.chair);
          batch.add(paint, new THREE.CylinderGeometry(0.03, 0.03, 0.34, 6).translate(cx, 0.24, cz), 0x26282a);
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2 + 0.3;
            batch.add(paint, new THREE.BoxGeometry(0.3, 0.04, 0.05).translate(0.15, 0, 0).rotateY(a).translate(cx, 0.07, cz), 0x26282a);
          }
          break;
        }
        case 'phone': {
          batch.add(paint, box(r, DESK_H, DESK_H + 0.06), 0xd6d0bc);
          const f = facing(it);
          const hs = { x0: cx - (f.x ? 0.04 : 0.1), x1: cx + (f.x ? 0.04 : 0.1), z0: cz - (f.z ? 0.04 : 0.1), z1: cz + (f.z ? 0.04 : 0.1) };
          const back = { x: -f.x * 0.05, z: -f.z * 0.05 };
          batch.add(paint, box({ x0: hs.x0 + back.x, x1: hs.x1 + back.x, z0: hs.z0 + back.z, z1: hs.z1 + back.z }, DESK_H + 0.06, DESK_H + 0.1), 0xc8c2ae);
          batch.add(paint, box({ x0: cx - 0.05 + f.x * 0.04, x1: cx + 0.05 + f.x * 0.04, z0: cz - 0.05 + f.z * 0.04, z1: cz + 0.05 + f.z * 0.04 }, DESK_H + 0.06, DESK_H + 0.065), 0x6a6a64);
          break;
        }
        case 'printer':
          batch.add(paint, box(r, DESK_H, DESK_H + 0.2), 0xe4e0d4);
          batch.add(paint, box(R(it, 0.05, -0.05, 0.05, -0.05), DESK_H + 0.2, DESK_H + 0.23), 0xcfcabc);
          break;
        case 'bin': {
          // Overhead bin hung on the partition, a flipper door half open, binders inside.
          const y0 = 1.02;
          const y1 = PH - 0.03;
          batch.add(paint, box(r, y0, y0 + 0.02), pal.trim);
          batch.add(paint, box(r, y1 - 0.02, y1), pal.trim);
          const alongU = r.x1 - r.x0 > r.z1 - r.z0;
          const ends = alongU
            ? [{ x0: r.x0, x1: r.x0 + 0.02, z0: r.z0, z1: r.z1 }, { x0: r.x1 - 0.02, x1: r.x1, z0: r.z0, z1: r.z1 }]
            : [{ z0: r.z0, z1: r.z0 + 0.02, x0: r.x0, x1: r.x1 }, { z0: r.z1 - 0.02, z1: r.z1, x0: r.x0, x1: r.x1 }];
          for (const e of ends) batch.add(paint, box(e, y0, y1), pal.trim);
          const len = alongU ? r.x1 - r.x0 : r.z1 - r.z0;
          let s = 0.04;
          while (s < len - 0.08) {
            const w = rr.range(0.04, 0.08);
            const h = rr.range(0.26, 0.32);
            const col = rr.pick(BINDERS);
            const br = alongU ? { x0: r.x0 + s, x1: r.x0 + s + w - 0.004, z0: r.z0 + 0.04, z1: r.z1 - 0.06 } : { z0: r.z0 + s, z1: r.z0 + s + w - 0.004, x0: r.x0 + 0.04, x1: r.x1 - 0.06 };
            batch.add(paint, box(br, y0 + 0.02, y0 + 0.02 + h), col);
            s += w;
            if (rr.chance(0.08)) s += 0.15;
          }
          break;
        }
        case 'wagon':
          // Pedestal with three drawers, under the desk.
          batch.add(paint, box(r, 0.04, 0.64), 0x9a9c9c);
          for (const y of [0.24, 0.44]) {
            const f = facing(it);
            const front = f.x ? { x0: f.x > 0 ? r.x1 : r.x0 - 0.01, x1: f.x > 0 ? r.x1 + 0.01 : r.x0, z0: r.z0 + 0.02, z1: r.z1 - 0.02 } : { z0: f.z > 0 ? r.z1 : r.z0 - 0.01, z1: f.z > 0 ? r.z1 + 0.01 : r.z0, x0: r.x0 + 0.02, x1: r.x1 - 0.02 };
            batch.add(paint, box(front, y, y + 0.012), 0x55585a);
          }
          break;
        case 'tray':
          // Letter tray, two tiers, papers in it.
          batch.add(paint, box(r, DESK_H, DESK_H + 0.012), 0x2a2a2a);
          batch.add(paint, box(R(it, 0.02, -0.02, 0.02, -0.02), DESK_H + 0.012, DESK_H + 0.04), 0xf4f2ea);
          batch.add(paint, box(r, DESK_H + 0.09, DESK_H + 0.1), 0x2a2a2a);
          batch.add(paint, box(R(it, 0.02, -0.02, 0.02, -0.02), DESK_H + 0.1, DESK_H + 0.12), 0xf4f2ea);
          break;
        case 'binders': {
          const alongU = r.x1 - r.x0 > r.z1 - r.z0;
          const n = rr.int(3, 5);
          for (let k = 0; k < n; k++) {
            const f = k / n;
            const g = (k + 0.9) / n;
            const br = alongU ? { x0: r.x0 + (r.x1 - r.x0) * f, x1: r.x0 + (r.x1 - r.x0) * g, z0: r.z0, z1: r.z1 } : { z0: r.z0 + (r.z1 - r.z0) * f, z1: r.z0 + (r.z1 - r.z0) * g, x0: r.x0, x1: r.x1 };
            batch.add(paint, box(br, DESK_H, DESK_H + 0.3), rr.pick(BINDERS));
          }
          break;
        }
        case 'papers':
          if (rr.chance(0.6)) for (let k = 0; k < rr.int(1, 3); k++) batch.add(paint, box(R(it, 0.02 * k, 0, 0, -0.03 * k), DESK_H + k * 0.02, DESK_H + 0.02 + k * 0.02), rr.pick([0xf4f2ea, 0xf0e6c8, 0xe8eef0]));
          break;
        case 'key':
          if (keyRegions.has(c.region)) {
            // A blotter under the key part.
            batch.add(paint, box(R(it, -0.06, 0.06, -0.06, 0.06), DESK_H, DESK_H + 0.006), 0x3c4a5a);
          }
          break;
      }
    }
    // A pin-up on the partition by the desk, now and then.
    if (rr.chance(0.4)) {
      const at = cubeToWorld(c, 0.031, rr.range(1.4, 2.0));
      batch.add(paintDecal, plane(at, rr.range(1.05, 1.25), { x: c.su, z: 0 }, 0.22, 0.28), rr.pick([0xf4f2ea, 0xf6e27a, 0xbad8f0, 0xf2c8c8]));
    }
  }

  // A wall clock over the doors' wall, a whiteboard on each end wall, plants by the windows.
  const clockAt = { x: extra.aisles[Math.floor(extra.aisles.length / 2)], z: OFFICE_WALL + 0.03 };
  batch.add(paint, new THREE.CylinderGeometry(0.17, 0.17, 0.04, 12).rotateX(Math.PI / 2).translate(clockAt.x, 2.2, clockAt.z), 0xf4f4f0);
  batch.add(paint, new THREE.TorusGeometry(0.17, 0.02, 4, 12).translate(clockAt.x, 2.2, clockAt.z + 0.02), 0x303030);
  batch.add(paint, box({ x0: clockAt.x - 0.006, x1: clockAt.x + 0.006, z0: clockAt.z + 0.02, z1: clockAt.z + 0.03 }, 2.2, 2.32), 0x202020);
  batch.add(paint, box({ x0: clockAt.x, x1: clockAt.x + 0.09, z0: clockAt.z + 0.02, z1: clockAt.z + 0.03 }, 2.195, 2.205), 0x202020);
  for (const [x, dir] of [
    [OFFICE_WALL + 0.02, 1],
    [W - OFFICE_WALL - 0.02, -1],
  ] as const) {
    const zc = (OFFICE_WALL + wz) / 2;
    batch.add(paint, box({ x0: Math.min(x, x + dir * 0.03), x1: Math.max(x, x + dir * 0.03), z0: zc - 1.4, z1: zc + 1.4 }, 1.0, 2.1), 0xbfc2c4);
    batch.add(paint, box({ x0: Math.min(x, x + dir * 0.04), x1: Math.max(x, x + dir * 0.04), z0: zc - 1.35, z1: zc + 1.35 }, 1.05, 2.05), 0xf6f6f2);
    batch.add(paint, box({ x0: Math.min(x, x + dir * 0.09), x1: Math.max(x, x + dir * 0.09), z0: zc - 1.0, z1: zc + 1.0 }, 1.0, 1.03), 0xbfc2c4);
  }
  const leaf = track(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  for (const x of extra.aisles) {
    if (!rng.chance(0.5)) continue;
    const at = { x: x + rng.range(-0.3, 0.3), z: wz - 0.4 };
    batch.add(paint, new THREE.CylinderGeometry(0.22, 0.17, 0.4, 8).translate(at.x, 0.2, at.z), 0xd8d4ca);
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2;
      const y = 0.5 + (k % 3) * 0.32;
      batch.add(leaf, new THREE.ConeGeometry(0.22, 0.55, 4).rotateZ(Math.PI / 2 - 0.5).translate(0.2, 0, 0).rotateY(a).translate(at.x, y + 0.2, at.z), k % 2 ? 0x3f7a3a : 0x2f6630);
    }
    batch.add(paint, new THREE.CylinderGeometry(0.02, 0.03, 1.2, 4).translate(at.x, 0.9, at.z), 0x5a4030);
  }
  batch.flush();

  // Light: even fluorescent overhead, daylight from the south.
  group.add(new THREE.HemisphereLight(0xf8faff, 0x6a6c70, 2.5));
  const sun = new THREE.DirectionalLight(0xfff6e8, 0.9);
  sun.position.set(0.3, 1, 0.6);
  group.add(sun);

  return {
    group,
    background: new THREE.Color(0xc8d4dc),
    fog: { color: new THREE.Color(0xd4d6d4), near: 14, far: 60 },
    maxDoorHeight: H - 0.05,
    groundAt: () => 0,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
