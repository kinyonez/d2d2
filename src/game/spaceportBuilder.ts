import * as THREE from 'three';
import { Rng } from '../core/rng';
import { BELT, beltVelocity, type PortCircle, type PortCorridor, type PortItem, type RimRun, type SpaceportExtra } from '../gen/spaceport';
import type { StageLayout, Vec2 } from '../gen/types';
import { Batch } from './batch';
import { orientedBox } from './geom';
import type { BuiltLevel } from './level';
import { decal, makeTexture } from './ps1';
import { PANEL_COLS, arcShare, lathePanelUv, slotWorks, sticker } from './spaceportPanels';
import { bar, equipment, floorRuns, helm, lockers, pods, sofas, type RoomKit } from './spaceportRooms';
import {
  STICKERS,
  adBand,
  beltTex,
  controlPanel,
  cushionTex,
  departureBoard,
  floorArrow,
  floorGlyphs,
  gatePlate,
  gaugePanel,
  infoBand,
  grating,
  kioskScreen,
  metalPanel,
  panelSheet,
  stickerSheet,
  stickerTex,
  switchPanel,
  terminalScreen,
  tvScreen,
} from './spaceportTextures';

/**
 * Space port (gen/spaceport.ts) in 3D, out among the stars.
 *
 * Clean: white and quiet, a 1960s film's idea of space travel. Domed halls whose rim rises from the
 * floor in one smooth curve, six window bays between six wall sectors, a thin white mullion now and
 * then; boarding gates in the wall sectors, each with its bridge reaching out to a docked ship; an
 * information counter under a ring of scrolling infographics and thinner rings of adverts over it,
 * kiosks round it, sofas facing the windows in one colour per hall, lounges of sofas and tulip tables, thin guide lines and arrows on
 * the floor. Rounded white tubes between, with a moving walkway each way, keeping to the right. The
 * white skin is moulded covers with narrow joints, small labels near their corners, and here and
 * there a slot showing a little of the works (spaceportPanels.ts).
 *
 * Dirty: dark and cramped, more ship than port: low polygonal rooms, pipes and hanging cables, a
 * few small portholes; ribbed tubes with grated floors. The rooms are control rooms, messes and
 * sleeping quarters, furnished in spaceportRooms.ts.
 */

type Track = <T extends { dispose(): void }>(x: T) => T;

const SOFA_COLOURS = [0xe8742a, 0x2a6ad8, 0xd83a3a, 0x3ab0a0, 0xe0b020, 0x8a4ad8, 0xf06aa0, 0x5a9a3a];
const GUIDE_COLOURS = [0x2a6ad8, 0xe8742a, 0x3ab0a0, 0xd83a3a, 0x8a4ad8];
const TAU = Math.PI * 2;

const polar = (c: Vec2, r: number, a: number): Vec2 => ({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r });

/**
 * Lathe of a (radius, height) profile round circle centre c, over angles a0..a1 (math angle, x = cos,
 * z = sin), in lengths of about segLen at radius rMax. Pieces that meet along a ring must be given the
 * same rMax: cut alike, they leave no cracks.
 */
function lathe(profile: [number, number][], c: Vec2, a0: number, a1: number, segLen = 1.2, rMax = Math.max(...profile.map((p) => p[0]))): THREE.BufferGeometry | null {
  if (profile.length < 2 || a1 - a0 < 1e-4) return null;
  const segs = Math.max(1, Math.ceil(((a1 - a0) * rMax) / segLen));
  const g = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segs,
    Math.PI / 2 - a1,
    a1 - a0,
  );
  return g.translate(c.x, 0, c.z);
}

/** The part of a profile (heights increasing) between y0 and y1, ends interpolated. */
function cut(profile: [number, number][], y0: number, y1: number): [number, number][] {
  const out: [number, number][] = [];
  const lerp = (a: [number, number], b: [number, number], y: number): [number, number] => {
    const t = (y - a[1]) / (b[1] - a[1] || 1);
    return [a[0] + (b[0] - a[0]) * t, y];
  };
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i];
    const b = profile[i + 1];
    if (b[1] < y0 || a[1] > y1) continue;
    if (a[1] < y0) out.push(lerp(a, b, y0));
    else if (!out.length || out[out.length - 1][1] < a[1]) out.push(a);
    if (b[1] > y1) {
      out.push(lerp(a, b, y1));
      break;
    }
    out.push(b);
  }
  return out.filter((p, i) => i === 0 || p[1] > out[i - 1][1] + 1e-5 || Math.abs(p[0] - out[i - 1][0]) > 1e-5);
}

/** Radius of a profile at height y. */
function radiusAt(profile: [number, number][], y: number): number {
  for (let i = 0; i < profile.length - 1; i++) if (profile[i + 1][1] >= y) return cut(profile, y, y + 1e-3)[0]?.[0] ?? profile[i][0];
  return 0;
}

/** Height of a profile at radius r (for the dome, r below the shoulder). */
function heightAt(profile: [number, number][], r: number): number {
  for (let i = profile.length - 1; i > 0; i--) {
    const a = profile[i];
    const b = profile[i - 1];
    if (a[0] <= r && b[0] >= r) return a[1] + ((b[1] - a[1]) * (r - a[0])) / (b[0] - a[0] || 1);
  }
  return profile[profile.length - 1][1];
}

/** Height of a corridor's cross-section overhead at lateral offset x (the lowest face above it). */
function ceilingAt(prof: [number, number][], x: number): number {
  let y = Infinity;
  for (let i = 0; i < prof.length - 1; i++) {
    const [s0, y0] = prof[i];
    const [s1, y1] = prof[i + 1];
    if ((s0 - x) * (s1 - x) > 0 || s0 === s1 || Math.max(y0, y1) < 1) continue;
    y = Math.min(y, y0 + ((y1 - y0) * (x - s0)) / (s1 - s0));
  }
  return y;
}

/**
 * A circle's rim runs, the corridor openings moved from the rim's half-degree steps onto their exact
 * edges (where the corridor's side walls meet the circle), the runs either side following.
 */
function rimRunsExact(c: PortCircle): RimRun[] {
  const angleGap = (a: number, b: number) => {
    const d = Math.abs((((a - b) % TAU) + TAU) % TAU);
    return Math.min(d, TAU - d);
  };
  const runs = c.rim.map((r) => ({ ...r }));
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.kind !== 'open') continue;
    const mid = (r.a0 + r.a1) / 2;
    const o = c.openings.reduce((b, x) => (angleGap(mid, x.angle) < angleGap(mid, b.angle) ? x : b));
    const centre = mid + ((((o.angle - mid + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
    const a0 = centre - o.half;
    const a1 = centre + o.half;
    const prev = runs[(i - 1 + runs.length) % runs.length];
    const next = runs[(i + 1) % runs.length];
    if (runs.length > 1) {
      prev.a1 += a0 - r.a0;
      next.a0 += a1 - r.a1;
    }
    r.a0 = a0;
    r.a1 = a1;
  }
  return runs.filter((r) => r.a1 - r.a0 > 1e-4);
}

/** Rim kind at angle a. */
function rimAt(c: PortCircle, a: number): 'wall' | 'window' | 'open' {
  const base = c.rim[0].a0;
  const x = base + ((((a - base) % TAU) + TAU) % TAU);
  for (const r of c.rim) if (x >= r.a0 && x < r.a1) return r.kind;
  return c.rim[c.rim.length - 1].kind;
}

/** Map a geometry's local (s across, y up, t along) positions into a corridor's frame. */
function alongCorridor(g: THREE.BufferGeometry, e: PortCorridor, t0: number, sgn = 1): THREE.BufferGeometry {
  const n = { x: -e.dir.z, z: e.dir.x };
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const s = pos.getX(i);
    const y = pos.getY(i);
    const t = t0 + pos.getZ(i) * sgn;
    pos.setXYZ(i, e.p0.x + e.dir.x * t + n.x * s, y, e.p0.z + e.dir.z * t + n.z * s);
  }
  pos.needsUpdate = true;
  // (s, y, t) -> (n, up, dir) is a mirror image (n x up = -dir), unless sgn turns t round: turn the
  // triangles back so one-sided boxes and pipes keep their outsides out.
  if (sgn > 0) flipWinding(g);
  g.computeVertexNormals();
  return g;
}

/** Reverse every triangle's winding. */
function flipWinding(g: THREE.BufferGeometry): void {
  const idx = g.index;
  if (idx) {
    for (let i = 0; i + 2 < idx.count; i += 3) {
      const b = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, b);
    }
    idx.needsUpdate = true;
    return;
  }
  for (const attr of Object.values(g.attributes) as THREE.BufferAttribute[]) {
    for (let i = 0; i + 2 < attr.count; i += 3)
      for (let c = 0; c < attr.itemSize; c++) {
        const b = attr.getComponent(i + 1, c);
        attr.setComponent(i + 1, c, attr.getComponent(i + 2, c));
        attr.setComponent(i + 2, c, b);
      }
    attr.needsUpdate = true;
  }
}

/** A tube of the given cross-section (s, y) along a corridor from tA to tB. */
function tube(e: PortCorridor, prof: [number, number][], tA: number, tB: number): THREE.BufferGeometry {
  const v: number[] = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const [s0, y0] = prof[i];
    const [s1, y1] = prof[i + 1];
    // (Wound so that, mirrored by alongCorridor's turn-back, the faces stay as they always were.)
    v.push(s0, y0, 0, s1, y1, 1, s1, y1, 0, s0, y0, 0, s0, y0, 1, s1, y1, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, tA + pos.getZ(i) * (tB - tA));
  return alongCorridor(g, e, 0);
}

/** A frame plate round a tube mouth: outer rectangle with the tube profile cut out, `depth` thick. */
function collar(e: PortCorridor, prof: [number, number][], outerS: number, outerY: number, t: number, depth: number, sgn: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-outerS, -0.05);
  shape.lineTo(outerS, -0.05);
  shape.lineTo(outerS, outerY);
  shape.lineTo(-outerS, outerY);
  shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(prof[0][0], Math.max(0, prof[0][1]));
  for (const [s, y] of prof.slice(1)) hole.lineTo(s, Math.max(0, y));
  hole.closePath();
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  return alongCorridor(g, e, t, sgn);
}

/**
 * An upright corridor wall at lateral offset s, y0..y1, tA..tB along, with rectangular holes
 * [t0, t1, ya, yb]: the wall round them, and panes to glaze them. With `depth`, the wall is that
 * thick (outwards, away from the corridor's middle): an outer face with the same holes, reveals
 * round each hole, caps along the top, bottom and ends; the panes sit in the outer face.
 */
