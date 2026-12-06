import * as THREE from 'three';
import { Rng } from '../core/rng';
import type { Mihrab } from '../gen/mihrab';
import { archCurve } from './courtyardBuilder';
import { mergeAll, wallBox, wallFrame, wallPlane } from './geom';
import { decal, makeTexture } from './ps1';

/**
 * Mihrabs (Islamic palace): a pointed-arch niche face drawn procedurally — an outer cobalt band with
 * gilded rosettes, carved-stucco spandrels with arabesque vines, an inscription band, a muqarnas hood,
 * a niche of interlaced eight-point stars with a hanging lamp — set in a frame that stands proud of
 * the wall, with colonnettes, tiers of corbels under the lintel and a step at the foot.
 */

const PALETTES = [
  { band: '#1f3f7a', gold: '#d2a64a', stucco: '#efe6d2', vine: '#b88f3e', niche: '#16485a', star: '#4fa3a5', light: '#f3ead6', ink: '#f3ead6' },
  { band: '#1d5a52', gold: '#d2a64a', stucco: '#f1e8d6', vine: '#2f6a8a', niche: '#1f3f7a', star: '#e9dcc0', light: '#f3ead6', ink: '#d2a64a' },
  { band: '#7a1d22', gold: '#e0b45a', stucco: '#f0e6d0', vine: '#1f3f7a', niche: '#1f2a4f', star: '#4fa3a5', light: '#f3ead6', ink: '#f3ead6' },
];

