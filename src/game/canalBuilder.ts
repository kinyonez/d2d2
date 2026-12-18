import * as THREE from 'three';
import * as P from '../core/poly';
import { Rng } from '../core/rng';
import type { CanalExtra } from '../gen/canal';
import { Ground, type StageLayout } from '../gen/types';
import type { CatSpot } from './catSpot';
import { PARAPET_OUT, buildBridge, bridgeHeightAt, buildRoofs } from './canalShapes';
import { CANAL_LOOKS } from './canalStyles';
import { buildFacades, type FacadeBuilding } from './facades';
import { buildHouses, ridgeAxis, type JiangnanHouse, type JiangnanParts } from './jiangnan';
import { colorize, mergeAll } from './geom';
import type { BuiltLevel } from './level';
import { decal, makeTexture, type Ps1Texture, type TextureKind } from './ps1';

/**
 * Canal city 3D (design memo: 水路都市 / 3D化): building outlines extruded in the colours and
 * materials of the stage's style (canalStyles.ts), with roofs and facade detail; canals cut below
 * street level with stone curbs along walkable banks; arched masonry bridges you walk up and over.
 * A ring of buildings stands outside the map so the skyline closes.
 */

const WATER = 0x3f7f86;

/** Depth of the building ring outside the map, and how far ground and water run past it. */
const RING = 24;
const FAR = RING + 40;