function wallStrip(
  e: PortCorridor,
  s: number,
  y0: number,
  y1: number,
  tA: number,
  tB: number,
  holes: [number, number, number, number][],
  depth = 0,
): { solid: THREE.BufferGeometry; glazing: THREE.BufferGeometry } {
  const sv: number[] = [];
  const gv: number[] = [];
  /** A quad through four (s, y, t) corners in order. */
  const quad4 = (out: number[], a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  /** A rectangle in the face at offset `at`. */
  const face = (out: number[], at: number, t0: number, t1: number, ya: number, yb: number) => {
    if (t1 - t0 < 1e-4 || yb - ya < 1e-4) return;
    quad4(out, [at, ya, t0], [at, ya, t1], [at, yb, t1], [at, yb, t0]);
  };
  const outer = s + Math.sign(s || 1) * depth;
  const sorted = [...holes].sort((a, b) => a[0] - b[0]);
  for (const at of depth > 0 ? [s, outer] : [s]) {
    let t = tA;
    for (const [h0, h1, ya, yb] of sorted) {
      face(sv, at, t, h0, y0, y1);
      face(sv, at, h0, h1, y0, ya);
      face(sv, at, h0, h1, yb, y1);
      t = h1;
    }
    face(sv, at, t, tB, y0, y1);
  }
  for (const [h0, h1, ya, yb] of sorted) face(gv, depth > 0 ? outer : s, h0, h1, ya, yb);
  if (depth > 0) {
    // Reveals round each hole: sill, head and the two jambs.
    for (const [h0, h1, ya, yb] of sorted) {
      quad4(sv, [s, ya, h0], [outer, ya, h0], [outer, ya, h1], [s, ya, h1]);
      quad4(sv, [s, yb, h0], [s, yb, h1], [outer, yb, h1], [outer, yb, h0]);
      quad4(sv, [s, ya, h0], [s, yb, h0], [outer, yb, h0], [outer, ya, h0]);
      quad4(sv, [s, ya, h1], [outer, ya, h1], [outer, yb, h1], [s, yb, h1]);
    }
    // Caps: top and bottom edges, and the two ends.
    quad4(sv, [s, y1, tA], [s, y1, tB], [outer, y1, tB], [outer, y1, tA]);
    quad4(sv, [s, y0, tA], [outer, y0, tA], [outer, y0, tB], [s, y0, tB]);
    quad4(sv, [s, y0, tA], [s, y1, tA], [outer, y1, tA], [outer, y0, tA]);
    quad4(sv, [s, y0, tB], [outer, y0, tB], [outer, y1, tB], [s, y1, tB]);
  }
  const make = (v: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v.length ? v : [0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
    return alongCorridor(g, e, 0);
  };
  return { solid: make(sv), glazing: make(gv) };
}

/** Plane w × h centred at (c, y), facing `dir` (horizontal unit vector). */
function plane(c: Vec2, y: number, dir: Vec2, w: number, h: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(w, h).rotateY(Math.atan2(dir.x, dir.z)).translate(c.x, y, c.z);
}

/** Flat plane on the floor, its texture's up pointing along `dir`. */
function floorPlane(c: Vec2, dir: Vec2, w: number, l: number, y = 0.012): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(w, l)
    .rotateX(-Math.PI / 2)
    .rotateY(Math.atan2(-dir.x, -dir.z))
    .translate(c.x, y, c.z);
}

/** Segment between two points as a thin cylinder. */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 5): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

export function buildSpaceport(layout: StageLayout): BuiltLevel {
  const extra = layout.extra as unknown as SpaceportExtra;
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track: Track = (x) => (disposables.push(x), x);
  const batch = new Batch(group, track);
  const rng = new Rng(layout.seed).fork('spaceport3d');
  const ctx: Ctx = { layout, extra, group, track, batch, rng, animated: [] };

  const backdrop = buildBackdrop(layout.seed, track);
  if (extra.style === 'clean') buildClean(ctx);
  else buildDirty(ctx);
  batch.flush();

  const dirty = extra.style === 'dirty';
  if (dirty) {
    group.add(new THREE.HemisphereLight(0xa8b4cc, 0x4a4038, 2.4));
    const key = new THREE.DirectionalLight(0xc0d0ff, 0.6);
    key.position.set(0.3, 1, 0.2);
    group.add(key);
  } else {
    group.add(new THREE.HemisphereLight(0xf2f6ff, 0x8a96a8, 2.3));
    const sun = new THREE.DirectionalLight(0xfff6ea, 0.9);
    sun.position.set(-0.4, 0.6, 0.5);
    group.add(sun);
  }

  return {
    group,
    background: new THREE.Color(0x020308),
    fog: dirty ? { color: new THREE.Color(0x0a0c12), near: 6, far: 34 } : null,
    backdrop,
    maxDoorHeight: dirty ? 2.25 : 3.3,
    groundAt: () => 0,
    ...(dirty ? {} : { carryAt: (x: number, z: number) => beltVelocity(extra, x, z) }),
    ...(dirty ? { keyUnderlight: 0xffb860 } : {}),
    update(time: number) {
      for (const f of ctx.animated) f(time);
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

interface Ctx {
  layout: StageLayout;
  extra: SpaceportExtra;
  group: THREE.Group;
  track: Track;
  batch: Batch;
  rng: Rng;
  animated: ((time: number) => void)[];
}

// ---------------------------------------------------------------- outside

/** Stars all round and a small sun, drawn first and following the camera. */
function buildBackdrop(seed: number, track: Track): THREE.Group {
  const g = new THREE.Group();
  const rng = new Rng(seed).fork('backdrop');
  const n = 1400;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = rng.range(-1, 1);
    const a = rng.range(0, TAU);
    const s = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * s * 180, u * 180, Math.sin(a) * s * 180], i * 3);
    const b = rng.range(0.35, 1);
    const warm = rng.range(-0.1, 0.1);
    col.set([b * (1 + warm), b, b * (1 - warm)], i * 3);
  }
  const geo = track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(geo, track(new THREE.PointsMaterial({ size: 1, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false })));
  stars.renderOrder = -3;
  stars.frustumCulled = false;
  g.add(stars);

  // A small hard sun.
  const sun = new THREE.Mesh(track(new THREE.SphereGeometry(2.2, 8, 6)), track(new THREE.MeshBasicMaterial({ color: 0xfff8e8, fog: false, depthWrite: false })));
  sun.position.set(-0.4 * 170, 0.6 * 170, 0.5 * 170).normalize().multiplyScalar(170);
  sun.renderOrder = -2;
  g.add(sun);
  return g;
}

// ---------------------------------------------------------------- clean

function hallProfile(R: number, p: SpaceportExtra['params']): { profile: [number, number][]; glassTop: number; crown: number } {
  const k = 0.9;
  const s = 3;
  const out: [number, number][] = [];
  for (let i = 0; i <= 6; i++) {
    const t = (i / 6) * (Math.PI / 2);
    out.push([R - k + k * Math.sin(t), k - k * Math.cos(t)]);
  }
  out.push([R, p.wallH]);
  for (let i = 1; i <= 6; i++) {
    const t = (i / 6) * (Math.PI / 3);
    out.push([R - s + s * Math.cos(t), p.wallH + s * Math.sin(t)]);
  }
  const [rE, yE] = out[out.length - 1];
  const crown = yE + rE * 0.29;
  for (let i = 1; i <= 8; i++) {
    const u = i / 8;
    out.push([rE * (1 - u), yE + (crown - yE) * (1 - (1 - u) * (1 - u))]);
  }
  // The glazing stops below the top of the upright wall, short of the curve into the dome.
  return { profile: out, glassTop: p.wallH - 0.7, crown };
}

/** Thickness of the clean corridors' upright walls. */
const CLEAN_WALL = 0.22;

function corridorProfileClean(h: number, H: number): [number, number][] {
  const k = 0.35;
  const left: [number, number][] = [];
  for (let i = 0; i <= 4; i++) {
    const t = (i / 4) * (Math.PI / 2);
    left.push([-h + k - k * Math.sin(t), k - k * Math.cos(t)]);
  }
  const top: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const t = Math.PI - (i / 8) * Math.PI;
    top.push([h * Math.cos(t), H - 1 + Math.sin(t)]);
  }
  const right = left.map(([s, y]) => [-s, y] as [number, number]).reverse();
  return [...left, ...top, ...right];
}

