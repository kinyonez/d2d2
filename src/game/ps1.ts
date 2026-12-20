import * as THREE from 'three';
import { loadSwitch, saveSwitch } from './settings';
import { tessellate } from './tessellate';
import { VhsPass } from './vhs';

/**
 * PlayStation-style look (design memo: 見た目), done entirely at draw time:
 * - the scene renders into a ~320×240 target, scaled up without filtering;
 * - vertices snap to that target's pixel grid, so polygons wobble as they move;
 * - textures (world-projected, 64 px, unfiltered) slide like affine mapping, by an adjustable amount;
 * - the frame is cut to 15-bit colour with an ordered dither.
 *
 * Materials opt in to a texture through userData (see Ps1Texture); every mesh material in the scene
 * gets vertex snapping.
 */

export interface Ps1Options {
  enabled: boolean;
  /** Rows of the low-resolution frame. */
  height: number;
  /** 0 = perspective-correct textures, 1 = full affine warp (bounded, see shader). */
  affine: number;
  /** Play the picture from a worn VHS tape (see vhs.ts); works with `enabled` on or off. */
  vhs: boolean;
  /**
   * With `vhs`: the tape is a copy of 8 mm film. Each picture is held for 1/FILM_RATE s (the game
   * itself runs at full rate) and carries the film's own wear (see vhs.ts).
   */
  film: boolean;
}

/** Pictures per second of Super 8 film. */
export const FILM_RATE = 18;

/** Longest polygon edge (m) on a textured surface: past it the snapping and affine warp make the texture swim. */
export const PS1_TILE = 2.5;

export const DEFAULT_PS1: Ps1Options = { enabled: true, height: 240, affine: 0.2, vhs: false, film: false };

const FX_KEY = 'd2d2.fx';

/** The player's FX setting (Settings on the pause screen), kept in localStorage; on by default. */
export const loadFxSetting = () => loadSwitch(FX_KEY, true);
export const saveFxSetting = (on: boolean) => saveSwitch(FX_KEY, on);

const FILM_KEY = 'd2d2.film';

/** The player's 8 mm frame rate setting; off by default. */
export const loadFilmSetting = () => loadSwitch(FILM_KEY, false);
export const saveFilmSetting = (on: boolean) => saveSwitch(FILM_KEY, on);

/** Put on material.userData.ps1 to texture a material. */
export interface Ps1Texture {
  map: THREE.Texture;
  /** Metres per texture repeat. */
  size: number;
  /** Scroll speed in repeats per second (water). */
  flow?: [number, number];
}