export function buildCanal(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as CanalExtra;
  const look = CANAL_LOOKS[extra.style];
  const b = layout.bounds;
  const g = layout.walkable;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const addMerged = (geos: THREE.BufferGeometry[], mat: THREE.Material, colors = false) => {
    const merged = mergeAll(geos, colors);
    if (merged) group.add(new THREE.Mesh(track(merged), mat));
  };
  const mat = (color: number, side: THREE.Side = THREE.FrontSide, tex?: Ps1Texture, vertexColors = false) => {
    const m = track(new THREE.MeshLambertMaterial({ color, side, vertexColors }));
    if (tex) m.userData.ps1 = tex;
    return m;
  };
  const tex = (kind: TextureKind, k: number) => track(makeTexture(kind, layout.seed + k));
  const wallTex = tex(look.wallTex, 0);
  const trimTex = tex(look.trimTex, 1);
  const paving = tex(look.pavingTex, 2);
  const stone = tex('limestone', 3);
  const ripple = tex('water', 4);
  const tiles = tex('rooftiles', 5);
  const wood = tex('wood', 6);
  const waterY = -extra.waterDepth;
  const rng = new Rng(layout.seed ^ 0x2b2b2b);
  const pickWall = () => look.walls[Math.floor(rng.next() * look.walls.length)];

  const canalUnion = P.union(...(extra.canals.map((c) => P.bufferPolyline(c.pts, c.width)) as [P.MultiPolygon, ...P.MultiPolygon[]]));

  // Street level everywhere except the canals, carried out past the ring.
  const ground = P.difference(P.rect(b.x0 - FAR, b.z0 - FAR, b.x1 + FAR, b.z1 + FAR), canalUnion);
  addMerged(ground.map((poly) => flatShape(poly, 0)), mat(look.paving, THREE.FrontSide, { map: paving, size: 1.6 }));

  // Canal walls down to below the water, and the water itself.
  const walls: THREE.BufferGeometry[] = [];
  for (const poly of canalUnion) for (const ring of poly) walls.push(wallStrip(ring, waterY - 0.8, 0));
  addMerged(walls, mat(look.bank, THREE.DoubleSide, { map: stone, size: 2 }));
  // Water: one colour, a slow drifting pattern.
  addMerged(canalUnion.map((poly) => flatShape(poly, waterY)), mat(WATER, THREE.FrontSide, { map: ripple, size: 6, flow: [0.02, 0.035] }));

  // Buildings, each in its own colour from the style's palette (a passage and the two houses it
  // joins share one).
  const wallMat = mat(0xffffff, THREE.FrontSide, { map: wallTex, size: look.wallTexSize }, true);
  const roofMat = mat(look.roof, THREE.DoubleSide, { map: tiles, size: 1.2 });
  const gableMat = mat(0xffffff, THREE.DoubleSide, { map: wallTex, size: look.wallTexSize }, true);
  const own = extra.buildings.map(() => pickWall());
  const coloured = extra.buildings.map((bd, i) => ({ ...bd, color: own[bd.tint ?? i] }));
  const jiangnan: JiangnanHouse[] = [];
  const houses: JiangnanParts = { walls: [], gables: [], roof: [], pieces: [] };
  if (extra.style === 'chinese') {
    // Jiangnan houses: gabled along the canal, upper floors set back under a pent roof.
    coloured.forEach((bd, i) => jiangnan.push({ house: i, poly: bd.poly, height: bd.height, color: bd.color, ax: ridgeAxis(bd.poly, extra.canals), firewall: rng.next() < 0.4, out: houses }));
  } else {
    addMerged(coloured.map((bd) => colorize(extrude(bd.poly, bd.base ?? 0, bd.height), bd.color)), wallMat, true);
    // Roofs (none over a passage: the houses either side carry theirs).
    const roofs = buildRoofs(
      coloured.filter((bd) => !bd.base),
      look,
      () => rng.next(),
    );
    addMerged(roofs.roof, roofMat);
    addMerged(roofs.gables.map((x) => colorize(x.geo, x.color)), gableMat, true);
    addMerged(roofs.domes.map((x) => colorize(x.geo, x.color)), mat(0xffffff, THREE.FrontSide, undefined, true), true);
    addMerged(roofs.trim, mat(look.trim, THREE.FrontSide, { map: trimTex, size: 2 }));
  }

  // A ring of buildings outside the map, cut where the canals run out (Jiangnan: low and gabled,
  // ridges along the map edge).
  const ringRng = new Rng(layout.seed ^ 0x5a5a5a);
  const ringGeos: THREE.BufferGeometry[] = [];
  const ringHouses: JiangnanParts = { walls: [], gables: [], roof: [], pieces: [] };
  const lot = (r: P.Polygon) => {
    const c = pickWall();
    if (extra.style === 'chinese') {
      const h = (ringRng.chance(0.25) ? 1 : 2) * 3.2 + ringRng.range(0, 0.5);
      const b = P.bounds(r);
      const ax = b.x1 - b.x0 > b.z1 - b.z0 ? { x: 1, z: 0 } : { x: 0, z: 1 };
      for (const poly of P.difference(r, canalUnion)) jiangnan.push({ house: -1, poly, height: h, color: c, ax, firewall: ringRng.next() < 0.4, out: ringHouses });
      return;
    }
    const h = ringRng.int(2, 4) * 3.2 + ringRng.range(0, 1.5);
    for (const poly of P.difference(r, canalUnion)) ringGeos.push(colorize(extrude(poly, 0, h), c));
  };
  for (let x = b.x0 - RING; x < b.x1 + RING; ) {
    const w = ringRng.range(5, 10);
    // Jiangnan lots run in two rows of houses, so their roofs stay house-sized.
    const rows = extra.style === 'chinese' ? [0, RING / 2] : [0];
    for (const r0 of rows) {
      const r1 = rows.length > 1 ? r0 + RING / 2 : RING;
      lot(P.rect(x, b.z0 - r1, x + w, b.z0 - r0));
      lot(P.rect(x, b.z1 + r0, x + w, b.z1 + r1));
    }
    x += w;
  }
  for (let z = b.z0; z < b.z1; ) {
    const w = Math.min(ringRng.range(5, 10), b.z1 - z);
    const rows = extra.style === 'chinese' ? [0, RING / 2] : [0];
    for (const r0 of rows) {
      const r1 = rows.length > 1 ? r0 + RING / 2 : RING;
      lot(P.rect(b.x0 - r1, z, b.x0 - r0, z + w));
      lot(P.rect(b.x1 + r0, z, b.x1 + r1, z + w));
    }
    z += w;
  }
  addMerged(ringGeos, wallMat, true);
  // Jiangnan: the houses in and outside the map together, for their roofs to fit each other.
  const hangEave = buildHouses(jiangnan);
  for (const parts of [houses, ringHouses]) {
    addMerged(parts.walls.map((x) => colorize(x.geo, x.color)), wallMat, true);
    addMerged(parts.gables.map((x) => colorize(x.geo, x.color)), gableMat, true);
    addMerged(parts.roof, roofMat);
  }

  // Facade detail in the stage's style.
  const facadePieces: FacadeBuilding[] = extra.style === 'chinese' ? houses.pieces : extra.buildings;
  const isWater = (x: number, z: number) => {
    const c = cellAt(x, z);
    return c >= 0 && layout.ground.data[c] === Ground.Water;
  };
  const facades = buildFacades(facadePieces, extra.buildingHeight, extra.style, layout.seed ^ 0x3c3c3c, [layout.markers.entrance.pos, layout.markers.exit.pos], isWater, hangEave);
  addMerged(facades.trim, decal(mat(look.trim, THREE.FrontSide, { map: trimTex, size: 1.5 })));
  addMerged(facades.plinth, decal(mat(look.plinth, THREE.FrontSide, { map: stone, size: 1.5 })));
  addMerged(facades.glass, decal(mat(look.glass, THREE.DoubleSide)));
  addMerged(facades.wood, decal(mat(look.wood, THREE.FrontSide, { map: wood, size: 1.2 })));
  addMerged(facades.shutters, decal(mat(look.shutters ?? look.wood, THREE.FrontSide, { map: wood, size: 0.8 })));
  addMerged(facades.accent, decal(mat(look.accent, THREE.FrontSide, { map: wood, size: 1.2 })));
  addMerged(facades.eaves, mat(look.roof, THREE.DoubleSide, { map: tiles, size: 1 }));
  addMerged(facades.poles, mat(look.wood));
  addMerged(facades.lantern, mat(look.lanterns ?? 0xc8281e, THREE.FrontSide, undefined));

  // Curbs along the banks, where the bank is street (not a building), cut off square at the bridges:
  // clear of their sides, parapets and all, and of the way on and off them.
  const parapet = look.bridge.rail === 'balustrade' ? 0 : PARAPET_OUT;
  const decks = extra.bridges.map((br) => P.orientedRect(br.centre.x, br.centre.z, br.dir.x, br.dir.z, br.halfLength + 0.8, br.halfWidth + parapet + 0.02));
  const curbs: THREE.BufferGeometry[] = [];
  function cellAt(x: number, z: number) {
    const cx = g.cx(x);
    const cz = g.cz(z);
    return g.inside(cx, cz) ? g.idx(cx, cz) : -1;
  }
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
          if (c < 0 || !g.data[c]) continue;
          const half = len / pieces / 2 + 0.02;
          const near = extra.bridges.flatMap((br, i) => (Math.hypot(br.centre.x - mx, br.centre.z - mz) < br.halfLength + br.halfWidth + 3 ? [decks[i]] : []));
          if (!near.length) curbs.push(orientedBox(mx + nx * 0.11, mz + nz * 0.11, tx, tz, half, 0.11, 0, 0.3));
          else
            for (const part of P.difference(P.orientedRect(mx + nx * 0.11, mz + nz * 0.11, tx, tz, half, 0.11), ...near))
              if (P.area([part]) > 0.03) curbs.push(extrude(part, 0, 0.3));
        }
      }
  addMerged(curbs, mat(look.trim, THREE.FrontSide, { map: stone, size: 2 }));

  // Arched masonry bridges, stepped where the style has steps.
  const bridgeStone: THREE.BufferGeometry[] = [];
  const bridgeRail: THREE.BufferGeometry[] = [];
  // Where the black cat sleeps on a parapet (catSpot.ts), no merlon stands.
  const cat = layout.extra.catSpot as CatSpot | undefined;
  extra.bridges.forEach((br, i) => {
    const parts = buildBridge(br, look, waterY, cat?.bridge === i ? { x: cat.along!, side: cat.side! } : undefined);
    bridgeStone.push(...parts.stone);
    bridgeRail.push(...parts.rail);
  });
  addMerged(bridgeStone, mat(look.bridge.stone, THREE.FrontSide, { map: stone, size: 1.6 }));
  addMerged(bridgeRail, mat(look.bridge.stone, THREE.DoubleSide, { map: stone, size: 1.2 }));

  // Plaza centrepieces under the key parts: a Venetian wellhead, a stone lantern base, a fountain.
  const pedMat = mat(look.trim, THREE.FrontSide, { map: stone, size: 1 });
  for (const k of layout.markers.keys) {
    const parts: THREE.BufferGeometry[] = [];
    if (extra.style === 'venice') {
      parts.push(new THREE.CylinderGeometry(1.0, 1.1, 0.2, 8).translate(0, 0.1, 0));
      parts.push(new THREE.CylinderGeometry(0.62, 0.66, 0.85, 8).translate(0, 0.62, 0));
    } else if (extra.style === 'chinese') {
      parts.push(new THREE.BoxGeometry(1.6, 0.2, 1.6).translate(0, 0.1, 0));
      parts.push(new THREE.BoxGeometry(0.6, 0.75, 0.6).translate(0, 0.57, 0));
      parts.push(new THREE.BoxGeometry(0.9, 0.12, 0.9).translate(0, 1.0, 0));
    } else {
      parts.push(new THREE.CylinderGeometry(1.5, 1.55, 0.45, 12).translate(0, 0.22, 0));
      parts.push(new THREE.CylinderGeometry(0.22, 0.3, 0.95, 8).translate(0, 0.47, 0));
    }
    const m = new THREE.Mesh(track(mergeAll(parts)!), pedMat);
    m.position.set(k.pos.x, 0, k.pos.z);
    group.add(m);
  }

  // Jiangnan: black-awning boats (乌篷船) moored along the banks, clear of the bridges.
  if (extra.style === 'chinese') {
    const boatRng = new Rng(layout.seed ^ 0x0b0a7);
    const hull: THREE.BufferGeometry[] = [];
    const awning: THREE.BufferGeometry[] = [];
    for (const c of extra.canals)
      for (let i = 0; i + 1 < c.pts.length; i += 3) {
        const a = c.pts[i];
        const e = c.pts[Math.min(c.pts.length - 1, i + 1)];
        if (!boatRng.chance(0.3)) continue;
        const l = Math.hypot(e.x - a.x, e.z - a.z) || 1;
        const t = { x: (e.x - a.x) / l, z: (e.z - a.z) / l };
        const side = boatRng.chance(0.5) ? 1 : -1;
        const off = c.width / 2 - 1.0;
        const at = { x: a.x - t.z * off * side, z: a.z + t.x * off * side };
        if (at.x < 2 || at.z < 2 || at.x > b.x1 - 2 || at.z > b.z1 - 2) continue;
        if (extra.bridges.some((br) => Math.hypot(br.centre.x - at.x, br.centre.z - at.z) < br.halfWidth + 5)) continue;
        const rot = -Math.atan2(t.z, t.x);
        const place = (g: THREE.BufferGeometry, y: number) => g.rotateY(rot).translate(at.x, waterY + y, at.z);
        // Hull: a long low box with raked ends.
        const body = new THREE.CylinderGeometry(0.55, 0.55, 5.2, 6, 1, false, Math.PI / 2, Math.PI);
        body.rotateZ(Math.PI / 2);
        body.scale(1, 0.7, 1);
        hull.push(place(body, 0.32));
        hull.push(place(new THREE.BoxGeometry(5.0, 0.08, 1.05), 0.36));
        // Two black arched awnings.
        for (const o of [-0.8, 0.5]) {
          const arch = new THREE.CylinderGeometry(0.55, 0.55, 1.1, 8, 1, true, -Math.PI / 2, Math.PI);
          arch.rotateZ(Math.PI / 2);
          arch.translate(o, 0, 0);
          awning.push(place(arch, 0.4));
        }
      }
    addMerged(hull, mat(0x4a3424, THREE.DoubleSide, { map: wood, size: 1.2 }));
    addMerged(awning, mat(0x1c1c1e, THREE.DoubleSide));
  }

  // Daylight from the style's sky.
  group.add(new THREE.HemisphereLight(look.light.sky, look.light.ground, 2.4));
  const sun = new THREE.DirectionalLight(look.light.sun, 1.8);
  sun.position.set(0.5, 1, 0.3);
  group.add(sun);

  return {
    group,
    background: new THREE.Color(look.sky.horizon),
    fog: { color: new THREE.Color(look.sky.horizon), near: 14, far: 80 },
    sky: look.sky,
    groundAt: (x, z) => bridgeHeightAt(extra.bridges, look, x, z) ?? 0,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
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
