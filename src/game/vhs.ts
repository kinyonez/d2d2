import * as THREE from 'three';
import { loadSwitch, saveSwitch } from './settings';

/**
 * Worn VHS tape, as a chain of passes over the finished frame (no overlay pictures): the frame is
 * treated as a TV signal, line by line.
 *
 * 1. record: RGB → YIQ, each line low-passed as the tape does it. VHS keeps about 1.4–2.4 MHz of
 *    luma (soft edges) and only about 0.3 MHz of colour ("color-under": smeared several pixels wide).
 * 2. playback: timing errors (line jitter, edge wave, bent top lines, head switching at the bottom,
 *    a tracking band now and then), colour late by a few pixels, straying
 *    over the outlines and averaged with the line above, hue drift, luma and colour noise, dropouts, the deck's edge sharpening, faded levels.
 * 3. screen: the lines scaled up softly.
 *
 * As an option the tape is a copy of 8 mm film: the film's wear is added in pass 1, before the tape's.
 *
 * Lengths in the shaders are in "px", 1/480 of the picture height: at 4:3 a line is 640 px and lasts
 * 52.6 µs, so 1 px = 0.082 µs. A Gaussian that is 3 dB down at f has sigma = 0.1325 / f: 1.1 px for
 * luma at EP speed (1.4 MHz), 5.5 px for colour (0.3 MHz).
 */

const VHS_KEY = 'd2d2.vhs';

/** The player's VHS setting (Settings on the pause screen), kept in localStorage; off by default. */
export const loadVhsSetting = () => loadSwitch(VHS_KEY, false);
export const saveVhsSetting = (on: boolean) => saveSwitch(VHS_KEY, on);

/** Noise changes at the NTSC frame rate, whatever the display's. */
const FRAME_RATE = 30;
/** A tracking error comes once in each of these spells (s). */
export const TRACKING_PERIOD = 22;

