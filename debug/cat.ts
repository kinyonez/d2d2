// Debug sheet: the resting cat's poses (catRest.ts) from several sides, at a moment in time.
//   ?t=4            seconds of simulated time before the shot (default 3)
//   ?seq=sit        one pose over time instead: frames every ?dt seconds, the player circling it
//   ?notice=1       touched at the start (looks at the player)
//   ?chase=3.1      the chase gait at that speed (m/s): frames every ?dt seconds, side view
//                   (?chase=0&sitting=1: sitting while waiting)
//   ?light=1        grey fur, to see the form
//   ?head=1         aim at the head; ?head=mouth at the mouth (with a small ?dist for a close-up)
import * as THREE from 'three';
import { CatModel, loadCatAsset } from '../src/game/cat';
import { CatResting, POSES } from '../src/game/catRest';
import type { CatRig } from '../src/game/cat';
import type { CatPose, CatSpot } from '../src/game/catSpot';

await loadCatAsset('/cat/');
const q = new URLSearchParams(location.search);
const T = Number(q.get('t') ?? 3);
const seq = q.get('seq') as CatPose | null;
const W = 1200;
const cell = 240;

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const SURFACE: Record<CatPose, { y: number; w: number; d: number; colour: number }> = {
  drink: { y: 0.5, w: 0.15, d: 1.2, colour: 0xe6dcc4 },
  sleep: { y: 1.08, w: 0.8, d: 1.4, colour: 0xf6f7f8 },
  sit: { y: 0.75, w: 0.8, d: 0.7, colour: 0xe9e7e1 },
  groom: { y: 1.0, w: 0.24, d: 1.4, colour: 0xd9d2c4 },
};

function makeScene(pose: CatPose) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x6a7080);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x505060, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const s = SURFACE[pose];
  const perch = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.y, s.d), new THREE.MeshLambertMaterial({ color: s.colour }));
  perch.position.set(pose === 'drink' ? 0 : 0, s.y / 2, 0);
  scene.add(perch);
  if (pose === 'drink') {
    const water = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.02, 1.2), new THREE.MeshLambertMaterial({ color: 0x4f93a8 }));
    water.position.set(0.075 + 0.6, 0.5, 0);
    scene.add(water);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x505860 }));
  scene.add(floor);
  const model = new CatModel();
  scene.add(model.root);
  // Drinking: along the rim (+z), the water on its left (+x).
  const spot: CatSpot = { pose, pos: { x: 0, z: 0 }, y: s.y, heading: 0, water: pose === 'drink' ? Math.PI / 2 : undefined, turn: pose === 'sit' ? 1.75 : undefined };
  lighten(model.root);
  const cat = new CatResting(model, spot, seeded(7));
  if (q.get('head')) head = (model as unknown as { bone: Record<string, THREE.Bone> }).bone.head;
  return { scene, cat, model, y: s.y };
}

/** Grey fur instead of black, to judge the shape. */
function lighten(o: THREE.Object3D) {
  if (!q.get('light')) return;
  o.traverse((m) => {
    const mat = (m as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
    if (mat?.color && mat.color.getHex() === 0x1a1a21) mat.color.setHex(0x9a9aa4);
  });
}

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
const only = q.get('only') as CatPose | null;
// ?variants=[{rig overrides}, …] with ?only: one row per variant.
const variants: Partial<CatRig>[] | null = q.get('variants') ? JSON.parse(q.get('variants')!) : null;
const poses: CatPose[] = only ? (variants ? variants.map(() => only) : [only, only]) : ['drink', 'sleep', 'sit', 'groom'];
const basePoses = Object.fromEntries(Object.entries(POSES).map(([k, v]) => [k, { ...v, paws: [...v.paws], abduct: [...v.abduct] }]));
const DIST = Number(q.get('dist') ?? 1.3);
const chase = q.get('chase');
const rows = seq || chase ? 2 : poses.length;
renderer.setSize(W, rows * cell);
document.body.style.height = `${rows * cell}px`;
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 50);

