import { Ground } from '../gen/types';
import type { OpenStyle as DoorOpen } from './doors';
import { TAPE_RATE, VhsSound } from './vhsSound';

/**
 * Sound effects (design memo: 音): three kinds only — key-part pickup (plus the merge on the third),
 * the door (unlock and open per opening type, and the entrance closing behind the player), and
 * footsteps per ground type.
 *
 * Recorded samples come from public/audio/manifest.json when present (several takes per sound, picked
 * at random). Anything the manifest lacks is synthesised, so the game always has sound. The audio
 * itself is kept in a private repository (licence terms forbid redistributing the files) and copied
 * in at build time; see README.
 *
 * Background music: one looping track per stage, chosen from manifest.bgm, crossfaded between stages.
 */

export type StepSurface = 'stone' | 'sand' | 'cobble' | 'bridge' | 'carpet';

export interface SfxManifest {
  pickup?: string[];
  combine?: string[];
  door?: Partial<Record<DoorOpen, string[]>>;
  doorClose?: string[];
  /** The black cat. */
  meow?: string[];
  step?: Partial<Record<StepSurface, string[]>>;
  /** Looping background tracks. */
  bgm?: string[];
  /** Where each file came from (for the credits list). */
  credits?: { file: string; title: string; author: string; source: string; license: string }[];
}

export function surfaceOf(ground: number): StepSurface | null {
  switch (ground) {
    case Ground.StoneFloor:
    case Ground.Clay:
      return 'stone';
    case Ground.Sand:
      return 'sand';
    case Ground.Cobble:
      return 'cobble';
    case Ground.Bridge:
      return 'bridge';
    case Ground.Carpet:
    case Ground.Wood:
      return 'carpet';
    default:
      return null;
  }
}

const MUSIC_VOLUME = 0.35;
/** Length of the cat's short meow (looking back), seconds. */
const SHORT_MEOW = 0.45;
const SETTINGS_KEY = 'd2d2.volume';

/** Player volume settings, 0..1 each (kept in localStorage when it is available). */
export interface Volumes {
  music: number;
  sfx: number;
}