/** The tracking error at a time (s): height of the noise band (0 bottom, 1 top) and strength 0..1. */
export function trackingAt(time: number): { pos: number; strength: number } {
  const n = Math.floor(time / TRACKING_PERIOD);
  const rnd = (k: number) => {
    const x = Math.sin(n * 127.1 + k * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const length = 1.8 + rnd(1) * 2.2;
  // Never in the first seconds, nor across the end of a spell.
  const start = 4 + rnd(2) * (TRACKING_PERIOD - 4 - length);
  const p = (time - n * TRACKING_PERIOD - start) / length;
  if (p <= 0 || p >= 1) return { pos: 0, strength: 0 };
  const from = rnd(3) * 0.4;
  return { pos: from + p * (0.35 + rnd(4) * 0.4), strength: Math.sin(p * Math.PI) * (0.55 + rnd(5) * 0.45) };
}

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const NOISE = /* glsl */ `
  float hash(float x, float y, float z) {
    uvec3 v = uvec3(ivec3(int(floor(x)), int(floor(y)), int(floor(z)))) * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return float(v.x >> 8u) / 16777216.0;
  }
  /** Smooth noise along x, -1..1. */
  float wave(float x, float y, float z) {
    float f = fract(x);
    return mix(hash(x, y, z), hash(x + 1.0, y, z), f * f * (3.0 - 2.0 * f)) * 2.0 - 1.0;
  }
  /** Smooth in x and y, -1..1. */
  float wave2(float x, float y, float z) {
    float f = fract(y);
    return mix(wave(x, y, z), wave(x, y + 1.0, z), f * f * (3.0 - 2.0 * f));
  }
`;

const RECORD = /* glsl */ `
  uniform sampler2D tFrame;
  uniform float uPx;
  uniform bool uLinear;
  uniform float uRows;
  /** Number of the film picture; below 0: not from film. */
  uniform float uFilm;
  varying vec2 vUv;
  ${NOISE}

  vec3 frame(vec2 at) { return clamp(texture2D(tFrame, clamp(at, 0.0, 1.0)).rgb, 0.0, 1.0); }
  vec2 weave = vec2(0.0);
  vec3 yiq(float dx) {
    vec2 at = vUv + vec2(dx * uPx, 0.0);
    vec3 c;
    if (uFilm < 0.0) c = frame(at);
    else {
      // The frame may be unfiltered, so blend its rows by hand: the weave is less than one of them.
      at += weave;
      float y = at.y * uRows - 0.5;
      c = mix(frame(vec2(at.x, (floor(y) + 0.5) / uRows)), frame(vec2(at.x, (floor(y) + 1.5) / uRows)), fract(y));
    }
    if (uLinear) c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    return vec3(
      dot(c, vec3(0.299, 0.587, 0.114)),
      dot(c, vec3(0.5959, -0.2746, -0.3213)),
      dot(c, vec3(0.2115, -0.5227, 0.3112)));
  }

  /** 8 mm film, kept faint: exposure, dark corners, grain, scratches and dust, changing per picture. */
  void film(inout float y, inout vec2 c) {
    vec2 p = vec2(vUv.x / uPx, (1.0 - vUv.y) * 480.0); // px
    vec2 q = (vUv - 0.5) * 2.0;
    y *= (1.0 + 0.018 * (hash(uFilm, 1.0, 50.0) * 2.0 - 1.0)) * (1.0 - 0.15 * smoothstep(0.5, 2.0, dot(q, q)));
    c += vec2(0.007, -0.004) * y;
    // Grain: clumps of a few px, strongest in the mid tones.
    y += wave2(p.x / 2.6, p.y / 2.6, uFilm + 60000.0) * 0.032 * (0.35 + 2.6 * y * (1.0 - y));
    // A scratch: a thin light line down the film, there for a few seconds in some spells.
    float spell = floor(uFilm / 50.0);
    if (hash(spell, 2.0, 50.0) < 0.4) {
      float at = (0.1 + 0.8 * hash(spell, 3.0, 50.0)) / uPx + wave(uFilm / 9.0, 4.0, 50.0) * 2.0;
      float worn = smoothstep(-0.3, 0.5, wave(p.y / 70.0 + uFilm * 3.7, 5.0, 50.0));
      y += 0.11 * worn * smoothstep(1.3, 0.3, abs(p.x - at));
    }
    // Dust: a speck or two on some pictures, mostly dark, seldom a short hair.
    for (int i = 0; i < 3; i++) {
      float k = float(i) * 10.0;
      if (hash(uFilm, k, 51.0) > 0.13) continue;
      vec2 d = p - vec2(hash(uFilm, k + 1.0, 51.0) / uPx, hash(uFilm, k + 2.0, 51.0) * 480.0);
      float a = hash(uFilm, k + 3.0, 51.0) * 6.2832;
      d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d;
      bool hair = hash(uFilm, k + 4.0, 51.0) < 0.15;
      float size = 1.6 + 2.2 * hash(uFilm, k + 5.0, 51.0);
      if (hair) d.y += d.x * d.x * 0.02;
      float r = length(d / (hair ? vec2(14.0, 1.1) : vec2(size * 1.4, size)));
      y = mix(y, hash(uFilm, k + 6.0, 51.0) < 0.7 ? 0.08 : 0.92, 0.5 * smoothstep(1.15, 0.6, r));
    }
  }

  void main() {
    // The gate holds each picture a little off: under half a px either way.
    if (uFilm >= 0.0)
      weave = vec2(
        (wave(uFilm / 7.0, 6.0, 50.0) * 0.35 + (hash(uFilm, 7.0, 50.0) - 0.5) * 0.2) * uPx,
        (wave(uFilm / 5.0, 8.0, 50.0) * 0.4 + (hash(uFilm, 9.0, 50.0) - 0.5) * 0.5) / 480.0);
    float y = 0.0;
    float yw = 0.0;
    for (int i = -3; i <= 3; i++) {
      float x = float(i);
      float w = exp(-x * x / (2.0 * 1.1 * 1.1));
      y += yiq(x).x * w;
      yw += w;
    }
    vec2 c = vec2(0.0);
    float cw = 0.0;
    for (int i = -6; i <= 6; i++) {
      float x = float(i) * 2.2;
      float w = exp(-x * x / (2.0 * 5.5 * 5.5));
      c += yiq(x).yz * w;
      cw += w;
    }
    y /= yw;
    c /= cw;
    if (uFilm >= 0.0) film(y, c);
    gl_FragColor = vec4(y, c, 1.0);
  }`;

const PLAYBACK = /* glsl */ `
  uniform sampler2D tTape;
  uniform float uPx;
  uniform float uRows;
  uniform float uFrame;
  uniform float uTime;
  /** Tracking error: px from the top, strength. */
  uniform vec2 uTracking;
  varying vec2 vUv;
  ${NOISE}

  void main() {
    float line = floor((1.0 - vUv.y) * uRows);
    float v = (line + 0.5) / uRows * 480.0; // px from the top
    float x = vUv.x / uPx;                  // px from the left
    float width = 1.0 / uPx;

    // --- Timing: how far this line has slipped sideways (px).
    float band = uTracking.y * exp(-pow((v - uTracking.x) / 20.0, 2.0));
    float slip = (hash(line, 1.0, uFrame) - 0.5) * 0.5;
    slip += wave2(v * 0.05, uTime * 2.5, 2.0) * 0.5 + wave2(v * 0.012, uTime * 0.5, 3.0) * 0.5;
    // The top lines bend while the set catches up after the head switch.
    slip += exp(-v / 9.0) * (3.0 + 1.5 * wave(uTime * 2.0, 4.0, 0.0));
    slip += band * (wave(v * 0.25, 5.0, uFrame) * 14.0 + 6.0);
    // Head switching: the last lines come from the other head, far off and settling.
    float below = 480.0 - v;
    float head = step(below, 9.0);
    slip += head * (60.0 * pow((below + 3.0) / 12.0, 1.5) + (hash(line, 6.0, uFrame) - 0.5) * 8.0);

    float sx = x - slip;
    vec2 at = vec2(clamp(sx * uPx, 0.0, 1.0), vUv.y);

    // --- Luma, with the deck's sharpening (light and dark outlines) and a faint echo.
    float y = texture2D(tTape, at).x;
    float l = texture2D(tTape, at - vec2(3.0 * uPx, 0.0)).x;
    float r = texture2D(tTape, at + vec2(3.0 * uPx, 0.0)).x;
    float echo = texture2D(tTape, at - vec2(13.0 * uPx, 0.0)).x;
    y += (2.0 * y - l - r) * 0.28 + (y - l) * 0.12 + (echo - y) * 0.05;

    // --- Colour: late, averaged with the line above by the comb filter.
    // Its timing is its own (the narrow colour carrier is recovered apart from the luma), so where
    // colours meet, the colour strays over the outline and back while the outline stands still.
    // I and Q stray a little apart, which fringes the edge with other hues. Flat areas don't change.
    float stray = wave2(v * 0.06, uTime * 3.0, 20.0) * 3.2 + wave2(v * 0.25, uTime * 7.0, 21.0) * 1.8 + (hash(line, 22.0, uFrame) - 0.5) * 1.2;
    float apart = wave2(v * 0.10, uTime * 4.0, 23.0) * 2.4;
    vec2 cat = at - vec2((4.0 + stray) * uPx, 0.0);
    vec2 up = vec2(0.0, 1.0 / uRows);
    vec2 iAt = cat - vec2(apart * uPx, 0.0);
    vec2 qAt = cat + vec2(apart * uPx, 0.0);
    vec2 c = 0.5 * vec2(
      texture2D(tTape, iAt).y + texture2D(tTape, iAt + up).y,
      texture2D(tTape, qAt).z + texture2D(tTape, qAt + up).z);
    // Cross-colour: sharp luma edges leak into the colour as a faint shimmer of changing hue.
    float leak = min(abs(r - l), 0.5) * 0.20;
    float shimmer = wave2(v * 0.12, uTime * 5.0, 24.0) * 3.1416 + x * 0.12;
    c += leak * vec2(cos(shimmer), sin(shimmer));
    float hue = wave(uTime * 0.6, 7.0, 0.0) * 0.07 + (hash(line, 8.0, uFrame) - 0.5) * 0.10 + band * 1.2 * wave(v * 0.2, 9.0, uFrame);
    c = mat2(cos(hue), sin(hue), -sin(hue), cos(hue)) * c * 0.84;
    // Lines that lose their colour altogether.
    float lost = step(hash(line, 10.0, uFrame), 0.6 / uRows);
    c *= (1.0 - lost) * (1.0 - 0.85 * clamp(band * 1.3, 0.0, 1.0)) * (1.0 - 0.6 * head);
    // Colour noise: long streaks along the lines, as the narrow band makes them.
    c += vec2(wave2(x / 26.0, v / 5.0, uFrame + 5000.0), wave2(x / 26.0, v / 5.0, uFrame + 10000.0)) * 0.021;

    // --- Faded levels: lifted blacks, dull whites, a slight warmth.
    y = 0.045 + y * 0.885;
    y *= 1.0 + 0.012 * wave(uTime * 5.0, 11.0, 0.0);
    c += vec2(0.008, -0.002);

    // --- Luma noise, more in the dark.
    float rough = 0.045 + 0.35 * band + 0.22 * head;
    y += (wave(x / 2.2, line, uFrame + 15000.0) * 0.7 + wave(x / 7.0, line, uFrame + 20000.0) * 0.3) * rough * (1.15 - 0.5 * clamp(y, 0.0, 1.0));

    // --- Beyond the end of a slipped line there is no picture.
    float blank = smoothstep(3.0, 5.0, -sx) + smoothstep(3.0, 5.0, sx - width);
    y = mix(y, 0.03 + 0.05 * hash(x / 2.0, line, uFrame), blank);
    c *= 1.0 - blank;

    // --- Dropouts: oxide gone from the tape. A bright streak that dies away to the right.
    float drop = 0.0;
    if (hash(line, 12.0, uFrame) < 0.22 / uRows) {
      float from = hash(line, 13.0, uFrame) * width * 1.05 - 40.0;
      float len = 30.0 + 150.0 * pow(hash(line, 14.0, uFrame), 2.0);
      float d = (x - from) / len;
      if (d > 0.0 && d < 1.0) drop = (1.0 - d) * (1.0 - d) * (0.6 + 0.6 * hash(x / 3.0, line, uFrame));
    }
    // The same, crowded, where the head is off the track.
    float crowd = 0.45 * band * step(0.45, hash(line, 15.0, uFrame)) + 0.10 * head;
    float cell = floor(x / 36.0);
    if (hash(cell, line, uFrame + 25000.0) < crowd) {
      float d = x / 36.0 - cell - hash(cell, line, uFrame + 30000.0) * 0.6;
      if (d > 0.0) drop = max(drop, (1.0 - d) * (1.0 - d) * (0.35 + 0.75 * hash(x / 3.0, line, uFrame + 35000.0)));
    }
    y = mix(y, 0.95, clamp(drop, 0.0, 1.0));
    c *= 1.0 - clamp(drop * 1.5, 0.0, 1.0);

    gl_FragColor = vec4(clamp(vec3(
      y + 0.956 * c.x + 0.619 * c.y,
      y - 0.272 * c.x - 0.647 * c.y,
      y - 1.106 * c.x + 1.703 * c.y), 0.0, 1.0), 1.0);
  }`;

const SCREEN = /* glsl */ `
  uniform sampler2D tPicture;
  uniform float uRows;
  varying vec2 vUv;
  void main() {
    // Soft along the line; from line to line a narrower blend, so the lines still show a little.
    float y = vUv.y * uRows - 0.5;
    float f = fract(y);
    gl_FragColor = vec4(texture2D(tPicture, vec2(vUv.x, (floor(y) + smoothstep(0.15, 0.85, f) + 0.5) / uRows)).rgb, 1.0);
  }`;

export class VhsPass {
  private readonly tape: THREE.WebGLRenderTarget;
  private readonly picture: THREE.WebGLRenderTarget;
  private readonly px = { value: 1 / 640 };
  private readonly rows = { value: 240 };
  private readonly record: THREE.ShaderMaterial;
  private readonly playback: THREE.ShaderMaterial;
  private readonly screen: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const target = (type: THREE.TextureDataType) =>
      new THREE.WebGLRenderTarget(1, 1, { type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.tape = target(THREE.HalfFloatType); // I and Q go below zero
    this.picture = target(THREE.UnsignedByteType);
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false });
    this.record = pass(RECORD, { tFrame: { value: null }, uPx: this.px, uLinear: { value: false }, uRows: this.rows, uFilm: { value: -1 } });
    this.playback = pass(PLAYBACK, {
      tTape: { value: this.tape.texture },
      uPx: this.px,
      uRows: this.rows,
      uFrame: { value: 0 },
      uTime: { value: 0 },
      uTracking: { value: new THREE.Vector2() },
    });
    this.screen = pass(SCREEN, { tPicture: { value: this.picture.texture }, uRows: this.rows });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.record);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /**
   * Plays a frame from the tape to the screen. `linear`: the frame holds linear light, not sRGB.
   * The tape has as many lines as the frame. `film`: number of the film picture, if the tape is a
   * copy of film.
   */
  render(frame: THREE.WebGLRenderTarget, linear: boolean, time: number, film: number | null) {
    const width = Math.max(1, Math.round((480 * frame.width) / frame.height));
    this.tape.setSize(width, frame.height);
    this.picture.setSize(width, frame.height);
    this.px.value = 1 / width;
    this.rows.value = frame.height;

    this.record.uniforms.tFrame.value = frame.texture;
    this.record.uniforms.uLinear.value = linear;
    this.record.uniforms.uFilm.value = film === null ? -1 : film % 4096;
    const u = this.playback.uniforms;
    u.uFrame.value = Math.floor(time * FRAME_RATE) % 4096;
    u.uTime.value = time % 4096;
    const t = trackingAt(time);
    (u.uTracking.value as THREE.Vector2).set((1 - t.pos) * 480, t.strength);

    this.draw(this.record, this.tape);
    this.draw(this.playback, this.picture);
    this.draw(this.screen, null);
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }
}
