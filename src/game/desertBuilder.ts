import * as THREE from 'three';
import { fbm2 } from '../core/noise';
import type { DesertExtra } from '../gen/desert';
import type { StageLayout } from '../gen/types';
import type { BuiltLevel } from './level';
import { Terrain } from './terrain';

/**
 * Desert 3D (design memo: 砂漠の生成 / テーマ別の色): a coarse flat-shaded heightfield under a plain
 * blue sky, no fog, no clouds. Collision is the walkable mask (invisible walls), so the player
 * simply stops on a steepening slope. Low-resolution dunes outside the perimeter fill the horizon.
 */

const SAND = 0xe2bf72;
const SKY = 0x3f86d6;

export function buildDesert(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as DesertExtra;
  const hf = layout.heightfield!;
  const b = layout.bounds;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  const terrain = new Terrain(hf, b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0, 2);
  const sandMat = track(new THREE.MeshLambertMaterial({ color: SAND, flatShading: true }));
  group.add(new THREE.Mesh(track(terrain.geometry()), sandMat));

  // Far dunes: one big low-resolution sheet, sunk out of sight inside the stage.
  const far = new THREE.PlaneGeometry(800, 800, 80, 80);
  far.rotateX(-Math.PI / 2);
  far.translate((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
  const p = far.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const out = Math.max(b.x0 - x, x - b.x1, b.z0 - z, z - b.z1);
    const h = out < 2 ? -4 : 6 + 5 * fbm2(extra.farSeed, x / 45, z / 45, 2) - Math.max(0, out - 150) * 0.02;
    p.setY(i, h);
  }
  far.computeVertexNormals();
  group.add(new THREE.Mesh(track(far), sandMat));

  // Pedestals for the key parts, sunk a little into the sand.
  const pedMat = track(new THREE.MeshLambertMaterial({ color: 0xc8a676, flatShading: true }));
  const pedGeo = track(new THREE.CylinderGeometry(0.28, 0.36, 1.1, 6));
  for (const k of layout.markers.keys) {
    const ped = new THREE.Mesh(pedGeo, pedMat);
    ped.position.set(k.pos.x, terrain.heightAt(k.pos.x, k.pos.z) + 0.35, k.pos.z);
    group.add(ped);
  }

  // Sun from upwind, so the lee faces fall slightly darker.
  group.add(new THREE.HemisphereLight(0xcfe4ff, 0xd9b06a, 1.3));
  const sun = new THREE.DirectionalLight(0xfff2d8, 1.5);
  sun.position.set(-extra.wind.x * 0.8, 1, -extra.wind.z * 0.8 + 0.3);
  group.add(sun);

  return {
    group,
    background: new THREE.Color(SKY),
    fog: null,
    groundAt: (x, z) => terrain.heightAt(x, z),
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
