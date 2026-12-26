import * as THREE from 'three';
import { Rng } from '../core/rng';
import { SUITE, type HotelExtra } from '../gen/hotel';
import type { StageLayout } from '../gen/types';
import { Batch } from './batch';
import { neonSign, nightWindows } from './hotelTextures';
import { makeTexture } from './ps1';

/**
 * What the hotel windows look out on, on both long sides. Nothing out here is reachable: the
 * windows don't open and the terraces are behind glass.
 *
 * Tokyo: 1980s Shinjuku at night from an upper floor — a street below, mixed-use blocks hung with
 * vertical neon signs, office towers behind with red aviation lights.
 * Miami: an afternoon on Ocean Drive seen from a terrace — white pool deck, a row of turquoise
 * pools, white loungers along them, palms, a hedge, the road, the beach and the sea.
 */

type Track = <T extends { dispose(): void }>(x: T) => T;

export interface HotelView {
  background: number;
  sky: { zenith: number; horizon: number };
}

/** Out from one long side: `s` = -1 for the top side (towards -z), +1 for the bottom. */
interface Side {
  s: number;
  face: number;
}

export function buildHotelView(extra: HotelExtra, layout: StageLayout, group: THREE.Group, track: Track): HotelView {
  const b = layout.bounds;
  const sides: Side[] = [
    { s: -1, face: b.z0 },
    { s: 1, face: b.z1 },
  ];
  const floor = Math.floor(extra.rooms[0].number / 100);
  if (extra.style === 'tokyo') {
    tokyo(extra, layout, sides, floor, group, track);
    return { background: 0x0b0d1a, sky: { zenith: 0x04050c, horizon: 0x3a2846 } };
  }
  miami(extra, layout, sides, floor, group, track);
  return { background: 0xd6eef6, sky: { zenith: 0x3d8ee0, horizon: 0xd6eef6 } };
}

/** Box spanning x0..x1, y0..y1 and d0..d1 out from a side's face. */
function sideBox(side: Side, x0: number, x1: number, y0: number, y1: number, d0: number, d1: number): THREE.BufferGeometry {
  const za = side.face + side.s * d0;
  const zb = side.face + side.s * d1;
  return new THREE.BoxGeometry(x1 - x0, y1 - y0, Math.abs(zb - za)).translate((x0 + x1) / 2, (y0 + y1) / 2, (za + zb) / 2);
}

function sidePlane(side: Side, x0: number, x1: number, y: number, d0: number, d1: number): THREE.BufferGeometry {
  const za = side.face + side.s * d0;
  const zb = side.face + side.s * d1;
  return new THREE.PlaneGeometry(x1 - x0, Math.abs(zb - za)).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (za + zb) / 2);
}

// ---------------------------------------------------------------- Tokyo

const NEON_WORDS = ['カラオケ', 'パチンコ', '居酒屋', '麻雀', '喫茶', 'スナック', 'サウナ', 'ラーメン', '焼肉', 'ゲーム', 'ディスコ', '寿司', '中華', 'クラブ', '質', '酒', 'ビデオ', '理容', '純喫茶', '雀荘', 'BAR', 'DISCO', 'CAFE'];
const NEON_COLOURS = ['#ff3cac', '#3cf0ff', '#ffe53c', '#ff5a3c', '#5aff6e', '#b45aff', '#ff8a2a'];

