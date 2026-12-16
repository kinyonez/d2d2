import * as THREE from 'three';
import type { StageLayout, Vec2 } from '../gen/types';
import type { DoorInstance } from './doors';
import type { BuiltLevel } from './level';

/** Door origin = threshold centre; local +z is its front. `angle` is the facing yaw (0 = north). */
export function placeDoor(door: DoorInstance, layout: StageLayout, level: BuiltLevel, pos: Vec2, angle: number) {
  const f = { x: Math.sin(angle), z: -Math.cos(angle) };
  const r = { x: f.z, z: -f.x };
  // (Free-standing desert doors sink slightly so no gap shows under the frame on uneven sand.)
  const y = level.groundAt(pos.x, pos.z) - (layout.heightfield ? 0.15 : 0);
  door.root.rotation.y = Math.PI - angle;
  // Squeeze doors that are wider (frame included) than the space in front of them.
  const outerW = door.meta.outerWidth ?? door.meta.width + 0.36;
  const outerH = door.meta.asset?.entry.outer.height ?? door.meta.height + 0.15;
  const depth = door.meta.asset?.entry.outer.depth ?? 0.3;
  const room = clearWidth(layout, { x: pos.x + f.x * 0.3, z: pos.z + f.z * 0.3 }, r);
  let sx = Math.min(1, (room - 0.1) / outerW);
  // …and taller ones under a low ceiling (the hotel), keeping their proportions where possible.
  let k = 1;
  if (level.maxDoorHeight) {
    k = Math.min(1, level.maxDoorHeight / outerH);
    sx = Math.min(sx, k);
  }

  // The walkable grid only knows the wall to the nearest cell; the drawn wall (with its skirting,
  // trims and frames) can stand proud of that, and deep models reach far behind their origin. So
  // probe the drawn geometry and move the door out until its back clears the wall face, then make
  // sure its frame clears the side walls too.
  const H = outerH * k;
  const near = nearbyGeometry(level.group, pos, 4, y - 0.5, y + H + 0.5);
  const ray = new THREE.Raycaster();
  /** Distance to the first surface along the ray; with `facing`, only surfaces turned towards it count. */
  const hit = (o: Vec2, oy: number, d: Vec2, far: number, facing = false) => {
    ray.set(new THREE.Vector3(o.x, oy, o.z), new THREE.Vector3(d.x, 0, d.z));
    ray.far = far;
    for (const h of ray.intersectObject(near, false)) {
      // (The gathered triangles are double-sided, so a face's winding can point either way.)
      if (!facing || !h.face || Math.abs(h.face.normal.x * d.x + h.face.normal.z * d.z) > 0.7) return h.distance;
    }
    return undefined;
  };
  const heights = [layout.heightfield ? 0.9 : 0.45, H * 0.35, H * 0.65, H * 0.92];
  // Probes start out on the open floor in front of the door: no further than it reaches (in a
  // train's vestibule, the toilet stands 1.2 m from the end wall), or they would start inside
  // whatever stands there and take its far face for the wall.
  const START = Math.max(0.6, Math.min(1.5, clearAhead(layout, pos, f) - 0.05));
  const surfaces: number[] = []; // how far in front of `pos` each probe met the wall
  for (const u of [-0.48, -0.3, 0, 0.3, 0.48]) {
    const o = { x: pos.x + f.x * START + r.x * u * outerW * sx, z: pos.z + f.z * START + r.z * u * outerW * sx };
    for (const h of heights) {
      const d = hit(o, y + h, { x: -f.x, z: -f.z }, START + 0.6, true);
      // Only surfaces facing the player count (not a slanted side wall).
      if (d !== undefined) surfaces.push(START - d);
    }
  }
  // Rails, skirting and frames stand a little proud of the wall; anything further out is furniture
  // near the door (an extinguisher in the corner), which the door shouldn't be pushed in front of.
  // Most probes meet the flat wall, so the median is the wall itself.
  const wall = [...surfaces].sort((a, b) => a - b)[Math.floor(surfaces.length / 2)];
  const face = Math.max(...surfaces.filter((s) => s <= wall + 0.3));
  const offset = surfaces.length ? Math.max(0.14, face + (depth * k) / 2 + 0.04) : 0.14;
  const c = { x: pos.x + f.x * offset, z: pos.z + f.z * offset };
  let half = Infinity;
  for (const t of [-0.4, 0, 0.4]) {
    const o = { x: c.x + f.x * t * depth * k, z: c.z + f.z * t * depth * k };
    for (const h of heights)
      for (const s of [1, -1]) {
        const d = hit(o, y + h, { x: r.x * s, z: r.z * s }, 6);
        if (d !== undefined) half = Math.min(half, d);
      }
  }
  if (Number.isFinite(half)) sx = Math.min(sx, Math.max(0.5, (2 * half - 0.06) / outerW));

  door.root.position.set(c.x, y, c.z);
  door.root.scale.set(sx, k, k);
  near.geometry.dispose();
}

/**
 * The level's triangles within `radius` of `p` (and between y0 and y1), in world space, as one
 * double-sided mesh. Level meshes are big merged batches, so ray probes against them directly would
 * walk every triangle in the stage for each ray.
 */
function nearbyGeometry(group: THREE.Object3D, p: Vec2, radius: number, y0: number, y1: number): THREE.Mesh {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3(new THREE.Vector3(p.x - radius, y0, p.z - radius), new THREE.Vector3(p.x + radius, y1, p.z + radius));
  const out: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const tri = new THREE.Box3();
  const meshBox = new THREE.Box3();
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (mats.every((x) => !x.visible || (x.transparent && x.opacity < 0.05))) return;
    const g = m.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    if (!meshBox.copy(g.boundingBox!).applyMatrix4(m.matrixWorld).intersectsBox(box)) return;
    const pos = g.getAttribute('position');
    const index = g.getIndex();
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const at = (k: number, v: THREE.Vector3) => v.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld);
      at(0, a);
      at(1, b);
      at(2, c);
      if (!tri.setFromPoints([a, b, c]).intersectsBox(box)) continue;
      out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
}

/** How far the walkable floor runs from `p` along `d` (up to 1.5 m), starting just off the wall. */
function clearAhead(layout: StageLayout, p: Vec2, d: Vec2): number {
  const w = layout.walkable;
  const step = w.cell / 2;
  let t = 0.05;
  while (t < 1.5 && !w.get(w.cx(p.x + d.x * t), w.cz(p.z + d.z * t))) t += step;
  while (t < 1.5 && w.get(w.cx(p.x + d.x * (t + step)), w.cz(p.z + d.z * (t + step)))) t += step;
  return t;
}

/** Free walkable width through `p` along direction `d` (unit, axis-aligned or not). */
function clearWidth(layout: StageLayout, p: Vec2, d: Vec2): number {
  const w = layout.walkable;
  const step = w.cell / 4;
  const reach = (sign: number) => {
    let t = 0;
    while (t < 10 && w.get(w.cx(p.x + d.x * sign * (t + step)), w.cz(p.z + d.z * sign * (t + step)))) t += step;
    return t;
  };
  return reach(1) + reach(-1);
}
