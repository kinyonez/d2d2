import type { Grid } from '../core/grid';

/**
 * Common intermediate representation shared by every theme (design memo: 共通データモデル).
 * 2D coordinates (x, z) map directly to the 3D ground plane; -z is north (up on the minimap).
 */

export type ThemeId = 'palace' | 'desert' | 'canal' | 'museum' | 'islamic' | 'namib' | 'hotel' | 'spaceport' | 'office' | 'train' | 'room';

export type RegionKind = 'room' | 'corridor' | 'plaza' | 'street' | 'building' | 'canal' | 'sand';

/** Ground type for footstep sounds. Stored per cell in StageLayout.ground. */
export const enum Ground {
  None = 0,
  StoneFloor = 1,
  Sand = 2,
  Cobble = 3,
  Bridge = 4,
  Water = 5,
  /** Dry clay pan (Deadvlei). */
  Clay = 6,
  /** Hotel carpet. */
  Carpet = 7,
  /** Wooden floor at home (walked in socks). */
  Wood = 8,
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Region {
  id: number;
  kind: RegionKind;
  /** Outline polygon, counter-clockwise when viewed from above. */
  poly: Vec2[];
  /** Ceiling height in metres; undefined = open sky. */
  ceiling?: number;
}

export type PortalKind = 'door' | 'opening' | 'bridge' | 'gap' | 'entrance' | 'exit';

export interface Portal {
  id: number;
  kind: PortalKind;
  /** Region ids on either side; -1 = outside the stage. */
  a: number;
  b: number;
  /** Centre of the opening at floor level. */
  pos: Vec2;
  /** Unit normal of the wall the opening sits in, pointing from a to b. */
  normal: Vec2;
  width: number;
  height: number;
}

export type KeyPart = 'handle' | 'shaft' | 'bit';
export const KEY_PARTS: readonly KeyPart[] = ['handle', 'shaft', 'bit'];

export interface Marker {
  pos: Vec2;
  /** Yaw in radians; facing direction is (sin(angle), -cos(angle)) i.e. 0 = north (-z). */
  angle: number;
}

export interface KeyMarker extends Marker {
  part: KeyPart;
  regionId: number;
  /** Where the part is drawn, if not over `pos` (the office: on a desk, `pos` in front of it). */
  show?: Vec2;
  /** Height it is drawn at above the ground (default: about chest height). */
  y?: number;
  /**
   * Height over the ground of what it lies on (a table, a seat, the sand itself): drawn floating
   * just clear of it, however tall the part. Takes the place of `y`.
   */
  on?: number;
  /** Clear height over `on` (in a sleeping pod): a part too tall for it is laid on its side. */
  headroom?: number;
}

export interface Markers {
  /** Where the player spawns, just inside the entrance door, facing away from it. */
  spawn: Marker;
  /** The entrance door (closed behind the player). Faces into the stage. */
  entrance: Marker;
  /** The exit door. Faces the approaching player. */
  exit: Marker;
  /** A walkable point in front of the exit door, used for reachability checks and contact. */
  exitApproach: Vec2;
  keys: KeyMarker[];
}

export interface StageLayout {
  theme: ThemeId;
  seed: number;
  bounds: Rect;
  regions: Region[];
  portals: Portal[];
  /** Adjacency over region ids via portals: graph[regionId] = [{to, portal}] */
  graph: Map<number, { to: number; portal: number }[]>;
  /** 1 = walkable cell. */
  walkable: Grid<Uint8Array>;
  /** 1 = blocks line of sight. */
  occluder: Grid<Uint8Array>;
  /** Region id per cell, -1 where none. */
  regionMap: Grid<Int16Array>;
  /** Ground type per cell (see Ground). */
  ground: Grid<Uint8Array>;
  /** Desert only. */
  heightfield?: Grid<Float32Array>;
  markers: Markers;
  /** Theme-specific extras for the 3D builder. */
  extra: Record<string, unknown>;
}

export function buildGraph(portals: Portal[]): Map<number, { to: number; portal: number }[]> {
  const g = new Map<number, { to: number; portal: number }[]>();
  const add = (a: number, b: number, p: number) => {
    let l = g.get(a);
    if (!l) g.set(a, (l = []));
    l.push({ to: b, portal: p });
  };
  for (const p of portals) {
    add(p.a, p.b, p.id);
    add(p.b, p.a, p.id);
  }
  return g;
}

export function rectPoly(r: Rect): Vec2[] {
  return [
    { x: r.x0, z: r.z0 },
    { x: r.x0, z: r.z1 },
    { x: r.x1, z: r.z1 },
    { x: r.x1, z: r.z0 },
  ];
}

/** Yaw for a facing direction; 0 = north (-z), increasing clockwise seen from above. */
export function dirToAngle(d: Vec2): number {
  return Math.atan2(d.x, -d.z);
}
