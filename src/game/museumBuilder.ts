import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../core/rng';
import type { MuseumExtra } from '../gen/museum';
import type { StageLayout } from '../gen/types';
import { makeArtAtlas } from './artworks';
import { mergeAll, wallBox, wallFrame, wallPlane } from './geom';
import type { BuiltLevel } from './level';
import { wallRuns } from './palaceDecor';
import { buildCourtyard } from './courtyardBuilder';
import { buildShell, courtyardOf, regionRect } from './palaceBuilder';
import { decal, makeTexture } from './ps1';

/**
 * Museum stage (a palace-plan variation): the same rooms and corridors dressed as the galleries of
 * a modern art museum — white walls with a shadow gap at the floor, oak or polished concrete floors,
 * light slots in the ceilings, abstract paintings hung at eye height with small wall labels,
 * sculptures on white plinths and benches in the larger rooms.
 */

const WALL = 0xf7f6f2;
const CEILING = 0xf4f3ef;
const FOG = 0xefeeea;
const PLINTH = 0xf4f2ee;

const FRAME_COLORS = [0x1c1c1e, 0xf2f0ea, 0xb08a5a];

export function buildMuseum(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as MuseumExtra;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const rng = new Rng(layout.seed).fork('museum-dress');
  const lambert = (color: number, opts: THREE.MeshLambertMaterialParameters = {}) => track(new THREE.MeshLambertMaterial({ color, ...opts }));
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    const g = mergeAll(geos);
    if (g) group.add(new THREE.Mesh(track(g), mat));
  };

  // Shell: white walls, oak boards or polished concrete underfoot.
  const oak = rng.chance(0.5);
  const plaster = track(makeTexture('paint', layout.seed));
  const floorTex = track(makeTexture(oak ? 'planks' : 'concrete', layout.seed + 1));
  buildShell(layout, group, track, {
    wall: WALL,
    floor: oak ? 0xc9a77c : 0xb8b5af,
    ceiling: CEILING,
    wallTex: { map: plaster, size: 3 },
    floorTex: { map: floorTex, size: oak ? 2.5 : 4 },
    ceilingTex: { map: plaster, size: 3 },
  });

  // ---------- walls: shadow gap, paintings, labels
  const ceilingOf = (region: number) => layout.regions[region]?.ceiling ?? 3.2;
  const gap: THREE.BufferGeometry[] = [];
  const frames: THREE.BufferGeometry[][] = FRAME_COLORS.map(() => []);
  const wraps: THREE.BufferGeometry[] = [];
  const labels: THREE.BufferGeometry[] = [];
  const canvases: THREE.BufferGeometry[] = [];
  const atlas = makeArtAtlas(layout.seed ^ 0x7a7a);
  track(atlas.texture);
  const slots = rng.shuffle(atlas.slots.map((_, i) => i));
  let slot = 0;
  for (const run of wallRuns(layout)) {
    const { f, len } = wallFrame(run.p, run.q, run.n);
    // A dark reveal at the foot of every wall, as in a white-cube gallery.
    gap.push(wallBox(f, 0, len, 0, 0.05, 0, 0.015));
    const region = layout.regions[run.region];
    if (region?.kind !== 'room' || len < 2.2) continue;
    const ceil = ceilingOf(run.region);
    // Hang left to right with generous spacing; now and then one big work alone.
    let u = rng.range(0.6, 1.2);
    const solo = len < 7 && len > 3 && rng.chance(0.3);
    while (u < len - 0.6) {
      const room = len - 0.6 - u;
      if (room < 0.6) break;
      const w = solo ? Math.min(room, rng.range(1.8, 3.2)) : Math.min(room, rng.range(0.6, 1.8));
      const h = Math.min(ceil - 1.8, 2.4, Math.max(0.5, w * rng.range(0.6, 1.4)));
      const cu = solo ? len / 2 : u + w / 2;
      const cy = Math.max(1.5, 0.35 + h / 2 + 0.6);
      const uv = atlas.slots[slots[slot++ % slots.length]];
      if (rng.chance(0.6)) {
        // Framed: a slim moulding round the canvas.
        const fw = rng.range(0.04, 0.08);
        frames[rng.int(0, FRAME_COLORS.length - 1)].push(wallBox(f, cu - w / 2 - fw, cu + w / 2 + fw, cy - h / 2 - fw, cy + h / 2 + fw, 0, 0.05));
        canvases.push(wallPlane(f, cu, cy, 0.065, w, h, uv));
      } else {
        // Unframed canvas on a stretcher: white sides, picture on the face.
        wraps.push(wallBox(f, cu - w / 2, cu + w / 2, cy - h / 2, cy + h / 2, 0, 0.04));
        canvases.push(wallPlane(f, cu, cy, 0.055, w, h, uv));
      }
      // Wall label beside it.
      if (cu + w / 2 + 0.35 < len) labels.push(wallBox(f, cu + w / 2 + 0.2, cu + w / 2 + 0.34, 1.38, 1.48, 0, 0.015));
      if (solo) break;
      u += w + rng.range(1.0, 1.9);
    }
  }
  add(gap, decal(lambert(0x2a2a2c)));
  FRAME_COLORS.forEach((c, i) => add(frames[i], decal(lambert(c))));
  add(wraps, decal(lambert(0xf6f4ef)));
  add(labels, decal(lambert(0xffffff)));
  if (canvases.length) {
    const art = mergeGeometries(canvases);
    canvases.forEach((g) => g.dispose());
    // A touch of self-light so the works read as lit, the way gallery spots make them.
    group.add(new THREE.Mesh(track(art), decal(lambert(0xffffff, { map: atlas.texture, emissive: 0x303030 }), 2)));
  }

  // ---------- ceilings: light slots along each room and corridor
  const slotsGeo: THREE.BufferGeometry[] = [];
  const court = courtyardOf(layout);
  for (const r of layout.regions) {
    if (r.ceiling === undefined || r.id === court?.region) continue;
    const rect = regionRect(r.poly);
    const w = rect.x1 - rect.x0;
    const d = rect.z1 - rect.z0;
    const alongX = w >= d;
    const across = alongX ? d : w;
    const n = r.kind === 'room' ? Math.max(1, Math.floor(across / 2.6)) : 1;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const len = (alongX ? w : d) - 1.6;
      if (len <= 0) continue;
      const g = new THREE.BoxGeometry(alongX ? len : 0.22, 0.04, alongX ? 0.22 : len);
      g.translate(alongX ? (rect.x0 + rect.x1) / 2 : rect.x0 + w * t, r.ceiling - 0.02, alongX ? rect.z0 + d * t : (rect.z0 + rect.z1) / 2);
      slotsGeo.push(g);
    }
  }
  add(slotsGeo, track(new THREE.MeshBasicMaterial({ color: 0xffffff })));

  // ---------- exhibits: sculptures on plinths, benches
  const plinthMat = lambert(PLINTH);
  const plinths: THREE.BufferGeometry[] = [];
  const benches: THREE.BufferGeometry[] = [];
  const legs: THREE.BufferGeometry[] = [];
  const sculptureMats = [0x8a6a3a, 0x1e1e22, 0xc23b2e, 0x2a4fa0, 0xc8ccd4, 0xe0b030].map((c) => lambert(c, { flatShading: true }));
  for (const e of extra.exhibits ?? []) {
    if (e.kind === 'bench') {
      const g = new THREE.BoxGeometry(e.sx, 0.08, e.sz);
      g.translate(e.centre.x, e.height - 0.04, e.centre.z);
      benches.push(g);
      const alongX = e.sx > e.sz;
      for (const s of [-1, 1]) {
        const l = new THREE.BoxGeometry(alongX ? 0.08 : e.sx * 0.9, e.height - 0.08, alongX ? e.sz * 0.9 : 0.08);
        l.translate(e.centre.x + (alongX ? s * (e.sx / 2 - 0.15) : 0), (e.height - 0.08) / 2, e.centre.z + (alongX ? 0 : s * (e.sz / 2 - 0.15)));
        legs.push(l);
      }
      continue;
    }
    const pg = new THREE.BoxGeometry(e.sx, e.height, e.sz);
    pg.translate(e.centre.x, e.height / 2, e.centre.z);
    plinths.push(pg);
    const sculpture = makeSculpture(e.variant, Math.min(e.sx, e.sz));
    sculpture.position.set(e.centre.x, e.height, e.centre.z);
    sculpture.rotation.y = (e.variant * 1.3) % (Math.PI * 2);
    const mat = sculptureMats[(e.variant + Math.round(e.centre.x)) % sculptureMats.length];
    sculpture.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        track((o as THREE.Mesh).geometry);
        (o as THREE.Mesh).material = mat;
      }
    });
    group.add(sculpture);
  }
  add(plinths, plinthMat);
  add(benches, lambert(0x3a3330));
  add(legs, lambert(0x1e1e20));

  // The courtyard: pilotis under a white canopy, a reflecting pool, trees in planters.
  if (court) buildCourtyard(court, 'museum', layout.regions[court.region].ceiling ?? 6, group, track, layout.seed);

  // Key parts stand on white plinths too.
  const keyPlinth = track(new THREE.BoxGeometry(0.6, 1.0, 0.6));
  for (const k of layout.markers.keys) {
    const m = new THREE.Mesh(keyPlinth, plinthMat);
    m.position.set(k.pos.x, 0.5, k.pos.z);
    group.add(m);
  }

  // Even, neutral gallery light.
  group.add(new THREE.HemisphereLight(0xffffff, 0xd8d4cc, 3.0));
  const fill = new THREE.DirectionalLight(0xfffaf0, 0.9);
  fill.position.set(0.3, 1, 0.4);
  group.add(fill);

  return {
    group,
    fog: { color: new THREE.Color(FOG), near: 8, far: 45 },
    background: new THREE.Color(FOG),
    ...(court ? { sky: { zenith: 0x5b97cf, horizon: 0xdfe6ea } } : {}),
    groundAt: () => 0,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Abstract sculptures that read at low resolution; base at y = 0, about plinth-wide. */
function makeSculpture(variant: number, base: number): THREE.Group {
  const g = new THREE.Group();
  const s = base;
  const mesh = (geo: THREE.BufferGeometry, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  switch (variant % 8) {
    case 0: {
      const t = mesh(new THREE.TorusGeometry(s * 0.38, s * 0.12, 6, 14), 0, s * 0.5);
      t.rotation.y = 0.4;
      break;
    }
    case 1:
      mesh(new THREE.IcosahedronGeometry(s * 0.42, 0), 0, s * 0.42);
      break;
    case 2:
      // Stacked, turning blocks.
      for (let i = 0; i < 4; i++) {
        const b = mesh(new THREE.BoxGeometry(s * 0.5, s * 0.22, s * 0.5), 0, s * (0.11 + i * 0.22));
        b.rotation.y = i * 0.35;
      }
      break;
    case 3:
      mesh(new THREE.ConeGeometry(s * 0.3, s * 1.4, 4), 0, s * 0.7);
      mesh(new THREE.SphereGeometry(s * 0.16, 8, 6), 0, s * 1.5);
      break;
    case 4: {
      // Leaning slab.
      const b = mesh(new THREE.BoxGeometry(s * 0.12, s * 1.3, s * 0.6), 0, s * 0.6);
      b.rotation.z = 0.25;
      break;
    }
    case 5:
      // Three rings.
      for (let i = 0; i < 3; i++) {
        const t = mesh(new THREE.TorusGeometry(s * 0.3, s * 0.04, 4, 16), 0, s * 0.35);
        t.rotation.y = (i * Math.PI) / 3;
      }
      break;
    case 6:
      // A tall twisted bar.
      for (let i = 0; i < 8; i++) {
        const b = mesh(new THREE.BoxGeometry(s * 0.22, s * 0.2, s * 0.22), 0, s * (0.1 + i * 0.2));
        b.rotation.y = i * 0.2;
      }
      break;
    default:
      mesh(new THREE.SphereGeometry(s * 0.35, 10, 8), 0, s * 0.35);
      mesh(new THREE.BoxGeometry(s * 0.9, s * 0.06, s * 0.06), 0, s * 0.8);
  }
  return g;
}
