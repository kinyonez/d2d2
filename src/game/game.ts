import * as THREE from 'three';
import { hashInts, hashString } from '../core/rng';
import { generateStage, type StagePlan } from '../gen/stage';
import { generateHotel } from '../gen/hotel';
import type { KeyMarker, StageLayout, ThemeId, Vec2 } from '../gen/types';
import { Sfx, surfaceOf } from './audio';
import { allDoors, buildDoor, doorFromIndex, type DoorInstance } from './doors';
import { Exploration } from './exploration';
import { KeyHud } from './keyHud';
import { buildKey, buildPart, centred, designKey, type KeyDesign } from './keyParts';
import { Minimap } from './minimap';
import { buildLevel, type BuiltLevel } from './level';
import { EYE_HEIGHT, PLAYER_RADIUS, Player } from './player';
import { DEFAULT_PS1, Ps1Pipeline, skyDome, type Ps1Options } from './ps1';

const PICKUP_RANGE = 1.0;
const DOOR_RANGE = 1.0;
const KEY_HEIGHT = 1.35;

type State = 'title' | 'playing' | 'paused' | 'unlocking' | 'ended';

const THEME_NAMES: Record<string, string> = { palace: 'Palace', desert: 'Desert', canal: 'Canal city', museum: 'Museum', islamic: 'Islamic palace', namib: 'Namib', hotel: 'Hotel' };

interface KeyPickup {
  marker: KeyMarker;
  obj: THREE.Object3D;
  collected: boolean;
  baseY: number;
}

interface Stage {
  plan: StagePlan;
  layout: StageLayout;
  level: BuiltLevel;
  design: KeyDesign;
  pickups: KeyPickup[];
  entranceDoor: DoorInstance;
  exitDoor: DoorInstance;
  exploration: Exploration;
  root: THREE.Group;
  /** Background track index. */
  track: number;
}

export interface GameOptions {
  runSeed: number;
  startStage: number;
  debug: boolean;
  /** Force every stage to one theme (debugging). */
  theme?: ThemeId;
  /** Low-res / vertex snap / dither look (design memo: 見た目). */
  ps1?: Partial<Ps1Options>;
  /** Force the canal city style (debugging). */
  canalStyle?: string;
  /** Force the hotel style (debugging). */
  hotelStyle?: 'tokyo' | 'miami';
  /** Force every door to this catalogue id (debugging). */
  door?: string;
}