/** Views round the cat: [azimuth (0 = in front of it), elevation]. */
const VIEWS: [number, number][] = q.get('views') ? JSON.parse(q.get('views')!) : [
  [Math.PI / 2, 0.15],
  [0.6, 0.35],
  [1.2, 0.6],
  [-2.3, 0.4],
  [Math.PI / 2, 1.3],
];

let head: THREE.Object3D | null = null;
function shoot(scene: THREE.Scene, y: number, view: [number, number], col: number, row: number, dist = 1.3) {
  const [az, el] = view;
  const at = Number(q.get('at') ?? 0.22);
  const ax = Number(q.get('atz') ?? 0);
  const target = new THREE.Vector3(0, y + at, ax);
  if (head) {
    scene.updateMatrixWorld(true);
    if (q.get('head') === 'mouth') target.copy(head.localToWorld(new THREE.Vector3(0, -0.02, 0.07)));
    else head.getWorldPosition(target);
  }
  camera.position.set(target.x + Math.sin(az) * Math.cos(el) * dist, target.y + 0.03 + Math.sin(el) * dist, target.z + Math.cos(az) * Math.cos(el) * dist);
  camera.lookAt(target);
  const x = col * cell;
  const yy = (rows - 1 - row) * cell;
  renderer.setViewport(x, yy, cell, cell);
  renderer.setScissor(x, yy, cell, cell);
  renderer.render(scene, camera);
}

const eyeAt = (a: number, y: number) => new THREE.Vector3(Math.sin(a) * 1.6, y + 0.9, Math.cos(a) * 1.6);

if (chase !== null) {
  // The chase cat on the floor, frames every dt seconds from the side (top row) and three-quarters.
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x6a7080);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x505060, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x505860 })));
  const model = new CatModel();
  lighten(model.root);
  scene.add(model.root);
  const dt = Number(q.get('dt') ?? 0.04);
  const sitting = !!q.get('sitting');
  const look = Number(q.get('look') ?? 0);
  for (let t = 0; t < T; t += 1 / 60) model.animate(1 / 60, Number(chase), sitting, look);
  for (let f = 0; f < 10; f++) {
    for (let t = 0; t < dt; t += 1 / 60) model.animate(1 / 60, Number(chase), sitting, look);
    shoot(scene, 0, f < 5 ? [Math.PI / 2, 0.05] : q.get('views') ? VIEWS[0] : [0.7, 0.3], f % 5, Math.floor(f / 5), DIST);
  }
} else if (!seq) {
  poses.forEach((pose, row) => {
    if (variants) Object.assign(POSES[pose], basePoses[pose], variants[row]);
    const { scene, cat, y } = makeScene(pose);
    if (q.get('notice')) cat.notice();
    // With ?only, the second row is half a second later.
    for (let t = 0; t < T + row * (only && !variants ? 0.13 : 0); t += 1 / 60) cat.update(1 / 60, eyeAt(0.4, y));
    VIEWS.forEach((v, col) => shoot(scene, y, v, col, row, DIST));
  });
} else {
  // The player walks round the cat; one frame every dt seconds, side view and from the player.
  const { scene, cat, y } = makeScene(seq);
  const dt = Number(q.get('dt') ?? 0.4);
  const speed = Number(q.get('speed') ?? 0.5);
  if (q.get('notice')) cat.notice();
  let t = 0;
  for (let f = 0; f < 10; f++) {
    const until = T + f * dt;
    for (; t < until; t += 1 / 60) cat.update(1 / 60, eyeAt((t > T ? (t - T) * speed : 0) + 0.2, y));
    const a = (t > T ? (t - T) * speed : 0) + 0.2;
    const col = f % 5;
    const row = Math.floor(f / 5);
    shoot(scene, y, q.get('fixed') ? [Number(q.get('fixed')), 0.7] : [a + 0.35, 0.55], col, row, 1.5);
  }
}
(window as unknown as { done: boolean }).done = true;
