import * as THREE from 'three';
import { Rng } from '../core/rng';
import type { DesertFeature } from '../gen/desert';
import { mergeAll } from './geom';
import { makeTexture } from './ps1';
import type { Terrain } from './terrain';

/**
 * The feature in a desert's most open place:
 * - oasis: a pool in a hollow, low bushes round the water, date palms leaning over it;
 * - Deadvlei: a white cracked clay pan with dead camel-thorn trees standing black on it.
 */
export function buildFeature(f: DesertFeature, terrain: Terrain, group: THREE.Group, track: <T extends { dispose(): void }>(x: T) => T, seed: number): void {
  const rng = new Rng(seed).fork('feature-3d');
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    const g = mergeAll(geos);
    if (g) group.add(new THREE.Mesh(track(g), mat));
  };
  const lambert = (color: number, opts: THREE.MeshLambertMaterialParameters = {}) => track(new THREE.MeshLambertMaterial({ color, ...opts }));
  const { centre: c } = f;

  if (f.kind === 'oasis') {
    const water = new THREE.CircleGeometry(f.inner + 0.15, 28).rotateX(-Math.PI / 2).translate(c.x, f.level, c.z);
    const wm = lambert(0x3d7f7a);
    wm.userData.ps1 = { map: track(makeTexture('water', seed)), size: 3, flow: [0.015, 0.02] };
    group.add(new THREE.Mesh(track(water), wm));

    // Date palms: a ringed trunk leaning and curving, a crown of drooping fronds, hanging dates.
    const trunk: THREE.BufferGeometry[] = [];
    const fronds: THREE.BufferGeometry[] = [];
    const dates: THREE.BufferGeometry[] = [];
    for (const t of f.trees) {
      const base = terrain.heightAt(t.x, t.z);
      const height = rng.range(4.5, 7.5);
      // Lean outwards from the water, a little.
      const out = { x: t.x - c.x, z: t.z - c.z };
      const ol = Math.hypot(out.x, out.z) || 1;
      const lean = rng.range(0.08, 0.22);
      const segs = 7;
      let top = new THREE.Vector3(t.x, base, t.z);
      for (let i = 0; i < segs; i++) {
        const k = (i + 1) / segs;
        const next = new THREE.Vector3(t.x + (out.x / ol) * lean * height * k * k, base + height * k, t.z + (out.z / ol) * lean * height * k * k);
        const len = next.distanceTo(top);
        const seg = new THREE.CylinderGeometry(0.17 - 0.05 * k, 0.2 - 0.05 * k, len, 6);
        const dir = next.clone().sub(top).normalize();
        seg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
        seg.translate((top.x + next.x) / 2, (top.y + next.y) / 2, (top.z + next.z) / 2);
        trunk.push(seg);
        top = next;
      }
      const n = rng.int(9, 12);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng.range(-0.2, 0.2);
        const droop = rng.range(0.15, 0.9);
        const len = rng.range(2.2, 3.2);
        // Two segments: out and up a little, then down.
        for (const [s0, s1, tilt] of [
          [0, 0.55, droop * 0.4],
          [0.5, 1, droop * 1.4],
        ] as const) {
          const l = len * (s1 - s0);
          const leaf = new THREE.BoxGeometry(l, 0.04, 0.5 - 0.25 * s0);
          leaf.translate(l / 2, 0, 0);
          leaf.rotateZ(-tilt);
          const r0 = len * s0;
          const drop = s0 > 0 ? -Math.sin(droop * 0.4) * len * 0.55 : 0;
          leaf.translate(r0 * Math.cos(droop * 0.4 * (s0 > 0 ? 1 : 0)), drop, 0);
          leaf.rotateY(-a);
          leaf.translate(top.x, top.y, top.z);
          fronds.push(leaf);
        }
      }
      for (let i = 0; i < 3; i++) {
        const a = rng.range(0, Math.PI * 2);
        dates.push(new THREE.IcosahedronGeometry(0.16, 0).scale(1, 1.6, 1).translate(top.x + Math.cos(a) * 0.3, top.y - 0.45, top.z + Math.sin(a) * 0.3));
      }
    }
    add(trunk, lambert(0x7a5a3a, { flatShading: true }));
    add(fronds, lambert(0x4a7a2a, { side: THREE.DoubleSide, flatShading: true }));
    add(dates, lambert(0xa0521e, { flatShading: true }));

    // Bushes and reeds round the water.
    const bush: THREE.BufferGeometry[] = [];
    const reeds: THREE.BufferGeometry[] = [];
    for (const b of f.bushes) {
      const y = terrain.heightAt(b.x, b.z);
      for (let k = 0; k < 3; k++)
        bush.push(new THREE.IcosahedronGeometry(rng.range(0.35, 0.6), 0).scale(1, 0.7, 1).translate(b.x + rng.range(-0.3, 0.3), y + 0.3 + k * 0.12, b.z + rng.range(-0.3, 0.3)));
    }
    for (let k = 0; k < 40; k++) {
      const a = rng.range(0, Math.PI * 2);
      const r = f.inner + rng.range(-0.1, 0.4);
      const x = c.x + Math.cos(a) * r;
      const z = c.z + Math.sin(a) * r;
      reeds.push(new THREE.ConeGeometry(0.05, rng.range(0.7, 1.3), 3).translate(x, f.level + 0.5, z));
    }
    add(bush, lambert(0x5a7a34, { flatShading: true }));
    add(reeds, lambert(0x7a8a3a, { flatShading: true }));
    return;
  }

  // Deadvlei: the pan, then the dead trees on it.
  const pan = new THREE.CircleGeometry(f.inner, 32).rotateX(-Math.PI / 2).translate(c.x, f.level + 0.04, c.z);
  const pm = lambert(0xe9e3d6);
  pm.userData.ps1 = { map: track(makeTexture('clay', seed)), size: 3 };
  group.add(new THREE.Mesh(track(pan), pm));
  const wood: THREE.BufferGeometry[] = [];
  const limb = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r0: number, r1: number) => {
    const to = from.clone().addScaledVector(dir, len);
    const g = new THREE.CylinderGeometry(r1, r0, len, 5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
    g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    wood.push(g);
    return to;
  };
  for (const t of f.trees) {
    const h = rng.range(2.2, 4.2);
    const base = new THREE.Vector3(t.x, f.level, t.z);
    const lean = new THREE.Vector3(rng.range(-0.25, 0.25), 1, rng.range(-0.25, 0.25)).normalize();
    const fork = limb(base, lean, h * 0.55, 0.2, 0.14);
    // Gnarled limbs spreading up and out, each forking once more.
    const n = rng.int(3, 5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.4, 0.4);
      const d = new THREE.Vector3(Math.cos(a), rng.range(0.4, 1.1), Math.sin(a)).normalize();
      const end = limb(fork, d, h * rng.range(0.35, 0.55), 0.1, 0.06);
      for (let k = 0; k < 2; k++) {
        const a2 = a + rng.range(-0.9, 0.9);
        limb(end, new THREE.Vector3(Math.cos(a2), rng.range(0.1, 0.9), Math.sin(a2)).normalize(), h * rng.range(0.2, 0.35), 0.05, 0.02);
      }
    }
  }
  add(wood, lambert(0x2b2118, { flatShading: true }));
}
