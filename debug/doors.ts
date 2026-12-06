// Debug sheet: every imported door, front (top row, seen from +z) and back (bottom row).
import * as THREE from 'three';
import { importedDoors, instantiate, loadDoorAssets } from '../src/game/doorCatalog';

await loadDoorAssets('/doors/');
const doors = importedDoors();
const cell = 240;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(Math.max(1, doors.length) * cell, cell * 2);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
doors.forEach((d, i) => {
  for (const back of [false, true]) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9aa0aa);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x606070, 3));
    scene.add(new THREE.GridHelper(6, 12, 0x404040, 0x606060));
    scene.add(instantiate(d).root);
    // A red stub marks +z (the front).
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.6), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
    mark.position.set(1.8, 0.05, 0.3);
    scene.add(mark);
    const cam = new THREE.PerspectiveCamera(45, 1, 0.05, 50);
    cam.position.set(1.2, 1.6, back ? -4.5 : 4.5);
    cam.lookAt(0, 1.3, 0);
    const x = i * cell;
    const y = back ? 0 : cell;
    renderer.setViewport(x, y, cell, cell);
    renderer.setScissor(x, y, cell, cell);
    renderer.render(scene, cam);
  }
});