function tokyo(extra: HotelExtra, layout: StageLayout, sides: Side[], floor: number, group: THREE.Group, track: Track) {
  const rng = new Rng(layout.seed).fork('tokyo-view');
  const batch = new Batch(group, track);
  const W = layout.bounds.x1;
  const y0 = -(floor - 1) * 3.2 - 0.6;
  const basic = (o: THREE.MeshBasicMaterialParameters) => track(new THREE.MeshBasicMaterial({ fog: false, ...o }));
  const flat = basic({ vertexColors: true });
  const winMats = [0, 1, 2].map((i) => {
    const m = basic({ vertexColors: true });
    m.userData.ps1 = { map: track(nightWindows(layout.seed + i * 11)), size: 16 };
    return m;
  });
  const signs = new Map<string, THREE.Material>();
  const signMat = (word: string, colour: string, vertical: boolean) => {
    const k = `${word}|${colour}|${vertical}`;
    let m = signs.get(k);
    if (!m) signs.set(k, (m = basic({ map: track(neonSign(word, colour, vertical)) })));
    return m;
  };

  // The hotel's own facade below and above this floor.
  batch.add(winMats[0], new THREE.BoxGeometry(W, -y0 - 0.4, layout.bounds.z1).translate(W / 2, y0 / 2 - 0.2, layout.bounds.z1 / 2), 0x8a8478);
  batch.add(flat, new THREE.BoxGeometry(W, 9, layout.bounds.z1).translate(W / 2, extra.params.height + 4.5 + 0.4, layout.bounds.z1 / 2), 0x3a3834);

  for (const side of sides) {
    // Street, kerbs, lane marks, a few cars with their lights on.
    batch.add(flat, sidePlane(side, -160, W + 160, y0, 0, 190), 0x16161c);
    batch.add(flat, sideBox(side, -160, W + 160, y0, y0 + 0.15, 0, 3.5), 0x2e2e34);
    batch.add(flat, sideBox(side, -160, W + 160, y0, y0 + 0.15, 13.5, 16), 0x2e2e34);
    for (let x = -150; x < W + 150; x += 6) batch.add(flat, sideBox(side, x, x + 3, y0 + 0.05, y0 + 0.06, 8.4, 8.6), 0xc8c8c0);
    for (let i = 0; i < 16; i++) {
      const x = rng.range(-90, W + 90);
      const lane = rng.chance(0.5);
      const d = lane ? 5.5 : 11.2;
      const body = rng.pick([0x1a1a20, 0xe8e8e0, 0x6a1a1a, 0x1e2a4a, 0xe0c020]);
      batch.add(flat, sideBox(side, x - 2.1, x + 2.1, y0 + 0.3, y0 + 1.0, d - 0.85, d + 0.85), body);
      batch.add(flat, sideBox(side, x - 1.1, x + 1.0, y0 + 1.0, y0 + 1.45, d - 0.75, d + 0.75), body);
      const fwd = lane ? 1 : -1;
      batch.add(flat, sideBox(side, x + fwd * 2.1, x + fwd * 2.15, y0 + 0.6, y0 + 0.75, d - 0.7, d - 0.4), 0xfff8e0);
      batch.add(flat, sideBox(side, x + fwd * 2.1, x + fwd * 2.15, y0 + 0.6, y0 + 0.75, d + 0.4, d + 0.7), 0xfff8e0);
      batch.add(flat, sideBox(side, x - fwd * 2.15, x - fwd * 2.1, y0 + 0.6, y0 + 0.72, d - 0.7, d - 0.45), 0xff2020);
      batch.add(flat, sideBox(side, x - fwd * 2.15, x - fwd * 2.1, y0 + 0.6, y0 + 0.72, d + 0.45, d + 0.7), 0xff2020);
    }

    // Blocks: a row across the street hung with signs, then deeper rows, then towers.
    const rows: { d0: number; depth: [number, number]; h: [number, number]; neon: boolean }[] = [
      { d0: 16, depth: [10, 16], h: [8, 26], neon: true },
      { d0: 34, depth: [12, 20], h: [14, 48], neon: true },
      { d0: 58, depth: [14, 24], h: [18, 60], neon: true },
      { d0: 90, depth: [18, 30], h: [60, 150], neon: false },
    ];
    for (const row of rows) {
      let x = -150 + rng.range(0, 6);
      while (x < W + 150) {
        const bw = row.d0 >= 90 ? rng.range(18, 34) : rng.range(6, 18);
        const h = rng.range(row.h[0], row.h[1]);
        const dd = rng.range(row.depth[0], row.depth[1]);
        const d0 = row.d0 + rng.range(0, 3);
        const skip = row.d0 >= 90 && rng.chance(0.45);
        if (!skip) {
          const tint = rng.pick([0xffffff, 0xe8e0d8, 0xd0d8e8, 0xc8c0b8]);
          batch.add(rng.pick(winMats), sideBox(side, x, x + bw, y0, y0 + h, d0, d0 + dd), tint);
          batch.add(flat, sideBox(side, x - 0.15, x + bw + 0.15, y0 + h, y0 + h + 0.4, d0 - 0.15, d0 + dd + 0.15), 0x24242a);
          if (row.d0 >= 90) {
            batch.add(flat, sideBox(side, x + bw / 2 - 0.4, x + bw / 2 + 0.4, y0 + h + 0.4, y0 + h + 1.2, d0 + dd / 2 - 0.4, d0 + dd / 2 + 0.4), 0xff2020);
          } else if (rng.chance(0.65) && bw > 7) {
            // A lit rooftop billboard facing the hotel.
            const word = rng.pick(NEON_WORDS);
            const bwid = Math.min(bw - 1, [...word].length * 2.6 + 1.5);
            const bh = 2.8;
            const cx = x + bw / 2;
            batch.add(flat, sideBox(side, cx - 0.1, cx + 0.1, y0 + h + 0.4, y0 + h + 1.4, d0 + 0.6, d0 + 0.8), 0x2a2a30);
            const g = new THREE.PlaneGeometry(bwid, bh).rotateY(side.s < 0 ? 0 : Math.PI).translate(cx, y0 + h + 1.4 + bh / 2, side.face + side.s * (d0 + 0.5));
            group.add(new THREE.Mesh(track(g), signMat(word, rng.pick(NEON_COLOURS), false)));
          } else if (rng.chance(0.5)) {
            // A rooftop water tank.
            batch.add(flat, sideBox(side, x + 1, x + 3, y0 + h + 0.4, y0 + h + 2.4, d0 + 2, d0 + 4), 0x4a4a50);
          }
          if (row.neon) {
            // Vertical signs, one or two per building: some standing out from the front, some flat on it.
            const n = (bw > 11 ? 2 : 1) * Math.max(1, Math.floor(h / 14));
            for (let k = 0; k < n; k++) {
              const word = rng.pick(NEON_WORDS);
              const len = [...word].length;
              const sh = Math.min(h - 4, 1.5 * len + 0.8);
              if (sh < 2.5) continue;
              const cols = bw > 11 ? 2 : 1;
              const sx = x + (bw * ((k % cols) + 0.5)) / cols + rng.range(-1, 1);
              const top = y0 + h - rng.range(0.5, 2.5) - Math.floor(k / cols) * (sh + 2.5);
              if (top - sh < y0 + 4) continue;
              const mat = signMat(word, rng.pick(NEON_COLOURS), true);
              if (rng.chance(0.4)) {
                // The box UVs map each face to the whole texture; the broad faces carry the sign.
                group.add(new THREE.Mesh(track(sideBox(side, sx - 0.12, sx + 0.12, top - sh, top, d0 - 1.7, d0 - 0.1)), mat));
              } else {
                const g = new THREE.PlaneGeometry(1.5, sh).rotateY(side.s < 0 ? 0 : Math.PI).translate(sx, top - sh / 2, side.face + side.s * (d0 - 0.3));
                group.add(new THREE.Mesh(track(g), mat));
              }
            }
            // Lit shop fronts along the street.
            batch.add(flat, sideBox(side, x + 0.3, x + bw - 0.3, y0 + 0.2, y0 + 3.2, d0 - 0.2, d0 - 0.05), rng.pick([0xfff0c8, 0xffe08a, 0xffb8d8, 0xc8f0ff, 0xf8f8f0]));
            // A horizontal sign over the ground floor, facing the hotel.
            if (rng.chance(0.7)) {
              const word = rng.pick(NEON_WORDS);
              const len = [...word].length;
              const sw = Math.min(bw - 1, len * 1.1 + 0.6);
              const cx = x + bw / 2;
              const za = side.face + side.s * (d0 - 0.25);
              const g = new THREE.PlaneGeometry(sw, 1.1).rotateY(side.s < 0 ? 0 : Math.PI).translate(cx, y0 + rng.range(3.5, 7), za);
              group.add(new THREE.Mesh(track(g), signMat(word, rng.pick(NEON_COLOURS), false)));
            }
          }
        }
        x += bw + rng.range(0.6, 3);
      }
    }
  }
  batch.flush();
}

