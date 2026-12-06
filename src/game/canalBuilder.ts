import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as P from '../core/poly';
import { Rng } from '../core/rng';
import type { CanalExtra } from '../gen/canal';
import { Ground, type StageLayout } from '../gen/types';
import { buildFacades } from './facades';
import type { BuiltLevel } from './level';
import { makeTexture, type Ps1Texture } from './ps1';

/**
 * Canal city 3D (design memo: 水路都市 / 3D化), gray-box stage: building outlines extruded,
 * canals cut below street level with low curbs along walkable banks, bridges as flat decks with
 * parapets. A ring of buildings stands outside the map so the skyline closes.
 */

// Design memo (テーマ別の色): white buildings, a pink-to-cyan sky, colour from the light.
const BUILDING = 0xf3f0ea;
const PAVING = 0xc6bfb3;
const BANK = 0xa39b8f;
const WATER = 0x4f93a8;
const BRIDGE = 0xd8d2c6;
const TRIM = 0xfbf9f4;
const GLASS = 0x3a4352;
const ROOF = 0x8e909c;
const WOOD = 0xc9b294;
const SKY_ZENITH = 0x7fd3e6;
const SKY_HORIZON = 0xf5cad9;

/** Depth of the building ring outside the map, and how far ground and water run past it. */
const RING = 24;
const FAR = RING + 40;