function buildClean(ctx: Ctx) {
  const { extra, group, track, batch, layout } = ctx;
  const p = extra.params;
  const h = p.corridorW / 2;
  const H = p.corridorH;

  const paintTex = track(makeTexture('paint', layout.seed));
  const shellMat = track(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  shellMat.userData.ps1 = { map: paintTex, size: 3 };
  const floorMat = track(new THREE.MeshLambertMaterial({ color: 0xe9ecef, side: THREE.DoubleSide }));
  floorMat.userData.ps1 = { map: track(makeTexture('concrete', layout.seed + 1)), size: 6 };
  const paint = track(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const glow = track(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const glass = track(new THREE.MeshBasicMaterial({ color: 0xa8c4dc, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }));
  const hull = track(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const mapped = (tex: THREE.Texture, basic = true) =>
    decal(track(basic ? new THREE.MeshBasicMaterial({ map: track(tex), transparent: true }) : new THREE.MeshLambertMaterial({ map: track(tex), transparent: true })));

  const WHITE = 0xf6f7f8;
  const prof = corridorProfileClean(h, H);

  // ---------- the covers: white panels with joints; labels on them, slots between them
  const panelled = (tex: THREE.Texture) => {
    const m = track(new THREE.MeshLambertMaterial({ map: track(tex), color: WHITE, side: THREE.DoubleSide }));
    m.userData.ps1 = { map: paintTex, size: 3 };
    return m;
  };
  const wallPanels = panelled(panelSheet(layout.seed + 11, PANEL_COLS, 448, 0.75));
  const tubePanels = panelled(panelSheet(layout.seed + 12, PANEL_COLS, 256, 0.25));
  const domePanels = panelled(panelSheet(layout.seed + 13, PANEL_COLS, 320, 0.15, '#98a0ab'));
  const labels = decal(track(new THREE.MeshLambertMaterial({ map: track(stickerSheet(layout.seed + 14)), transparent: true })));
  /** The part of a profile's band yA..yB above `from`, as panels: u (in covers) from the angle. */
  const panelBand = (mat: THREE.Material, profile: [number, number][], c: Vec2, a0: number, a1: number, yA: number, yB: number, uAt: (a: number) => number, from = yA, to = yB, R = profile.reduce((r, q) => Math.max(r, q[0]), 0)) => {
    const piece = cut(profile, Math.max(yA, from), Math.min(yB, to));
    if (piece.length < 2 || a1 - a0 < 1e-4) return;
    batch.addUv(mat, lathePanelUv(lathe(piece, c, a0, a1, 1.2, R)!, a0, a1, piece.length, uAt, arcShare(cut(profile, yA, yB))));
  };

  /** A hall's wall between windows: covers 2 m wide, set out from its gate; a slot, a few labels. Returns the angles it is cut at. */
  const hallWall = (c: PortCircle, run: RimRun, profile: [number, number][], top: number, openBefore: boolean, openAfter: boolean): number[] => {
    const wr = new Rng(layout.seed + c.id * 1009 + Math.round(run.a0 * 1000));
    const mid = (run.a0 + run.a1) / 2;
    const turn = (a: number) => a + Math.round((mid - a) / TAU) * TAU;
    const gate = c.gates.map((g) => turn(g.angle)).find((a) => a > run.a0 && a < run.a1);
    const len = (run.a1 - run.a0) * c.R;
    const first = wr.int(0, PANEL_COLS - 1) + PANEL_COLS;
    const step = gate !== undefined ? 2 / c.R : (run.a1 - run.a0) / Math.max(1, Math.round(len / 2));
    const base = gate ?? run.a0;
    const uAt = (a: number) => first + (a - base) / step;
    // Joints with room for a slot: clear of the gate, the corridors' frames and the glazing.
    const lo = run.a0 + (openBefore ? 1.1 : 0.22) / c.R;
    const hi = run.a1 - (openAfter ? 1.1 : 0.22) / c.R;
    const joints: number[] = [];
    for (let k = Math.ceil((lo - base) / step); base + k * step < hi; k++) if (gate === undefined || k !== 0) joints.push(base + k * step);
    const band = (a0: number, a1: number, from: number, to: number) => panelBand(wallPanels, profile, c.c, a0, a1, 0, top, uAt, from, to);
    const cuts: number[] = [];
    if (joints.length && wr.chance(0.6)) {
      const a = wr.pick(joints);
      const w = 0.15;
      const depth = 0.16;
      const y0 = wr.range(1.05, 1.3);
      const y1 = y0 + wr.range(0.75, 1.05);
      const half = w / 2 / c.R;
      cuts.push(a - half, a + half);
      band(run.a0, a - half, 0, top);
      band(a + half, run.a1, 0, top);
      band(a - half, a + half, 0, y0);
      band(a - half, a + half, y1, top);
      const out = { x: Math.cos(a), z: Math.sin(a) };
      const inward = { x: -out.x, z: -out.z };
      // The recess: cheeks, sill and head.
      const mc = polar(c.c, c.R + depth / 2, a);
      for (const s of [-1, 1]) batch.add(paint, orientedBox(mc.x - out.z * s * (w / 2 + 0.005), mc.z + out.x * s * (w / 2 + 0.005), out.x, out.z, depth / 2, 0.005, y0, y1), 0xb4bbc4);
      for (const y of [y0 - 0.01, y1]) batch.add(paint, orientedBox(mc.x, mc.z, out.x, out.z, depth / 2, w / 2, y, y + 0.01), 0xb4bbc4);
      slotWorks(batch, paint, glow, polar(c.c, c.R + depth, a), inward, w, y0, y1, depth, wr);
      batch.addUv(labels, sticker(wr.pick([0, 1]), polar(c.c, c.R - 0.012, a + (wr.chance(0.5) ? 1 : -1) * (0.27 / c.R)), y0 + 0.12, inward, 0.13));
    } else band(run.a0, run.a1, 0, top);
    // A label by a lower or upper corner of a cover.
    for (const a of joints) {
      if (!wr.chance(0.55)) continue;
      const b = a + (wr.chance(0.5) ? 1 : -1) * (0.3 / c.R);
      if (b < lo || b > hi) continue;
      batch.addUv(labels, sticker(wr.int(2, STICKERS.length - 1), polar(c.c, c.R - 0.012, b), wr.pick([0.98, 2.6, 2.9]), { x: -Math.cos(b), z: -Math.sin(b) }, 0.11));
    }
    return cuts;
  };

  // ---------- halls
  for (const c of extra.circles) {
    if (!c.hall) continue;
    const { profile, glassTop, crown } = hallProfile(c.R, p);
    const cutY = H + 0.25;
    // The dome's covers, above the glazing: the shoulder, then rings with fewer covers the nearer
    // the crown, the joints of each ring meeting the next one's. The middle is plain.
    const yE = profile[profile.length - 9][1];
    const m = Math.round((TAU * c.R) / 2.4 / 4);
    const ringY = (f: number) => yE + (crown - yE) * (1 - (1 - f) * (1 - f));
    const rings: [number, number, number][] = [
      [glassTop, yE, 4 * m],
      [yE, ringY(0.25), 4 * m],
      [ringY(0.25), ringY(0.5), 2 * m],
      [ringY(0.5), ringY(0.74), m],
    ];
    const dome = (run: RimRun, from: number) => {
      if (from < glassTop) batch.add(shellMat, lathe(cut(profile, from, glassTop), c.c, run.a0, run.a1, 1.2, c.R)!, WHITE);
      for (const [ya, yb, n] of rings) panelBand(domePanels, profile, c.c, run.a0, run.a1, ya, yb, (a) => (a / TAU) * n, from);
      batch.add(shellMat, lathe(cut(profile, ringY(0.74), crown + 1), c.c, run.a0, run.a1, 1.2, c.R)!, WHITE);
    };
    c.rim.forEach((run, i) => {
      if (run.kind === 'wall') {
        const near = (k: number) => c.rim[(i + k + c.rim.length) % c.rim.length].kind === 'open';
        // (The dome over it is cut at the same angles, so the two meet without cracks.)
        const cuts = [run.a0, ...hallWall(c, run, profile, glassTop, near(-1), near(1)), run.a1];
        for (let k = 1; k < cuts.length; k++) dome({ ...run, a0: cuts[k - 1], a1: cuts[k] }, glassTop);
      } else if (run.kind === 'open') dome(run, cutY);
      else {
        const lip = lathe(cut(profile, 0, 0.12), c.c, run.a0, run.a1);
        if (lip) batch.add(shellMat, lip, WHITE);
        batch.add(glass, lathe(cut(profile, 0.12, glassTop), c.c, run.a0, run.a1)!);
        dome(run, glassTop);
        // Thin white mullions, far apart, and a slim band at the head of the glazing.
        const span = run.a1 - run.a0;
        const n = Math.max(1, Math.round((span * c.R) / 5.5));
        const glassProf = cut(profile, 0.05, glassTop + 0.05).map(([r, y]) => [r - 0.04, y] as [number, number]);
        for (let k = 1; k < n; k++) {
          const a = run.a0 + (span * k) / n;
          const w = 0.07 / c.R;
          batch.add(shellMat, lathe(glassProf, c.c, a - w, a + w)!, WHITE);
        }
        const band = cut(profile, glassTop - 0.12, glassTop).map(([r, y]) => [r - 0.05, y] as [number, number]);
        batch.add(shellMat, lathe(band, c.c, run.a0, run.a1)!, WHITE);
      }
    });
    // Floor and the hull beneath it (seen from the other halls).
    group.add(new THREE.Mesh(track(new THREE.CircleGeometry(c.R, 48).rotateX(-Math.PI / 2).translate(c.c.x, 0, c.c.z)), floorMat));
    batch.add(hull, new THREE.CylinderGeometry(c.R, c.R * 0.45, 3, 32, 1, true).translate(c.c.x, -1.5, c.c.z), 0xc8ccd2);
    batch.add(hull, new THREE.CircleGeometry(c.R * 0.45, 24).rotateX(Math.PI / 2).translate(c.c.x, -3, c.c.z), 0x9aa0a8);
    // A ring of light round the dome.
    // (Lights hang 5 cm or more clear of the shell, below it wherever they reach, so they never
    // flicker into it at a distance: the dome slopes under the ring, and falls away under the disc.)
    const rl = c.R - 3.4;
    batch.add(glow, new THREE.TorusGeometry(rl, 0.07, 4, 64).rotateX(Math.PI / 2).translate(c.c.x, heightAt(profile, rl + 0.07) - 0.13, c.c.z), 0xffffff);
    batch.add(glow, new THREE.CircleGeometry(1.4, 24).rotateX(Math.PI / 2).translate(c.c.x, heightAt(profile, 1.4) - 0.05, c.c.z), 0xf4f8ff);

    hallCentre(ctx, c);
    gatesClean(ctx, c, profile, labels);
    floorMarks(ctx, c, mapped);
  }

  // ---------- junctions
  for (const c of extra.circles) {
    if (c.hall) continue;
    const k = 0.35;
    const np: [number, number][] = [];
    for (let i = 0; i <= 4; i++) {
      const t = (i / 4) * (Math.PI / 2);
      np.push([c.R - k + k * Math.sin(t), k - k * Math.cos(t)]);
    }
    np.push([c.R, H - 0.4]);
    for (let i = 1; i <= 4; i++) {
      const t = (i / 4) * (Math.PI / 2);
      np.push([c.R - 0.4 + 0.4 * Math.cos(t), H - 0.4 + 0.4 * Math.sin(t)]);
    }
    np.push([0, H]);
    for (const run of c.rim) {
      const n = Math.max(1, Math.round(((run.a1 - run.a0) * c.R) / 1.6));
      if (run.kind !== 'open') panelBand(wallPanels, np, c.c, run.a0, run.a1, 0, H - 0.4, (a) => c.id + ((a - run.a0) / (run.a1 - run.a0)) * n);
      const pr = cut(np, run.kind === 'open' ? H - 0.02 : H - 0.4, H + 1);
      const g = lathe(pr, c.c, run.a0, run.a1, 1.2, c.R);
      if (g) batch.add(shellMat, g, WHITE);
    }
    group.add(new THREE.Mesh(track(new THREE.CircleGeometry(c.R, 24).rotateX(-Math.PI / 2).translate(c.c.x, 0, c.c.z)), floorMat));
    batch.add(glow, new THREE.CircleGeometry(0.6, 16).rotateX(Math.PI / 2).translate(c.c.x, H - 0.05, c.c.z), 0xf4f8ff);
    batch.add(hull, new THREE.CylinderGeometry(c.R, c.R * 0.6, 1.2, 16, 1, true).translate(c.c.x, -0.6, c.c.z), 0xc8ccd2);
  }

  // ---------- corridors
  const beltMap = track(beltTex());
  const belt = decal(track(new THREE.MeshLambertMaterial({ map: beltMap })));
  const beltEdge = decal(track(new THREE.MeshLambertMaterial({ color: 0xf0c850 })));
  ctx.animated.push((t) => (beltMap.offset.y = -((t * BELT.speed) / BELT_REPEAT) % 1));
  const arrowMat = mapped(floorArrow(layout.seed + 5), false);
  for (const e of extra.corridors) {
    const ca = extra.circles[e.a];
    const cb = extra.circles[e.b];
    const tA = e.t0 - (ca.hall ? 0.35 : 0.05);
    const tB = e.t1 + (cb.hall ? 0.35 : 0.05);
    // The tube without its upright walls; those are glazed, with a white mullion now and then.
    batch.add(shellMat, tube(e, prof.slice(0, 5), tA, tB), WHITE);
    // Covers about 2 m long, joints on the walls and the vault in line; a label here and there.
    const nP = Math.max(2, Math.round((tB - tA) / 2.1));
    const Lp = (tB - tA) / nP;
    const dir = e.dir;
    const nrm = { x: -dir.z, z: dir.x };
    const at = (t: number, s: number): Vec2 => ({ x: e.p0.x + dir.x * t + nrm.x * s, z: e.p0.z + dir.z * t + nrm.z * s });
    const wallY0 = 0.28;
    const wallY1 = H - 0.93;
    const panelsAlong = (g: THREE.BufferGeometry, vAt: (s: number, y: number) => number) => {
      const pos = g.attributes.position;
      const uv = new Float32Array(pos.count * 2);
      const st = (i: number): [number, number] => {
        const [x, z] = [pos.getX(i) - e.p0.x, pos.getZ(i) - e.p0.z];
        return [x * nrm.x + z * nrm.z, x * dir.x + z * dir.z];
      };
      for (let i = 0; i < pos.count; i += 3) {
        const c3 = [st(i), st(i + 1), st(i + 2)];
        // Lettering runs left to right as seen from inside, on either side.
        const sgn = c3[0][0] + c3[1][0] + c3[2][0] > 0 ? -1 : 1;
        c3.forEach(([s, t], k) => uv.set([(e.id + nP + (sgn * (t - tA)) / Lp + (sgn < 0 ? nP + 3 : 0)) / PANEL_COLS, vAt(s, pos.getY(i + k))], (i + k) * 2));
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      return g;
    };
    batch.addUv(tubePanels, panelsAlong(tube(e, prof.slice(5, 14), tA, tB), (s, y) => Math.min(1, Math.atan2(y - (H - 1), Math.abs(s) / h) / (Math.PI / 2))));
    batch.add(shellMat, tube(e, prof.slice(14), tA, tB), WHITE);
    // Small windows, few and far between, placed independently on each side.
    const wr = new Rng(layout.seed + e.id * 131);
    for (const s of [-1, 1]) {
      const panes: [number, number, number, number][] = [];
      // (Each in the middle of a cover.)
      for (let k = wr.int(1, 2); k < nP - 1; k += wr.int(2, 4)) if (wr.chance(0.8)) panes.push([tA + (k + 0.5) * Lp - 0.5, tA + (k + 0.5) * Lp + 0.5, 1.05, 1.8]);
      // A slot or two in the joints between the covers.
      const inward = { x: -nrm.x * s, z: -nrm.z * s };
      for (let k = wr.int(1, 4); k < nP; k += wr.int(4, 8)) {
        const t = tA + k * Lp;
        const y1 = wr.range(1.85, 2.05);
        panes.push([t - 0.075, t + 0.075, 1.08, y1]);
        slotWorks(batch, paint, glow, at(t, s * (h + CLEAN_WALL - 0.02)), inward, 0.15, 1.08, y1, CLEAN_WALL - 0.02, wr);
        batch.addUv(labels, sticker(wr.pick([0, 1]), at(t + (wr.chance(0.5) ? 0.26 : -0.26), s * (h - 0.012)), 1.95, inward, 0.12));
      }
      for (let k = 1; k < nP; k++) {
        if (!wr.chance(0.3)) continue;
        batch.addUv(labels, sticker(wr.int(2, STICKERS.length - 1), at(tA + k * Lp + (wr.chance(0.5) ? 0.27 : -0.27), s * (h - 0.012)), wr.pick([1.15, 2.1]), inward, 0.1));
      }
      // (A little past the cove and the vault, behind them, so no crack shows at the joins.)
      // A thick wall, so the window openings show its depth.
      const { solid, glazing } = wallStrip(e, s * h, wallY0, wallY1, tA, tB, panes, CLEAN_WALL);
      batch.addUv(tubePanels, panelsAlong(solid, (_, y) => (y - wallY0) / (wallY1 - wallY0)));
      batch.add(glass, glazing);
    }
    const fl = new THREE.PlaneGeometry(2 * h - 0.4, tB - tA).rotateX(-Math.PI / 2);
    // (PlaneGeometry after rotateX lies in x/z: x across, z along — map through the corridor frame.)
    fl.translate(0, 0.002, 0);
    const flat = fl.clone();
    const pos = flat.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, (tA + tB) / 2 + pos.getZ(i));
    group.add(new THREE.Mesh(track(alongCorridor(flat, e, 0)), floorMat));
    fl.dispose();
    // Underside of the tube, seen from outside.
    batch.add(hull, tube(e, [
      [-h, 0],
      [-h * 0.6, -0.6],
      [h * 0.6, -0.6],
      [h, 0],
    ], tA, tB), 0xc8ccd2);
    // A light strip down the ceiling, a blue line along each wall.
    // (Its top 5 cm under the vault's facets where they come lowest, at its edges.)
    batch.add(glow, alongCorridor(new THREE.BoxGeometry(0.34, 0.03, tB - tA - 0.8).translate(0, ceilingAt(prof, 0.17) - 0.065, (tA + tB) / 2), e, 0), 0xf6faff);
    for (const s of [-1, 1]) batch.add(glow, alongCorridor(new THREE.BoxGeometry(0.02, 0.05, tB - tA - 0.8).translate(s * (h - 0.03), 0.45, (tA + tB) / 2), e, 0), 0x4a8ae8);
    walkways(ctx, e, { belt, edge: beltEdge, plate: paint, rail: shellMat, glass, arrow: arrowMat });
    // Frames round the mouths.
    if (ca.hall) batch.add(shellMat, collar(e, prof, h + 0.7, H + 0.7, tA, 0.3, -1), WHITE);
    else batch.add(shellMat, collar(e, prof, h + 0.12, H + 0.2, tA, 0.08, -1), WHITE);
    if (cb.hall) batch.add(shellMat, collar(e, prof, h + 0.7, H + 0.7, tB, 0.3, 1), WHITE);
    else batch.add(shellMat, collar(e, prof, h + 0.12, H + 0.2, tB, 0.08, 1), WHITE);
  }

  // ---------- furniture
  for (const it of extra.items) furnitureClean(ctx, it, paint, glow);

}

/** Metres of walkway to one repeat of its belt texture (four pallets). */
const BELT_REPEAT = 1.6;
/** Width of the yellow line down each edge of a belt (polygons, not texture, so it stays sharp afar). */
const BELT_EDGE = 0.05;

/**
 * A corridor's two moving walkways (BELT), each running to the right of its way: the belt, a metal
 * plate at either end (an arrow on the one to step on from), and on the wall side a low glass
 * balustrade with a rubber handrail looping round it.
 */
function walkways(ctx: Ctx, e: PortCorridor, m: { belt: THREE.Material; edge: THREE.Material; plate: THREE.Material; rail: THREE.Material; glass: THREE.Material; arrow: THREE.Material }) {
  const { batch } = ctx;
  const t0 = e.t0 + BELT.end;
  const t1 = e.t1 - BELT.end;
  const L = t1 - t0;
  if (L < 1.5) return;
  const n = { x: -e.dir.z, z: e.dir.x };
  const mid = (BELT.s0 + BELT.s1) / 2;
  const w = BELT.s1 - BELT.s0;
  // The handrail's side view: a loop with round ends, y0 to y1.
  const [y0, y1] = [0.1, 0.96];
  const r = (y1 - y0) / 2;
  const loop = (inset: number, path: THREE.Path) => {
    path.absarc(t1 - 0.1 - r, y0 + r, r - inset, -Math.PI / 2, Math.PI / 2, false);
    path.absarc(t0 + 0.1 + r, y0 + r, r - inset, Math.PI / 2, (Math.PI * 3) / 2, false);
    path.closePath();
  };
  /** A side view (t, y) turned into the corridor, `depth` thick about offset s. */
  const sideways = (shape: THREE.Shape, s: number, depth: number) => {
    const g = depth ? new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 }) : new THREE.ShapeGeometry(shape, 8);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, s - depth / 2 + pos.getZ(i), pos.getY(i), pos.getX(i));
    return alongCorridor(g, e, 0);
  };
  for (const side of [1, -1]) {
    const way = { x: e.dir.x * side, z: e.dir.z * side };
    const at = (t: number, s: number): Vec2 => ({ x: e.p0.x + e.dir.x * t + n.x * s, z: e.p0.z + e.dir.z * t + n.z * s });
    // The belt, its texture running its way; in short lengths, so it lies steady on the floor.
    const pieces = Math.ceil(L / 2);
    for (let k = 0; k < pieces; k++) {
      const l = L / pieces;
      const from = side > 0 ? t0 + k * l : t1 - k * l;
      const g = floorPlane(at(from + (side * l) / 2, side * mid), way, w - 2 * BELT_EDGE, l, 0.014);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setY(i, ((k + uv.getY(i)) * l) / BELT_REPEAT);
      batch.addUv(m.belt, g);
      for (const s of [BELT.s0 + BELT_EDGE / 2, BELT.s1 - BELT_EDGE / 2]) batch.addUv(m.edge, floorPlane(at(from + (side * l) / 2, side * s), way, BELT_EDGE, l, 0.014));
    }
    for (const end of [t0 - 0.3, t1 + 0.3]) {
      const q = at(end, side * mid);
      batch.add(m.plate, orientedBox(q.x, q.z, e.dir.x, e.dir.z, 0.32, w / 2 + 0.05, -0.02, 0.018), 0xc2c8d0);
      // A yellow edge where the belt dives under the plate.
      const edge = at(end === t0 - 0.3 ? t0 + 0.02 : t1 - 0.02, side * mid);
      batch.add(m.plate, orientedBox(edge.x, edge.z, e.dir.x, e.dir.z, 0.025, w / 2, 0, 0.022), 0xf0c850);
    }
    batch.addUv(m.arrow, floorPlane(at(side > 0 ? t0 - 0.3 : t1 + 0.3, side * mid), way, 0.25, 0.5, 0.024));
    const outer = new THREE.Shape();
    loop(0, outer);
    const hole = new THREE.Path();
    loop(0.055, hole);
    outer.holes.push(hole);
    batch.add(m.rail, sideways(outer, side * BELT.rail, 0.07), 0x4a525e);
    const pane = new THREE.Shape();
    loop(0.055, pane);
    batch.add(m.glass, sideways(pane, side * BELT.rail, 0));
    // The white base it stands on.
    const q = at((t0 + t1) / 2, side * (BELT.rail + 0.01));
    batch.add(m.plate, orientedBox(q.x, q.z, e.dir.x, e.dir.z, L / 2, 0.08, 0, 0.16), 0xf6f7f8);
  }
}

/**
 * A band of screen round the hall's centre at radius r from y0 to y1, showing `tex` outside and in,
 * scrolling round at `speed` (turns a second; negative the other way). Unframed, and floating: no
 * rods hang it from the dome. The texture may repeat round the band (its repeat.x, set by the caller).
 */
function screenRing(ctx: Ctx, c: PortCircle, ring: { r: number; y0: number; y1: number; tex: THREE.Texture; speed: number }) {
  const { track, group } = ctx;
  const { r, y0, y1, tex, speed } = ring;
  const outside = new THREE.Mesh(track(new THREE.CylinderGeometry(r, r, y1 - y0, 48, 1, true)), track(new THREE.MeshBasicMaterial({ map: tex })));
  outside.position.set(c.c.x, (y0 + y1) / 2, c.c.z);
  group.add(outside);
  // The inside face shows the same picture, scrolling the same way: seen from within, the band
  // runs the other way round, so its texture is mirrored (u -> -u) to read the right way round.
  const texInside = track(tex.clone());
  texInside.repeat.x = -tex.repeat.x;
  texInside.needsUpdate = true;
  const inside = new THREE.Mesh(
    track(new THREE.CylinderGeometry(r - 0.01, r - 0.01, y1 - y0, 48, 1, true)),
    track(new THREE.MeshBasicMaterial({ map: texInside, side: THREE.BackSide })),
  );
  inside.position.copy(outside.position);
  group.add(inside);
  ctx.animated.push((t) => {
    tex.offset.x = (((t * speed) % 1) + 1) % 1;
    texInside.offset.x = tex.offset.x;
  });
}

function hallCentre(ctx: Ctx, c: PortCircle) {
  const { track, layout } = ctx;
  // The ring sign: departure lists, way signs and maps scrolling round, floating over the counter.
  const signR = 2.8;
  const [y0, y1] = [2.5, 4.35];
  // Texels about square: the band is as many pixels round as the ring is tall in them.
  const info = track(infoBand(layout.seed + c.id * 31, Math.round((TAU * signR * 128) / (y1 - y0)), 128));
  screenRing(ctx, c, { r: signR, y0, y1, tex: info, speed: 0.012 + (c.id % 3) * 0.004 });
  // Over it, thinner rings of adverts, each its own size, turning their own ways at their own
  // speeds.
  const rng = new Rng(layout.seed * 7 + c.id * 101);
  const ads: [number, number][] = [
    [2.15, 0.42],
    [3.45, 0.36],
    [1.65, 0.3],
    [2.55, 0.26],
  ];
  let y = y1 + 0.32;
  ads.forEach(([r, hh], i) => {
    const px = 48 / hh;
    const tex = track(adBand(layout.seed + c.id * 53 + i * 17, TAU * r * px, 48));
    const speed = (i % 2 ? -1 : 1) * rng.range(0.004, 0.009) * (2.8 / r);
    screenRing(ctx, c, { r, y0: y, y1: y + hh, tex, speed });
    y += hh + rng.range(0.22, 0.34);
  });
  // Two big rings out towards the rim, tall enough to read from across the hall: one well inside
  // the dome's ring of light (R - 3.4), one between it and the stack over the counter. The picture
  // repeats round them, a few panels' worth of texture at a time, so the panels keep their size.
  const big: [number, number, number][] = [
    [c.R - 5.2, 4.9, 0.85],
    [Math.max(5.2, c.R - 8.4), 6.05, 0.7],
  ];
  big.forEach(([r, yb, hh], i) => {
    const px = 48 / hh;
    const round = TAU * r * px;
    const reps = Math.ceil(round / 2048);
    const tex = track(adBand(layout.seed + c.id * 59 + i * 23 + 400, round / reps, 48));
    tex.repeat.x = reps;
    const speed = (i % 2 ? 1 : -1) * rng.range(0.0012, 0.002);
    screenRing(ctx, c, { r, y0: yb, y1: yb + hh, tex, speed });
  });
}

function gatesClean(ctx: Ctx, c: PortCircle, profile: [number, number][], labels: THREE.Material) {
  const { batch, track, group, layout, extra } = ctx;
  const p = extra.params;
  const paint = track(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const hullMat = track(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const glow = track(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const accent = SOFA_COLOURS[c.palette];
  const accentCss = `#${accent.toString(16).padStart(6, '0')}`;
  const R = c.R;
  for (const g of c.gates) {
    const out = { x: Math.cos(g.angle), z: Math.sin(g.angle) };
    const tan = { x: -out.z, z: out.x };
    const inward = { x: -out.x, z: -out.z };
    const r0 = R - p.inset - 0.05;
    // The gate module: a block standing out of the wall through the cove.
    const mid = (r0 + R + 0.2) / 2;
    const mc = polar(c.c, mid, g.angle);
    batch.add(paint, orientedBox(mc.x, mc.z, tan.x, tan.z, 1.7, (R + 0.2 - r0) / 2, 0, 3.5), 0xf6f7f8);
    // The door drawn on its face: two leaves, a seam, a lit head; the gate number above.
    const face = polar(c.c, r0 - 0.012, g.angle);
    batch.add(paint, plane(face, 1.3, inward, 1.9, 2.6), 0xdfe3e8);
    const face2 = polar(c.c, r0 - 0.02, g.angle);
    batch.add(paint, plane(face2, 1.3, inward, 0.03, 2.6), 0x9aa0a8);
    batch.add(glow, plane(face2, 2.66, inward, 1.9, 0.08), 0xbfe0ff);
    const plateMat = decal(track(new THREE.MeshBasicMaterial({ map: track(gatePlate(g.number, accentCss)) })));
    group.add(new THREE.Mesh(track(plane(face2, 3.05, inward, 1.2, 0.4)), plateMat));
    // A departures board on the wall above.
    const boardMat = decal(track(new THREE.MeshBasicMaterial({ map: track(departureBoard(layout.seed + g.number)) })));
    const wallR = radiusAt(profile, 4.0) - 0.06;
    group.add(new THREE.Mesh(track(plane(polar(c.c, wallR, g.angle), 4.1, inward, 2.4, 1.2)), boardMat));

    // Labels beside the door, at its edges.
    const lr = new Rng(layout.seed * 3 + g.number);
    for (const s of [-1, 1]) {
      const q = { x: face2.x + tan.x * s * 1.32, z: face2.z + tan.z * s * 1.32 };
      if (lr.chance(0.7)) batch.addUv(labels, sticker(lr.int(0, STICKERS.length - 1), q, lr.pick([0.45, 1.5, 1.62]), inward, 0.14));
      batch.addUv(labels, sticker(lr.pick([4, 5, 6]), q, 3.2, inward, 0.1));
    }

    if (!g.jetway) continue;
    // The boarding bridge out to the ship, on a strut.
    const L = p.jetway;
    const jc = polar(c.c, R + L / 2, g.angle);
    batch.add(hullMat, orientedBox(jc.x, jc.z, out.x, out.z, L / 2, 1.3, 0, 3.2), 0xeef0f2);
    for (const s of [-1, 1]) {
      const wc = { x: jc.x + tan.x * s * 1.31, z: jc.z + tan.z * s * 1.31 };
      batch.add(glow, orientedBox(wc.x, wc.z, out.x, out.z, L / 2 - 0.6, 0.01, 1.4, 2.2), 0x1a2a3a);
    }
    batch.add(paint, orientedBox(jc.x, jc.z, out.x, out.z, 0.3, 0.3, -7, 0), 0xc8ccd2);
    // The ship, lying along the rim.
    const S = p.ship;
    const sc = polar(c.c, R + L + S * 0.32, g.angle);
    const body = new THREE.SphereGeometry(1, 20, 12).scale(S, S * 0.28, S * 0.34);
    body.rotateY(-Math.atan2(tan.z, tan.x)).translate(sc.x, 1.6, sc.z);
    batch.add(hullMat, body, 0xf2f3f4);
    const stripe = new THREE.SphereGeometry(1, 20, 4, 0, TAU, Math.PI * 0.46, Math.PI * 0.08).scale(S * 1.005, S * 0.282, S * 0.343);
    stripe.rotateY(-Math.atan2(tan.z, tan.x)).translate(sc.x, 1.6, sc.z);
    batch.add(hullMat, stripe, accent);
    // Swept wings and a fin.
    for (const s of [-1, 1]) {
      const wing = new THREE.BufferGeometry();
      wing.setAttribute('position', new THREE.Float32BufferAttribute([0.2 * S, 0, 0, -0.55 * S, 0, 0, -0.75 * S, 0, s * 0.85 * S], 3));
      wing.computeVertexNormals();
      wing.rotateY(-Math.atan2(tan.z, tan.x)).translate(sc.x, 1.2, sc.z);
      batch.add(hullMat, wing, 0xe4e6ea);
    }
    const fin = new THREE.BufferGeometry();
    fin.setAttribute('position', new THREE.Float32BufferAttribute([-0.4 * S, 0, 0, -0.85 * S, 0, 0, -0.9 * S, 0.45 * S, 0], 3));
    fin.computeVertexNormals();
    fin.rotateY(-Math.atan2(tan.z, tan.x)).translate(sc.x, 1.6 + S * 0.2, sc.z);
    batch.add(hullMat, fin, 0xe4e6ea);
    // A row of lit cabin windows and the engines' glow.
    for (let k = -5; k <= 5; k++) {
      const wq = { x: sc.x + tan.x * k * S * 0.12 - out.x * S * 0.335, z: sc.z + tan.z * k * S * 0.12 - out.z * S * 0.335 };
      batch.add(glow, new THREE.BoxGeometry(0.25, 0.18, 0.25).translate(wq.x, 2.0, wq.z), 0xffe8b0);
    }
    const eq = { x: sc.x - tan.x * S * 0.98, z: sc.z - tan.z * S * 0.98 };
    batch.add(glow, new THREE.SphereGeometry(S * 0.12, 10, 6).translate(eq.x, 1.6, eq.z), 0x8ac8ff);
  }
}

function floorMarks(ctx: Ctx, c: PortCircle, mapped: (tex: THREE.Texture, basic?: boolean) => THREE.Material) {
  const { group, track, layout } = ctx;
  const rng = new Rng(layout.seed + c.id * 97);
  const arrowMat = mapped(floorArrow(layout.seed + c.id), false);
  const glyphMat = mapped(floorGlyphs(layout.seed + c.id * 3), false);
  const lines = decal(track(new THREE.MeshBasicMaterial({ vertexColors: true })), 1);
  const lineGeos: THREE.BufferGeometry[] = [];
  const ring = new THREE.RingGeometry(2.9, 2.96, 64).rotateX(-Math.PI / 2).translate(c.c.x, 0.006, c.c.z);
  lineGeos.push(colourise(ring, 0x9aa4b0));
  c.openings.forEach((o, i) => {
    const d = { x: Math.cos(o.angle), z: Math.sin(o.angle) };
    // A thin guide line from the counter's ring to the corridor, an arrow and some lettering by it.
    const r0 = 2.96;
    const r1 = c.R - 1.4;
    const off = (i % 2 ? 1 : -1) * 0.35;
    const t = { x: -d.z, z: d.x };
    const mid = { x: c.c.x + d.x * ((r0 + r1) / 2) + t.x * off, z: c.c.z + d.z * ((r0 + r1) / 2) + t.z * off };
    lineGeos.push(colourise(floorPlane(mid, d, 0.06, r1 - r0, 0.007), GUIDE_COLOURS[i % GUIDE_COLOURS.length]));
    const ap = polar(c.c, c.R * 0.6, o.angle);
    group.add(new THREE.Mesh(track(floorPlane({ x: ap.x - t.x * off, z: ap.z - t.z * off }, d, 0.6, 1.2)), arrowMat));
    const gp = polar(c.c, c.R * 0.6 - 1.1, o.angle);
    group.add(new THREE.Mesh(track(floorPlane({ x: gp.x - t.x * off, z: gp.z - t.z * off }, t, 0.12, 1.8)), glyphMat));
  });
  for (const g of c.gates) {
    const d = { x: Math.cos(g.angle), z: Math.sin(g.angle) };
    const t = { x: -d.z, z: d.x };
    const gp = polar(c.c, c.R - 2.6 - rng.range(0, 0.6), g.angle);
    group.add(new THREE.Mesh(track(floorPlane(gp, t, 0.12, 2.2)), glyphMat));
  }
  const merged = lineGeos.length ? mergeColoured(lineGeos) : null;
  if (merged) group.add(new THREE.Mesh(track(merged), lines));
}

function colourise(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const col = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

function mergeColoured(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = geos.map((g) => {
    const x = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'color') x.deleteAttribute(k);
    return x;
  });
  let total = 0;
  for (const g of flat) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of flat) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    col.set(g.attributes.color.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// ---------------------------------------------------------------- bent bands (clean furniture)

type P2 = [number, number];

/** Forward lean of the kiosk's stem from the vertical: the counter's foot and the sofas' legs share it. */
const KIOSK_LEAN = (20 * Math.PI) / 180;

/** A polyline with each inner corner i rounded by an arc of radius radii[i - 1], in about `step`-radian pieces. */
function roundPath(pts: P2[], radii: number[], step = 0.25): P2[] {
  const out: P2[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const u: P2 = [(a[0] - b[0]) / la, (a[1] - b[1]) / la];
    const w: P2 = [(c[0] - b[0]) / lc, (c[1] - b[1]) / lc];
    const half = Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1]))) / 2;
    const turn = Math.PI - 2 * half;
    const rho = radii[i - 1];
    const tl = Math.min(rho / Math.tan(half), la * 0.49, lc * 0.49);
    const r = tl * Math.tan(half);
    // The arc's centre lies along the bisector, r / sin(half) from the corner.
    const bis: P2 = [u[0] + w[0], u[1] + w[1]];
    const bl = Math.hypot(bis[0], bis[1]);
    const cen: P2 = [b[0] + (bis[0] / bl) * (r / Math.sin(half)), b[1] + (bis[1] / bl) * (r / Math.sin(half))];
    const p0: P2 = [b[0] + u[0] * tl, b[1] + u[1] * tl];
    const p1: P2 = [b[0] + w[0] * tl, b[1] + w[1] * tl];
    const t0 = Math.atan2(p0[1] - cen[1], p0[0] - cen[0]);
    let dt = Math.atan2(p1[1] - cen[1], p1[0] - cen[0]) - t0;
    if (dt > Math.PI) dt -= TAU;
    if (dt < -Math.PI) dt += TAU;
    const n = Math.max(2, Math.ceil(turn / step));
    for (let k = 0; k <= n; k++) {
      const t = t0 + (dt * k) / n;
      out.push([cen[0] + Math.cos(t) * r, cen[1] + Math.sin(t) * r]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Cross-section of a band along a path: the path offset by o0 and o1 along its left normal, closed
 * across both ends. Returns the outline (counter-clockwise) and which of its points are sharp.
 */
function bandOutline(path: P2[], o0: number, o1: number): { pts: P2[]; sharp: boolean[] } {
  const normals = path.map((_, i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] as P2;
  });
  const off = (o: number) => path.map((p, i) => [p[0] + normals[i][0] * o, p[1] + normals[i][1] * o] as P2);
  const pts = [...off(o0), ...off(o1).reverse()];
  const sharp = pts.map((_, i) => i === 0 || i === path.length - 1 || i === path.length || i === pts.length - 1);
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) {
    pts.reverse();
    sharp.reverse();
  }
  return { pts, sharp };
}

/** Where a cross-section stands at a point along the sweep: its origin, its v axis and the way along. */
interface SweepFrame {
  o: THREE.Vector3;
  v: THREE.Vector3;
  along: THREE.Vector3;
}

/**
 * A cross-section (v across, y up) swept through `frames`, capped at both ends. Normals are shared
 * round the smooth parts of the outline (the bends read as rounded) and split at its sharp points.
 */
function sweep(outline: { pts: P2[]; sharp: boolean[] }, frames: SweepFrame[]): THREE.BufferGeometry {
  const { pts, sharp } = outline;
  const n = pts.length;
  const up = new THREE.Vector3(0, 1, 0);
  const at = (f: SweepFrame, p: P2) => f.o.clone().addScaledVector(f.v, p[0]).addScaledVector(up, p[1]);
  // 2D outward normal of edge i (from point i to i + 1) of a counter-clockwise outline.
  const edgeN = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l] as P2;
  });
  const vertN = (i: number, edge: number): P2 => {
    if (sharp[i]) return edgeN[edge];
    const a = edgeN[(i - 1 + n) % n];
    const b = edgeN[i];
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  const pos: number[] = [];
  const nor: number[] = [];
  const tri = (ps: THREE.Vector3[], ns: THREE.Vector3[], want: THREE.Vector3) => {
    const face = new THREE.Vector3().subVectors(ps[1], ps[0]).cross(new THREE.Vector3().subVectors(ps[2], ps[0]));
    const order = face.dot(want) < 0 ? [0, 2, 1] : [0, 1, 2];
    for (const k of order) {
      pos.push(ps[k].x, ps[k].y, ps[k].z);
      nor.push(ns[k].x, ns[k].y, ns[k].z);
    }
  };
  const world = (f: SweepFrame, m: P2) => f.v.clone().multiplyScalar(m[0]).addScaledVector(up, m[1]).normalize();
  for (let s = 0; s + 1 < frames.length; s++) {
    const [f0, f1] = [frames[s], frames[s + 1]];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [ni, nj] = [vertN(i, i), vertN(j, i)];
      const a = at(f0, pts[i]);
      const b = at(f0, pts[j]);
      const c = at(f1, pts[j]);
      const d = at(f1, pts[i]);
      const [na0, nb0, nb1, na1] = [world(f0, ni), world(f0, nj), world(f1, nj), world(f1, ni)];
      const want = world(f0, edgeN[i]);
      tri([a, b, c], [na0, nb0, nb1], want);
      tri([a, c, d], [na0, nb1, na1], want);
    }
  }
  const caps = THREE.ShapeUtils.triangulateShape(pts.map(([x, y]) => new THREE.Vector2(x, y)), []);
  for (const [f, sgn] of [[frames[0], -1], [frames[frames.length - 1], 1]] as const) {
    const want = f.along.clone().multiplyScalar(sgn);
    for (const [i, j, k] of caps) tri([at(f, pts[i]), at(f, pts[j]), at(f, pts[k])], [want, want, want], want);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** Frames straight across an item, from u0 to u1 (right of `face`), the section's v along `face`. */
function straightFrames(it: { c: Vec2; face: Vec2 }, u0: number, u1: number): SweepFrame[] {
  const right = new THREE.Vector3(-it.face.z, 0, it.face.x);
  const v = new THREE.Vector3(it.face.x, 0, it.face.z);
  return [u0, u1].map((u) => ({ o: new THREE.Vector3(it.c.x, 0, it.c.z).addScaledVector(right, u), v, along: right }));
}

/** Frames round a bench's arc from angle b0 to b1, the section's v pointing the way the sitters face. */
function arcFrames(bench: NonNullable<PortItem['bench']>, b0: number, b1: number): SweepFrame[] {
  const n = Math.max(1, Math.ceil((Math.abs(b1 - b0) * bench.r) / 0.15));
  const s = bench.inward ? -1 : 1;
  return Array.from({ length: n + 1 }, (_, k) => {
    const a = b0 + ((b1 - b0) * k) / n;
    const q = polar(bench.o, bench.r, a);
    return {
      o: new THREE.Vector3(q.x, 0, q.z),
      v: new THREE.Vector3(Math.cos(a) * s, 0, Math.sin(a) * s),
      along: new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)),
    };
  });
}

