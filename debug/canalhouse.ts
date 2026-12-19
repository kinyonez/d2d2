// Debug sheet: canal-city houses with their facade detail, close up.
// ?style=chinese|venice|levant  &seed=N  &views=[[x,y,z,tx,ty,tz],...] (default: a few round the row)
import * as THREE from 'three';
import { Grid } from '../src/core/grid';
import * as P from '../src/core/poly';
import type { CanalStyle } from '../src/gen/canal';
import { buildFacades, type FacadeBuilding } from '../src/game/facades';
import { buildHouses, type HangEave, type JiangnanParts } from '../src/game/jiangnan';

const q = new URLSearchParams(location.search);
const style = (q.get('style') ?? 'chinese') as CanalStyle;
const seed = Number(q.get('seed') ?? 1);
// A row of houses along z = 0, the street on +z: Jiangnan two-storey (setback and flush), one storey, Venetian three-storey.
// &widths=a,b,c,d resizes the four lots (left to right from x = -14), for awkward wall lengths.
const widths = (q.get('widths') ?? '8,6,7,9').split(',').map(Number);
const lotHeights = [6.4, 6.4, 3.2, 9.6];
// &depths=a,b,c,d sets their depths back from the street.
const depths = (q.get('depths') ?? '8,4,7,9').split(',').map(Number);
let x0 = -14;
const lots: { poly: P.Polygon; height: number }[] = widths.map((w, i) => {
  const l = { poly: P.rect(x0, -depths[i % 4], x0 + w, 0), height: lotHeights[i % 4] };
  x0 += w;
  return l;
});
const heights = new Grid(80, 60, 0.5, -20, -20, new Float32Array(80 * 60));
for (let cz = 0; cz < heights.h; cz++)
  for (let cx = 0; cx < heights.w; cx++) {
    const x = heights.ox + (cx + 0.5) * heights.cell;
    const z = heights.oz + (cz + 0.5) * heights.cell;
    for (const l of lots) if (P.pointInPolygon(l.poly, x, z)) heights.data[heights.idx(cx, cz)] = l.height;
  }
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bb4c8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x505060, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-4, 8, 6);
scene.add(sun);
const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide });
const add = (gs: THREE.BufferGeometry[], c: number) => gs.forEach((g) => scene.add(new THREE.Mesh(g, lam(c))));
let rnd = seed * 9301 + 49297;
const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
let pieces: FacadeBuilding[] = lots;
let hangEave: HangEave | undefined;
if (style === 'chinese') {
  const out: JiangnanParts = { walls: [], gables: [], roof: [], pieces: [] };
  hangEave = buildHouses(lots.map((l, i) => ({ house: i, poly: l.poly, height: l.height, color: 0xf2efe8, ax: { x: 1, z: 0 }, firewall: rand() < 0.4, out })));
  add(out.walls.map((w) => w.geo), 0xf2efe8);
  add(out.gables.map((w) => w.geo), 0xe8e4dc);
  add(out.roof, 0x3a3d44);
  pieces = out.pieces;
} else {
  for (const l of lots) {
    const s = new THREE.Shape(l.poly[0].slice(0, -1).map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(s, { depth: l.height, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    add([g], 0xd9b89a);
  }
}
const f = buildFacades(pieces, heights, style, seed, [], undefined, hangEave);
const colours: Record<string, number> = { trim: 0xeeeae0, plinth: 0x8c8880, glass: 0x303840, wood: 0x5a3a24, shutters: 0x3c6a48, accent: 0x7a4a2a, eaves: 0x3a3d44, lantern: 0xc8281e, poles: 0x5a3a24 };
for (const [k, gs] of Object.entries(f)) add(gs, colours[k]);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 40).rotateX(-Math.PI / 2), lam(0x8a8a86));
scene.add(ground);

const views: number[][] = JSON.parse(
  q.get('views') ??
    '[[-6,2.2,6,-9,3.6,0],[-12,1.6,4,-8,3.4,0],[2,1.6,5,4,3.0,0],[10,4,7,12,4.5,0],[16,4.5,6,13,4.5,0],[0,8,20,0,3,-3]]',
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