function loadVolumes(): Volumes {
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<Volumes> | null;
    const clamp = (x: unknown, d: number) => (typeof x === 'number' && x >= 0 && x <= 1 ? x : d);
    return { music: clamp(v?.music, 0.8), sfx: clamp(v?.sfx, 0.8) };
  } catch {
    return { music: 0.8, sfx: 0.8 };
  }
}

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Effects and music go through their own gains, under the player's volume settings. */
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  /** The music passes through this on its way to musicBus. */
  private tape: VhsSound | null = null;
  /** Music as if from a worn VHS tape. */
  private vhsOn = false;
  readonly volumes: Volumes = loadVolumes();
  private noise: AudioBuffer | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private manifest: SfxManifest = {};

  /** Load the sample manifest (missing file = synth only). */
  async load(base = `${import.meta.env.BASE_URL}audio/`): Promise<void> {
    try {
      const res = await fetch(`${base}manifest.json`);
      if (!res.ok) return;
      this.manifest = (await res.json()) as SfxManifest;
    } catch {
      return;
    }
    this.base = base;
  }
  private base = '';

  /** Audio needs a user gesture before it may start. */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(this.ctx.destination);
    this.sfxBus = this.ctx.createGain();
    this.musicBus = this.ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.tape = new VhsSound(this.ctx, this.musicBus, MUSIC_VOLUME, this.vhsOn);
    this.applyVolumes();
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    void this.decodeAll();
  }

  private async decodeAll() {
    const ctx = this.ctx;
    if (!ctx) return;
    const m = this.manifest;
    const files = [
      ...(m.pickup ?? []),
      ...(m.combine ?? []),
      ...(m.doorClose ?? []),
      ...(m.meow ?? []),
      ...Object.values(m.door ?? {}).flat(),
      ...Object.values(m.step ?? {}).flat(),
    ] as string[];
    await Promise.all(
      files.map(async (f) => {
        try {
          const res = await fetch(this.base + f);
          this.buffers.set(f, await ctx.decodeAudioData(await res.arrayBuffer()));
        } catch {
          /* fall back to synth for this one */
        }
      }),
    );
  }

  /** Set a volume (0..1) and remember it. */
  setVolume(kind: keyof Volumes, value: number): void {
    this.volumes[kind] = Math.max(0, Math.min(1, value));
    this.applyVolumes();
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.volumes));
    } catch {
      /* private mode etc.: the setting just isn't kept */
    }
  }

  get vhs(): boolean {
    return this.vhsOn;
  }

  /** Music from a worn VHS tape (see vhsSound.ts), or clean; at any time. */
  setVhs(on: boolean): void {
    this.vhsOn = on;
    this.tape?.set(on);
    // The track playing slides to its new speed.
    if (this.ctx) this.music?.src.playbackRate.setTargetAtTime(on ? TAPE_RATE : 1, this.ctx.currentTime, 0.15);
  }

  private applyVolumes() {
    // Squared, so the slider feels even to the ear.
    const t = this.ctx?.currentTime ?? 0;
    this.sfxBus?.gain.setTargetAtTime(this.volumes.sfx ** 2, t, 0.02);
    this.musicBus?.gain.setTargetAtTime(this.volumes.music ** 2, t, 0.02);
  }

  /** Play one of the takes if any is loaded; false if none is. */
  private sample(list: string[] | undefined, gain = 1, rate = 1): boolean {
    const ctx = this.ctx;
    if (!ctx || !this.master || !list?.length) return false;
    const loaded = list.filter((f) => this.buffers.has(f));
    if (!loaded.length) return false;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.get(loaded[Math.floor(Math.random() * loaded.length)])!;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.sfxBus ?? this.master);
    src.start();
    return true;
  }

  // ------------------------------------------------------------ events

  pickup(count: number): void {
    if (!this.sample(this.manifest.pickup, 1, 0.95 + count * 0.05)) this.synthClink(1 + count * 0.06, 0.5);
  }

  combine(): void {
    if (!this.sample(this.manifest.combine)) {
      // Three clinks closing in, then a low ring.
      [0, 0.09, 0.18].forEach((t, i) => this.synthClink(1.1 + i * 0.12, 0.35, t));
      this.synthRing(0.3);
    }
  }

  doorOpen(open: DoorOpen): void {
    if (this.sample(this.manifest.door?.[open])) return;
    this.synthLatch(0);
    if (open === 'sliding') this.synthRumble(0.25, 1.1);
    else this.synthCreak(0.2, open === 'double' ? 0.75 : 1, open === 'double' ? 1.4 : 1.0);
  }

  doorClose(): void {
    if (this.sample(this.manifest.doorClose)) return;
    this.synthThud(0, 0.9);
    this.synthLatch(0.12);
  }

  /**
   * The cat: one of the `meow` samples (効果音ラボ), quieter with distance and panned (-1 left … 1
   * right) to where the cat is. Synthesised (a buzzy tone through two moving formants) only when the
   * samples aren't there (a build without the private audio). `short`: a quick "mew" (the cat
   * looking back): the shortest take, cut off with a fade after SHORT_MEOW seconds.
   */
  meow(gain = 0.6, pan = 0, short = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const out = ctx.createStereoPanner();
    out.pan.value = Math.max(-1, Math.min(1, pan));
    out.connect(this.sfxBus ?? this.master);
    const list = this.manifest.meow?.filter((f) => this.buffers.has(f));
    if (list?.length) {
      const bufs = list.map((f) => this.buffers.get(f)!);
      const src = ctx.createBufferSource();
      src.buffer = short ? bufs.reduce((a, b) => (b.duration < a.duration ? b : a)) : bufs[Math.floor(Math.random() * bufs.length)];
      src.playbackRate.value = (short ? 1.06 : 0.94) + Math.random() * 0.12;
      const g = ctx.createGain();
      const t = ctx.currentTime;
      g.gain.setValueAtTime(gain, t);
      if (short) {
        g.gain.setValueAtTime(gain, t + SHORT_MEOW - 0.12);
        g.gain.exponentialRampToValueAtTime(0.0001, t + SHORT_MEOW);
      }
      src.connect(g).connect(out);
      src.start(t);
      if (short) src.stop(t + SHORT_MEOW + 0.02);
      return;
    }
    const t = this.now() + 0.01;
    const dur = short ? 0.3 + Math.random() * 0.1 : 0.55 + Math.random() * 0.3;
    const f0 = 560 * (0.9 + Math.random() * 0.2);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0 * 0.8, t);
    o.frequency.linearRampToValueAtTime(f0 * 1.2, t + dur * 0.35);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + dur);
    const vib = ctx.createOscillator();
    vib.frequency.value = 6.5;
    const vibGain = ctx.createGain();
    vibGain.gain.value = f0 * 0.015;
    vib.connect(vibGain).connect(o.frequency);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + 0.07);
    env.gain.setValueAtTime(gain, t + dur * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // Formants: i → a → u.
    const formant = (a: number, b: number, c: number, q: number, level: number) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      f.frequency.setValueAtTime(a, t);
      f.frequency.linearRampToValueAtTime(b, t + dur * 0.4);
      f.frequency.linearRampToValueAtTime(c, t + dur);
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(f).connect(g).connect(env);
    };
    formant(600, 1100, 650, 5, 1.6);
    formant(2300, 1700, 1000, 7, 0.9);
    env.connect(out);
    o.start(t);
    vib.start(t);
    o.stop(t + dur + 0.05);
    vib.stop(t + dur + 0.05);
  }

  step(surface: StepSurface, running: boolean): void {
    const gain = running ? 0.9 : 0.65;
    // Bridges borrow the paving takes, played lower so the deck sounds hollow.
    const base = surface === 'bridge' ? 0.82 : 1;
    // Carpet: the floor takes, quiet and low, so steps are muffled.
    if (surface === 'carpet') {
      if (this.sample(this.manifest.step?.stone, gain * 0.3, 0.7 * (0.92 + Math.random() * 0.16))) return;
    } else if (this.sample(this.manifest.step?.[surface], gain, base * (0.92 + Math.random() * 0.16))) return;
    this.synthStep(surface, gain);
  }

  // ------------------------------------------------------------ music

  private music: { src: AudioBufferSourceNode; gain: GainNode; file: string } | null = null;
  private wantedTrack: string | null = null;
  private trackCache = new Map<string, Promise<AudioBuffer | null>>();

  /** Number of background tracks available. */
  get trackCount(): number {
    return this.manifest.bgm?.length ?? 0;
  }

  /** Loop track `index` (fading in), fading out whatever played before. */
  playTrack(index: number): void {
    const list = this.manifest.bgm;
    if (!list?.length) return;
    const file = list[((index % list.length) + list.length) % list.length];
    this.wantedTrack = file;
    if (this.music?.file === file) return;
    this.fadeOutMusic(1.2);
    void this.track(file).then((buf) => {
      const ctx = this.ctx;
      if (!buf || !ctx || !this.master || this.wantedTrack !== file) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = this.vhsOn ? TAPE_RATE : 1;
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(MUSIC_VOLUME, t + 1.5);
      src.connect(gain).connect(this.tape?.input ?? this.master);
      src.start();
      this.tape?.run(true, 1.5);
      this.music = { src, gain, file };
    });
  }

  /** Fade the current track out (e.g. while the exit door opens). */
  fadeOutMusic(seconds: number): void {
    const m = this.music;
    const ctx = this.ctx;
    if (!m || !ctx) return;
    this.music = null;
    this.tape?.run(false, seconds);
    const t = ctx.currentTime;
    m.gain.gain.cancelScheduledValues(t);
    m.gain.gain.setValueAtTime(Math.max(0.0001, m.gain.gain.value), t);
    m.gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    m.src.stop(t + seconds + 0.05);
  }

  /** Fetch and decode a track once (only the tracks actually played are downloaded). */
  private track(file: string): Promise<AudioBuffer | null> {
    let p = this.trackCache.get(file);
    if (!p) {
      p = (async () => {
        if (!this.ctx) return null;
        try {
          const res = await fetch(this.base + file);
          return await this.ctx.decodeAudioData(await res.arrayBuffer());
        } catch {
          return null;
        }
      })();
      this.trackCache.set(file, p);
    }
    return p;
  }

  // ------------------------------------------------------------ synthesis

  private now() {
    return this.ctx!.currentTime;
  }

  private noiseBurst(t0: number, dur: number, filter: BiquadFilterType, freq: number, q: number, gain: number, attack = 0.002) {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    const t = this.now() + t0;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus ?? this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  private tone(t0: number, freq: number, dur: number, gain: number, type: OscillatorType = 'sine', endFreq?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const o = ctx.createOscillator();
    o.type = type;
    const t = this.now() + t0;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus ?? this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Small metal parts touching: inharmonic partials, fast decay. */
  private synthClink(pitch: number, gain: number, t0 = 0) {
    for (const [f, a, d] of [
      [1320, 1, 0.5],
      [2010, 0.6, 0.35],
      [2870, 0.4, 0.25],
      [3960, 0.25, 0.18],
    ])
      this.tone(t0, f * pitch, d, gain * a * 0.25);
    this.noiseBurst(t0, 0.03, 'highpass', 4000, 0.7, gain * 0.3);
  }

  private synthRing(t0: number) {
    this.tone(t0, 220, 1.6, 0.12, 'triangle');
    this.tone(t0, 330, 1.4, 0.06, 'sine');
    this.tone(t0, 660, 1.0, 0.04, 'sine');
  }

  private synthLatch(t0: number) {
    this.noiseBurst(t0, 0.04, 'bandpass', 3200, 4, 0.6);
    this.noiseBurst(t0 + 0.07, 0.05, 'bandpass', 2200, 5, 0.5);
    this.tone(t0 + 0.07, 900, 0.08, 0.08, 'square');
  }

  /** Hinge creak: a buzzy tone wandering in pitch through a resonant filter. */
  private synthCreak(t0: number, pitch: number, dur: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = this.now() + t0;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70 * pitch, t);
    o.frequency.linearRampToValueAtTime(110 * pitch, t + dur * 0.4);
    o.frequency.linearRampToValueAtTime(60 * pitch, t + dur);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900 * pitch;
    f.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.1);
    g.gain.setValueAtTime(0.22, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.sfxBus ?? this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private synthRumble(t0: number, dur: number) {
    this.noiseBurst(t0, dur, 'lowpass', 420, 1.2, 0.5, 0.15);
    this.noiseBurst(t0 + dur * 0.9, 0.2, 'lowpass', 200, 1, 0.6);
  }

  private synthThud(t0: number, gain: number) {
    this.tone(t0, 95, 0.35, gain * 0.5, 'sine', 45);
    this.noiseBurst(t0, 0.12, 'lowpass', 600, 1, gain * 0.5);
  }

  private synthStep(surface: StepSurface, gain: number) {
    switch (surface) {
      case 'stone':
        this.noiseBurst(0, 0.06, 'bandpass', 2600, 1.4, gain * 0.5);
        this.tone(0, 140, 0.06, gain * 0.15, 'sine', 80);
        break;
      case 'cobble':
        this.noiseBurst(0, 0.05, 'bandpass', 1800, 1.2, gain * 0.45);
        this.noiseBurst(0.035, 0.05, 'bandpass', 1400, 1.2, gain * 0.3);
        break;
      case 'sand':
        // A soft granular crunch.
        for (let i = 0; i < 4; i++) this.noiseBurst(i * 0.025, 0.09, 'lowpass', 1500 + Math.random() * 600, 0.8, gain * 0.22, 0.01);
        break;
      case 'carpet':
        this.noiseBurst(0, 0.08, 'lowpass', 500, 1, gain * 0.3);
        break;
      case 'bridge':
        this.tone(0, 170, 0.12, gain * 0.35, 'triangle', 110);
        this.noiseBurst(0, 0.07, 'lowpass', 900, 2, gain * 0.35);
        break;
    }
  }
}
