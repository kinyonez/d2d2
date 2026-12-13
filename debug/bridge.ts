// Debug sheet: canal bridges of several spans, side on and from the deck.
// ?style=chinese|venice|levant  &spans=a,b,c (half-lengths)  &views=[[x,y,z,tx,ty,tz],...]
import * as THREE from 'three';
import type { CanalBridge, CanalStyle } from '../src/gen/canal';
import { buildBridge } from '../src/game/canalShapes';
import { CANAL_LOOKS } from '../src/game/canalStyles';

const q = new URLSearchParams(location.search);
const style = (q.get('style') ?? 'chinese') as CanalStyle;
const look = CANAL_LOOKS[style];
const spans = (q.get('spans') ?? '3,4.5,6').split(',').map(Number);
const waterY = -0.8;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bb4c8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x505060, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-4, 8, 6);
scene.add(sun);
const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide });
// Bridges in a row along x, each crossing its own canal along x; the cat gap shown on the middle one.
spans.forEach((L, i) => {
  const br: CanalBridge = { centre: { x: i * 16, z: 0 }, dir: { x: 1, z: 0 }, halfLength: L, halfWidth: 1.4 };
  const parts = buildBridge(br, look, waterY, i === 1 ? { x: 0.1, side: 1 } : undefined);
  parts.stone.forEach((g) => scene.add(new THREE.Mesh(g, lam(look.bridge.stone))));
  parts.rail.forEach((g) => scene.add(new THREE.Mesh(g, lam(0xa8a296))));
  for (const s of [-1, 1]) {
    const bank = new THREE.Mesh(new THREE.BoxGeometry(6, -waterY, 5), lam(0x8a8b88));
    bank.position.set(i * 16 + s * (L - 1 + 3), waterY / 2, 0);
    scene.add(bank);
  }
});
const water = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), lam(0x3c6070));
water.position.y = waterY;
scene.add(water);

// Side on to each span, then a three-quarter view, and from the foot of the steps and the top.
const views: number[][] = JSON.parse(
  q.get('views') ??
    '[[0,0.8,-9,0,0.6,0],[16,0.8,-11,16,0.6,0],[32,0.8,-13,32,0.6,0],[10,4,-7,16,0.6,0],[11.5,1.6,0.3,16,1.2,0],[16.3,3.2,-0.4,13,1.5,0.6]]',
);
const W = 480;
const H = 320;
const cols = 2;
const rows = Math.ceil(views.length / cols);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(cols * W, rows * H);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
views.forEach((v, i) => {
  const cam = new THREE.PerspectiveCamera(55, W / H, 0.05, 200);
  cam.position.set(v[0], v[1], v[2]);
  cam.lookAt(v[3], v[4], v[5]);
  const x = (i % cols) * W;
  const y = (rows - 1 - Math.floor(i / cols)) * H;
  renderer.setViewport(x, y, W, H);
  renderer.setScissor(x, y, W, H);
  renderer.render(scene, cam);
});
(window as unknown as { done: boolean }).done = true;
