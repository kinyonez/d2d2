// Debug sheet: every key part variant (rows: handle, shaft, bit) plus assembled keys.
import * as THREE from 'three';
import { BIT_VARIANTS, HANDLE_VARIANTS, SHAFT_VARIANTS, buildKey, buildPart, centred, designKey } from '../src/game/keyParts';

const cols = 10;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(1200, 480);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 10);
camera.position.set(0, 0, 1.4);
const cell = 120;
const rows: [string, number][] = [
  ['handle', HANDLE_VARIANTS],
  ['shaft', SHAFT_VARIANTS],
  ['bit', BIT_VARIANTS],
  ['key', cols],
];
rows.forEach(([part, n], r) => {
  for (let i = 0; i < Math.min(n, cols); i++) {
    const d = designKey(1000 + i * 7 + r);
    if (part === 'handle') d.handle = i;
    if (part === 'shaft') d.shaft = i;
    if (part === 'bit') d.bit = i;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x30303a);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 2.5));
    const obj = centred(part === 'key' ? buildKey(d) : buildPart(d, part as 'handle'));
    obj.rotation.y = 0.5;
    scene.add(obj);
    const x = i * cell;
    const y = 480 - (r + 1) * cell;
    renderer.setViewport(x, y, cell, cell);
    renderer.setScissor(x, y, cell, cell);
    camera.position.z = part === 'key' ? 1.6 : part === 'shaft' ? 1.2 : 0.9;
    renderer.render(scene, camera);
  }
});
