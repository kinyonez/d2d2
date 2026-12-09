import * as THREE from 'three';
import { KEY_PARTS, type KeyPart } from '../gen/types';
import { buildKey, buildPart, centred, type KeyDesign } from './keyParts';

/**
 * Key-part HUD (design memo: 鍵パーツHUD): three circles above the minimap, handle / shaft / bit
 * from left to right. A collected part shows the silhouette of the part actually generated for
 * this stage; when all three are in, the circles merge into one key.
 */

export class KeyHud {
  private root: HTMLElement;
  private slots = new Map<KeyPart, HTMLElement>();
  private keyEl: HTMLElement;
  private silhouettes = new Map<KeyPart | 'key', string>();

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'key-hud';
    for (const part of KEY_PARTS) {
      const el = document.createElement('div');
      el.className = 'key-slot';
      el.dataset.part = part;
      this.root.appendChild(el);
      this.slots.set(part, el);
    }
    this.keyEl = document.createElement('div');
    this.keyEl.className = 'key-full';
    this.root.appendChild(this.keyEl);
    parent.appendChild(this.root);
  }

  /** Render this stage's part silhouettes into small images (called at stage start). */
  prepare(renderer: THREE.WebGLRenderer, design: KeyDesign): void {
    for (const part of KEY_PARTS) this.silhouettes.set(part, silhouette(renderer, buildPart(design, part), 64, 64, false));
    this.silhouettes.set('key', silhouette(renderer, buildKey(design), 160, 56, true));
    this.reset();
  }

  reset(): void {
    this.root.classList.remove('assembled');
    for (const el of this.slots.values()) {
      el.classList.remove('filled');
      el.style.backgroundImage = '';
    }
    this.keyEl.style.backgroundImage = `url(${this.silhouettes.get('key')})`;
  }

  collect(part: KeyPart): void {
    const el = this.slots.get(part)!;
    el.classList.add('filled');
    el.style.backgroundImage = `url(${this.silhouettes.get(part)})`;
  }

  /** Hidden on the final map and at home (no key there). */
  setVisible(on: boolean): void {
    this.root.style.display = on ? '' : 'none';
  }

  assemble(): void {
    this.root.classList.add('assembled');
  }
}

/** Draw an object as a flat white silhouette on a transparent background, returned as a data URL. */
function silhouette(renderer: THREE.WebGLRenderer, obj: THREE.Object3D, w: number, h: number, horizontal: boolean): string {
  const scene = new THREE.Scene();
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh) o.material = white;
  });
  if (horizontal) obj.rotation.z = Math.PI / 2; // lay the key on its side, handle to the left
  const holder = centred(obj);
  scene.add(holder);
  const box = new THREE.Box3().setFromObject(holder);
  const size = box.getSize(new THREE.Vector3());
  const aspect = w / h;
  const pad = 1.15;
  let halfH = (size.y / 2) * pad;
  let halfW = (size.x / 2) * pad;
  if (halfW / halfH > aspect) halfH = halfW / aspect;
  else halfW = halfH * aspect;
  const cam = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.01, 10);
  cam.position.set(0, 0, 5);

  const rt = new THREE.WebGLRenderTarget(w, h);
  const prevTarget = renderer.getRenderTarget();
  const prevColor = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, cam);
  const px = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevColor, prevAlpha);
  rt.dispose();
  white.dispose();
  holder.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const src = ((h - 1 - y) * w + x) * 4; // GL rows are bottom-up
      const dst = (y * w + x) * 4;
      const on = px[src] > 128;
      img.data[dst] = 255;
      img.data[dst + 1] = 255;
      img.data[dst + 2] = 255;
      img.data[dst + 3] = on ? 255 : 0;
    }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}
