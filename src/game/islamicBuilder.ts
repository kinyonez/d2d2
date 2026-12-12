import * as THREE from 'three';
import type { PalaceExtra } from '../gen/palace';
import type { StageLayout } from '../gen/types';
import { buildCourtyard } from './courtyardBuilder';
import { mergeAll, wallBox, wallFrame, type WallFrame } from './geom';
import type { BuiltLevel } from './level';
import { buildShell, courtyardOf, regionRect } from './palaceBuilder';
import { doorFaces, wallRuns } from './palaceDecor';
import { decal, makeTexture, type Ps1Texture } from './ps1';
import { buildMihrabs } from './mihrab3d';
import { makeRugTexture } from './rugs';
import { buildFurniture } from './palaceFurniture';

/**
 * Islamic palace (a palace-plan variation, after the Nasrid palaces of the Alhambra): a dado of
 * glazed zellige tile, carved stucco above it, an inscription band and tiers of muqarnas corbels
 * under dark cedar ceilings with gilded bosses; doors framed by a tiled alfiz with carved
 * spandrels; pierced brass lanterns; white marble floors; a courtyard with a long pool.
 */

const WALL = 0xefe3c8;
const FLOOR = 0xf0ebe0;
const CEDAR = 0x5a3a24;
const COBALT = 0x1f3f7a;
const GOLD = 0xc9a24a;
const STUCCO = 0xf3e9d2;
const FOG = 0xe8dcc4;