export function makeMihrabTexture(seed: number): THREE.Texture {
  const W = 64;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const rng = new Rng(seed);
  const p = rng.pick(PALETTES);

  // Outer band with rosettes.
  c.fillStyle = p.band;
  c.fillRect(0, 0, W, H);
  c.fillStyle = p.gold;
  for (let y = 4; y < H; y += 8) {
    c.fillRect(1, y, 2, 2);
    c.fillRect(W - 3, y, 2, 2);
  }
  for (let x = 4; x < W; x += 8) c.fillRect(x, 1, 2, 2);
  // Stucco field with arabesque vines.
  c.fillStyle = p.stucco;
  c.fillRect(5, 5, W - 10, H - 9);
  c.strokeStyle = p.vine;
  c.lineWidth = 1;
  for (let k = 0; k < 9; k++) {
    const y = 22 + k * 11;
    c.beginPath();
    c.moveTo(6, y);
    c.bezierCurveTo(18, y - 8, 30, y + 8, W / 2, y);
    c.bezierCurveTo(W - 30, y - 8, W - 18, y + 8, W - 6, y);
    c.stroke();
    c.fillStyle = p.vine;
    for (const x of [12, 22, W - 22, W - 12]) {
      c.beginPath();
      c.moveTo(x, y - 2);
      c.lineTo(x + 2, y);
      c.lineTo(x, y + 2);
      c.lineTo(x - 2, y);
      c.fill();
    }
  }
  // Inscription band across the top: a line of flowing strokes.
  c.fillStyle = p.band;
  c.fillRect(5, 6, W - 10, 10);
  c.strokeStyle = p.ink;
  c.lineWidth = 1;
  for (let x = 8; x < W - 8; x += 4) {
    c.beginPath();
    const h = rng.range(2, 6);
    c.moveTo(x, 14);
    c.lineTo(x, 14 - h);
    if (rng.chance(0.4)) c.quadraticCurveTo(x + 3, 14 - h - 1, x + 3, 13);
    c.stroke();
  }
  c.strokeStyle = p.ink;
  c.beginPath();
  c.moveTo(7, 14);
  c.lineTo(W - 7, 14);
  c.stroke();

  // The arch: a frame line, then the niche inside.
  const archPath = (inset: number) => {
    const r = W / 2 - 10 - inset;
    const spring = 62;
    const rise = r * 1.35;
    c.beginPath();
    c.moveTo(W / 2 - r, H - 6);
    for (const [x, y] of archCurve(r, rise, true, 16)) c.lineTo(W / 2 + x, spring - y);
    c.lineTo(W / 2 + r, H - 6);
    c.closePath();
  };
  archPath(-3);
  c.fillStyle = p.gold;
  c.fill();
  archPath(-1);
  c.fillStyle = p.band;
  c.fill();
  archPath(1);
  c.fillStyle = p.niche;
  c.fill();
  c.save();
  archPath(1);
  c.clip();
  // Muqarnas hood: rows of little scallops.
  c.fillStyle = p.star;
  for (let row = 0; row < 4; row++) {
    const y = 30 + row * 7;
    for (let x = 14 + (row % 2) * 3; x < W - 12; x += 6) {
      c.beginPath();
      c.arc(x, y, 2.6, Math.PI, 0);
      c.fill();
    }
  }
  // Interlaced eight-point stars in the lower niche.
  for (let y = 68; y < H; y += 10)
    for (let x = 16 + ((y / 10) % 2) * 5; x < W - 10; x += 10) {
      c.fillStyle = p.star;
      c.fillRect(x - 3, y - 3, 6, 6);
      c.save();
      c.translate(x, y);
      c.rotate(Math.PI / 4);
      c.fillRect(-3, -3, 6, 6);
      c.restore();
      c.fillStyle = p.light;
      c.fillRect(x - 1, y - 1, 2, 2);
    }
  // A lamp hanging in the niche.
  c.strokeStyle = p.gold;
  c.beginPath();
  c.moveTo(W / 2, 44);
  c.lineTo(W / 2, 58);
  c.stroke();
  c.fillStyle = p.gold;
  c.beginPath();
  c.moveTo(W / 2 - 5, 58);
  c.lineTo(W / 2 + 5, 58);
  c.lineTo(W / 2 + 2, 66);
  c.lineTo(W / 2 - 2, 66);
  c.fill();
  c.restore();
  // Foot.
  c.fillStyle = p.band;
  c.fillRect(5, H - 6, W - 10, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  return tex;
}

export function buildMihrabs(mihrabs: Mihrab[], group: THREE.Group, track: <T extends { dispose(): void }>(x: T) => T, seed: number): void {
  const stucco: THREE.BufferGeometry[] = [];
  const gold: THREE.BufferGeometry[] = [];
  const cobalt: THREE.BufferGeometry[] = [];
  for (const m of mihrabs) {
    const t = { x: m.normal.z, z: -m.normal.x };
    const p = { x: m.centre.x - (t.x * m.width) / 2, z: m.centre.z - (t.z * m.width) / 2 };
    const q = { x: m.centre.x + (t.x * m.width) / 2, z: m.centre.z + (t.z * m.width) / 2 };
    const { f, len: w } = wallFrame(p, q, m.normal);
    const h = m.height;
    // The face, drawn.
    // In front of the wall's own tile, stucco and bands (up to 0.05 proud).
    const face = wallPlane(f, w / 2, h / 2, 0.085, w, h, [0, 0, 1, 1]);
    group.add(new THREE.Mesh(track(face), decal(track(new THREE.MeshLambertMaterial({ map: track(makeMihrabTexture(m.seed)), emissive: 0x181410 })), 2)));
    // Frame standing proud of the wall, with a cobalt edge.
    stucco.push(wallBox(f, -0.2, 0, 0, h + 0.3, 0, 0.34), wallBox(f, w, w + 0.2, 0, h + 0.3, 0, 0.34), wallBox(f, -0.2, w + 0.2, h, h + 0.3, 0, 0.34));
    cobalt.push(wallBox(f, -0.22, w + 0.22, h + 0.3, h + 0.38, 0, 0.38));
    // Muqarnas tiers under the lintel.
    for (let k = 0; k < 3; k++) {
      const y = h - 0.18 * (k + 1);
      const d = 0.3 - k * 0.08;
      for (let u = 0.08 + (k % 2) * 0.1; u + 0.14 < w; u += 0.22) stucco.push(wallBox(f, u, u + 0.14, y, y + 0.18, 0, d));
    }
    // Colonnettes at the springing, gilded capitals and bases.
    for (const u of [0.18, w - 0.18]) {
      const top = h * 0.48;
      const col = new THREE.CylinderGeometry(0.055, 0.06, top - 0.2, 8);
      col.translate(0, (top - 0.2) / 2 + 0.2, 0);
      const at = { x: f.a.x + f.t.x * u + f.n.x * 0.2, z: f.a.z + f.t.z * u + f.n.z * 0.2 };
      col.translate(at.x, 0, at.z);
      stucco.push(col);
      gold.push(new THREE.BoxGeometry(0.16, 0.1, 0.16).translate(at.x, top + 0.05, at.z), new THREE.BoxGeometry(0.16, 0.08, 0.16).translate(at.x, 0.19, at.z));
    }
    // A step at the foot.
    stucco.push(wallBox(f, -0.25, w + 0.25, 0, 0.14, 0, 0.45));
  }
  const arabesque = track(makeTexture('arabesque', seed + 21));
  const sm = track(new THREE.MeshLambertMaterial({ color: 0xf3e9d2 }));
  sm.userData.ps1 = { map: arabesque, size: 0.7 };
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    const g = mergeAll(geos);
    if (g) group.add(new THREE.Mesh(track(g), mat));
  };
  add(stucco, sm);
  add(gold, track(new THREE.MeshLambertMaterial({ color: 0xc9a24a, emissive: 0x2a1c00 })));
  add(cobalt, track(new THREE.MeshLambertMaterial({ color: 0x1f3f7a })));
}
