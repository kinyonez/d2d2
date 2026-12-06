import { Ground } from '../gen/types';
import type { OpenStyle as DoorOpen } from './doors';

/**
 * Sound effects (design memo: 音): three kinds only — key-part pickup (plus the merge on the third),
 * the door (unlock and open per opening type, and the entrance closing behind the player), and
 * footsteps per ground type.
 *
 * Recorded samples come from public/sfx/manifest.json when present (several takes per sound, picked
 * at random). Anything the manifest lacks is synthesised, so the game always has sound.
 */

export type StepSurface = 'stone' | 'sand' | 'cobble' | 'bridge';

export interface SfxManifest {
  pickup?: string[];
  combine?: string[];
  door?: Partial<Record<DoorOpen, string[]>>;
  doorClose?: string[];
  step?: Partial<Record<StepSurface, string[]>>;
  /** Where each file came from (for the credits list). */
  credits?: { file: string; title: string; author: string; source: string; license: string }[];
}

export function surfaceOf(ground: number): StepSurface | null {
  switch (ground) {
    case Ground.StoneFloor:
      return 'stone';
    case Ground.Sand:
      return 'sand';
    case Ground.Cobble:
      return 'cobble';
    case Ground.Bridge:
      return 'bridge';
    default:
      return null;
  }
}

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private manifest: SfxManifest = {};

  /** Load the sample manifest (missing file = synth only). */
  async load(base = `${import.meta.env.BASE_URL}sfx/`): Promise<void> {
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
    src.connect(g).connect(this.master);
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

  step(surface: StepSurface, running: boolean): void {
    const gain = running ? 0.9 : 0.65;
    // Bridges borrow the paving takes, played lower so the deck sounds hollow.
    const base = surface === 'bridge' ? 0.82 : 1;
    if (this.sample(this.manifest.step?.[surface], gain, base * (0.92 + Math.random() * 0.16))) return;
    this.synthStep(surface, gain);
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
    src.connect(f).connect(g).connect(this.master);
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
    o.connect(g).connect(this.master);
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
    o.connect(f).connect(g).connect(this.master);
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
      case 'bridge':
        this.tone(0, 170, 0.12, gain * 0.35, 'triangle', 110);
        this.noiseBurst(0, 0.07, 'lowpass', 900, 2, gain * 0.35);
        break;
    }
  }
}
