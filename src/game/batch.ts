import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colorize, mergeAll } from './geom';

/** Buckets of geometry per material, merged at the end. */
export class Batch {
  private plain = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private uv = new Map<THREE.Material, THREE.BufferGeometry[]>();
  constructor(
    private group: THREE.Group,
    private track: <T extends { dispose(): void }>(x: T) => T,
  ) {}
  add(mat: THREE.Material, geo: THREE.BufferGeometry, hex?: number) {
    if (hex !== undefined) colorize(geo, hex);
    let l = this.plain.get(mat);
    if (!l) this.plain.set(mat, (l = []));
    l.push(geo);
  }
  /** Keeps UVs (for map-textured parts). */
  addUv(mat: THREE.Material, geo: THREE.BufferGeometry) {
    let l = this.uv.get(mat);
    if (!l) this.uv.set(mat, (l = []));
    l.push(geo.index ? geo.toNonIndexed() : geo);
  }
  flush() {
    for (const [mat, geos] of this.plain) {
      const g = mergeAll(geos, !!(mat as THREE.MeshBasicMaterial).vertexColors);
      if (g) this.group.add(new THREE.Mesh(this.track(g), mat));
    }
    for (const [mat, geos] of this.uv) {
      for (const g of geos) for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
      const g = mergeGeometries(geos);
      geos.forEach((x) => x.dispose());
      if (g) this.group.add(new THREE.Mesh(this.track(g), mat));
    }
    this.plain.clear();
    this.uv.clear();
  }
}

