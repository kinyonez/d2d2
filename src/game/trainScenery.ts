import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../core/rng';
import type { TrainExtra } from '../gen/train';
import type { StageLayout } from '../gen/types';
import { Batch } from './batch';
import { canvasTexture } from './hotelTextures';
import { tunnelWall } from './trainTextures';

/**
 * What goes past the train's windows. The train runs towards +x, so everything outside slides
 * towards -x: the ground and the walls by scrolling their textures, everything standing on them in
 * layers that repeat every `period` metres and are shifted back by one period as they go.
 *
 * Orient Express: a summer day in the Alps — meadows, woods of spruce and beech, telegraph poles
 * along the line, a chalet now and then, green hills and blue mountains with snow on them.
 * Subway: the tunnel — a sooty wall close by with work lights, the steel columns between the
 * tracks on the other side, a signal now and then.
 */

type Track = <T extends { dispose(): void }>(x: T) => T;

export interface TrainView {
  background: number;
  sky?: { zenith: number; horizon: number };
  fog: { color: number; near: number; far: number } | null;
  update(time: number): void;
}

/** Train speed, m/s. */
export const TRAIN_SPEED = { orient: 19, subway: 13 } as const;

interface Layer {
  group: THREE.Group;
  period: number;
}

export function buildTrainView(extra: TrainExtra, layout: StageLayout, group: THREE.Group, track: Track): TrainView {
  const W = layout.bounds.x1;
  const speed = TRAIN_SPEED[extra.style];
  const layers: Layer[] = [];
  /** A layer repeating every `period` metres; `place(batch, x0)` fills one period from x0. */
  const layer = (period: number, place: (batch: Batch, x0: number, rng: Rng) => void, seed: string) => {
    const g = new THREE.Group();
    const batch = new Batch(g, track);
    for (let k = -1; k * period < W + period; k++) place(batch, k * period, new Rng(layout.seed).fork(seed));
    batch.flush();
    group.add(g);
    layers.push({ group: g, period });
  };
  const update = (t: number) => {
    for (const l of layers) l.group.position.x = -((speed * t) % l.period);
  };
  const lambert = (o: THREE.MeshLambertMaterialParameters = {}) => track(new THREE.MeshLambertMaterial({ vertexColors: true, ...o }));
  const scrolling = (map: THREE.Texture, size: number, color: number, o: THREE.MeshLambertMaterialParameters = {}) => {
    const m = track(new THREE.MeshLambertMaterial({ color, ...o }));
    m.userData.ps1 = { map: track(map), size, flow: [speed / size, 0] };
    return m;
  };
  const strip = (x0: number, x1: number, y: number, za: number, zb: number) =>
    new THREE.PlaneGeometry(x1 - x0, Math.abs(zb - za)).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (za + zb) / 2);
  const wallStrip = (x0: number, x1: number, y0: number, y1: number, z: number, facing: number) =>
    new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateY(facing > 0 ? 0 : Math.PI).translate((x0 + x1) / 2, (y0 + y1) / 2, z);
  const X0 = -260;
  const X1 = W + 260;

  if (extra.style === 'orient') {
    // ---------- ground: meadow, the ballast of this track and the next one
    const grass = canvasTexture(
      32,
      32,
      (ctx) => {
        const rng = new Rng(layout.seed + 3);
        ctx.fillStyle = '#5a8a32';
        ctx.fillRect(0, 0, 32, 32);
        for (let i = 0; i < 200; i++) {
          ctx.fillStyle = rng.pick(['#4a7a2a', '#6a9a3a', '#7aa842', '#3e6a24', '#c8c060']);
          ctx.fillRect(rng.int(0, 31), rng.int(0, 31), 1, rng.int(1, 3));
        }
      },
      true,
    );
    const ballast = canvasTexture(
      32,
      32,
      (ctx) => {
        const rng = new Rng(layout.seed + 4);
        ctx.fillStyle = '#7a746a';
        ctx.fillRect(0, 0, 32, 32);
        for (let i = 0; i < 260; i++) {
          const v = rng.int(80, 150);
          ctx.fillStyle = `rgb(${v},${v - 6},${v - 14})`;
          ctx.fillRect(rng.int(0, 31), rng.int(0, 31), 2, 1);
        }
        // Sleepers across the track.
        ctx.fillStyle = '#4a3a2a';
        ctx.fillRect(4, 6, 5, 20);
        ctx.fillRect(20, 6, 5, 20);
      },
      true,
    );
    const ground = new THREE.Group();
    group.add(ground);
    const gy = -1.15;
    ground.add(new THREE.Mesh(track(strip(X0, X1, gy, -300, -5)), scrolling(grass, 3, 0xffffff)));
    ground.add(new THREE.Mesh(track(strip(X0, X1, gy, extra.z1 + 4.2, 300)), scrolling(grass, 3, 0xffffff)));
    ground.add(new THREE.Mesh(track(strip(X0, X1, gy + 0.02, -5, extra.z1 + 4.2)), scrolling(ballast, 1.6, 0xffffff)));
    // Rails (the same all along: they needn't move).
    const steel = lambert();
    const rails = new Batch(ground, track);
    for (const zc of [extra.zc, extra.zc - 4.5])
      for (const s of [-0.72, 0.72]) rails.add(steel, new THREE.BoxGeometry(X1 - X0, 0.15, 0.08).translate((X0 + X1) / 2, gy + 0.09, zc + s), 0x8a8478);
    rails.flush();

    const leaf = lambert();
    const tree = (b: Batch, x: number, z: number, rng: Rng) => {
      const h = rng.range(7, 18);
      if (rng.chance(0.65)) {
        // Spruce: a stack of cones.
        const c = rng.pick([0x1e4a26, 0x24502a, 0x2a5a2e, 0x1a3e22]);
        b.add(leaf, new THREE.CylinderGeometry(0.15, 0.25, h * 0.3, 5).translate(x, gy + h * 0.15, z), 0x4a3424);
        for (let k = 0; k < 3; k++) {
          const r = h * (0.22 - k * 0.05);
          b.add(leaf, new THREE.ConeGeometry(r, h * 0.45, 7).translate(x, gy + h * (0.35 + k * 0.2), z), c);
        }
      } else {
        // Beech: a round crown.
        const c = rng.pick([0x4a8a32, 0x5a9a3a, 0x3e7a2c, 0x6aa040]);
        b.add(leaf, new THREE.CylinderGeometry(0.2, 0.3, h * 0.5, 5).translate(x, gy + h * 0.25, z), 0x5a4a3a);
        b.add(leaf, new THREE.IcosahedronGeometry(h * 0.3, 0).scale(1, 0.85, 1).translate(x, gy + h * 0.7, z), c);
        b.add(leaf, new THREE.IcosahedronGeometry(h * 0.22, 0).translate(x + h * 0.15, gy + h * 0.6, z + h * 0.1), c);
      }
    };
    const chalet = (b: Batch, x: number, z: number, rng: Rng) => {
      const w = rng.range(7, 11);
      const dd = rng.range(6, 8);
      b.add(leaf, new THREE.BoxGeometry(w, 3, dd).translate(x, gy + 1.5, z), 0xe8e0d0);
      b.add(leaf, new THREE.BoxGeometry(w, 2.6, dd).translate(x, gy + 4.3, z), 0x7a4a26);
      const roof = new THREE.CylinderGeometry(0.01, dd * 0.75, w + 1.2, 4, 1).rotateZ(Math.PI / 2).rotateX(Math.PI / 4).scale(1, 0.45, 1).translate(x, gy + 6.4, z);
      b.add(leaf, roof, 0x5a3a2a);
      for (let k = -1; k <= 1; k++) b.add(leaf, new THREE.BoxGeometry(0.9, 0.9, 0.1).translate(x + k * 2.4, gy + 4.4, z + (z > 0 ? -1 : 1) * (dd / 2 + 0.05)), 0x3a2a1a);
    };
    // Telegraph poles and woods, a chalet in a clearing now and then.
    layer(
      90,
      (b, x0, rng) => {
        for (const side of [-1, 1]) {
          const face = side < 0 ? extra.z0 - 0.2 : extra.z1 + 0.2;
          for (let i = 0; i < 55; i++) {
            const dist = 7 + Math.pow(rng.next(), 1.4) * 70;
            const x = x0 + rng.range(0, 90);
            if (rng.chance(0.15) && dist < 14) continue;
            tree(b, x, face + side * dist, rng);
          }
          if (rng.chance(0.45)) chalet(b, x0 + rng.range(10, 80), face + side * rng.range(30, 55), rng);
        }
        for (let k = 0; k < 2; k++) {
          const x = x0 + k * 45;
          const z = extra.z0 - 7.5;
          b.add(leaf, new THREE.CylinderGeometry(0.09, 0.12, 7.5, 5).translate(x, gy + 3.75, z), 0x5a4632);
          b.add(leaf, new THREE.BoxGeometry(0.1, 0.1, 1.6).translate(x, gy + 7, z), 0x5a4632);
        }
      },
      'trees',
    );
    // Rolling hills.
    const hill = lambert();
    layer(
      360,
      (b, x0, rng) => {
        for (const side of [-1, 1])
          for (let i = 0; i < 6; i++) {
            const r = rng.range(25, 50);
            const geo = new THREE.SphereGeometry(r, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(rng.range(1.2, 2), rng.range(0.25, 0.45), 1);
            b.add(hill, geo.translate(x0 + rng.range(0, 360), gy - 1, side * rng.range(80, 120)), rng.pick([0x4a7a2e, 0x3e6e2a, 0x56883a]));
          }
      },
      'hills',
    );
    // Mountains, snow on the high ones.
    const rock = lambert({ fog: true });
    layer(
      700,
      (b, x0, rng) => {
        for (const side of [-1, 1])
          for (let i = 0; i < 9; i++) {
            const h = rng.range(35, 80);
            const r = h * rng.range(1.1, 1.6);
            const x = x0 + rng.range(0, 700);
            const z = side * rng.range(135, 175);
            const rot = rng.range(0, Math.PI);
            b.add(rock, new THREE.ConeGeometry(r, h, 6).rotateY(rot).translate(x, gy + h / 2 - 2, z), rng.pick([0x4a6a5a, 0x587060, 0x3e5a52]));
            if (h > 55) b.add(rock, new THREE.ConeGeometry(r * 0.32, h * 0.32, 6).rotateY(rot).translate(x, gy + h * 0.84 - 2 + 0.3, z), 0xf2f4f6);
          }
      },
      'mountains',
    );
    return { background: 0xcfe2ea, sky: { zenith: 0x4a86d8, horizon: 0xd8e8ee }, fog: { color: 0xc8dce4, near: 70, far: 195 }, update };
  }

  // ---------------------------------------------------------------- subway tunnel
  // Only the tunnel: dark walls close by on both sides, and fluorescent fittings going past at
  // intervals, each throwing a band of light on the wall under it that fades downwards and away.
  const gy = -1.05;
  const nz = extra.z0 - 0.85;
  const sz = extra.z1 + 0.85;
  const wallMat = scrolling(tunnelWall(layout.seed), 3, 0x5a5854);
  const tunnel = new THREE.Group();
  group.add(tunnel);
  tunnel.add(new THREE.Mesh(track(wallStrip(X0, X1, gy, 3.6, nz, 1)), wallMat));
  tunnel.add(new THREE.Mesh(track(wallStrip(X0, X1, gy, 3.6, sz, -1)), wallMat));
  const black = track(new THREE.MeshBasicMaterial({ color: 0x060505, side: THREE.DoubleSide }));
  tunnel.add(new THREE.Mesh(track(strip(X0, X1, gy, nz, sz)), black));
  tunnel.add(new THREE.Mesh(track(strip(X0, X1, 3.6, nz, sz)), black));
  const glow = track(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  const fitting = lambert();
  // The band of light: brightest just under the tube, fading down the wall and towards its ends.
  const band = canvasTexture(64, 32, (ctx) => {
    const img = ctx.createImageData(64, 32);
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 64; x++) {
        const across = Math.sin((x / 63) * Math.PI) ** 1.5;
        const down = Math.exp(-y / 7);
        // Faint horizontal streaks, smeared by the speed.
        const streak = 0.75 + 0.25 * Math.sin(y * 2.1 + Math.sin(y * 0.7) * 3);
        const a = across * down * streak;
        const i = (y * 64 + x) * 4;
        img.data[i] = 235;
        img.data[i + 1] = 255;
        img.data[i + 2] = 236;
        img.data[i + 3] = Math.round(255 * Math.min(1, a));
      }
    ctx.putImageData(img, 0, 0);
  });
  band.magFilter = THREE.LinearFilter;
  const bandMat = track(new THREE.MeshBasicMaterial({ map: track(band), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  const SPACING = 14;
  const bands = new THREE.Group();
  layer(
    SPACING * 4,
    (b, x0, rng) => {
      for (let k = 0; k < 4; k++)
        for (const [z, s] of [
          [nz, 1],
          [sz, -1],
        ] as const) {
          const x = x0 + k * SPACING;
          const y = 1.5;
          // The fitting and its tube, at window height so it flashes past.
          b.add(fitting, new THREE.BoxGeometry(1.3, 0.1, 0.1).translate(x, y, z + s * 0.05), 0x2a2a28);
          b.add(glow, new THREE.BoxGeometry(1.2, 0.045, 0.06).translate(x, y - 0.02, z + s * 0.09), rng.chance(0.9) ? 0xeefff0 : 0x6a706a);
        }
    },
    'tubes',
  );
  // The bands go in a layer of their own (transparent, not batched with the fittings).
  const bandGeo = (x: number, z: number, s: number) => new THREE.PlaneGeometry(3.2, 0.75).rotateY(s > 0 ? 0 : Math.PI).translate(x, 1.5 - 0.06 - 0.375, z + s * 0.012);
  const geos: THREE.BufferGeometry[] = [];
  for (let k = -4; k * SPACING < W + SPACING * 8; k++) for (const [z, s] of [[nz, 1], [sz, -1]] as const) geos.push(bandGeo(k * SPACING, z, s));
  bands.add(new THREE.Mesh(track(mergeGeometries(geos)), bandMat));
  geos.forEach((g) => g.dispose());
  group.add(bands);
  layers.push({ group: bands, period: SPACING });
  return { background: 0x050505, fog: { color: 0x0a0908, near: 25, far: 120 }, update };
}