// ---------------------------------------------------------------- Miami

function miami(extra: HotelExtra, layout: StageLayout, sides: Side[], floor: number, group: THREE.Group, track: Track) {
  const rng = new Rng(layout.seed).fork('miami-view');
  const batch = new Batch(group, track);
  const W = layout.bounds.x1;
  const D = layout.bounds.z1;
  const fh = 3.4;
  const y0 = -(floor - 1) * fh - 0.5;
  const lam = (o: THREE.MeshLambertMaterialParameters) => track(new THREE.MeshLambertMaterial(o));
  const paint = lam({ vertexColors: true });
  const leaves = lam({ vertexColors: true, side: THREE.DoubleSide });
  const water = lam({ color: 0x48cfe4 });
  water.userData.ps1 = { map: track(makeTexture('water', layout.seed + 3)), size: 3, flow: [0.02, 0.01] };
  const sea = lam({ color: 0x2aa2c8 });
  sea.userData.ps1 = { map: track(makeTexture('water', layout.seed + 4)), size: 8, flow: [0.01, 0.015] };
  const sand = lam({ color: 0xf2e2bc });
  sand.userData.ps1 = { map: track(makeTexture('sand', layout.seed + 5)), size: 4 };
  const railGlass = track(new THREE.MeshBasicMaterial({ color: 0xcfeef4, transparent: true, opacity: 0.25, depthWrite: false }));

  // The hotel below and above: white, with a balcony slab at every floor.
  // (Its top below the suite's sunken pit where there is one.)
  const below = extra.suite ? -0.8 : -0.3;
  batch.add(paint, new THREE.BoxGeometry(W, below - y0, D).translate(W / 2, (y0 + below) / 2, D / 2), 0xf6f2ea);
  // (Above the suite's two storeys where there is one: its underside would cut through them.)
  const above = (extra.suite ? 2 : 1) * extra.params.height + 0.4;
  batch.add(paint, new THREE.BoxGeometry(W, 12, D).translate(W / 2, above + 6, D / 2), 0xf6f2ea);
  const partitions = [...extra.rooms, ...(extra.suite ? [extra.suite] : [])].map((r) => r.rect.x1 + 0.25);

  for (const side of sides) {
    // Terraces of this floor and the ones below (stepping out is not possible: glass in between).
    // The suite's bay stands out over this floor's terrace on its side: the terrace stops either side.
    const su = extra.suite;
    const bay = su && (su.top ? side.s < 0 : side.s > 0) ? { x0: su.rect.x0 - 0.5, x1: su.rect.x1 + 0.5 } : null;
    for (let k = 0; k < floor; k++) {
      const yy = -k * fh;
      const spans: [number, number][] = k === 0 && bay ? [[0, bay.x0], [bay.x1, W]] : [[0, W]];
      for (const [x0, x1] of spans) {
        if (x1 - x0 < 0.01) continue;
        batch.add(paint, sideBox(side, x0, x1, yy - 0.28, yy - 0.02, 0, 1.4), 0xf8f6f0);
        batch.add(paint, sideBox(side, x0, x1, yy + 1.0, yy + 1.06, 1.3, 1.4), 0xf8f6f0);
        batch.add(railGlass, sideBox(side, x0, x1, yy - 0.02, yy + 1.0, 1.33, 1.37));
      }
      if (k === 0) for (const px of partitions) if (!bay || px < bay.x0 || px > bay.x1) batch.add(paint, sideBox(side, px - 0.04, px + 0.04, yy - 0.02, yy + 1.06, 1.3, 1.4), 0xf8f6f0);
    }
    if (bay && su) {
      // The bay's floor slab and its roof, two storeys up.
      const H2 = 2 * extra.params.height;
      // (The slab lies below the sunken pit; a fascia closes its edges up to the floor.)
      batch.add(paint, sideBox(side, bay.x0, bay.x1, -0.75, -0.45, 0, SUITE.bay), 0xf8f6f0);
      batch.add(paint, sideBox(side, bay.x0, bay.x1, -0.45, -0.005, SUITE.bay - 0.5, SUITE.bay), 0xf8f6f0);
      batch.add(paint, sideBox(side, bay.x0, bay.x0 + 0.5, -0.45, -0.005, 0, SUITE.bay), 0xf8f6f0);
      batch.add(paint, sideBox(side, bay.x1 - 0.5, bay.x1, -0.45, -0.005, 0, SUITE.bay), 0xf8f6f0);
      batch.add(paint, sideBox(side, bay.x0, bay.x1, H2 + 0.05, H2 + 0.45, 0, SUITE.bay + 0.1), 0xf8f6f0);
    }

    // Pool deck with a row of pools cut out of it, evenly spaced from one end of the deck to the
    // other; an odd number, so one is in front of the hotel.
    const deck0 = -140;
    const deckLen = W + 280;
    const gap = 4;
    const pools = 2 * Math.round((deckLen / (Math.min(32, W - 6) + gap) - 1) / 2) + 1;
    const pitch = deckLen / pools;
    const pd0 = 10;
    const pd1 = 22;
    const deckC = 0xf8f4ec;
    batch.add(paint, sideBox(side, -140, W + 140, y0 - 0.2, y0, 0, pd0), deckC);
    batch.add(paint, sideBox(side, -140, W + 140, y0 - 0.2, y0, pd1, 30), deckC);
    for (let i = 0; i < pools; i++) {
      const px0 = deck0 + i * pitch + gap / 2;
      const px1 = px0 + pitch - gap;
      batch.add(paint, sideBox(side, deck0 + i * pitch, px0, y0 - 0.2, y0, pd0, pd1), deckC);
      batch.add(paint, sideBox(side, px1, deck0 + (i + 1) * pitch, y0 - 0.2, y0, pd0, pd1), deckC);
      batch.add(water, sidePlane(side, px0, px1, y0 - 0.18, pd0, pd1));
      batch.add(paint, sideBox(side, px0 - 0.4, px1 + 0.4, y0, y0 + 0.06, pd0 - 0.4, pd0), 0xffffff);
      batch.add(paint, sideBox(side, px0 - 0.4, px1 + 0.4, y0, y0 + 0.06, pd1, pd1 + 0.4), 0xffffff);
      batch.add(paint, sideBox(side, px0 - 0.4, px0, y0, y0 + 0.06, pd0, pd1), 0xffffff);
      batch.add(paint, sideBox(side, px1, px1 + 0.4, y0, y0 + 0.06, pd0, pd1), 0xffffff);

      // White loungers in rows along each pool, pastel umbrellas between them.
      for (const [d, facing] of [
        [7.8, 1],
        [24.2, -1],
      ] as const) {
        let k = 0;
        for (let x = px0 + 0.6; x < px1 - 0.6; x += 1.7, k++) {
          const footD = d + facing * 0.95;
          batch.add(paint, sideBox(side, x - 0.33, x + 0.33, y0 + 0.25, y0 + 0.35, Math.min(d - facing * 0.95, footD), Math.max(d - facing * 0.95, footD)), 0xffffff);
          // Backrest raised at the head end.
          const footDir = Math.sign(side.s * facing);
          const tilt = footDir * 0.9;
          const hz = side.face + side.s * (d - facing * 0.95);
          const back = new THREE.BoxGeometry(0.66, 0.06, 0.75).rotateX(tilt);
          back.translate(x, y0 + 0.35 + 0.375 * Math.sin(0.9), hz + footDir * 0.375 * Math.cos(0.9));
          batch.add(paint, back, 0xffffff);
          if (rng.chance(0.4)) batch.add(paint, sideBox(side, x - 0.3, x + 0.3, y0 + 0.36, y0 + 0.4, Math.min(d, footD), Math.max(d, footD)), rng.pick([0xff8fb8, 0x6fd6e8, 0xffd35c]));
          if (k % 3 === 1) {
            const ux = x + 0.85;
            batch.add(paint, sideBox(side, ux - 0.03, ux + 0.03, y0, y0 + 2.3, d - 0.03, d + 0.03), 0xffffff);
            const cone = new THREE.ConeGeometry(1.3, 0.45, 8).translate(ux, y0 + 2.4, side.face + side.s * d);
            batch.add(paint, cone, rng.pick([0xff8fb8, 0x6fd6e8, 0xfff4ea, 0xffb07a]));
          }
        }
      }
    }

    // Palms round the deck and along the road.
    const palms: [number, number][] = [];
    for (let x = -100; x < W + 100; x += rng.range(5, 11)) palms.push([x, rng.range(25, 28.5)]);
    for (let x = -120; x < W + 120; x += rng.range(9, 15)) palms.push([x, 43.5]);
    for (const [x, d] of palms) palm(batch, paint, leaves, x, y0, side.face + side.s * d, rng.range(7, 12.5), rng);

    // Hedge, road with cars, sidewalk, sea wall, beach, a lifeguard hut, the sea.
    batch.add(paint, sideBox(side, -140, W + 140, y0, y0 + 1.2, 30, 31.4), 0x3a7a3e);
    batch.add(paint, sideBox(side, -160, W + 160, y0 - 0.25, y0 - 0.2, 31.4, 42), 0x4a4a52);
    for (const dd of [36.55, 36.85]) batch.add(paint, sideBox(side, -160, W + 160, y0 - 0.17, y0 - 0.16, dd - 0.06, dd + 0.06), 0xf0c830);
    for (let i = 0; i < 9; i++) {
      const x = rng.range(-80, W + 80);
      const d = rng.chance(0.5) ? 34 : 39.4;
      const body = rng.pick([0xf4b6c2, 0x9fdcd4, 0xffffff, 0xf8d9a8, 0xd02030, 0x202024]);
      batch.add(paint, sideBox(side, x - 2.3, x + 2.3, y0 + 0.1, y0 + 0.8, d - 0.9, d + 0.9), body);
      batch.add(paint, sideBox(side, x - 1.0, x + 1.1, y0 + 0.8, y0 + 1.25, d - 0.8, d + 0.8), 0x2a3440);
    }
    batch.add(paint, sideBox(side, -160, W + 160, y0 - 0.2, y0 - 0.05, 42, 45), 0xe8e0d0);
    batch.add(paint, sideBox(side, -160, W + 160, y0 - 0.2, y0 + 0.5, 45, 45.4), 0xf2ece0);
    batch.add(sand, sidePlane(side, -170, W + 170, y0 - 0.35, 45.4, 95));
    for (let i = 0; i < 3; i++) {
      const x = rng.range(-30, W + 30);
      const d = rng.range(70, 82);
      for (const [lx, ld] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ])
        batch.add(paint, sideBox(side, x + lx * 1.1 - 0.06, x + lx * 1.1 + 0.06, y0 - 0.35, y0 + 1.8, d + ld * 1.1 - 0.06, d + ld * 1.1 + 0.06), 0xf8f6f0);
      batch.add(paint, sideBox(side, x - 1.4, x + 1.4, y0 + 1.8, y0 + 3.6, d - 1.4, d + 1.4), rng.pick([0xf4b6c2, 0x9fdcd4, 0xf8d9a8, 0xc9b8ea]));
      batch.add(paint, sideBox(side, x - 1.6, x + 1.6, y0 + 3.6, y0 + 3.8, d - 1.6, d + 1.6), 0xffffff);
    }
    batch.add(paint, sideBox(side, -170, W + 170, y0 - 0.38, y0 - 0.33, 95, 97.5), 0xf6fafa);
    batch.add(sea, sidePlane(side, -190, W + 190, y0 - 0.6, 96, 195));
  }
  batch.flush();
}

