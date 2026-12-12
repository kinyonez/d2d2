// Debug sheet: every palace furniture piece, one per tile, seen from the front-left.
// ?style=baroque|islamic  &only=kind,kind  &seed=N (the stage seed: which imported models stand in)
import * as THREE from 'three';
import type { FurnitureItem, PalaceStyle } from '../src/gen/furniture';
import { buildFurniture } from '../src/game/palaceFurniture';
import { loadFurnitureAssets } from '../src/game/furnitureCatalog';

const params = new URLSearchParams(location.search);
const style = (params.get('style') ?? 'baroque') as PalaceStyle;
const stageSeed = Number(params.get('seed') ?? 3);
await loadFurnitureAssets('/furniture/');
const only = params.get('only')?.split(',');
const all: [string, number, number][] =
  style === 'baroque'
    ? [
        ['throne', 3.2, 2.2],
        ['bench', 2.0, 0.55],
        ['candelabra', 0.5, 0.5],
        ['orangeTree', 0.8, 0.8],
        ['diningTable', 4.0, 2.3],
        ['sideboard', 1.8, 0.55],
        ['commode', 1.3, 0.55],
        ['fireplace', 1.8, 0.5],
        ['sofaSet', 2.8, 2.0],
        ['sofa', 2.2, 0.85],
        ['armchair', 0.8, 0.8],
        ['harpsichord', 1.0, 2.4],
        ['harp', 0.7, 0.8],
        ['bookcase', 1.5, 0.5],
        ['readingTable', 2.0, 2.2],
        ['globe', 0.7, 0.7],
        ['bed', 3.2, 2.4],
        ['wardrobe', 1.6, 0.7],
        ['chaise', 1.9, 0.8],
        ['screen', 1.6, 0.45],
        ['desk', 1.6, 1.6],
        ['dressingTable', 1.2, 1.0],
        ['runner', 1.5, 3],
        ['wallChairs', 1.3, 0.6],
        ['console', 1.2, 0.45],
        ['vase', 0.5, 0.5],
        ['vitrine', 1.2, 0.5],
        ['clock', 0.85, 0.6],
        ['secretary', 1.0, 0.6],
        ['cello', 0.6, 0.6],
        ['squarePiano', 1.7, 1.3],
        ['ensemble', 3.4, 2.0],
        ['gameTable', 1.9, 1.9],
        ['chairRow', 3.2, 0.6],
      ]
    : [
        ['takht', 3.4, 2.0],
        ['divan', 4.5, 0.9],
        ['trayTable', 1.0, 1.0],
        ['fountain', 2.2, 2.2],
        ['citrus', 0.8, 0.8],
        ['lampStand', 0.5, 0.5],
        ['brazier', 0.7, 0.7],
        ['chest', 1.0, 0.55],
        ['sofra', 2.6, 2.6],
        ['cupboard', 1.4, 0.5],
        ['readingStand', 0.9, 1.3],
        ['kursi', 0.6, 0.6],
        ['lowBed', 2.0, 2.3],
        ['ewerStand', 0.6, 0.6],
        ['prayerRug', 0.8, 1.3],
        ['floorCushions', 1.4, 0.8],
        ['musicians', 3.2, 1.8],
        ['lowDesk', 1.0, 1.2],
      ];
const kinds = only ? all.filter(([k]) => only.includes(k)) : all;
const cols = only ? 1 : 5;
const cell = only ? 600 : 220;
const rows = Math.ceil(kinds.length / cols);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(cols * cell, rows * cell);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
kinds.forEach(([kind, w, d], i) => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8a8478);
  scene.add(new THREE.HemisphereLight(0xfff0d8, 0x605040, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(-2, 4, 3);
  scene.add(sun);
  const item: FurnitureItem = {
    kind,
    pos: { x: 0, z: 0 },
    face: { x: 0, z: 1 },
    w,
    d,
    blocks: true,
    seed: 7 + i,
  };
  const g = new THREE.Group();
  buildFurniture([item], style, g, (x) => x, stageSeed);
  scene.add(g);
  // Floor and the wall behind.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xd8d0c0 }));
  scene.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(8, 5).translate(0, 2.5, -d / 2 - 0.06), new THREE.MeshLambertMaterial({ color: 0xe8dcc0 }));
  scene.add(wall);
  const size = Math.max(w, d, 1.2);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.05, 50);
  cam.position.set(-size * 0.9, size * 0.9 + 0.8, size * 1.6 + 0.8);
  cam.lookAt(0, 0.7, 0);
  const x = (i % cols) * cell;
  const y = (rows - 1 - Math.floor(i / cols)) * cell;
  renderer.setViewport(x, y, cell, cell);
  renderer.setScissor(x, y, cell, cell);
  renderer.render(scene, cam);
  const label = document.createElement('div');
  label.textContent = kind;
  label.style.cssText = `position:absolute;left:${x + 3}px;top:${Math.floor(i / cols) * cell + 2}px;color:#fff;text-shadow:0 1px 2px #000`;
  document.body.appendChild(label);
});
(window as unknown as { done: boolean }).done = true;
