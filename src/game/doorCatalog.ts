import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Imported door assets (public/doors/catalog.json, written by tools/import-door.ts).
 * Each model is normalised: origin at the middle of the threshold, front facing +z, real size.
 */

export interface DoorEntry {
  id: string;
  file: string;
  /** Clear opening. */
  width: number;
  height: number;
  outer: { width: number; height: number; depth: number };
  open: 'single' | 'double' | 'sliding';
  tags: string[];
  title: string;
  author: string;
  source: string;
  license: string;
  triangles: number;
}

export interface DoorCatalog {
  doors: DoorEntry[];
}

export interface LoadedDoor {
  entry: DoorEntry;
  template: THREE.Object3D;
}

const loaded: LoadedDoor[] = [];

export function importedDoors(): readonly LoadedDoor[] {
  return loaded;
}

/** Fetch the catalogue and every model in it. Missing catalogue = no imported doors. */
export async function loadDoorAssets(base = `${import.meta.env.BASE_URL}doors/`): Promise<void> {
  let catalog: DoorCatalog;
  try {
    const res = await fetch(`${base}catalog.json`);
    if (!res.ok) return;
    catalog = (await res.json()) as DoorCatalog;
  } catch {
    return;
  }
  const loader = new GLTFLoader();
  const results = await Promise.all(
    catalog.doors.map(async (entry) => {
      try {
        const gltf = await loader.loadAsync(base + entry.file);
        return { entry, template: toLambert(gltf.scene) };
      } catch (e) {
        console.warn(`door ${entry.id} failed to load`, e);
        return null;
      }
    }),
  );
  loaded.length = 0;
  for (const r of results) if (r) loaded.push(r);
}

/** Swap PBR materials for Lambert ones with unfiltered textures (one lighting model everywhere). */
function toLambert(root: THREE.Object3D): THREE.Object3D {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: THREE.Material) => {
      const s = m as THREE.MeshStandardMaterial;
      if (s.map) {
        s.map.magFilter = THREE.NearestFilter;
        // Unfiltered up close; smaller copies far away so fine patterns don't sparkle as you move.
        s.map.minFilter = THREE.NearestMipmapNearestFilter;
        s.map.generateMipmaps = true;
        s.map.needsUpdate = true;
      }
      const l = new THREE.MeshLambertMaterial({
        color: s.color ?? 0xffffff,
        map: s.map ?? null,
        transparent: s.transparent,
        alphaTest: s.alphaTest || (s.transparent ? 0.5 : 0),
        side: s.side,
      });
      l.name = s.name;
      return l;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  return root;
}

/** A fresh copy of a door model, with its own materials (so one door can glow alone). */
export function instantiate(d: LoadedDoor): { root: THREE.Object3D; materials: THREE.MeshLambertMaterial[] } {
  const root = d.template.clone(true);
  const materials: THREE.MeshLambertMaterial[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const own = (m: THREE.Material) => {
      const c = (m as THREE.MeshLambertMaterial).clone();
      materials.push(c);
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
  });
  return { root, materials };
}