export class Game {
  private renderer: THREE.WebGLRenderer;
  private ps1: Ps1Pipeline;
  private sky: THREE.Mesh | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.1, 200);
  private player: Player;
  private minimap: Minimap;
  private keyHud: KeyHud;
  private stage!: Stage;
  private stageIndex: number;
  private state: State = 'title';
  /** Hard mode: no map. */
  private hard = false;
  private timer = new THREE.Timer();
  private time = 0;
  private lockedCooldown = 0;
  private unlockT = 0;
  private unlockKey: THREE.Object3D | null = null;
  private nextEntranceDoor: number;
  private lastStep = 0;
  /** Play time on the current stage (paused time doesn't count). */
  private stageTime = 0;
  private results: { stage: number; theme: string; seconds: number }[] = [];

  private ui: {
    title: HTMLElement;
    pause: HTMLElement;
    fade: HTMLElement;
    locked: HTMLElement;
    debug: HTMLElement;
  };

  constructor(
    container: HTMLElement,
    private readonly opts: GameOptions,
    private readonly sfx: Sfx = new Sfx(),
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.ps1 = new Ps1Pipeline(this.renderer, { ...DEFAULT_PS1, ...opts.ps1 });
    this.camera.rotation.order = 'YXZ';

    const hud = document.getElementById('hud')!;
    this.keyHud = new KeyHud(hud);
    this.minimap = new Minimap(hud);
    this.player = new Player(this.renderer.domElement);
    this.ui = {
      title: document.getElementById('title')!,
      pause: document.getElementById('pause')!,
      fade: document.getElementById('fade')!,
      locked: document.getElementById('locked')!,
      debug: document.getElementById('debug')!,
    };
    this.ui.debug.style.display = opts.debug ? 'block' : 'none';
    // Exposed for manual poking in the console and for headless smoke tests.
    if (opts.debug) (window as unknown as { __game: Game }).__game = this;

    this.stageIndex = opts.startStage;
    this.nextEntranceDoor = hashInts(opts.runSeed, hashString('first-entrance'));

    window.addEventListener('resize', () => this.resize());
    this.resize();

    const lock = () => this.renderer.domElement.requestPointerLock();
    // Only the Enter button starts; the Hard box leaves the map out for the whole run.
    document.getElementById('enter')!.addEventListener('click', () => {
      this.hard = (document.getElementById('hard') as HTMLInputElement).checked;
      if (this.hard) this.minimap.disable();
      this.ui.title.style.display = 'none';
      this.state = 'playing';
      this.sfx.unlock();
      // The entrance shuts behind the player.
      this.sfx.doorClose();
      this.sfx.playTrack(this.stage.track);
      lock();
    });
    this.ui.pause.addEventListener('click', lock);
    this.setupSettings();
    // Quit from the pause screen to the results; back to the title from there.
    document.getElementById('quit')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.endGame();
    });
    document.getElementById('to-title')!.addEventListener('click', () => location.reload());
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      if (this.state === 'ended') return;
      if (!locked && this.state === 'playing') this.state = 'paused';
      if (locked && this.state === 'paused') this.state = 'playing';
      this.ui.pause.style.display = this.state === 'paused' ? 'flex' : 'none';
    });
    window.addEventListener('keydown', (e) => {
      if ((e.code === 'KeyM' || e.code === 'Tab') && this.state !== 'title') {
        e.preventDefault();
        this.minimap.showOverview = !this.minimap.showOverview;
      }
    });

    this.loadStage(this.stageIndex);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Results screen: stages cleared, time per stage, credits, back to the title. */
  private endGame() {
    this.state = 'ended';
    this.sfx.fadeOutMusic(1.5);
    this.ui.pause.style.display = 'none';
    const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const rows = document.getElementById('end-rows')!;
    rows.replaceChildren();
    const row = (cells: string[], cls = '') => {
      const tr = document.createElement('tr');
      if (cls) tr.className = cls;
      for (const c of cells) {
        const td = document.createElement('td');
        td.textContent = c;
        tr.appendChild(td);
      }
      rows.appendChild(tr);
    };
    for (const r of this.results) row([String(r.stage + 1), THEME_NAMES[r.theme] ?? r.theme, fmt(r.seconds)]);
    // The stage left unfinished, greyed out.
    row([String(this.stageIndex + 1), THEME_NAMES[this.stage.plan.theme] ?? this.stage.plan.theme, `${fmt(this.stageTime)} (unfinished)`], 'unfinished');
    document.getElementById('end-count')!.textContent = String(this.results.length);
    document.getElementById('end-label')!.textContent = this.results.length === 1 ? 'door opened' : 'doors opened';
    const total = this.results.reduce((a, r) => a + r.seconds, 0) + this.stageTime;
    document.getElementById('end-total')!.textContent = fmt(total);
    document.getElementById('end-mode')!.textContent = this.hard ? 'Hard mode · no map' : '';
    document.getElementById('end')!.style.display = 'flex';
    document.getElementById('hud')!.style.display = 'none';
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Volume sliders on the pause screen (clicks there don't resume the game). */
  private setupSettings() {
    const panel = document.getElementById('settings')!;
    for (const ev of ['click', 'pointerdown', 'mousedown'] as const) panel.addEventListener(ev, (e) => e.stopPropagation());
    const bind = (kind: 'music' | 'sfx') => {
      const input = document.getElementById(`vol-${kind}`) as HTMLInputElement;
      const out = document.getElementById(`vol-${kind}-out`)!;
      const show = () => (out.textContent = input.value);
      input.value = String(Math.round(this.sfx.volumes[kind] * 100));
      show();
      input.addEventListener('input', () => {
        this.sfx.setVolume(kind, Number(input.value) / 100);
        show();
      });
      // Let the player hear the new effects level.
      if (kind === 'sfx') input.addEventListener('change', () => this.sfx.pickup(1));
    };
    bind('music');
    bind('sfx');
  }

  private resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.ps1.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ stage lifecycle

  private loadStage(index: number) {
    if (this.stage) this.unloadStage();
    const { plan, layout: generated } = generateStage(this.opts.runSeed, index, this.opts.theme);
    let layout = generated;
    if (this.opts.canalStyle && layout.theme === 'canal') layout.extra.style = this.opts.canalStyle;
    if (this.opts.hotelStyle && layout.theme === 'hotel' && layout.extra.style !== this.opts.hotelStyle) layout = generateHotel(layout.seed, this.opts.hotelStyle);
    const level = buildLevel(layout);
    const root = new THREE.Group();
    root.add(level.group);
    this.scene.background = level.background;
    this.scene.fog = level.fog ? new THREE.Fog(level.fog.color, level.fog.near, level.fog.far) : null;
    this.sky = level.sky ? skyDome(level.sky.zenith, level.sky.horizon) : null;
    if (this.sky) root.add(this.sky);

    const design = designKey(plan.keySeed);
    const pickups: KeyPickup[] = layout.markers.keys.map((marker) => {
      const obj = centred(buildPart(design, marker.part));
      obj.scale.setScalar(2.4);
      obj.position.set(marker.pos.x, level.groundAt(marker.pos.x, marker.pos.z) + KEY_HEIGHT, marker.pos.z);
      root.add(obj);
      return { marker, obj, collected: false, baseY: obj.position.y };
    });

    // The entrance reuses the door just walked through; it never opens.
    const forced = this.opts.door ? allDoors().find((d) => d.id === this.opts.door) : undefined;
    const entranceDoor = buildDoor(forced ?? doorFromIndex(this.nextEntranceDoor));
    placeDoor(entranceDoor, layout, level, layout.markers.entrance.pos, layout.markers.entrance.angle);
    const exitDoor = buildDoor(forced ?? doorFromIndex(plan.exitDoor));
    placeDoor(exitDoor, layout, level, layout.markers.exit.pos, layout.markers.exit.angle);
    root.add(entranceDoor.root, exitDoor.root);
    this.scene.add(root);

    const exploration = new Exploration(layout.occluder);
    // Music: a random track per stage, never the same one twice in a row.
    const n = this.sfx.trackCount;
    let track = n ? hashInts(plan.seed, hashString('bgm')) % n : 0;
    if (n > 1 && this.stage && track === this.stage.track) track = (track + 1) % n;
    this.stage = { plan, layout, level, design, pickups, entranceDoor, exitDoor, exploration, root, track };
    this.player.place(layout.markers.spawn.pos, layout.markers.spawn.angle);
    this.lastStep = this.player.walked;
    this.stageTime = 0;
    if (this.state !== 'title') {
      this.sfx.doorClose();
      this.sfx.playTrack(this.stage.track);
    }
    this.minimap.reset(layout);
    exploration.update(this.player.pos, true);
    this.minimap.reveal(exploration.takeDirty());
    this.keyHud.prepare(this.renderer, design);
    this.stageIndex = index;
  }

  private unloadStage() {
    const s = this.stage;
    this.scene.remove(s.root);
    s.level.dispose();
    s.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }

  // ------------------------------------------------------------ frame

  private frame() {
    this.timer.update();
    const dt = Math.min(0.05, this.timer.getDelta());
    this.time += dt;
    const s = this.stage;

    if (this.state === 'playing') {
      this.stageTime += dt;
      this.updatePlaying(dt);
    }
    else if (this.state === 'unlocking') this.updateUnlocking(dt);

    // Key parts float and turn slowly.
    for (const p of s.pickups) {
      if (p.collected) continue;
      p.obj.rotation.y = this.time * 0.9;
      p.obj.position.y = p.baseY + Math.sin(this.time * 1.6 + p.marker.pos.x) * 0.06;
    }

    const ground = s.level.groundAt(this.player.pos.x, this.player.pos.z);
    this.camera.position.set(this.player.pos.x, ground + EYE_HEIGHT, this.player.pos.z);
    this.camera.rotation.set(this.player.pitch, -this.player.yaw, 0);
    this.sky?.position.copy(this.camera.position);
    this.ps1.render(this.scene, this.camera, this.time);
    this.minimap.draw(this.player.pos, this.player.yaw);

    this.lockedCooldown = Math.max(0, this.lockedCooldown - dt);
    this.ui.locked.style.opacity = this.lockedCooldown > 0 ? String(Math.min(1, this.lockedCooldown * 2)) : '0';
    if (this.opts.debug) {
      const p = this.player.pos;
      this.ui.debug.textContent = `run ${this.opts.runSeed}  stage ${this.stageIndex}  seed ${s.plan.seed}  ${s.plan.theme}\n` +
        `pos ${p.x.toFixed(1)}, ${p.z.toFixed(1)}  yaw ${((this.player.yaw * 180) / Math.PI).toFixed(0)}°  ${(1 / Math.max(dt, 1e-3)).toFixed(0)} fps`;
    }
  }

  private updatePlaying(dt: number) {
    const s = this.stage;
    const w = s.layout.walkable;
    this.player.update(dt, (cx, cz) => !w.get(cx, cz), w);
    // Footsteps by stride, on the ground under the player.
    const stride = this.player.running ? 1.05 : 0.85;
    if (this.player.walked - this.lastStep >= stride) {
      this.lastStep = this.player.walked;
      const g = s.layout.ground;
      const surface = surfaceOf(g.get(g.cx(this.player.pos.x), g.cz(this.player.pos.z)));
      if (surface) this.sfx.step(surface, this.player.running);
    }

    if (s.exploration.update(this.player.pos)) {
      this.minimap.reveal(s.exploration.takeDirty());
      if (s.exploration.isExplored(s.layout.markers.exitApproach)) this.minimap.exitKnown = true;
    }

    for (const p of s.pickups) {
      if (p.collected || dist(this.player.pos, p.marker.pos) > PICKUP_RANGE + PLAYER_RADIUS) continue;
      p.collected = true;
      p.obj.visible = false;
      this.keyHud.collect(p.marker.part);
      this.minimap.collectedSpots.push(p.marker.pos);
      this.sfx.pickup(s.pickups.filter((x) => x.collected).length);
      if (this.hasKey()) {
        this.keyHud.assemble();
        this.sfx.combine();
      }
    }

    // Only the door's front counts (desert doors stand free and can be walked around).
    const ex = s.layout.markers.exit;
    const front = (this.player.pos.x - ex.pos.x) * Math.sin(ex.angle) - (this.player.pos.z - ex.pos.z) * Math.cos(ex.angle);
    if (front > 0 && dist(this.player.pos, ex.pos) < DOOR_RANGE) {
      if (this.hasKey()) this.beginUnlock();
      else {
        if (this.lockedCooldown <= 0) this.lockedCooldown = 1.5;
        this.minimap.exitKnown = true;
      }
    }
  }

  private hasKey(): boolean {
    return this.stage.pickups.every((p) => p.collected);
  }

  private beginUnlock() {
    this.state = 'unlocking';
    this.results.push({ stage: this.stageIndex, theme: this.stage.plan.theme, seconds: this.stageTime });
    this.unlockT = 0;
    const key = centred(buildKey(this.stage.design));
    this.stage.root.add(key);
    this.unlockKey = key;
    this.unlockSounded = false;
    this.sfx.fadeOutMusic(2.4);
  }
  private unlockSounded = false;

  private updateUnlocking(dt: number) {
    const s = this.stage;
    this.unlockT += dt;
    const t = this.unlockT;
    const ex = s.layout.markers.exit;
    const facing = { x: Math.sin(ex.angle), z: -Math.cos(ex.angle) };

    // 0.0–0.9 s: the key travels from in front of the player into the lock.
    if (this.unlockKey) {
      const k = Math.min(1, t / 0.9);
      const e = k * k * (3 - 2 * k);
      const start = new THREE.Vector3(
        this.player.pos.x + this.player.forward.x * 0.5,
        s.level.groundAt(this.player.pos.x, this.player.pos.z) + EYE_HEIGHT - 0.25,
        this.player.pos.z + this.player.forward.z * 0.5,
      );
      const end = new THREE.Vector3(ex.pos.x + facing.x * 0.3, s.level.groundAt(ex.pos.x, ex.pos.z) + 1.05, ex.pos.z + facing.z * 0.3);
      this.unlockKey.position.lerpVectors(start, end, e);
      // Bit first, pointing into the door; then a quarter turn.
      const into = new THREE.Vector3(-facing.x, 0, -facing.z);
      this.unlockKey.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), into);
      if (t > 0.9) this.unlockKey.rotateY(Math.min(1, (t - 0.9) / 0.3) * (Math.PI / 2));
    }
    // 1.2–2.2 s: the door opens onto white light.
    if (t > 1.0 && !this.unlockSounded) {
      this.unlockSounded = true;
      this.sfx.doorOpen(s.exitDoor.meta.open);
    }
    if (t > 1.2 && this.unlockKey) {
      this.unlockKey.visible = false;
      s.exitDoor.setGlow(true);
      s.exitDoor.setOpen(Math.min(1, (t - 1.2) / 1.0));
    }
    // 1.7–2.5 s: fade to white, swap stages, fade back.
    const fadeIn = Math.min(1, Math.max(0, (t - 1.7) / 0.8));
    const fadeOut = Math.min(1, Math.max(0, (t - 2.6) / 0.8));
    this.ui.fade.style.opacity = String(fadeIn * (1 - fadeOut));
    if (t >= 2.5 && this.unlockKey) {
      this.unlockKey = null;
      this.nextEntranceDoor = s.plan.exitDoor;
      this.loadStage(this.stageIndex + 1);
    }
    if (t >= 3.4) {
      this.ui.fade.style.opacity = '0';
      this.state = document.pointerLockElement ? 'playing' : 'paused';
      this.ui.pause.style.display = this.state === 'paused' ? 'flex' : 'none';
    }
  }
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Door origin = threshold centre; local +z is its front. `angle` is the facing yaw (0 = north). */
function placeDoor(door: DoorInstance, layout: StageLayout, level: BuiltLevel, pos: Vec2, angle: number) {
  const f = { x: Math.sin(angle), z: -Math.cos(angle) };
  // Stand just proud of the wall face so the light plane behind the leaf isn't buried in it.
  // (Free-standing desert doors sink slightly so no gap shows under the frame on uneven sand.)
  const y = level.groundAt(pos.x, pos.z);
  door.root.position.set(pos.x + f.x * 0.14, layout.heightfield ? y - 0.15 : y, pos.z + f.z * 0.14);
  door.root.rotation.y = Math.PI - angle;
  // Squeeze doors that are wider (frame included) than the space in front of them.
  const outer = door.meta.outerWidth ?? door.meta.width + 0.36;
  const room = clearWidth(layout, { x: pos.x + f.x * 0.3, z: pos.z + f.z * 0.3 }, { x: f.z, z: -f.x });
  door.root.scale.x = Math.min(1, (room - 0.1) / outer);
  // …and taller ones under a low ceiling (the hotel), keeping their proportions where possible.
  if (level.maxDoorHeight) {
    const tall = door.meta.asset?.entry.outer.height ?? door.meta.height + 0.15;
    const k = Math.min(1, level.maxDoorHeight / tall);
    door.root.scale.y = k;
    door.root.scale.z = k;
    door.root.scale.x = Math.min(door.root.scale.x, k);
  }
}

/** Free walkable width through `p` along direction `d` (unit, axis-aligned or not). */
function clearWidth(layout: StageLayout, p: Vec2, d: Vec2): number {
  const w = layout.walkable;
  const step = w.cell / 4;
  const reach = (sign: number) => {
    let t = 0;
    while (t < 10 && w.get(w.cx(p.x + d.x * sign * (t + step)), w.cz(p.z + d.z * sign * (t + step)))) t += step;
    return t;
  };
  return reach(1) + reach(-1);
}
