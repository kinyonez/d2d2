import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Imported furniture (public/furniture/catalog.json, written by tools/import-furniture.ts): free
 * models standing in for some palace pieces. Each is normalised: front +z, base on y = 0, centred on
 * its footprint, real size.
 */

export interface FurnitureEntry {
  id: string;
  file: string;
  /** The piece it stands for (gen/furniture.ts kinds). */
  kind: string;
  style: 'baroque' | 'islamic';
  size: { width: number; height: number; depth: number };
  title: string;
  author: string;
  source: string;
  license: string;
  triangles: number;
}

export interface FurnitureCatalog {
  furniture: FurnitureEntry[];
}

export interface LoadedFurniture {
  entry: FurnitureEntry;
  /** Shared by every copy: never disposed with a stage. */
  template: THREE.Object3D;
}

const loaded: LoadedFurniture[] = [];

export function importedFurniture(): readonly LoadedFurniture[] {
  return loaded;
}

/** Fetch the catalogue and every model in it. Missing catalogue = none (the game draws its own). */
export async function loadFurnitureAssets(base = `${import.meta.env.BASE_URL}furniture/`): Promise<void> {
  let catalog: FurnitureCatalog;
  try {
    const res = await fetch(`${base}catalog.json`);
    if (!res.ok) return;
    catalog = (await res.json()) as FurnitureCatalog;
  } catch {
    return;
  }
  const loader = new GLTFLoader();
  const results = await Promise.all(
    catalog.furniture.map(async (entry) => {
      try {
        const gltf = await loader.loadAsync(base + entry.file);
        return { entry, template: toLambert(gltf.scene) };
      } catch (e) {
        console.warn(`furniture ${entry.id} failed to load`, e);
        return null;
      }
    }),
  );
  loaded.length = 0;
  for (const r of results) if (r) loaded.push(r);
}

/** PBR materials → Lambert with unfiltered textures, as the doors (one lighting model everywhere). */
function toLambert(root: THREE.Object3D): THREE.Object3D {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: THREE.Material) => {
      const s = m as THREE.MeshStandardMaterial;
      if (s.map) {
        s.map.magFilter = THREE.NearestFilter;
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