export class Ps1Pipeline {
  private readonly rt: THREE.WebGLRenderTarget;
  /** What the tape records: the finished low-res frame (FX on), or the scene at 480 lines (FX off). */
  private readonly lowFrame: THREE.WebGLRenderTarget;
  private readonly fullFrame: THREE.WebGLRenderTarget;
  private readonly vhs: VhsPass;
  private readonly quad: THREE.Mesh;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly shared = {
    uPs1Res: { value: new THREE.Vector2(320, 240) },
    uPs1Affine: { value: 0.2 },
    uPs1Time: { value: 0 },
    /** 1 = vertices snap to the low-res grid (FX on), 0 = not. */
    uPs1Snap: { value: 1 },
  };

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    readonly opts: Ps1Options,
  ) {
    this.setEnabled(opts.enabled);
    this.rt = new THREE.WebGLRenderTarget(320, 240, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    });
    this.lowFrame = new THREE.WebGLRenderTarget(320, 240, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.fullFrame = new THREE.WebGLRenderTarget(640, 480, { type: THREE.HalfFloatType, samples: 4 });
    this.vhs = new VhsPass(renderer);
    const post = new THREE.ShaderMaterial({
      uniforms: { tFrame: { value: this.rt.texture }, uRes: this.shared.uPs1Res },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tFrame;
        uniform vec2 uRes;
        varying vec2 vUv;
        float bayer4(vec2 p) {
          int x = int(mod(p.x, 4.0));
          int y = int(mod(p.y, 4.0));
          int i = x + y * 4;
          int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
          return (float(m[i]) + 0.5) / 16.0;
        }
        vec3 toSrgb(vec3 c) {
          c = clamp(c, 0.0, 1.0);
          return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        }
        void main() {
          vec3 c = toSrgb(texture2D(tFrame, vUv).rgb);
          // 5 bits per channel with a 4x4 ordered dither, per low-res pixel.
          vec2 px = floor(vUv * uRes);
          c = floor(c * 31.0 + bayer4(px)) / 31.0;
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /**
   * FX on or off, at any time: off draws the scene straight to the screen at full resolution, with
   * no snapping, dither or affine warp (the textures stay, perspective-correct).
   */
  setEnabled(on: boolean) {
    this.opts.enabled = on;
    this.shared.uPs1Snap.value = on ? 1 : 0;
    this.shared.uPs1Affine.value = on ? this.opts.affine : 0;
  }

  setSize(w: number, h: number) {
    const lh = this.opts.height;
    const lw = Math.max(1, Math.round((lh * w) / h));
    this.rt.setSize(lw, lh);
    this.lowFrame.setSize(lw, lh);
    this.fullFrame.setSize(Math.max(1, Math.round((480 * w) / h)), 480);
    this.shared.uPs1Res.value.set(lw, lh);
    // Resizing wiped the screen.
    this.filmFrame = -1;
  }

  /** The film picture on screen. */
  private filmFrame = -1;

  /** Keeps the tape (and the film on it) off whatever the player's setting, which stays as it is. */
  tapeStopped = false;

  private get onTape(): boolean {
    return this.opts.vhs && !this.tapeStopped;
  }

  private get onFilm(): boolean {
    return this.onTape && this.opts.film;
  }

  /**
   * Once per display frame. From film the scene is drawn only when the next picture is due; in
   * between the tape keeps running over the last one.
   */
  renderFrame(scene: THREE.Scene, camera: THREE.Camera, time: number) {
    if (this.onFilm && Math.floor(time * FILM_RATE) === this.filmFrame) this.playTape(time);
    else this.render(scene, camera, time);
  }

  private playTape(time: number) {
    const film = this.onFilm ? this.filmFrame : null;
    if (this.opts.enabled) this.vhs.render(this.lowFrame, false, time, film);
    else this.vhs.render(this.fullFrame, true, time, film);
  }

  /** Draws the scene now, whatever the film rate. */
  render(scene: THREE.Scene, camera: THREE.Camera, time: number) {
    this.shared.uPs1Time.value = time;
    this.filmFrame = Math.floor(time * FILM_RATE);
    this.patchScene(scene);
    const vhs = this.onTape;
    if (!this.opts.enabled) {
      this.renderer.setRenderTarget(vhs ? this.fullFrame : null);
      this.renderer.render(scene, camera);
      if (vhs) this.playTape(time);
      return;
    }
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(vhs ? this.lowFrame : null);
    this.renderer.render(this.quadScene, this.quadCamera);
    if (vhs) this.playTape(time);
  }

  /**
   * Give every not-yet-patched mesh material the snapping (and texture, if it asks for one), and
   * split the big polygons of textured meshes (see tessellate.ts) the first time they are seen.
   */
  private patchScene(scene: THREE.Object3D) {
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) if (!m.userData.ps1Patched && !(m as THREE.ShaderMaterial).isShaderMaterial) this.patch(m);
      const g = mesh.geometry;
      if (g.userData.ps1Tiled || (mesh as THREE.SkinnedMesh).isSkinnedMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
      g.userData.ps1Tiled = true;
      // Textured meshes only; a material may opt out (userData.ps1Whole) where the old look is wanted.
      if (!mats.some((m) => m.userData.ps1) || mats.some((m) => m.userData.ps1Whole)) return;
      mesh.updateWorldMatrix(true, false);
      tessellate(g, PS1_TILE / mesh.matrixWorld.getMaxScaleOnAxis());
    });
  }

  private patch(m: THREE.Material) {
    m.userData.ps1Patched = true;
    const tex = m.userData.ps1 as Ps1Texture | undefined;
    const shared = this.shared;
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared);
      if (tex) {
        shader.uniforms.uPs1Tex = { value: tex.map };
        shader.uniforms.uPs1Scale = { value: 1 / tex.size };
        shader.uniforms.uPs1Flow = { value: new THREE.Vector2(...(tex.flow ?? [0, 0])) };
      }
      const texDecl = tex ? 'uniform sampler2D uPs1Tex;\nuniform float uPs1Scale;\nuniform vec2 uPs1Flow;\nvarying vec2 vPs1Uv;\nvarying vec3 vPs1UvW;\n' : '';
      shader.vertexShader =
        'uniform vec2 uPs1Res;\nuniform float uPs1Time;\nuniform float uPs1Snap;\n' +
        texDecl +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          ${
            tex
              ? `{
            // World-projected UVs on the dominant axis; affine copy carried as (uv * w, w).
            vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
            vec3 an = abs(normalize(mat3(modelMatrix) * normal));
            vec2 tuv = an.y >= max(an.x, an.z) ? wp.xz : (an.x > an.z ? vec2(wp.z, -wp.y) : vec2(wp.x, -wp.y));
            tuv = tuv * uPs1Scale + uPs1Flow * uPs1Time;
            vPs1Uv = tuv;
            vPs1UvW = vec3(tuv * gl_Position.w, gl_Position.w);
          }`
              : ''
          }
          if (uPs1Snap > 0.5) {
            // Snap to the low-res pixel grid.
            vec2 ps1Half = uPs1Res * 0.5;
            gl_Position.xy = floor(gl_Position.xy / gl_Position.w * ps1Half + 0.5) / ps1Half * gl_Position.w;
          }`,
        );
      if (tex) {
        shader.fragmentShader =
          'uniform float uPs1Affine;\n' +
          texDecl +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            {
              // Affine warp, bounded so huge polygons near the eye don't smear the texture away.
              vec2 aff = vPs1UvW.xy / vPs1UvW.z;
              vec2 d = clamp(aff - vPs1Uv, vec2(-0.35), vec2(0.35));
              diffuseColor.rgb *= texture2D(uPs1Tex, vPs1Uv + d * uPs1Affine).rgb;
            }`,
          );
      }
    };
    m.customProgramCacheKey = () => (tex ? 'ps1-tex' : 'ps1');
    m.needsUpdate = true;
  }
}

