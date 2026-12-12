// Debug sheet: every imported furniture model, from its front (+z, left) and its right side (+x).
import * as THREE from 'three';
import { importedFurniture, loadFurnitureAssets } from '../src/game/furnitureCatalog';

await loadFurnitureAssets('/furniture/');
const all = importedFurniture();
const cell = 200;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(cell * 4, Math.ceil(all.length / 2) * cell);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
all.forEach((f, i) => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8a8478);
  scene.add(new THREE.HemisphereLight(0xfff0d8, 0x605040, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(-2, 4, 3);
  scene.add(sun);
  scene.add(f.template.clone(true));
  scene.add(new THREE.GridHelper(4, 8, 0x303030, 0x505050));
  // A red stick pointing +z (the front).
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.8).translate(0, 0.02, 0.4), new THREE.MeshBasicMaterial({ color: 0xff0000 })));
  const { width, height, depth } = f.entry.size;
  const size = Math.max(width, height, depth);
  for (const side of [0, 1]) {
    const cam = new THREE.PerspectiveCamera(35, 1, 0.05, 50);
    if (side === 0) cam.position.set(size * 0.4, height * 0.6 + 0.3, size * 2.4);
    else cam.position.set(size * 2.4, height * 0.6 + 0.3, size * 0.4);
    cam.lookAt(0, height * 0.45, 0);
    const x = ((i % 2) * 2 + side) * cell;
    const y = (Math.ceil(all.length / 2) - 1 - Math.floor(i / 2)) * cell;
    renderer.setViewport(x, y, cell, cell);
    renderer.setScissor(x, y, cell, cell);
    renderer.render(scene, cam);
  }
  const label = document.createElement('div');
  label.textContent = `${f.entry.id}`;
  label.style.cssText = `position:absolute;left:${(i % 2) * 2 * cell + 3}px;top:${Math.floor(i / 2) * cell + 2}px;color:#fff;text-shadow:0 1px 2px #000`;
  document.body.appendChild(label);
});
(window as unknown as { done: boolean }).done = true;
