import * as THREE from 'three';
import type { DoorInstance, DoorMeta } from './doors';

/**
 * The front door of the flat at the end of normal mode: a plain steel apartment door with a lever
 * handle and a peephole. On the final map it stands at the exit, half open, with the dim hall of
 * the flat showing behind it; at home it is the door the player came in by.
 * Origin = threshold centre, front (the side the leaf swings towards) faces +z, as other doors.
 */

export const HOME_DOOR: DoorMeta = {
  id: 'home',
  width: 0.66,
  height: 2.0,
  open: 'single',
  tags: ['home'],
  source: 'procedural',
  license: 'CC0',
  outerWidth: 0.8,
};

/** How far the door stands open while the cat goes through (0..1). */
export const AJAR = 0.45;

export function buildHomeDoor(): DoorInstance {
  const root = new THREE.Group();
  const W = HOME_DOOR.width;
  const H = HOME_DOOR.height;
  const ft = 0.07;
  const frameMat = new THREE.MeshLambertMaterial({ color: 0x3c3e42 });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x5c4a3c });
  const metal = new THREE.MeshLambertMaterial({ color: 0xc8c8c4 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x060606 });

  const jamb = (x: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(ft, H + ft, 0.14), frameMat);
    m.position.set(x, (H + ft) / 2, 0);
    return m;
  };
  const head = new THREE.Mesh(new THREE.BoxGeometry(W + ft * 2, ft, 0.14), frameMat);
  head.position.set(0, H + ft / 2, 0);
  const sill = new THREE.Mesh(new THREE.BoxGeometry(W, 0.02, 0.14), frameMat);
  sill.position.set(0, 0.01, 0);
  root.add(jamb(-W / 2 - ft / 2), jamb(W / 2 + ft / 2), head, sill);

  // Behind the leaf: the flat's hall in lamplight, dark at the top.
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 32);
  grad.addColorStop(0, '#0c0a08');
  grad.addColorStop(0.5, '#4a3824');
  grad.addColorStop(1, '#8a6a48');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 8, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const inside = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex }));
  inside.position.set(0, H / 2, -0.05);
  root.add(inside);
  // White light for the moment the player steps through.
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  glow.position.set(0, H / 2, -0.045);
  glow.visible = false;
  root.add(glow);

  // The leaf hinges on the left (seen from the front) and swings towards the front.
  const pivot = new THREE.Group();
  pivot.position.set(-W / 2, 0, 0.03);
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(W - 0.01, H - 0.02, 0.045), leafMat);
  leaf.position.set(W / 2, H / 2, 0);
  pivot.add(leaf);
  // Lever handle, lock, peephole, a small name plate — on both faces.
  for (const side of [1, -1]) {
    const z = side * 0.03;
    const rose = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.012), metal);
    rose.position.set(W - 0.08, 1.0, z);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.022, 0.022), metal);
    lever.position.set(W - 0.12, 1.03, z + side * 0.03);
    const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.01, 8).rotateX(Math.PI / 2), metal);
    lock.position.set(W - 0.08, 1.2, z);
    const peep = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 6).rotateX(Math.PI / 2), side > 0 ? dark : metal);
    peep.position.set(W / 2, 1.5, z);
    pivot.add(rose, lever, lock, peep);
  }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.008), metal);
  plate.position.set(W / 2, 1.62, 0.028);
  // Mail slot.
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.008), metal);
  slot.position.set(W / 2, 0.85, 0.028);
  pivot.add(plate, slot);
  root.add(pivot);

  let open = 0;
  const apply = () => {
    const e = open * open * (3 - 2 * open);
    pivot.rotation.y = -e * Math.PI * 0.55;
  };
  apply();
  return {
    root,
    meta: HOME_DOOR,
    setOpen(t: number) {
      open = Math.max(0, Math.min(1, t));
      apply();
    },
    setGlow(on: boolean) {
      glow.visible = on;
    },
  };
}
