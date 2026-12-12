// Debug sheet for rigging the cat (tools/import-cat.ts): the static model in orthographic side,
// front and top views on a grid (minor lines every 0.01, major every 0.05 model units), with the
// joints of tools/cat-joints.json drawn over it.
//   ?m=/cat/cat-static.glb   model   ?zoom=x0,y0,x1,y1 (side-view window)   ?xray=1 see-through
//   ?m=/cat/cat.glb&weights=1   skin weights, a colour per joint (weights=region: per body part)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import joints from '../tools/cat-joints.json';

const q = new URLSearchParams(location.search);

/** Body part of a bone, for ?weights=region: trunk grey, head yellow, tail purple, legs by side. */
function regionColour(name: string): number {
  if (/^(scapula|humerus|radius|carpus|toeF)L$/.test(name)) return 0xe04040;
  if (/^(scapula|humerus|radius|carpus|toeF)R$/.test(name)) return 0x4060e0;
  if (/^(femur|tibia|tarsus|toeH)L$/.test(name)) return 0xe0a020;
  if (/^(femur|tibia|tarsus|toeH)R$/.test(name)) return 0x20b0a0;
  if (name.startsWith('tail')) return 0x9040c0;
  if (name === 'head' || name.startsWith('ear') || name.startsWith('eye')) return 0xe0e040;
  return 0xb0b0b0;
}
const W = Number(q.get('w') ?? 1200);
const H = Number(q.get('h') ?? 900);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe8e8ec);
scene.add(new THREE.HemisphereLight(0xffffff, 0x707080, 2.4));
const gltf = await new GLTFLoader().loadAsync(q.get('m') ?? '/cat/cat-static.glb');
const mat = new THREE.MeshLambertMaterial({ color: 0x9a9aa4, transparent: !!q.get('xray'), opacity: q.get('xray') ? 0.45 : 1, depthWrite: !q.get('xray') });
gltf.scene.traverse((o) => {
  const m = o as THREE.Mesh;
  if (!m.isMesh || (m.material as THREE.MeshStandardMaterial).name !== 'fur') return;
  m.material = mat;
  // ?weights=1: each vertex coloured by its bones (a colour per joint, blended by weight).
  const si = m.geometry.getAttribute('skinIndex');
  if (q.get('weights') && si) {
    const sw = m.geometry.getAttribute('skinWeight');
    const col = new Float32Array(si.count * 3);
    const c = new THREE.Color();
    for (let v = 0; v < si.count; v++)
      for (let k = 0; k < 4; k++) {
        const j = si.getComponent(v, k);
        const w = sw.getComponent(v, k);
        if (q.get('weights') === 'region') c.set(regionColour((m as THREE.SkinnedMesh).skeleton.bones[j].name));
        else c.setHSL(((j * 0.618) % 1), 0.75, 0.5);
        col[v * 3] += c.r * w;
        col[v * 3 + 1] += c.g * w;
        col[v * 3 + 2] += c.b * w;
      }
    m.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    m.material = new THREE.MeshLambertMaterial({ vertexColors: true });
  }
});
scene.add(gltf.scene);

// Joints, mirrored to the right.
type J = { name: string; parent: string | null; at: [number, number, number] };
const all: J[] = [];
for (const j of joints as J[]) {
  all.push(j);
  if (j.name.endsWith('L')) all.push({ name: j.name.slice(0, -1) + 'R', parent: j.parent?.endsWith('L') ? j.parent.slice(0, -1) + 'R' : j.parent, at: [-j.at[0], j.at[1], j.at[2]] });
}
const byName = new Map(all.map((j) => [j.name, j]));
const over = new THREE.Group();
for (const j of all) {
  const s = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), new THREE.MeshBasicMaterial({ color: j.name.endsWith('R') ? 0x2060ff : 0xff2020, depthTest: false }));
  s.position.set(...j.at);
  s.renderOrder = 10;
  over.add(s);
  const p = j.parent && byName.get(j.parent);
  if (p) {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...p.at), new THREE.Vector3(...j.at)]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xd00000, depthTest: false }));
    l.renderOrder = 10;
    over.add(l);
  }
}
scene.add(over);

/** Grid in a plane: lines every 0.01, every 0.05 darker. axis: the plane's normal. */
function grid(axis: 'x' | 'y' | 'z') {
  const g = new THREE.Group();
  for (let i = -80; i <= 80; i++) {
    const v = i * 0.01;
    const major = i % 5 === 0;
    const m = new THREE.LineBasicMaterial({ color: i === 0 ? 0x000000 : major ? 0x6060a0 : 0xc0c0d0, depthTest: false, transparent: true, opacity: major ? 0.8 : 0.5 });
    const pts =
      axis === 'x'
        ? [[[0, v, -1], [0, v, 1]], [[0, -1, v], [0, 1, v]]]
        : axis === 'z'
          ? [[[v, -1, 0], [v, 1, 0]], [[-1, v, 0], [1, v, 0]]]
          : [[[v, 0, -1], [v, 0, 1]], [[-1, 0, v], [1, 0, v]]];
    for (const [a, b] of pts) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]), m);
      l.renderOrder = -1;
      g.add(l);
    }
  }
  return g;
}

/** An orthographic view of the window [a0, a1] × [b0, b1] (screen right × up) into the viewport. */
function view(axis: 'x' | 'y' | 'z', win: number[], vp: number[]) {
  const [a0, b0, a1, b1] = win;
  const cam = new THREE.OrthographicCamera(a0, a1, b1, b0, -5, 5);
  // side: looking along -x (screen right = -z ... flip so the head is on the right: look along +x)
  if (axis === 'x') {
    cam.position.set(-2, 0, 0);
    cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, 0);
  } else if (axis === 'z') {
    cam.position.set(0, 0, 2);
    cam.lookAt(0, 0, 0);
  } else {
    cam.position.set(0, 2, 0);
    cam.up.set(1, 0, 0);
    cam.lookAt(0, 0, 0);
  }
  const g = grid(axis);
  scene.add(g);
  renderer.setViewport(vp[0], vp[1], vp[2], vp[3]);
  renderer.setScissor(vp[0], vp[1], vp[2], vp[3]);
  renderer.render(scene, cam);
  scene.remove(g);
}
// Side view: screen right = +z (head), up = +y.
const z = (q.get('zoom') ?? '-0.42,-0.02,0.38,0.43').split(',').map(Number);
const sideH = H * 0.62;
const sideW = (sideH * (z[2] - z[0])) / (z[3] - z[1]);
view('x', z, [0, H - sideH, sideW, sideH]);
// Front view: screen right = +x, up = +y.
const fw = H - sideH;
view('z', [-0.12, -0.01, 0.12, 0.43].map((v, i) => v), [0, 0, fw * 0.55, fw]);
// Top view: screen right = +z? (camera up = +x): right = ... shown for the x spread of the legs.
view('y', [-0.42, -0.12, 0.38, 0.12], [fw * 0.6, 0, W - fw * 0.6, fw]);
(window as unknown as { done: boolean }).done = true;
