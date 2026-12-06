import * as THREE from 'three';
import { fbm2 } from '../core/noise';
import type { DesertExtra } from '../gen/desert';
import type { StageLayout } from '../gen/types';
import type { BuiltLevel } from './level';
import { buildFeature } from './desertFeatures';
import { makeTexture } from './ps1';
import { Terrain } from './terrain';

/**
 * Desert 3D (design memo: 砂漠の生成 / テーマ別の色): a coarse flat-shaded heightfield under a plain
 * blue sky, no fog, no clouds. Collision is the walkable mask (invisible walls, including the stage
 * edge), so the player simply stops on a steepening slope. The dunes are drawn on past the edge,
 * and low-resolution dunes beyond them fill the horizon.
 */

// The Sahara-like desert is golden; the Namib's sand is iron-red, its sky a deeper blue.
const LOOKS = {
  desert: { sand: 0xe2bf72, sky: 0x3f86d6, sun: 0xfff2d8, ground: 0xd9b06a },
  namib: { sand: 0xd0703e, sky: 0x2a6ac4, sun: 0xffe8c8, ground: 0xc46a3a },
};

export function buildDesert(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as DesertExtra;
  const look = LOOKS[extra.variant ?? 'desert'];
  const SAND = look.sand;
  const SKY = look.sky;
  const field = extra.renderField;
  const b = layout.bounds;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  // The drawn terrain runs past the invisible stage edge; heights fade to flat at its rim.
  const terrain = new Terrain(field, field.ox, field.oz, field.w * field.cell, field.h * field.cell, 2);
  const margin = -field.ox;
  const sandMat = track(new THREE.MeshLambertMaterial({ color: SAND, flatShading: true }));
  sandMat.userData.ps1 = { map: track(makeTexture('sand', layout.seed)), size: 4 };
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
    // Hidden under the drawn terrain, then rising gently from its flat rim into big low dunes.
    const rise = Math.min(1, Math.max(0, (out - margin) / 80));
    const h = out < margin - 2 ? -4 : -0.6 + rise * (6 + 5 * fbm2(extra.farSeed, x / 45, z / 45, 2));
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

  // The oasis or the Deadvlei in the most open place.
  if (extra.feature) buildFeature(extra.feature, terrain, group, track, layout.seed);

  // Sun from upwind, so the lee faces fall slightly darker.
  group.add(new THREE.HemisphereLight(0xcfe4ff, look.ground, 1.3));
  const sun = new THREE.DirectionalLight(look.sun, 1.5);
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