function furnitureClean(ctx: Ctx, it: PortItem, paint: THREE.Material, glow: THREE.Material) {
  const { batch, extra, track, group, layout } = ctx;
  const c = extra.circles[it.circle];
  const colour = SOFA_COLOURS[c.palette];
  const WHITE = 0xf6f7f8;
  switch (it.kind) {
    case 'counter': {
      // The desk's lower part narrows to the floor at the kiosks' lean, flaring into it at the foot.
      const lean = Math.tan(KIOSK_LEAN);
      const desk: P2 = [2.2, 0.9];
      const foot: P2 = [desk[0] - desk[1] * lean, 0];
      const ring: P2[] = [
        [1.6, 0],
        ...roundPath([[1.6, 0], foot, desk], [0.18], 0.2).slice(1, -1),
        desk,
        [2.32, 1.02],
        [2.32, 1.08],
        [1.5, 1.08],
        [1.5, 1.02],
        [1.6, 0.95],
        // The inner wall back down to the floor: the staff's side is closed too.
        [1.6, 0],
      ];
      batch.add(paint, new THREE.LatheGeometry(ring.map(([r, y]) => new THREE.Vector2(r, y)), 48).translate(it.c.x, 0, it.c.z), WHITE);
      const at = (y: number) => foot[0] + y * lean + 0.012;
      batch.add(glow, new THREE.CylinderGeometry(at(0.725), at(0.675), 0.05, 48, 1, true).translate(it.c.x, 0.7, it.c.z), 0x7ab8ff);
      // A column of light in the middle, up to the sign.
      batch.add(paint, new THREE.CylinderGeometry(0.35, 0.45, 1.0, 16).translate(it.c.x, 0.5, it.c.z), 0xe4e8ec);
      break;
    }
    case 'kiosk': {
      // One bent band: a foot lying on the floor towards the user, a stem leaning forward from its
      // back edge, and the screen tilted back from the stem's top, the bends rounded.
      const t = 0.05;
      const stemTop: P2 = [0.12, 1.0];
      const stemFoot: P2 = [stemTop[0] - stemTop[1] * Math.tan(KIOSK_LEAN), t / 2];
      const tilt = (35 * Math.PI) / 180;
      const len = 0.56;
      const top: P2 = [stemTop[0] - Math.sin(tilt) * len, stemTop[1] + Math.cos(tilt) * len];
      const path = roundPath([[0.24, t / 2], stemFoot, stemTop, top], [0.1, 0.06]);
      batch.add(paint, sweep(bandOutline(path, -t / 2, t / 2), straightFrames(it, -0.28, 0.28)), WHITE);
      // The screen on the band's front face, on its straight part above the bend.
      const along = new THREE.Vector3(-Math.sin(tilt), Math.cos(tilt), 0);
      const mid = 0.12 + (len - 0.12) / 2;
      const front = { v: Math.cos(tilt) * (t / 2 + 0.004), y: Math.sin(tilt) * (t / 2 + 0.004) };
      const cv = stemTop[0] + along.x * mid + front.v;
      const cy = stemTop[1] + along.y * mid + front.y;
      const screen = decal(track(new THREE.MeshBasicMaterial({ map: track(kioskScreen(layout.seed + Math.round(it.c.x * 7 + it.c.z * 13))) })));
      const geo = new THREE.PlaneGeometry(0.48, 0.36)
        .rotateX(-tilt)
        .rotateY(Math.atan2(it.face.x, it.face.z))
        .translate(it.c.x + it.face.x * cv, cy, it.c.z + it.face.z * cv);
      group.add(new THREE.Mesh(track(geo), screen));
      break;
    }
    case 'seat': {
      // A whole bench, drawn from its first block: at each end a bent leg driven straight into the
      // floor at the kiosks' lean (fixed there, not standing on it), folding back at the seat's front
      // edge into the seat (tipped back a little) and up into the back (leaning back); the cushion
      // between them one band, bent from seat to back.
      const bench = it.bench;
      if (!bench) break;
      const t = 0.05;
      const seatFront: P2 = [0.3, 0.4];
      const sink = 0.12;
      const legFoot: P2 = [seatFront[0] - (seatFront[1] + sink) * Math.tan(KIOSK_LEAN), -sink];
      const seatBack: P2 = [-0.17, 0.36];
      const backTop: P2 = [-0.32, 0.86];
      const leg = roundPath([legFoot, seatFront, seatBack, backTop], [0.035, 0.08]);
      const legOutline = bandOutline(leg, -t / 2, t / 2);
      const thick = 0.07 / bench.r;
      const [a0, a1] = [bench.a0, bench.a1];
      for (const [b0, b1] of [
        [a0, a0 + thick],
        [a1 - thick, a1],
      ])
        batch.add(paint, sweep(legOutline, arcFrames(bench, b0, b1)), WHITE);
      const cushion = roundPath([seatFront, seatBack, backTop], [0.14]);
      // Its upper side: the right of the path running from the seat's front edge backwards.
      batch.add(paint, sweep(bandOutline(cushion, -(t / 2 + 0.11), -t / 2), arcFrames(bench, a0 + thick, a1 - thick)), colour);
      break;
    }
    case 'table': {
      batch.add(paint, new THREE.CylinderGeometry(0.08, 0.32, 0.45, 12).translate(it.c.x, 0.23, it.c.z), WHITE);
      batch.add(paint, new THREE.CylinderGeometry(0.5, 0.48, 0.05, 20).translate(it.c.x, 0.48, it.c.z), WHITE);
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------- dirty

function corridorProfileDirty(h: number, H: number): [number, number][] {
  const k = 0.45;
  return [
    [-h + 0.15, 0],
    [-h, 0.15],
    [-h, H - k],
    [-h + k, H],
    [h - k, H],
    [h, H - k],
    [h, 0.15],
    [h - 0.15, 0],
  ];
}

function buildDirty(ctx: Ctx) {
  const { extra, group, track, batch, layout, rng } = ctx;
  const p = extra.params;
  const h = p.corridorW / 2;
  const H = p.corridorH;
  const panelTex = track(metalPanel(layout.seed));
  const wallMat = track(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  wallMat.userData.ps1 = { map: panelTex, size: 1.4 };
  const floorMat = track(new THREE.MeshLambertMaterial({ color: 0x6a6c70, side: THREE.DoubleSide }));
  floorMat.userData.ps1 = { map: track(grating()), size: 1.6 };
  const paint = track(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const glow = track(new THREE.MeshBasicMaterial({ vertexColors: true }));
  const glass = track(new THREE.MeshBasicMaterial({ color: 0x6a8aa8, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide }));
  const screens = Array.from({ length: 6 }, (_, i) =>
    decal(track(new THREE.MeshBasicMaterial({ map: track(terminalScreen(layout.seed + i * 11, i % 3 === 2 ? '#ffb040' : '#40ff80')) }))),
  );
  const DARK = 0x5a5d64;
  const PIPE = [0x5a5048, 0x44484e, 0x6a5a3a, 0x3a4a5a];
  // Two of the terminal screens scroll.
  for (const m of screens.slice(0, 2)) {
    const tex = (m as THREE.MeshBasicMaterial).map!;
    tex.wrapT = THREE.RepeatWrapping;
    const speed = m === screens[0] ? 0.25 : 0.6;
    ctx.animated.push((t) => (tex.offset.y = Math.floor(t * speed * 24) / 24));
  }
  const mappedMat = (tex: THREE.Texture, opts: THREE.MeshBasicMaterialParameters = {}) =>
    decal(track(new THREE.MeshBasicMaterial({ map: track(tex), side: THREE.DoubleSide, ...opts })));
  const kit: RoomKit = {
    batch,
    group,
    track,
    animated: ctx.animated,
    seed: layout.seed,
    params: p,
    paint,
    glow,
    screens,
    panels: Array.from({ length: 6 }, (_, i) => mappedMat(controlPanel(layout.seed, i), { color: 0xc8c8c8 })),
    gauges: Array.from({ length: 4 }, (_, i) => mappedMat(gaugePanel(layout.seed, i), { color: 0xc8c8c8 })),
    stickers: Array.from({ length: 6 }, (_, i) => mappedMat(stickerTex(layout.seed * 3 + i), { color: 0xb0b0b0 })),
    pool: decal(track(new THREE.MeshBasicMaterial({ color: 0x2a3a32, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })), 2),
    wash: track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })),
    wall: wallMat,
    wallColour: DARK,
    switches: {
      mess: Array.from({ length: 3 }, (_, i) => mappedMat(switchPanel(layout.seed + i, 'mess'), { color: 0xd0d0d0 })),
      pod: Array.from({ length: 3 }, (_, i) => mappedMat(switchPanel(layout.seed + i, 'pod'), { color: 0xd0d0d0 })),
    },
    keys: layout.markers.keys.map((k) => k.show ?? k.pos),
    cushion: (() => {
      const m = track(new THREE.MeshLambertMaterial({ map: track(cushionTex(layout.seed)), side: THREE.DoubleSide }));
      return m;
    })(),
    tv: (seed) => {
      const screen = tvScreen(seed);
      ctx.animated.push(screen.update);
      return mappedMat(screen.tex);
    },
  };

  // ---------- rooms (halls and junctions alike, junctions smaller and bare)
  for (const c of extra.circles) {
    const top = c.hall ? p.dome : H;
    const wallTop = c.hall ? p.wallH : H - 0.35;
    const chamfer = top - wallTop;
    const gateNear = (a: number) => c.gates.some((g) => Math.abs(((a - g.angle + Math.PI * 3) % TAU) - Math.PI) * c.R < 1.4);
    // Pods hide the sleeping quarters' wall; sofas stand against the mess's.
    const role = c.hall ? c.role : undefined;
    const hidden = role === 'sleep';
    const lowClear = role === 'sleep' || role === 'mess';
    // Panels about a metre wide, run by run of the rim, so that a corridor's opening is cut exactly
    // where its side walls meet the circle: no wall across the mouth, no slot of void beside it.
    const segs: { a0: number; a1: number; kind: RimRun['kind'] }[] = [];
    for (const run of rimRunsExact(c)) {
      const m = Math.max(1, Math.round(((run.a1 - run.a0) * c.R) / 1.0));
      for (let i = 0; i < m; i++) segs.push({ a0: run.a0 + ((run.a1 - run.a0) * i) / m, a1: run.a0 + ((run.a1 - run.a0) * (i + 1)) / m, kind: run.kind });
    }
    for (let k = 0; k < segs.length; k++) {
      const { a0, a1, kind } = segs[k];
      const da = a1 - a0;
      const m = (a0 + a1) / 2;
      const P0 = polar(c.c, c.R, a0);
      const P1 = polar(c.c, c.R, a1);
      const Q0 = polar(c.c, c.R - chamfer, a0);
      const Q1 = polar(c.c, c.R - chamfer, a1);
      const quad = (a: Vec2, b: Vec2, ya: number, yb: number, a2: Vec2, b2: Vec2) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, ya, a.z, b.x, ya, b.z, b2.x, yb, b2.z, a.x, ya, a.z, b2.x, yb, b2.z, a2.x, yb, a2.z], 3));
        g.computeVertexNormals();
        return g;
      };
      const y0 = kind === 'open' ? Math.min(H, wallTop) : 0;
      const porthole = c.hall && !hidden && kind === 'wall' && !gateNear(m) && rng.chance(0.14);
      if (porthole) {
        // A panel with a round port in it, a heavy ring and glass.
        const w = 2 * c.R * Math.sin(da / 2);
        const shape = new THREE.Shape();
        shape.moveTo(-w / 2, 0);
        shape.lineTo(w / 2, 0);
        shape.lineTo(w / 2, wallTop);
        shape.lineTo(-w / 2, wallTop);
        shape.closePath();
        const hole = new THREE.Path();
        hole.absarc(0, 1.55, 0.24, 0, TAU, true);
        shape.holes.push(hole);
        const g = new THREE.ShapeGeometry(shape, 8);
        const mc = polar(c.c, c.R * Math.cos(da / 2), m);
        g.rotateY(Math.atan2(-Math.cos(m), -Math.sin(m))).translate(mc.x, 0, mc.z);
        batch.add(wallMat, g, DARK);
        const inward = { x: -Math.cos(m), z: -Math.sin(m) };
        const ringC = { x: mc.x + inward.x * 0.03, z: mc.z + inward.z * 0.03 };
        batch.add(paint, new THREE.TorusGeometry(0.28, 0.06, 6, 16).rotateY(Math.atan2(inward.x, inward.z)).translate(ringC.x, 1.55, ringC.z), 0x6a6c70);
        batch.add(glass, new THREE.CircleGeometry(0.25, 12).rotateY(Math.atan2(inward.x, inward.z)).translate(mc.x, 1.55, mc.z));
      } else if (wallTop > y0) batch.add(wallMat, quad(P0, P1, y0, wallTop, P0, P1), DARK);
      batch.add(wallMat, quad(P0, P1, wallTop, top, Q0, Q1), 0x2e3034);
      // Ribs at every other joint, a screen on some of the wall.
      if (kind !== 'open' && k % 2 === 0) {
        const rc = polar(c.c, c.R - 0.08, a0);
        batch.add(paint, orientedBox(rc.x, rc.z, -Math.sin(a0), Math.cos(a0), 0.07, 0.08, 0, wallTop), 0x25272b);
      }
      if (c.hall && !hidden && kind === 'wall' && !porthole && !gateNear(m) && rng.chance(role === 'control' ? 0.4 : 0.12)) {
        const sc = polar(c.c, c.R * Math.cos(da / 2) - 0.02, m);
        batch.add(paint, plane(polar(c.c, c.R * Math.cos(da / 2) - 0.01, m), 1.6, { x: -Math.cos(m), z: -Math.sin(m) }, 0.7, 0.52), 0x1a1a1c);
        group.add(new THREE.Mesh(track(plane(sc, 1.6, { x: -Math.cos(m), z: -Math.sin(m) }, 0.6, 0.44)), rng.pick(screens)));
      }
      // Pipes round the wall at several heights, broken at the corridors; risers here and there.
      if (kind !== 'open') {
        const levels: [number, number, number][] = [
          [wallTop - 0.25, 0.12, 0.065],
          [wallTop - 0.45, 0.24, 0.045],
          [wallTop - 0.62, 0.14, 0.035],
          [0.3, 0.12, 0.06],
          [0.55, 0.22, 0.04],
        ];
        levels.forEach(([y, inset, r], i) => {
          if ((!c.hall || lowClear) && i > 2) return;
          const a = polar(c.c, c.R - inset, a0);
          const b = polar(c.c, c.R - inset, a1);
          batch.add(paint, rod(new THREE.Vector3(a.x, y, a.z), new THREE.Vector3(b.x, y, b.z), r, 6), PIPE[(c.id + i) % PIPE.length]);
        });
        if (!gateNear(m) && !lowClear && rng.chance(c.hall ? 0.35 : 0.5)) {
          const q = polar(c.c, c.R - 0.16, a0 + da * rng.range(0.2, 0.8));
          batch.add(paint, new THREE.CylinderGeometry(0.06, 0.06, top, 6, 1, true).translate(q.x, top / 2, q.z), rng.pick(PIPE));
          for (const y of [0.4, top - 0.4]) batch.add(paint, new THREE.CylinderGeometry(0.085, 0.085, 0.1, 6).translate(q.x, y, q.z), 0x2a2a2e);
        }
      }
    }
    group.add(new THREE.Mesh(track(new THREE.CircleGeometry(c.R, 32).rotateX(-Math.PI / 2).translate(c.c.x, 0, c.c.z)), floorMat));
    batch.add(paint, new THREE.CircleGeometry(c.R - chamfer, 32).rotateX(Math.PI / 2).translate(c.c.x, top, c.c.z), 0x202226);
    batch.add(paint, new THREE.CylinderGeometry(c.R, c.R * 0.8, 1.0, 16, 1, true).translate(c.c.x, -0.5, c.c.z), 0x2a2c30);
    // Lights: a few dim panels, red and amber indicators.
    const nl = c.hall ? 3 : 1;
    for (let k = 0; k < nl; k++) {
      const q = nl === 1 ? c.c : polar(c.c, c.R * 0.45, (k / nl) * TAU + c.id);
      batch.add(glow, new THREE.BoxGeometry(0.8, 0.03, 0.2).translate(q.x, top - 0.06, q.z), 0xc8d8e8);
    }
    for (let k = 0; k < (c.hall ? 6 : 2); k++) {
      const q = polar(c.c, c.R - 0.1, rng.range(0, TAU));
      if (rimAt(c, Math.atan2(q.z - c.c.z, q.x - c.c.x)) === 'open') continue;
      batch.add(glow, new THREE.BoxGeometry(0.05, 0.05, 0.05).translate(q.x, rng.range(0.6, 2.2), q.z), rng.pick([0xff3020, 0xffa020, 0x30ff60]));
    }
    // Ducts and pipe bundles across the ceiling, along chords of the room.
    const ducts = c.hall ? rng.int(2, 4) : 1;
    for (let k = 0; k < ducts; k++) {
      const ang = rng.range(0, Math.PI);
      // (Clear of the screens on the column in the middle of control rooms and messes.)
      const mid0 = role === 'mess' || role === 'control' ? 1.3 : 0;
      const off = (rng.chance(0.5) ? 1 : -1) * (mid0 + rng.range(0, Math.max(0.1, 0.5 * (c.R - chamfer) - mid0)));
      const half = Math.sqrt(Math.max(0.1, (c.R - chamfer - 0.1) ** 2 - off * off));
      const dir = { x: Math.cos(ang), z: Math.sin(ang) };
      const nrm = { x: -dir.z, z: dir.x };
      const mid = { x: c.c.x + nrm.x * off, z: c.c.z + nrm.z * off };
      if (k === 0 || rng.chance(0.5)) {
        batch.add(paint, orientedBox(mid.x, mid.z, dir.x, dir.z, half, 0.28, top - 0.32, top - 0.02), 0x4a4c52);
        for (let t = -half + 0.4; t < half; t += 0.8) {
          const q = { x: mid.x + dir.x * t, z: mid.z + dir.z * t };
          batch.add(paint, orientedBox(q.x, q.z, dir.x, dir.z, 0.03, 0.31, top - 0.35, top - 0.02), 0x34363c);
        }
      } else {
        for (let i = 0; i < 3; i++) {
          const o = (i - 1) * 0.16;
          const a = new THREE.Vector3(mid.x - dir.x * half + nrm.x * o, top - 0.12, mid.z - dir.z * half + nrm.z * o);
          const b = new THREE.Vector3(mid.x + dir.x * half + nrm.x * o, top - 0.12, mid.z + dir.z * half + nrm.z * o);
          batch.add(paint, rod(a, b, 0.05, 6), PIPE[(k + i) % PIPE.length]);
        }
      }
    }
    // Cables hanging from the ceiling in loose loops.
    for (let k = 0; k < (c.hall ? 5 : 1); k++) {
      // (Over the floor: clear of the pods, the screens and the tubes in the middle.)
      const rIn = role === 'mess' || role === 'control' ? 1.8 : role === 'sleep' ? 0.8 : 0.5;
      const rOut = role === 'sleep' ? c.R - 2.5 : role === 'mess' ? c.R - 1.5 : c.R - 0.8;
      const a = polar(c.c, rng.range(rIn, Math.max(rIn, rOut - 0.2)), rng.range(0, TAU));
      const b = { x: a.x + rng.range(-2, 2), z: a.z + rng.range(-2, 2) };
      const rb = Math.hypot(b.x - c.c.x, b.z - c.c.z);
      if (rb > rOut || rb < rIn) continue;
      const sag = rng.range(0.4, 0.9);
      let prev = new THREE.Vector3(a.x, top - 0.05, a.z);
      for (let s = 1; s <= 6; s++) {
        const t = s / 6;
        const pt = new THREE.Vector3(a.x + (b.x - a.x) * t, top - 0.05 - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t);
        batch.add(paint, rod(prev, pt, 0.025, 4), 0x18181a);
        prev = pt;
      }
    }
    if (c.hall) gatesDirty(ctx, c, paint, glow);
    if (c.hall && c.role) floorRuns(kit, c);
  }

  // ---------- corridors
  const prof = corridorProfileDirty(h, H);
  for (const e of extra.corridors) {
    const tA = e.t0 - 0.05;
    const tB = e.t1 + 0.05;
    // Upright walls apart: they carry a small square port here and there.
    batch.add(wallMat, tube(e, prof.slice(0, 2), tA, tB), DARK);
    batch.add(wallMat, tube(e, prof.slice(2, 6), tA, tB), DARK);
    batch.add(wallMat, tube(e, prof.slice(6), tA, tB), DARK);
    for (const s of [-1, 1]) {
      const ports: [number, number, number, number][] = [];
      for (let t = tA + 1.35; t < tB - 1; t += 1.5) if (rng.chance(0.3)) ports.push([t - 0.2, t + 0.2, 1.3, 1.62]);
      const { solid, glazing } = wallStrip(e, s * h, 0.15, H - 0.45, tA, tB, ports);
      batch.add(wallMat, solid, DARK);
      batch.add(glass, glazing);
      for (const [p0, p1, y0, y1] of ports) {
        // A thick frame round each port.
        for (const [u0, u1, v0, v1] of [
          [p0 - 0.06, p1 + 0.06, y0 - 0.06, y0],
          [p0 - 0.06, p1 + 0.06, y1, y1 + 0.06],
          [p0 - 0.06, p0, y0, y1],
          [p1, p1 + 0.06, y0, y1],
        ])
          batch.add(paint, alongCorridor(new THREE.BoxGeometry(0.05, v1 - v0, u1 - u0).translate(s * (h - 0.025), (v0 + v1) / 2, (u0 + u1) / 2), e, 0), 0x6a6c70);
      }
    }
    const fl = new THREE.PlaneGeometry(2 * h - 0.2, tB - tA).rotateX(-Math.PI / 2);
    const pos = fl.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, (tA + tB) / 2 + pos.getZ(i));
    group.add(new THREE.Mesh(track(alongCorridor(fl, e, 0)), floorMat));
    // Ribs every 1.5 m, pipes along the upper corners, a cable run on the floor, dim lamps.
    const ribOut = prof.map(([s, y]) => [s * 1.0, y] as [number, number]);
    for (let t = tA + 0.6; t < tB - 0.4; t += 1.5)
      batch.add(paint, collar(e, ribOut.map(([s, y]) => [s * 0.93, y * 0.96] as [number, number]), h, H, t, 0.14, 1), 0x2a2c30);
    // Pipes all along both walls, high and low, clear of the ports; a duct down the ceiling;
    // pipes crossing overhead.
    const runs: [number, number, number][] = [
      [h - 0.25, H - 0.35, 0.07],
      [h - 0.12, H - 0.62, 0.05],
      [h - 0.1, 1.05, 0.045],
      [h - 0.1, 0.32, 0.06],
      [h - 0.18, 0.55, 0.035],
    ];
    for (const s of [-1, 1])
      runs.forEach(([lat, y, r], i) => {
        if ((i + e.id + (s > 0 ? 1 : 0)) % 5 === 4) return;
        const pipe = new THREE.CylinderGeometry(r, r, tB - tA, 6, 1, true).rotateX(Math.PI / 2).translate(s * lat, y, (tA + tB) / 2);
        batch.add(paint, alongCorridor(pipe, e, 0), PIPE[(e.id + i + (s > 0 ? 2 : 0)) % PIPE.length]);
      });
    batch.add(paint, alongCorridor(new THREE.BoxGeometry(0.55, 0.22, tB - tA).translate(0.15, H - 0.13, (tA + tB) / 2), e, 0), 0x4a4c52);
    for (let t = tA + 0.8; t < tB - 0.5; t += 0.75) batch.add(paint, alongCorridor(new THREE.BoxGeometry(0.6, 0.25, 0.05).translate(0.15, H - 0.13, t), e, 0), 0x3a3c42);
    for (let t = tA + 1.1; t < tB - 1; t += rng.range(2.5, 4.5)) {
      const cross = new THREE.CylinderGeometry(0.045, 0.045, 2 * h - 0.2, 6, 1, true).rotateZ(Math.PI / 2).translate(0, H - 0.42, t);
      batch.add(paint, alongCorridor(cross, e, 0), rng.pick(PIPE));
    }
    const cable = new THREE.BoxGeometry(0.18, 0.08, tB - tA).translate(-h + 0.25, 0.04, (tA + tB) / 2);
    batch.add(paint, alongCorridor(cable, e, 0), 0x141416);
    for (let t = tA + 2; t < tB - 1; t += 4) batch.add(glow, alongCorridor(new THREE.BoxGeometry(0.5, 0.03, 0.15).translate(0, H - 0.06, t), e, 0), rng.chance(0.2) ? 0xff5030 : 0xb8c8d8);
    batch.add(paint, tube(e, [
      [-h, 0],
      [-h * 0.6, -0.4],
      [h * 0.6, -0.4],
      [h, 0],
    ], tA, tB), 0x2a2c30);
    batch.add(paint, collar(e, prof, h + 0.15, H + 0.15, tA, 0.12, -1), 0x2a2c30);
    batch.add(paint, collar(e, prof, h + 0.15, H + 0.15, tB, 0.12, 1), 0x2a2c30);
  }

  // ---------- equipment
  for (const it of extra.items) {
    const c = extra.circles[it.circle];
    if (it.kind === 'rack' || it.kind === 'console') equipment(kit, it);
    else if (it.kind === 'helm') helm(kit, c, it);
    else if (it.kind === 'sofas') sofas(kit, c, it);
    else if (it.kind === 'bar') bar(kit, c, it);
    else if (it.kind === 'pods') pods(kit, c, it);
    else if (it.kind === 'lockers') lockers(kit, c, it);
  }

  // (The key parts lie on the furniture: no stands.)
}

