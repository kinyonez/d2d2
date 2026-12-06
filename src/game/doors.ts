import * as THREE from 'three';
import { Rng } from '../core/rng';

/**
 * Door catalogue (design memo: ドア). Real glTF assets come later (implementation step 8);
 * until then each entry is a procedural door with the same metadata the asset pipeline will produce.
 * Origin = centre of the threshold, front faces +z.
 */

export type OpenStyle = 'single' | 'double' | 'sliding';

export interface DoorMeta {
  id: string;
  /** Clear opening. */
  width: number;
  height: number;
  open: OpenStyle;
  tags: string[];
  source: string;
  license: string;
}

interface ProceduralDoor extends DoorMeta {
  frame: number;
  panel: number;
  trim: number;
  arch: boolean;
}

const COLORS = [
  [0x6b4a2e, 0xc9a35a], // walnut / brass
  [0x2f4f6f, 0xd0d0d0], // blue / steel
  [0x7a2a24, 0xe0c070], // oxblood / gold
  [0x3e5a3a, 0xb08850], // green / bronze
  [0xdcd6c8, 0x806040], // white / wood
  [0x222226, 0xa0a0a8], // black / iron
];

export const DOOR_CATALOGUE: ProceduralDoor[] = (() => {
  const out: ProceduralDoor[] = [];
  const rng = new Rng(0xd00d);
  const styles: OpenStyle[] = ['single', 'double', 'sliding'];
  for (let i = 0; i < 18; i++) {
    const open = styles[i % 3];
    const [panel, trim] = COLORS[Math.floor(i / 3) % COLORS.length];
    out.push({
      id: `proc-${i}`,
      width: open === 'double' ? rng.range(1.6, 2.0) : rng.range(1.0, 1.3),
      height: rng.range(2.1, 2.6),
      open,
      tags: ['placeholder'],
      source: 'procedural',
      license: 'CC0',
      frame: 0x8a8378,
      panel,
      trim,
      arch: rng.chance(0.4),
    });
  }
  return out;
})();

export function doorFromIndex(index: number): ProceduralDoor {
  return DOOR_CATALOGUE[index % DOOR_CATALOGUE.length];
}

export interface DoorInstance {
  root: THREE.Group;
  meta: DoorMeta;
  /** 0 = closed, 1 = fully open. */
  setOpen(t: number): void;
  /** Bright light visible through the opening as the door opens. */
  setGlow(on: boolean): void;
}

export function buildDoor(meta: DoorMeta): DoorInstance {
  const d = meta as ProceduralDoor;
  const root = new THREE.Group();
  const frameMat = new THREE.MeshLambertMaterial({ color: d.frame });
  const panelMat = new THREE.MeshLambertMaterial({ color: d.panel });
  const trimMat = new THREE.MeshLambertMaterial({ color: d.trim });
  const ft = 0.18; // frame thickness
  const depth = 0.3;
  const W = d.width;
  const H = d.height;

  const jambL = new THREE.Mesh(new THREE.BoxGeometry(ft, H + ft, depth), frameMat);
  jambL.position.set(-W / 2 - ft / 2, (H + ft) / 2, 0);
  const jambR = jambL.clone();
  jambR.position.x = W / 2 + ft / 2;
  const head = new THREE.Mesh(new THREE.BoxGeometry(W + ft * 2, d.arch ? ft * 3 : ft, depth), frameMat);
  head.position.set(0, H + (d.arch ? ft * 1.5 : ft / 2), 0);
  root.add(jambL, jambR, head);

  // Light behind the door, seen when it opens.
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  glow.position.set(0, H / 2, -0.12);
  glow.visible = false;
  root.add(glow);

  const leaves: { pivot: THREE.Group; sign: number }[] = [];
  const makeLeaf = (w: number) => {
    const leaf = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, H, 0.06), panelMat);
    leaf.add(slab);
    // A couple of raised panels and a handle so the door reads as a door at low resolution.
    for (const y of [-H * 0.22, H * 0.2]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, H * 0.3, 0.02), trimMat);
      p.position.set(0, y, 0.035);
      leaf.add(p);
    }
    return { leaf, slab };
  };

  if (d.open === 'double') {
    for (const sign of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set((sign * W) / 2, H / 2, 0.05);
      const { leaf } = makeLeaf(W / 2);
      leaf.position.x = (-sign * W) / 4;
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), trimMat);
      knob.position.set((-sign * W) / 2 + sign * 0.1, -H * 0.02, 0.07);
      pivot.add(leaf, knob);
      root.add(pivot);
      leaves.push({ pivot, sign });
    }
  } else {
    const pivot = new THREE.Group();
    pivot.position.set(-W / 2, H / 2, 0.05);
    const { leaf } = makeLeaf(W);
    leaf.position.x = W / 2;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 4), trimMat);
    knob.position.set(W - 0.12, -H * 0.02, 0.07);
    pivot.add(leaf, knob);
    root.add(pivot);
    leaves.push({ pivot, sign: -1 });
  }

  return {
    root,
    meta: d,
    setOpen(t: number) {
      const e = t * t * (3 - 2 * t);
      for (const l of leaves) {
        if (d.open === 'sliding') {
          l.pivot.position.x = -W / 2 - e * W * 0.95;
          l.pivot.position.z = 0.12;
        } else {
          // Swing towards the viewer (+z); the wall is behind the door.
          l.pivot.rotation.y = l.sign * e * Math.PI * 0.55;
        }
      }
    },
    setGlow(on: boolean) {
      glow.visible = on;
    },
  };
}