export function buildIslamic(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as PalaceExtra;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const tex = (kind: Parameters<typeof makeTexture>[0], k: number) => track(makeTexture(kind, layout.seed + k));
  const mat = (color: number, t?: Ps1Texture, opts: THREE.MeshLambertMaterialParameters = {}) => {
    const m = track(new THREE.MeshLambertMaterial({ color, ...opts }));
    if (t) m.userData.ps1 = t;
    return m;
  };
  const add = (geos: THREE.BufferGeometry[], m: THREE.Material) => {
    const g = mergeAll(geos);
    if (g) group.add(new THREE.Mesh(track(g), m));
  };
  const arabesque = tex('arabesque', 1);
  const zellige = tex('zellige', 2);
  const wood = tex('wood', 3);

  buildShell(layout, group, track, {
    wall: WALL,
    floor: FLOOR,
    ceiling: CEDAR,
    wallTex: { map: tex('plaster', 0), size: 2.5 },
    floorTex: { map: tex('slabs', 4), size: 2.4 },
    ceilingTex: { map: wood, size: 1.6 },
  });

  const court = courtyardOf(layout);
  const ceilingOf = (region: number) => layout.regions[region]?.ceiling ?? 3.2;
  const tile: THREE.BufferGeometry[] = [];
  const cobalt: THREE.BufferGeometry[] = [];
  const gold: THREE.BufferGeometry[] = [];
  const stucco: THREE.BufferGeometry[] = [];
  const muqarnas: THREE.BufferGeometry[] = [];

  const H = extra.doorHeight;
  /**
   * Heights of a wall's upper bands: the inscription band b0..b1, then muqarnas up to the ceiling
   * (none in the courtyard, whose band runs just under the walk's roof). The band never starts below
   * a door's top, so in a low corridor it runs level with the openings instead of crossing them.
   */
  const bandsOf = (region: number) => {
    const ceil = ceilingOf(region);
    if (region === court?.region) {
      const top = Math.min(ceil, 3.6);
      return { ceil, b0: top - 0.35, b1: top - 0.1, muqarnas: false };
    }
    const b0 = Math.max(ceil - 1.1, H);
    return { ceil, b0, b1: b0 + 0.25, muqarnas: true };
  };
  /** Carved stucco from y0 up to the band, the band, and tiers of muqarnas, over u0..u1 of a wall face. */
  const upper = (f: WallFrame, u0: number, u1: number, y0: number, region: number) => {
    const { ceil, b0, b1, muqarnas: mq } = bandsOf(region);
    if (b0 - y0 > 0.14) stucco.push(wallBox(f, u0, u1, y0, b0, 0, 0.025));
    cobalt.push(wallBox(f, u0, u1, b0, b1, 0, 0.04));
    if (!mq) return;
    // Three tiers of corbels, each a little deeper and offset half a step.
    const th = (ceil - b1) / 3;
    for (let k = 0; k < 3; k++) {
      const y = b1 + k * th;
      const d = 0.08 + k * 0.1;
      const off = (k % 2) * 0.15;
      for (let u = u0 + 0.05 + off; u + 0.18 < u1; u += 0.3) muqarnas.push(wallBox(f, u, u + 0.18, y, y + th, 0, d));
      muqarnas.push(wallBox(f, u0, u1, y + th - 0.06, y + th, 0, d - 0.04));
    }
  };

  // ---------- walls: tile dado, carved stucco, inscription band, muqarnas
  for (const run of wallRuns(layout)) {
    const { f, len } = wallFrame(run.p, run.q, run.n);
    tile.push(wallBox(f, 0, len, 0, 1.3, 0, 0.03));
    cobalt.push(wallBox(f, 0, len, 1.3, 1.42, 0, 0.045));
    gold.push(wallBox(f, 0, len, 1.42, 1.46, 0, 0.05));
    upper(f, 0, len, 1.46, run.region);
  }

  // ---------- doors: a tiled alfiz frame round the opening and carved spandrels over it; the wall
  // runs stop at the opening, so the bands above it are carried across here.
  for (const { f, len, region } of doorFaces(layout)) {
    const top = Math.min(H + 0.9, bandsOf(region).b0);
    const framed = top - H >= 0.3;
    upper(f, 0, len, framed ? top : H, region);
    if (!framed) continue;
    const b = 0.16;
    tile.push(wallBox(f, -0.45, -0.45 + b, 0, top, 0, 0.06));
    tile.push(wallBox(f, len + 0.45 - b, len + 0.45, 0, top, 0, 0.06));
    tile.push(wallBox(f, -0.45, len + 0.45, top - b, top, 0, 0.06));
    stucco.push(wallBox(f, -0.45 + b, len + 0.45 - b, H, top - b, 0, 0.04));
    // Gilt jambs standing proud of the wall bands and lapping into the opening, over their ends.
    gold.push(wallBox(f, -0.29, 0.03, 0, H, 0, 0.07));
    gold.push(wallBox(f, len - 0.03, len + 0.29, 0, H, 0, 0.07));
  }

  // ---------- ceilings: cedar coffers with gilded bosses
  const beams: THREE.BufferGeometry[] = [];
  const bosses: THREE.BufferGeometry[] = [];
  for (const r of layout.regions) {
    if (r.ceiling === undefined || r.id === court?.region) continue;
    const rect = regionRect(r.poly);
    const x0 = rect.x0 + 0.5;
    const x1 = rect.x1 - 0.5;
    const z0 = rect.z0 + 0.5;
    const z1 = rect.z1 - 0.5;
    const step = r.kind === 'room' ? 1.6 : 1.4;
    const xs: number[] = [];
    const zs: number[] = [];
    for (let x = x0 + step; x < x1 - 0.4; x += step) xs.push(x);
    for (let z = z0 + step; z < z1 - 0.4; z += step) zs.push(z);
    for (const x of xs) beams.push(new THREE.BoxGeometry(0.16, 0.2, z1 - z0).translate(x, r.ceiling - 0.1, (z0 + z1) / 2));
    for (const z of zs) beams.push(new THREE.BoxGeometry(x1 - x0, 0.2, 0.16).translate((x0 + x1) / 2, r.ceiling - 0.1, z));
    for (const x of xs) for (const z of zs) bosses.push(new THREE.OctahedronGeometry(0.14, 0).translate(x, r.ceiling - 0.24, z));
  }

  // ---------- pierced brass lanterns in the rooms
  const brass: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  for (const r of layout.regions) {
    if (r.kind !== 'room' || r.ceiling === undefined || r.id === court?.region) continue;
    const rect = regionRect(r.poly);
    if ((rect.x1 - rect.x0) * (rect.z1 - rect.z0) < 20) continue;
    const cx = (rect.x0 + rect.x1) / 2;
    const cz = (rect.z0 + rect.z1) / 2;
    const y = r.ceiling - 2.2;
    brass.push(new THREE.CylinderGeometry(0.02, 0.02, 2.0, 4).translate(cx, y + 1.25, cz));
    brass.push(new THREE.ConeGeometry(0.32, 0.35, 8).translate(cx, y + 0.42, cz));
    brass.push(new THREE.CylinderGeometry(0.26, 0.18, 0.55, 8, 1, true).translate(cx, y, cz));
    brass.push(new THREE.ConeGeometry(0.18, 0.25, 8).rotateX(Math.PI).translate(cx, y - 0.4, cz));
    glow.push(new THREE.CylinderGeometry(0.16, 0.12, 0.4, 8).translate(cx, y, cz));
  }

  add(tile, decal(mat(0xffffff, { map: zellige, size: 0.9 })));
  add(cobalt, decal(mat(COBALT, { map: arabesque, size: 0.8 })));
  add(gold, decal(mat(GOLD, undefined, { emissive: 0x2a1c00 })));
  add(stucco, decal(mat(STUCCO, { map: arabesque, size: 0.9 })));
  add(muqarnas, mat(STUCCO, { map: arabesque, size: 0.6 }));
  add(beams, mat(CEDAR, { map: wood, size: 1 }));
  add(bosses, mat(GOLD, undefined, { emissive: 0x2a1c00, flatShading: true }));
  add(brass, mat(0xb08a3a, undefined, { emissive: 0x3a2400, side: THREE.DoubleSide, flatShading: true }));
  add(glow, track(new THREE.MeshBasicMaterial({ color: 0xffd890 })));

  // Persian carpets on the floors of the larger rooms, the long side along the room's.
  // (Not in a fountain hall, round its basin, nor in the oratory, laid with prayer rugs.)
  const bare = new Set((extra.roomUses ?? []).filter((u) => u.use === 'fountainHall' || u.use === 'oratory').map((u) => u.region));
  for (const r of layout.regions) {
    if (r.kind !== 'room' || r.id === court?.region || bare.has(r.id)) continue;
    const rect = regionRect(r.poly);
    const w = rect.x1 - rect.x0 - 2.6;
    const d = rect.z1 - rect.z0 - 2.6;
    if (w * d < 18 || Math.min(w, d) < 2.5) continue;
    const tex = track(makeRugTexture(layout.seed * 31 + r.id));
    const rug = new THREE.PlaneGeometry(Math.min(w, d), Math.max(w, d));
    rug.rotateX(-Math.PI / 2);
    // The texture's long side runs along v (the plane's height); turn it to the room's long axis.
    if (w > d) rug.rotateY(Math.PI / 2);
    rug.translate((rect.x0 + rect.x1) / 2, 0.02, (rect.z0 + rect.z1) / 2);
    group.add(new THREE.Mesh(track(rug), decal(track(new THREE.MeshLambertMaterial({ map: tex })), 2)));
  }

  // Furniture for each room's use (gen/furniture.ts).
  buildFurniture(extra.furniture ?? [], 'islamic', group, track, layout.seed);

  // Mihrabs on the qibla-side walls.
  buildMihrabs(extra.mihrabs ?? [], group, track, layout.seed);

  // The courtyard: arcade on slender columns, a long pool, myrtle hedges, orange trees.
  if (court) buildCourtyard(court, 'islamic', layout.regions[court.region].ceiling ?? 6, group, track, layout.seed);

  // Key parts on octagonal marble stands with a brass top.
  const stand = track(new THREE.CylinderGeometry(0.28, 0.32, 0.85, 8));
  const cap = track(new THREE.CylinderGeometry(0.34, 0.3, 0.1, 8));
  const standMat = mat(0xf2eee6, { map: tex('paint', 5), size: 0.6 });
  const capMat = mat(0xb08a3a, undefined, { emissive: 0x3a2400 });
  for (const k of layout.markers.keys) {
    const s = new THREE.Mesh(stand, standMat);
    s.position.set(k.pos.x, 0.425, k.pos.z);
    const c = new THREE.Mesh(cap, capMat);
    c.position.set(k.pos.x, 0.9, k.pos.z);
    group.add(s, c);
  }

  group.add(new THREE.HemisphereLight(0xfff0d8, 0xc0a070, 2.6));
  const sun = new THREE.DirectionalLight(0xfff0d0, 1.2);
  sun.position.set(0.4, 1, 0.25);
  group.add(sun);

  return {
    group,
    fog: { color: new THREE.Color(FOG), near: 6, far: 40 },
    background: new THREE.Color(FOG),
    ...(court ? { sky: { zenith: 0x4f8fd0, horizon: 0xe8e0d0 } } : {}),
    groundAt: () => 0,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