/** Small unfiltered textures, made procedurally (stand-ins until the asset step). */
export type TextureKind =
  | 'plaster'
  | 'paint'
  | 'stone'
  | 'cobble'
  | 'sand'
  | 'water'
  | 'planks'
  | 'concrete'
  | 'stucco'
  | 'brick'
  | 'limestone'
  | 'rooftiles'
  | 'wood'
  | 'marble'
  | 'damask'
  | 'slabs'
  | 'setts'
  | 'arabesque'
  | 'zellige'
  | 'kilim'
  | 'clay';

export function makeTexture(kind: TextureKind, seed = 1): THREE.Texture {
  const S = 64;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const noise = new Float32Array(S * S).map(() => rnd());
  const at = (x: number, y: number) => noise[((y + S) % S) * S + ((x + S) % S)];
  // 'setts': irregular stones, one jittered point per 8 px cell (wrapping, so the texture tiles),
  // each pixel belonging to the nearest; a grout line where two stones meet; a shade per stone.
  const G = 8;
  const seeds =
    kind === 'setts'
      ? Array.from({ length: G * G }, (_, i) => ({ x: (i % G) * 8 + 1.5 + rnd() * 5, y: Math.floor(i / G) * 8 + 1.5 + rnd() * 5, v: 0.72 + rnd() * 0.24 }))
      : [];
  const nearest = (x: number, y: number) => {
    let d1 = Infinity;
    let d2 = Infinity;
    let best = 0;
    const cx = Math.floor(x / 8);
    const cy = Math.floor(y / 8);
    for (let oy = -1; oy <= 1; oy++)
      for (let ox = -1; ox <= 1; ox++) {
        const gx = cx + ox;
        const gy = cy + oy;
        const p = seeds[(((gy % G) + G) % G) * G + (((gx % G) + G) % G)];
        // The cell's point, moved by whole tiles to sit beside (x, y).
        const px = p.x + Math.floor(gx / G) * S;
        const py = p.y + Math.floor(gy / G) * S;
        const d = (px - x) ** 2 + (py - y) ** 2;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          best = (((gy % G) + G) % G) * G + (((gx % G) + G) % G);
        } else if (d < d2) d2 = d;
      }
    return { stone: seeds[best], edge: Math.sqrt(d2) - Math.sqrt(d1) };
  };
  const smooth = (x: number, y: number) => (at(x, y) * 4 + at(x + 1, y) + at(x - 1, y) + at(x, y + 1) + at(x, y - 1)) / 8;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let v = 1;
      let tint: [number, number, number] = [1, 1, 1];
      switch (kind) {
        case 'plaster':
          v = 0.9 + 0.1 * smooth(x, y);
          break;
        case 'paint':
          // Gallery white: almost flat.
          v = 0.965 + 0.035 * smooth(x, y);
          break;
        case 'stone': {
          // Large tiles with grout.
          const grout = x % 32 === 0 || y % 32 === 0;
          v = grout ? 0.72 : 0.88 + 0.12 * smooth(x, y);
          break;
        }
        case 'cobble': {
          // Offset rows of small setts.
          const row = Math.floor(y / 8);
          const xx = (x + (row % 2) * 6) % 12;
          const grout = y % 8 === 0 || xx === 0;
          v = grout ? 0.68 : 0.84 + 0.16 * smooth(x, y);
          break;
        }
        case 'sand':
          v = 0.92 + 0.08 * at(x, y);
          break;
        case 'planks': {
          // Long boards with staggered butt joints and a little grain.
          const board = Math.floor(y / 8);
          const joint = (x + board * 23) % 64 === 0;
          v = y % 8 === 0 || joint ? 0.74 : 0.86 + 0.1 * at(x, board * 8) + 0.05 * Math.sin((x + board * 7) * 0.6);
          break;
        }
        case 'stucco': {
          // Weathered lime plaster, with patches fallen away to brick underneath.
          const patch = smooth(x >> 2, y >> 2) > 0.78;
          if (patch) {
            const row = y >> 2;
            const brick = y % 4 === 0 || (x + (row % 2) * 4) % 8 === 0;
            v = brick ? 0.62 : 0.78;
            tint = [1.05, 0.82, 0.7];
          } else v = 0.86 + 0.14 * smooth(x, y);
          break;
        }
        case 'brick': {
          const row = y >> 2;
          const mortar = y % 4 === 0 || (x + (row % 2) * 4) % 8 === 0;
          v = mortar ? 0.92 : 0.7 + 0.2 * at(x >> 3, row);
          tint = mortar ? [1, 1, 1] : [1.1, 0.72, 0.6];
          break;
        }
        case 'limestone': {
          // Coursed ashlar blocks.
          const row = y >> 4;
          const joint = y % 16 === 0 || (x + (row % 2) * 12) % 24 === 0;
          v = joint ? 0.72 : 0.86 + 0.12 * smooth(x, y);
          break;
        }
        case 'rooftiles': {
          // Rows of curved tiles: a dark gap, then a highlight across each course.
          const row = y % 8;
          const col = (x + ((y >> 3) % 2) * 4) % 8;
          v = row === 0 ? 0.55 : 0.75 + 0.2 * Math.sin((col / 8) * Math.PI) + 0.05 * at(x, y);
          break;
        }
        case 'wood': {
          // Vertical boards with grain.
          const board = x % 16 === 0;
          v = board ? 0.6 : 0.8 + 0.12 * Math.sin(y * 0.4 + at(x >> 2, 0) * 6) + 0.06 * at(x, y);
          break;
        }
        case 'marble': {
          // Checkerboard of white and grey-green marble with veins.
          const dark = ((x >> 5) + (y >> 5)) % 2 === 1;
          const vein = Math.abs(Math.sin((x + y * 0.7) * 0.18 + smooth(x, y) * 5)) < 0.08;
          v = (dark ? 0.55 : 0.97) - (vein ? 0.12 : 0) + 0.03 * smooth(x, y);
          tint = dark ? [0.86, 0.95, 0.9] : [1, 1, 0.98];
          break;
        }
        case 'damask': {
          // Silk wall covering: a repeating medallion in a slightly darker weave.
          const cx = (x % 32) - 16;
          const cy = (y % 32) - 16;
          const d = Math.abs(cx) * 0.9 + Math.abs(cy) * 0.6;
          v = d < 9 && d > 5 ? 0.8 : d < 3 ? 0.84 : 0.95 + 0.03 * at(x, y);
          break;
        }
        case 'arabesque': {
          // Carved stucco: interlaced circles and a lozenge grid in shallow relief.
          const cx = (x % 16) - 8;
          const cy = (y % 16) - 8;
          const ring = Math.abs(Math.hypot(cx, cy) - 6) < 1.1;
          const lattice = Math.abs(((x + y) % 16) - 8) < 0.8 || Math.abs(((x - y + 64) % 16) - 8) < 0.8;
          v = ring ? 0.8 : lattice ? 0.86 : 0.97;
          break;
        }
        case 'kilim': {
          // Flat-woven wool: a band of stepped lozenges between thin stripes, a little uneven.
          const by = y % 32;
          const cx = (x % 16) - 8;
          const cy = by - 16;
          const step = (Math.abs(cx) >> 1) + (Math.abs(cy) >> 1);
          if (by < 2 || (by >= 4 && by < 5) || by >= 30) v = 0.55;
          else if (by < 8 || by >= 25) v = (x >> 2) % 2 ? 0.95 : 0.78;
          else v = step < 2 ? 0.6 : step < 4 ? 1 : step < 5 ? 0.62 : 0.85;
          v += 0.05 * (at(x, y) - 0.5);
          break;
        }
        case 'zellige': {
          // Glazed tile mosaic: eight-point stars in alternating colours on white, black outlines.
          const tx = x >> 4;
          const ty = y >> 4;
          const cx = (x % 16) - 7.5;
          const cy = (y % 16) - 7.5;
          const sq = Math.max(Math.abs(cx), Math.abs(cy));
          const dia = (Math.abs(cx) + Math.abs(cy)) / Math.SQRT2;
          const star = Math.max(sq, dia);
          const palette: [number, number, number][] = [
            [0.16, 0.32, 0.62],
            [0.18, 0.48, 0.36],
            [0.82, 0.62, 0.18],
            [0.12, 0.12, 0.14],
          ];
          if (star < 5) {
            const c = palette[(tx + ty * 2) % 4];
            v = 1;
            tint = [c[0], c[1], c[2]];
          } else if (star < 6) {
            v = 0.12;
          } else {
            v = 0.95;
            tint = [1, 0.98, 0.92];
          }
          break;
        }
        case 'clay': {
          // Dried clay pan: polygons parted by cracks (cells round scattered points, wrapping).
          let d1 = Infinity;
          let d2 = Infinity;
          for (let k = 0; k < 14; k++) {
            const px = noise[k * 7] * S;
            const py = noise[k * 7 + 3] * S;
            for (const ox of [-S, 0, S])
              for (const oy of [-S, 0, S]) {
                const d = Math.hypot(x - px - ox, y - py - oy);
                if (d < d1) (d2 = d1), (d1 = d);
                else if (d < d2) d2 = d;
              }
          }
          v = d2 - d1 < 1.3 ? 0.7 : 0.93 + 0.05 * smooth(x, y);
          break;
        }
        case 'setts': {
          // Small irregular stones, each its own shade, worn a little; dark grout between.
          const n = nearest(x + 0.5, y + 0.5);
          v = n.edge < 1.1 ? 0.6 : n.stone.v + 0.06 * (smooth(x, y) - 0.5);
          break;
        }
        case 'slabs': {
          // Large paving slabs in staggered rows.
          const row = y >> 5;
          const joint = y % 32 === 0 || (x + (row % 2) * 16) % 32 === 0;
          v = joint ? 0.7 : 0.84 + 0.14 * smooth(x, y);
          break;
        }
        case 'concrete':
          // Polished, with faint cloudy patches and saw-cut joints.
          v = x % 64 === 0 || y % 64 === 0 ? 0.8 : 0.9 + 0.08 * smooth(x, y) * smooth(y, x);
          break;
        case 'water': {
          // Slow streaks along the flow.
          const w = Math.sin((y / S) * Math.PI * 6 + smooth(x, y) * 2.5);
          v = 0.86 + 0.14 * (0.5 + 0.5 * w);
          tint = [0.95, 1, 1];
          break;
        }
      }
      const i = (y * S + x) * 4;
      img.data[i] = Math.min(255, Math.round(255 * v * tint[0]));
      img.data[i + 1] = Math.min(255, Math.round(255 * v * tint[1]));
      img.data[i + 2] = Math.min(255, Math.round(255 * v * tint[2]));
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  // Unfiltered up close; smaller copies far away so fine patterns don't sparkle as you move.
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.generateMipmaps = true;
  return tex;
}

/** Sky dome: a vertical gradient that follows the camera (drawn first, unfogged). */
export function skyDome(zenith: number, horizon: number): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uZenith: { value: new THREE.Color(zenith) }, uHorizon: { value: new THREE.Color(horizon) } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      varying vec3 vDir;
      void main() {
        float t = clamp(normalize(vDir).y, 0.0, 1.0);
        gl_FragColor = vec4(mix(uHorizon, uZenith, pow(t, 0.6)), 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(150, 16, 12), mat);
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  return dome;
}

/**
 * Mark a material as a decal laid on another surface (paintings, panels, rugs, paving overlays):
 * a depth bias draws it in front of the surface under it even where vertex snapping nudges the two
 * apart differently, which otherwise makes thin layers flicker as the camera moves.
 */
export function decal<T extends THREE.Material>(m: T, strength = 1): T {
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1.5 * strength;
  m.polygonOffsetUnits = -6 * strength;
  return m;
}
