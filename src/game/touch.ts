/**
 * Touch controls for phones (landscape). The left half of the screen moves: a stick appears where
 * the thumb lands and pushing it out to the dashed ring runs. The right half looks around.
 * Pause and photo buttons sit top left; in photo mode everything is hidden (the thumbs still steer) and a
 * short tap brings it back. The corner map is tapped to open the whole map.
 */

/** Stick radius (px): full walking speed at the rim of the inner ring. */
const STICK_R = 60;
/** Past this (the dashed outer ring), the player runs. */
const RUN_R = 84;
/** Radians per pixel dragged on the right half. */
const LOOK_SENS = 0.006;
/** A tap: one finger alone, down no longer than this (ms) and moved no further than this (px). */
const TAP_MS = 250;
const TAP_R = 10;

export function isTouchDevice(params: URLSearchParams): boolean {
  if (params.has('touch')) return params.get('touch') !== '0';
  return matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
}

export interface TouchInput {
  /** Forward and sideways, -1..1. */
  f: number;
  s: number;
  run: boolean;
}

export class TouchControls {
  readonly input: TouchInput = { f: 0, s: 0, run: false };
  /** Look deltas since the last take(). */
  private look = { yaw: 0, pitch: 0 };
  /** Off on the title, in pause and in the ending. */
  enabled = false;

  private readonly layer: HTMLDivElement;
  private readonly ring: HTMLDivElement;
  private readonly runRing: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  readonly pauseButton: HTMLButtonElement;
  readonly photoButton: HTMLButtonElement;
  /** Called on a short tap on the view. */
  onTap: () => void = () => {};
  /** Fingers on the view, and whether each may still turn out to be a tap. */
  private fingers = new Map<number, { x: number; y: number; t: number; tap: boolean }>();
  /** The finger just lifted made a tap. */
  private tapped = false;
  private stick: { id: number; x: number; y: number } | null = null;
  private looker: { id: number; x: number; y: number } | null = null;

  constructor() {
    document.body.classList.add('touch');
    this.layer = document.createElement('div');
    this.layer.id = 'touch';
    this.runRing = this.part('stick-run');
    this.ring = this.part('stick-ring');
    this.knob = this.part('stick-knob');
    document.body.appendChild(this.layer);

    this.pauseButton = this.button('pause-button', 'Pause', '<rect x="3" y="2" width="3.5" height="12" fill="#fff"/><rect x="9.5" y="2" width="3.5" height="12" fill="#fff"/>');
    this.photoButton = this.button(
      'photo-button',
      'Photo mode',
      '<path d="M1.5 4.5h3l1.2-2h4.6l1.2 2h3v9h-13z" fill="none" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/><circle cx="8" cy="8.8" r="2.4" fill="none" stroke="#fff" stroke-width="1.5"/>',
    );
    // Shown for a moment by the style sheet whenever photo mode starts.
    const hint = document.createElement('div');
    hint.id = 'photo-hint';
    hint.textContent = 'Tap to exit';
    document.body.appendChild(hint);

    this.layer.addEventListener('pointerdown', (e) => this.down(e));
    this.layer.addEventListener('pointermove', (e) => this.move(e));
    for (const ev of ['pointerup', 'pointercancel'] as const) this.layer.addEventListener(ev, (e) => this.up(e));
    // On the click that follows, not as the finger lifts: buttons brought back by then would get that click.
    this.layer.addEventListener('click', () => {
      if (this.tapped) this.onTap();
      this.tapped = false;
    });
    this.setVisible(false);
  }

  private part(cls: string): HTMLDivElement {
    const d = document.createElement('div');
    d.className = cls;
    this.layer.appendChild(d);
    return d;
  }

  private button(id: string, label: string, icon: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = id;
    b.className = 'touch-button';
    b.setAttribute('aria-label', label);
    b.innerHTML = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">${icon}</svg>`;
    document.body.appendChild(b);
    return b;
  }

  setVisible(on: boolean): void {
    this.enabled = on;
    this.layer.style.display = on ? 'block' : 'none';
    for (const b of [this.pauseButton, this.photoButton]) b.style.display = on ? 'grid' : 'none';
    if (!on) this.release();
  }

  /** Let go of everything (pause, blur). */
  release(): void {
    this.stick = null;
    this.looker = null;
    this.fingers.clear();
    this.input.f = this.input.s = 0;
    this.input.run = false;
    this.showStick(false);
  }

  /** Look deltas gathered since the last call. */
  takeLook(): { yaw: number; pitch: number } {
    const l = this.look;
    this.look = { yaw: 0, pitch: 0 };
    return l;
  }

  private down(e: PointerEvent) {
    e.preventDefault();
    this.layer.setPointerCapture(e.pointerId);
    // A second finger makes taps of neither.
    for (const f of this.fingers.values()) f.tap = false;
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, tap: this.fingers.size === 0 });
    if (e.clientX < window.innerWidth / 2) {
      if (this.stick) return;
      this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.placeStick(e.clientX, e.clientY);
      this.knobAt(0, 0);
      this.showStick(true);
    } else if (!this.looker) this.looker = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }

  private move(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId);
    if (f && Math.hypot(e.clientX - f.x, e.clientY - f.y) > TAP_R) f.tap = false;
    if (this.stick?.id === e.pointerId) {
      const dx = e.clientX - this.stick.x;
      const dy = e.clientY - this.stick.y;
      const d = Math.hypot(dx, dy);
      const k = d > STICK_R ? STICK_R / d : 1;
      this.knobAt(dx * k, dy * k);
      this.input.s = (dx * k) / STICK_R;
      this.input.f = (-dy * k) / STICK_R;
      // A small dead zone, so resting the thumb doesn't creep.
      if (d < 8) this.input.f = this.input.s = 0;
      this.input.run = d >= RUN_R;
      this.runRing.classList.toggle('on', this.input.run);
    } else if (this.looker?.id === e.pointerId) {
      this.look.yaw += (e.clientX - this.looker.x) * LOOK_SENS;
      this.look.pitch -= (e.clientY - this.looker.y) * LOOK_SENS;
      this.looker.x = e.clientX;
      this.looker.y = e.clientY;
    }
  }

  private up(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId);
    this.fingers.delete(e.pointerId);
    if (this.stick?.id === e.pointerId) {
      this.stick = null;
      this.input.f = this.input.s = 0;
      this.input.run = false;
      this.showStick(false);
    } else if (this.looker?.id === e.pointerId) this.looker = null;
    this.tapped = !!f?.tap && e.type === 'pointerup' && e.timeStamp - f.t <= TAP_MS;
  }

  private placeStick(x: number, y: number) {
    for (const [el, r] of [
      [this.ring, STICK_R],
      [this.runRing, RUN_R],
    ] as const) {
      el.style.left = `${x - r}px`;
      el.style.top = `${y - r}px`;
    }
    this.knob.dataset.x = String(x);
    this.knob.dataset.y = String(y);
  }

  private knobAt(dx: number, dy: number) {
    const x = Number(this.knob.dataset.x) + dx;
    const y = Number(this.knob.dataset.y) + dy;
    this.knob.style.left = `${x - 26}px`;
    this.knob.style.top = `${y - 26}px`;
  }

  private showStick(on: boolean) {
    for (const el of [this.ring, this.runRing, this.knob]) el.style.display = on ? 'block' : 'none';
    this.runRing.classList.remove('on');
  }
}