function gatesDirty(ctx: Ctx, c: PortCircle, paint: THREE.Material, glow: THREE.Material) {
  const { batch, track, group, extra, layout } = ctx;
  const p = extra.params;
  const hullMat = track(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  for (const g of c.gates) {
    const out = { x: Math.cos(g.angle), z: Math.sin(g.angle) };
    const tan = { x: -out.z, z: out.x };
    const inward = { x: -out.x, z: -out.z };
    const r0 = c.R - p.inset - 0.05;
    const mc = polar(c.c, (r0 + c.R + 0.1) / 2, g.angle);
    // Airlock: a heavy frame, a door drawn with a seam and a lit edge, a hazard plate above.
    batch.add(paint, orientedBox(mc.x, mc.z, tan.x, tan.z, 1.1, (c.R + 0.1 - r0) / 2, 0, 2.45), 0x2a2c30);
    // (Messes and sleeping quarters keep only the frame, round the way in or out.)
    if (c.role !== 'mess' && c.role !== 'sleep') {
      const face = polar(c.c, r0 - 0.012, g.angle);
      batch.add(paint, plane(face, 1.05, inward, 1.3, 2.1), 0x44464c);
      batch.add(glow, plane(polar(c.c, r0 - 0.02, g.angle), 1.05, inward, 0.03, 2.1), 0xffa020);
      const plate = decal(track(new THREE.MeshBasicMaterial({ map: track(gatePlate(g.number, '#000', true)) })));
      group.add(new THREE.Mesh(track(plane(polar(c.c, r0 - 0.02, g.angle), 2.25, inward, 1.2, 0.3)), plate));
    }
    if (!g.jetway) continue;
    // Docking tube to a dark ship.
    const L = p.jetway;
    const jc = polar(c.c, c.R + L / 2, g.angle);
    batch.add(hullMat, new THREE.CylinderGeometry(1.1, 1.1, L, 10, 1, true).rotateZ(Math.PI / 2).rotateY(-Math.atan2(out.z, out.x)).translate(jc.x, 1.2, jc.z), 0x34363a);
    for (let t = 0.5; t < L; t += 1.2) {
      const q = polar(c.c, c.R + t, g.angle);
      batch.add(paint, new THREE.TorusGeometry(1.15, 0.08, 4, 10).rotateY(Math.atan2(out.x, out.z)).translate(q.x, 1.2, q.z), 0x24262a);
    }
    const S = p.ship;
    const sc = polar(c.c, c.R + L + S * 0.4, g.angle);
    const yaw = -Math.atan2(tan.z, tan.x);
    batch.add(hullMat, new THREE.BoxGeometry(S * 2.2, S * 0.6, S * 0.8).rotateY(yaw).translate(sc.x, 1.2, sc.z), 0x2e3034);
    const rr = new Rng(layout.seed + g.number);
    for (let k = 0; k < 14; k++) {
      const u = rr.range(-S, S);
      const v = rr.range(-S * 0.4, S * 0.4);
      const q = { x: sc.x + tan.x * u + out.x * v, z: sc.z + tan.z * u + out.z * v };
      batch.add(hullMat, new THREE.BoxGeometry(rr.range(0.4, 1.4), rr.range(0.2, 0.6), rr.range(0.4, 1.2)).rotateY(yaw).translate(q.x, 1.2 + S * 0.3 + 0.1, q.z), 0x3a3c40);
    }
    for (let k = -4; k <= 4; k++) {
      const q = { x: sc.x + tan.x * k * S * 0.2 - out.x * S * 0.41, z: sc.z + tan.z * k * S * 0.2 - out.z * S * 0.41 };
      batch.add(glow, new THREE.BoxGeometry(0.2, 0.12, 0.2).translate(q.x, 1.4, q.z), rr.chance(0.3) ? 0xff5030 : 0xffd080);
    }
  }
}
