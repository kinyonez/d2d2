import { loadSwitch, saveSwitch } from './settings';

/**
 * Music as if sampled off a worn VHS tape: the linear sound track of a tape run at slow speed, which
 * is mono, has little below 100 Hz or above 5 kHz, wavers in pitch and hisses, then a coarse sampler,
 * played back a little slow.
 */

const KEY = 'd2d2.vhsMusic';

/** The player's setting (an option of VHS tape on the pause screen); on by default. */
export const loadVhsMusicSetting = () => loadSwitch(KEY, true);
export const saveVhsMusicSetting = (on: boolean) => saveSwitch(KEY, on);

/** Speed of a track played from the tape: a semitone down. */
export const TAPE_RATE = 2 ** (-1 / 12);

/** Speed changes that reach the ear as pitch: [rate Hz, depth as a share of the speed]. */
const WAVER: [number, number][] = [
  [0.23, 0.003],
  [0.61, 0.0045],
  [7.3, 0.0014],
];

/** Tape saturation, then steps of a coarse sampler (9 bits). `x` -1..1. */
export function tapeCurve(x: number): number {
  const s = Math.tanh(x * 1.5) / Math.tanh(1.5);
  return Math.round(s * 256) / 256;
}

/** Level over a loop of `n` samples at `rate` Hz, as an offset from 1: short dips where the tape is worn. */
export function dropoutDips(n: number, rate: number, random: () => number = Math.random): Float32Array {
  const d = new Float32Array(n);
  for (let t = 0.8 + random() * 2; t < n / rate - 0.5; t += 0.8 + random() * 5) {
    const length = 0.05 + random() * 0.16;
    const depth = 0.25 + random() * 0.5;
    for (let i = 0; i < length * rate; i++) {
      const p = i / (length * rate);
      d[Math.floor(t * rate) + i] = -depth * Math.sin(p * Math.PI) ** 0.6;
    }
  }
  return d;
}

/** Sits between the music and its volume: connect the music to `input`. */
export class VhsSound {
  readonly input: GainNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly hiss: GainNode;

  /** `level`: how loud the music arrives (the tape is driven to match). */
  constructor(
    private readonly ctx: BaseAudioContext,
    out: AudioNode,
    level: number,
    on: boolean,
  ) {
    const gain = (value: number) => {
      const g = ctx.createGain();
      g.gain.value = value;
      return g;
    };
    const filter = (type: BiquadFilterType, frequency: number, q: number, db = 0) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = frequency;
      f.Q.value = q;
      f.gain.value = db;
      return f;
    };
    const loop = (buffer: AudioBuffer) => {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.start();
      return s;
    };

    this.input = gain(1);
    this.dry = gain(on ? 0 : 1);
    this.wet = gain(on ? 1 : 0);
    this.input.connect(this.dry).connect(out);

    // Mono, at full level into the tape.
    const mono = gain(1 / level);
    mono.channelCount = 1;
    mono.channelCountMode = 'explicit';
    // Uneven speed: a delay whose length sways. A sway of A seconds at f Hz bends pitch by 2πfA.
    const waver = ctx.createDelay(0.1);
    waver.delayTime.value = 0.012;
    for (const [rate, depth] of WAVER) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      lfo.connect(gain(depth / (2 * Math.PI * rate))).connect(waver.delayTime);
      lfo.start();
    }
    const curve = ctx.createWaveShaper();
    curve.curve = Float32Array.from({ length: 16385 }, (_, i) => tapeCurve(i / 8192 - 1));
    const worn = gain(1);
    const dips = ctx.createBuffer(1, 23 * 8000, 8000);
    dips.getChannelData(0).set(dropoutDips(dips.length, 8000));
    loop(dips).connect(worn.gain);

    this.input
      .connect(mono)
      .connect(waver)
      .connect(filter('highpass', 100, 0.7))
      .connect(filter('peaking', 1300, 0.8, 3))
      .connect(curve)
      // Two in a row: 24 dB per octave, flat up to the corner.
      .connect(filter('lowpass', 4800, -5.3))
      .connect(filter('lowpass', 4800, 2.3))
      .connect(worn)
      .connect(gain(level * 0.85))
      .connect(this.wet)
      .connect(out);

    // Hiss, with the faint 60 Hz tick of the video heads.
    const noise = ctx.createBuffer(1, 4 * ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.5 + 0.9 * Math.exp(-((i % (ctx.sampleRate / 60)) / ctx.sampleRate) * 5000);
    this.hiss = gain(0);
    loop(noise).connect(filter('highpass', 400, 0.7)).connect(filter('lowpass', 7000, 0.7)).connect(this.hiss).connect(this.wet);
    this.hissLevel = level * 0.022;
  }
  private readonly hissLevel: number;

  set(on: boolean) {
    const t = this.ctx.currentTime;
    this.dry.gain.setTargetAtTime(on ? 0 : 1, t, 0.05);
    this.wet.gain.setTargetAtTime(on ? 1 : 0, t, 0.05);
  }

  /** The tape runs (hisses) only while there is music. */
  run(on: boolean, seconds: number) {
    const t = this.ctx.currentTime;
    this.hiss.gain.cancelScheduledValues(t);
    this.hiss.gain.setTargetAtTime(on ? this.hissLevel : 0, t, seconds / 3);
  }
}