export function buildCanal(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as CanalExtra;
  const b = layout.bounds;
  const g = layout.walkable;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const addMerged = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    if (!geos.length) return;
    const flat = geos.map((x) => (x.index ? x.toNonIndexed() : x));
    group.add(new THREE.Mesh(track(mergeGeometries(flat.map(strip))), mat));
    geos.forEach((x) => x.dispose());
    flat.forEach((x) => x.dispose());
  };
  const mat = (color: number, side: THREE.Side = THREE.FrontSide, tex?: Ps1Texture) => {
    const m = track(new THREE.MeshLambertMaterial({ color, side }));
    if (tex) m.userData.ps1 = tex;
    return m;
  };
  const plaster = track(makeTexture('plaster', layout.seed));
  const cobble = track(makeTexture('cobble', layout.seed + 1));
  const stone = track(makeTexture('stone', layout.seed + 2));
  const ripple = track(makeTexture('water', layout.seed + 3));
  const buildingMat = mat(BUILDING, THREE.FrontSide, { map: plaster, size: 2.5 });
  const waterY = -extra.waterDepth;

  const canalUnion = P.union(...(extra.canals.map((c) => P.bufferPolyline(c.pts, c.width)) as [P.MultiPolygon, ...P.MultiPolygon[]]));

  // Street level everywhere except the canals, carried out past the ring.
  const ground = P.difference(P.rect(b.x0 - FAR, b.z0 - FAR, b.x1 + FAR, b.z1 + FAR), canalUnion);
  addMerged(ground.map((poly) => flatShape(poly, 0)), mat(PAVING, THREE.FrontSide, { map: cobble, size: 1.6 }));

  // Canal walls down to below the water, and the water itself.
  const walls: THREE.BufferGeometry[] = [];
  for (const poly of canalUnion) for (const ring of poly) walls.push(wallStrip(ring, waterY - 0.8, 0));
  addMerged(walls, mat(BANK, THREE.DoubleSide, { map: stone, size: 2 }));
  // Water: one colour, a slow drifting pattern.
  addMerged(canalUnion.map((poly) => flatShape(poly, waterY)), mat(WATER, THREE.FrontSide, { map: ripple, size: 6, flow: [0.02, 0.035] }));

  // Buildings.
  addMerged(
    extra.buildings.map((bd) => extrude(bd.poly, 0, bd.height)),
    buildingMat,
  );

  // Facade ornament in the stage's style.
  const facades = buildFacades(extra.buildings, extra.buildingHeight, extra.style, layout.seed ^ 0x3c3c3c, [layout.markers.entrance.pos, layout.markers.exit.pos]);
  addMerged(facades.trim, mat(TRIM, THREE.FrontSide, { map: plaster, size: 2.5 }));
  addMerged(facades.glass, mat(GLASS, THREE.DoubleSide));
  addMerged(facades.roof, mat(ROOF, THREE.DoubleSide, { map: stone, size: 1.5 }));
  addMerged(facades.wood, mat(WOOD, THREE.FrontSide, { map: stone, size: 0.8 }));

  // Curbs along the banks, where the bank is street (not a building, not a bridge).
  const curbs: THREE.BufferGeometry[] = [];
  const cellAt = (x: number, z: number) => {
    const cx = g.cx(x);
    const cz = g.cz(z);
    return g.inside(cx, cz) ? g.idx(cx, cz) : -1;
  };
  for (const poly of canalUnion)
    for (const ring of poly)
      for (let i = 0; i + 1 < ring.length; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const pieces = Math.max(1, Math.ceil(len / 1.5));
        const tx = (bx - ax) / len;
        const tz = (bz - az) / len;
        for (let k = 0; k < pieces; k++) {
          const mx = ax + (bx - ax) * ((k + 0.5) / pieces);
          const mz = az + (bz - az) * ((k + 0.5) / pieces);
          // The land side is whichever side is not water.
          let nx = -tz;
          let nz = tx;
          if (inShape(canalUnion, mx + nx * 0.3, mz + nz * 0.3)) (nx = -nx), (nz = -nz);
          const c = cellAt(mx + nx * 0.4, mz + nz * 0.4);
          if (c < 0 || !g.data[c] || layout.ground.data[c] === Ground.Bridge) continue;
          if (layout.ground.data[cellAt(mx - nx * 0.3, mz - nz * 0.3)] === Ground.Bridge) continue;
          curbs.push(orientedBox(mx + nx * 0.11, mz + nz * 0.11, tx, tz, len / pieces / 2 + 0.02, 0.11, 0, 0.3));
        }
      }
  addMerged(curbs, mat(BANK, THREE.FrontSide, { map: stone, size: 2 }));

  // Bridges: deck plus a parapet on each side.
  const bridgeGeos: THREE.BufferGeometry[] = [];
  for (const br of extra.bridges) {
    const { centre: c, dir: d, halfLength: hl, halfWidth: hw } = br;
    bridgeGeos.push(orientedBox(c.x, c.z, d.x, d.z, hl, hw, -0.35, 0.02));
    for (const s of [-1, 1]) {
      const o = hw + 0.15;
      bridgeGeos.push(orientedBox(c.x - d.z * o * s, c.z + d.x * o * s, d.x, d.z, hl, 0.15, -0.35, 0.95));
    }
  }
  addMerged(bridgeGeos, mat(BRIDGE, THREE.FrontSide, { map: stone, size: 2 }));

  // Plaza centrepieces: a low round step under the key-part pedestal.
  const pedMat = mat(0xc9c3b8);
  const stepGeo = track(new THREE.CylinderGeometry(1.7, 1.8, 0.16, 12));
  const pedGeo = track(new THREE.CylinderGeometry(0.28, 0.34, 0.9, 8));
  for (const k of layout.markers.keys) {
    const step = new THREE.Mesh(stepGeo, pedMat);
    step.position.set(k.pos.x, 0.08, k.pos.z);
    const ped = new THREE.Mesh(pedGeo, pedMat);
    ped.position.set(k.pos.x, 0.45, k.pos.z);
    group.add(step, ped);
  }

  // A ring of buildings outside the map, cut where the canals run out.
  const ringRng = new Rng(layout.seed ^ 0x5a5a5a);
  const ringGeos: THREE.BufferGeometry[] = [];
  const lot = (r: P.Polygon) => {
    const h = ringRng.int(2, 4) * 3.2 + ringRng.range(0, 1.5);
    for (const poly of P.difference(r, canalUnion)) ringGeos.push(extrude(poly, 0, h));
  };
  for (let x = b.x0 - RING; x < b.x1 + RING; ) {
    const w = ringRng.range(5, 10);
    lot(P.rect(x, b.z0 - RING, x + w, b.z0));
    lot(P.rect(x, b.z1, x + w, b.z1 + RING));
    x += w;
  }
  for (let z = b.z0; z < b.z1; ) {
    const w = Math.min(ringRng.range(5, 10), b.z1 - z);
    lot(P.rect(b.x0 - RING, z, b.x0, z + w));
    lot(P.rect(b.x1, z, b.x1 + RING, z + w));
    z += w;
  }
  addMerged(ringGeos, buildingMat);

  // Soft daylight; walls facing different ways read apart.
  group.add(new THREE.HemisphereLight(0xd0f0ff, 0xf6e0e8, 2.8));
  const sun = new THREE.DirectionalLight(0xfff2e0, 1.6);
  sun.position.set(0.5, 1, 0.3);
  group.add(sun);

  return {
    group,
    background: new THREE.Color(SKY_HORIZON),
    fog: { color: new THREE.Color(SKY_HORIZON), near: 12, far: 70 },
    sky: { zenith: SKY_ZENITH, horizon: SKY_HORIZON },
    groundAt: () => 0,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Keep only position and normal so geometries from different sources merge. */
function strip(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  geo.clearGroups();
  return geo;
}

/** Shape in the map plane: x stays x, map z goes to -y so that rotating -90° about x puts it back. */
function toShape(poly: P.Polygon): THREE.Shape {
  const pts = (r: P.Ring) => r.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, -z));
  const shape = new THREE.Shape(pts(poly[0]));
  for (const hole of poly.slice(1)) shape.holes.push(new THREE.Path(pts(hole)));
  return shape;
}

function flatShape(poly: P.Polygon, y: number): THREE.BufferGeometry {
  const geo = new THREE.ShapeGeometry(toShape(poly));
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  return geo;
}

function extrude(poly: P.Polygon, y0: number, y1: number): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(toShape(poly), { depth: y1 - y0, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y0, 0);
  return geo;
}

/** Vertical wall following a ring, from y0 to y1. */
function wallStrip(ring: P.Ring, y0: number, y1: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[i + 1];
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Box centred on (cx, cz) with half extents hu along unit (ux, uz) and hv across it. */
function orientedBox(cx: number, cz: number, ux: number, uz: number, hu: number, hv: number, y0: number, y1: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(hu * 2, y1 - y0, hv * 2);
  geo.rotateY(-Math.atan2(uz, ux));
  geo.translate(cx, (y0 + y1) / 2, cz);
  return geo;
}

function inShape(mp: P.MultiPolygon, x: number, z: number): boolean {
  return mp.some((poly) => P.pointInPolygon(poly, x, z));
}
