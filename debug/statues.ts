// Debug sheet: every imported statue seen from its front (+z), on a 2 m grid square.
import * as THREE from 'three';
import { loadStatueAssets, statues } from '../src/game/statueCatalog';

await loadStatueAssets('/statues/');
const all = statues();
const cell = 160;
const cols = 10;
const rows = Math.ceil(all.length / cols);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(cols * cell, rows * cell);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const mat = new THREE.MeshLambertMaterial({ color: 0xf3efe6 });
all.forEach((s, i) => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x707884);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 2.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(1, 2, 3);
  scene.add(sun);
  const g = s.geometry.clone();
  g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, mat));
  scene.add(new THREE.GridHelper(2, 2, 0x303030, 0x505050));
  const h = s.entry.size.height;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.05, 50);
  cam.position.set(0.6, h * 0.6, Math.max(h, s.entry.size.width) * 2.2);
  cam.lookAt(0, h * 0.5, 0);
  const x = (i % cols) * cell;
  const y = (rows - 1 - Math.floor(i / cols)) * cell;
  renderer.setViewport(x, y, cell, cell);
  renderer.setScissor(x, y, cell, cell);
  renderer.render(scene, cam);
  const label = document.createElement('div');
  label.textContent = `${i} ${s.entry.title.slice(0, 22)}`;
  label.style.cssText = `position:absolute;left:${x + 3}px;top:${Math.floor(i / cols) * cell + 2}px;color:#fff;text-shadow:0 1px 2px #000`;
  document.body.appendChild(label);
});
