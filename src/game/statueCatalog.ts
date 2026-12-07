import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Imported statues (public/statues/catalog.json, written by tools/import-statue.ts): low-poly
 * replicas of famous sculptures, each loaded as one plain geometry (base on y = 0, front +z) to be
 * drawn in marble.
 */

export interface StatueEntry {
  id: string;
  file: string;
  kind: 'figure' | 'bust' | 'reclining';
  size: { width: number; height: number; depth: number };
  title: string;
  author: string;
  source: string;
  license: string;
  triangles: number;
}

export interface LoadedStatue {
  entry: StatueEntry;
  geometry: THREE.BufferGeometry;
}

const loaded: LoadedStatue[] = [];

export function statues(): readonly LoadedStatue[] {
  return loaded;
}

export async function loadStatueAssets(base = `${import.meta.env.BASE_URL}statues/`): Promise<void> {
  let catalog: { statues: StatueEntry[] };
  try {
    const res = await fetch(`${base}catalog.json`);
    if (!res.ok) return;
    catalog = await res.json();
  } catch {
    return;
  }
  const loader = new GLTFLoader();
  const results = await Promise.all(
    catalog.statues.map(async (entry) => {
      try {
        const gltf = await loader.loadAsync(base + entry.file);
        gltf.scene.updateMatrixWorld(true);
        const parts: THREE.BufferGeometry[] = [];
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
          for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
          if (!g.attributes.normal) g.computeVertexNormals();
          parts.push(g);
        });
        if (!parts.length) return null;
        const geometry = mergeGeometries(parts)!;
        parts.forEach((p) => p.dispose());
        // A reclining figure lies across its plinth (long side to the viewer). Scans that come in
        // lying front to back are turned a quarter, so the plinth (wide, shallow) fits them.
        if (entry.kind === 'reclining' && entry.size.depth > entry.size.width) {
          geometry.rotateY(Math.PI / 2);
          entry = { ...entry, size: { ...entry.size, width: entry.size.depth, depth: entry.size.width } };
        }
        return { entry, geometry };
      } catch (e) {
        console.warn(`statue ${entry.id} failed to load`, e);
        return null;
      }
    }),
  );
  loaded.length = 0;
  for (const r of results) if (r) loaded.push(r);
}

/** A statue of the wanted kind (or any, if none of that kind is loaded), chosen by `pick`. */
export function pickStatue(kind: StatueEntry['kind'], pick: number): LoadedStatue | null {
  const all = statues();
  if (!all.length) return null;
  const same = all.filter((s) => s.entry.kind === kind);
  const list = same.length ? same : all.filter((s) => s.entry.kind === 'figure').length ? all.filter((s) => s.entry.kind === 'figure') : all;
  return list[pick % list.length];
}