/** A coconut palm: a leaning, tapering trunk and a crown of drooping fronds. */
function palm(batch: Batch, trunkMat: THREE.Material, leafMat: THREE.Material, x: number, y: number, z: number, h: number, rng: Rng) {
  const a = rng.range(0, Math.PI * 2);
  const lean = rng.range(0.4, 1.6);
  const seg = 6;
  let top = { x, y, z };
  for (let i = 0; i < seg; i++) {
    const t0 = i / seg;
    const t1 = (i + 1) / seg;
    const off = (t: number) => lean * t * t;
    const p0 = { x: x + Math.cos(a) * off(t0), y: y + h * t0, z: z + Math.sin(a) * off(t0) };
    const p1 = { x: x + Math.cos(a) * off(t1), y: y + h * t1, z: z + Math.sin(a) * off(t1) };
    const len = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
    const g = new THREE.CylinderGeometry(0.2 - 0.07 * t1, 0.22 - 0.07 * t0, len, 6);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z).normalize());
    g.applyQuaternion(q).translate((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2);
    batch.add(trunkMat, g, i % 2 ? 0x9a8462 : 0x8a7454);
    top = p1;
  }
  const n = 11;
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + rng.range(-0.15, 0.15);
    const L = rng.range(2.6, 3.6);
    const droop = rng.range(0.6, 1.4);
    const w = 0.45;
    // A frond as a bent strip: base, mid (widest, raised), tip (drooping).
    const pts = [0, 0, 0, L * 0.5, 0.35, -w, L * 0.5, 0.35, w, L, -droop, 0];
    const leaf = new THREE.BufferGeometry();
    leaf.setAttribute('position', new THREE.Float32BufferAttribute([...pts.slice(0, 3), ...pts.slice(3, 6), ...pts.slice(6, 9), ...pts.slice(3, 6), ...pts.slice(9, 12), ...pts.slice(6, 9)], 3));
    leaf.computeVertexNormals();
    leaf.rotateY(ang).translate(top.x, top.y, top.z);
    batch.add(leafMat, leaf, rng.pick([0x3f8a3a, 0x4a9a44, 0x356f30]));
  }
  batch.add(trunkMat, new THREE.SphereGeometry(0.28, 6, 4).translate(top.x, top.y - 0.1, top.z), 0x6a5a30);
}
