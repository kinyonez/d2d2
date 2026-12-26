import * as THREE from 'three';
import { hashInts, hashString } from '../core/rng';
import { generateStage, type StagePlan } from '../gen/stage';
import { generateRoom, ROOM_PLAYER_RADIUS, type RoomExtra } from '../gen/room';
import { CATS_TO_FINAL, catOnStage, catPattern, musicKey, patternAt, placeName, trackFor, visitsBefore, type RunMode } from '../gen/run';
import type { KeyMarker, StageLayout, ThemeId, Vec2 } from '../gen/types';
import { Sfx, surfaceOf } from './audio';
import { CatChase, CatModel, alongPath, findPath } from './cat';
import { CatResting } from './catRest';
import { canTouch, findCatSpot, type CatSpot } from './catSpot';
import { allDoors, buildDoor, doorFromIndex, type DoorInstance } from './doors';
import { placeDoor } from './doorPlacement';
import { Exploration } from './exploration';
import { AJAR, buildHomeDoor } from './homeDoor';
import { KeyHud } from './keyHud';
import { buildKey, buildPart, centred, designKey, type KeyDesign } from './keyParts';
import { Minimap } from './minimap';
import { buildLevel, type BuiltLevel } from './level';
import { EYE_HEIGHT, PLAYER_RADIUS, Player, RUN_SPEED, WALK_SPEED } from './player';
import { DEFAULT_PS1, Ps1Pipeline, saveFilmSetting, saveFxSetting, skyDome, type Ps1Options } from './ps1';
import { saveVhsSetting } from './vhs';
import { saveVhsMusicSetting } from './vhsSound';
import { SCREEN_H, SCREEN_W } from './roomBuilder';
import { TouchControls } from './touch';

const PICKUP_RANGE = 1.0;
const DOOR_RANGE = 1.0;
const KEY_HEIGHT = 1.35;

type State = 'title' | 'playing' | 'paused' | 'unlocking' | 'entering' | 'ending' | 'ended';

/** A normal stage (keys and an exit), the final map (follow the cat), or the room at the end. */
type StageKind = 'normal' | 'final' | 'room';

interface KeyPickup {
  marker: KeyMarker;
  obj: THREE.Object3D;
  collected: boolean;
  baseY: number;
}

interface Stage {
  kind: StageKind;
  plan: StagePlan;
  layout: StageLayout;
  /** Canal, hotel and space port style, for the results. */
  style?: string;
  level: BuiltLevel;
  design: KeyDesign;
  pickups: KeyPickup[];
  entranceDoor: DoorInstance;
  /** None at home. */
  exitDoor: DoorInstance | null;
  exploration: Exploration;
  root: THREE.Group;
  /** Background track index; -1 = no music. */
  track: number;
  /** The final map's cat. */
  cat?: CatChase;
  /** Normal mode: the black cat resting somewhere on this map, and whether the player has met it here. */
  resting?: { cat: CatResting; met: boolean };
  /** The play-screen snapshot for this stage has been taken. */
  snapped: boolean;
}

export interface GameOptions {
  runSeed: number;
  startStage: number;
  debug: boolean;
  /** Force every stage to one theme (debugging). */
  theme?: ThemeId;
  /** Low-res / vertex snap / dither look (design memo: 見た目). */
  ps1?: Partial<Ps1Options>;
  /** With the VHS picture on, the music comes from the tape too. */
  vhsMusic?: boolean;
  /** Force the canal, hotel or space port style (debugging; ignored by other themes). */
  style?: string;
  /** Force every door to this catalogue id (debugging). */
  door?: string;
  /** Start in the room at the end (debugging). */
  room?: boolean;
  /** Phone: on-screen stick and look drag instead of the keyboard and pointer lock. */
  touch?: boolean;
  /** Meetings with the cat already had at the start (debugging). */
  cats?: number;
  /** Force the cat onto (true) or off (false) every map it can be on (debugging). */
  cat?: boolean;
}

interface Pose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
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
  /** Photo mode: the HUD is hidden, for screenshots. */
  private photo = false;
  /** Hard mode: no map. */
  private hard = false;
  /** Normal: the patterns pass after pass until the cat has been met, then the cat and home. Infinity: random stages without end. */
  private mode: RunMode = 'normal';
  /** Normal mode: times the player has met the black cat (CATS_TO_FINAL, then the final map). */
  private catsMet: number;
  private timer = new THREE.Timer();
  private time = 0;
  private lockedCooldown = 0;
  private unlockT = 0;
  private unlockKey: THREE.Object3D | null = null;
  private nextEntranceDoor: number;
  private lastStep = 0;
  /** Play time on the current stage (paused time doesn't count). */
  private stageTime = 0;
  private results: { stage: number; place: string; seconds: number }[] = [];
  /** One frame of play from each stage, for the display at home. */
  private snapshots: HTMLCanvasElement[] = [];
  private snapNow = false;
  /** Point the snapshot camera at the cat (it was never caught in view by the player). */
  private snapAim = false;
  /** Index of the final map's snapshot (the one with the cat), -1 before. */
  private catSnapshot = -1;
  /** Ending: the camera leaves the player and goes to the display. */
  private camPose: Pose | null = null;
  private endT = 0;
  private endFrom: Pose | null = null;
  private slide = { index: 0, t: 0, frozen: false };
  private homeMeowed = false;
  /** Phones only. */
  private touch: TouchControls | null = null;
  /** Phones: the game is held (pause button, phone turned upright, app in the background). */
  private touchHeld = false;
  /** Held only because the phone was turned upright: turning it back resumes. */
  private heldByRotate = false;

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
    this.catsMet = opts.cats ?? 0;
    this.nextEntranceDoor = hashInts(opts.runSeed, hashString('first-entrance'));

    window.addEventListener('resize', () => this.resize());
    this.resize();

    if (opts.touch) this.setupTouch();
    const lock = () => {
      if (this.touch) this.touchResume();
      else this.renderer.domElement.requestPointerLock();
    };
    // Only the Enter button starts; the boxes set the run's mode and map for the whole run.
    document.getElementById('enter')!.addEventListener('click', () => {
      this.hard = (document.getElementById('hard') as HTMLInputElement).checked;
      const mode: RunMode = (document.getElementById('infinity') as HTMLInputElement).checked ? 'infinity' : 'normal';
      // The stage behind the title was built for normal mode.
      if (mode !== this.mode && !opts.room) {
        this.mode = mode;
        this.loadStage(this.stageIndex);
      }
      if (this.hard) this.minimap.disable();
      this.ui.title.style.display = 'none';
      this.state = 'playing';
      this.sfx.unlock();
      // The entrance shuts behind the player.
      this.sfx.doorClose();
      this.playMusic();
      if (this.touch) this.goFullscreen();
      lock();
    });
    this.ui.pause.addEventListener('click', lock);
    this.setupSettings();
    // Quit from the pause screen to the results; back to the title from there.
    document.getElementById('quit')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.endGame(false);
    });
    document.getElementById('to-title')!.addEventListener('click', () => location.reload());
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      if (this.state === 'ended' || this.state === 'ending') return;
      if (!locked && this.state === 'playing') this.state = 'paused';
      if (locked && this.state === 'paused') this.state = 'playing';
      this.ui.pause.style.display = this.state === 'paused' ? 'flex' : 'none';
    });
    window.addEventListener('keydown', (e) => {
      if ((e.code === 'KeyM' || e.code === 'Tab') && this.state !== 'title') {
        e.preventDefault();
        // (Not in photo mode, where it would open unseen.)
        if (!this.photo) this.minimap.showOverview = !this.minimap.showOverview;
      }
      // Photo mode: nothing but the view on the screen, for screenshots (not Ctrl+P, which prints).
      if (e.code === 'KeyP' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && this.state !== 'title' && this.state !== 'ended') this.setPhoto(!this.photo);
    });

    if (opts.room) this.loadRoom(this.stageIndex);
    else this.loadStage(this.stageIndex);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Hides (or brings back) the maps, the key parts and every other sign over the view; the game goes on. */
  private setPhoto(on: boolean) {
    this.photo = on;
    document.body.classList.toggle('photo', on);
  }

  /** Results screen: stages cleared, time per stage, credits, back to the title. `finished` = the ending was reached. */
  private endGame(finished: boolean) {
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
    for (const r of this.results) row([String(r.stage + 1), r.place, fmt(r.seconds)]);
    // The stage left unfinished, greyed out.
    if (!finished) row([String(this.stageIndex + 1), this.placeOf(this.stage), `${fmt(this.stageTime)} (unfinished)`], 'unfinished');
    const doors = this.results.filter((r) => r.place !== placeName('room')).length;
    document.getElementById('end-count')!.textContent = String(doors);
    document.getElementById('end-label')!.textContent = doors === 1 ? 'door opened' : 'doors opened';
    const total = this.results.reduce((a, r) => a + r.seconds, 0) + (finished ? 0 : this.stageTime);
    document.getElementById('end-total')!.textContent = fmt(total);
    const mode = [this.mode === 'infinity' ? 'Infinity mode' : '', this.hard ? 'Hard mode · no map' : ''].filter(Boolean).join(' · ');
    document.getElementById('end-mode')!.textContent = mode;
    document.getElementById('end-title')!.textContent = finished ? 'The End' : 'Results';
    document.getElementById('end')!.style.display = 'flex';
    document.getElementById('hud')!.style.display = 'none';
    if (document.pointerLockElement) document.exitPointerLock();
    this.touch?.setVisible(false);
  }

  // ------------------------------------------------------------ phones

  private setupTouch() {
    const t = (this.touch = new TouchControls());
    this.player.touch = t.input;
    t.pauseButton.addEventListener('click', () => this.touchHold());
    t.photoButton.addEventListener('click', () => this.setPhoto(true));
    t.onTap = () => this.photo && this.setPhoto(false);
    // The corner map opens the whole map; tapping that closes it.
    this.minimap.canvas.addEventListener('click', () => (this.minimap.showOverview = !this.minimap.showOverview));
    this.minimap.overview.addEventListener('click', () => (this.minimap.showOverview = false));
    const controls = document.querySelector('#title .controls');
    if (controls) controls.textContent = 'Left thumb move · Right thumb look · Tap the map';
    const resume = document.querySelector('#pause .resume');
    if (resume) resume.textContent = 'Tap to resume';
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.touchHold();
    });
  }

  /** Full screen, held landscape where the browser allows it (Android; iOS shows the turn notice). */
  private goFullscreen() {
    const el = document.documentElement;
    if (!el.requestFullscreen) return;
    el.requestFullscreen({ navigationUI: 'hide' })
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
      .catch(() => {});
  }

  private get portrait() {
    return window.innerHeight > window.innerWidth;
  }

  private touchHold(byRotate = false) {
    if (this.state !== 'playing' && this.state !== 'paused') {
      // Mid-fade: resumeAfterFade() picks the hold up.
      this.touchHeld = true;
      this.heldByRotate = byRotate;
      return;
    }
    if (this.touchHeld && !byRotate) this.heldByRotate = false;
    if (!this.touchHeld) this.heldByRotate = byRotate;
    this.touchHeld = true;
    this.touch?.release();
    if (this.state === 'playing') this.state = 'paused';
    this.ui.pause.style.display = this.state === 'paused' ? 'flex' : 'none';
  }

  private touchResume() {
    if (this.portrait) {
      this.touchHold(true);
      return;
    }
    this.touchHeld = false;
    this.heldByRotate = false;
    if (this.state === 'paused' || this.state === 'title') this.state = 'playing';
    this.ui.pause.style.display = 'none';
  }

  /** Stick and look pad show only while the player can move. */
  private updateTouch() {
    const t = this.touch;
    if (!t) return;
    const want = this.state === 'playing' || this.state === 'unlocking' || this.state === 'entering';
    if (want !== t.enabled) t.setVisible(want);
    const look = t.takeLook();
    if (this.state === 'playing') this.player.turn(look.yaw, look.pitch);
  }

  private placeOf(s: Stage): string {
    return placeName(s.plan.theme, s.style);
  }

  /** Volume sliders and the FX switches on the pause screen (clicks there don't resume the game). */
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
    const bindSwitch = (id: string, on: boolean, set: (on: boolean) => void) => {
      const input = document.getElementById(id) as HTMLInputElement;
      input.checked = on;
      input.addEventListener('change', () => {
        set(input.checked);
        // Redraw the frame behind the pause screen so the change shows at once.
        this.ps1.render(this.scene, this.camera, this.time);
      });
    };
    // All saved for later visits. The PS1-style FX: low resolution, wobbling vertices, dither.
    bindSwitch('fx', this.ps1.opts.enabled, (on) => {
      this.ps1.setEnabled(on);
      saveFxSetting(on);
    });
    // The worn VHS tape, and what only counts while it is on: the music and the 8 mm film.
    let music = this.opts.vhsMusic ?? false;
    const options = document.getElementById('vhs-options') as HTMLFieldSetElement;
    const applyVhs = () => {
      options.disabled = !this.ps1.opts.vhs;
      this.sfx.setVhs(this.ps1.opts.vhs && music);
    };
    applyVhs();
    bindSwitch('vhs', this.ps1.opts.vhs, (on) => {
      this.ps1.opts.vhs = on;
      saveVhsSetting(on);
      applyVhs();
    });
    bindSwitch('vhs-music', music, (on) => {
      music = on;
      saveVhsMusicSetting(on);
      applyVhs();
    });
    bindSwitch('film', this.ps1.opts.film, (on) => {
      this.ps1.opts.film = on;
      saveFilmSetting(on);
    });
  }

  private resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.ps1.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.touch) {
      if (this.portrait && (this.state === 'playing' || this.state === 'paused')) this.touchHold(true);
      else if (!this.portrait && this.touchHeld && this.heldByRotate) this.touchResume();
    }
  }

  private playMusic() {
    if (this.stage.track >= 0) this.sfx.playTrack(this.stage.track);
    // The final map and home are quiet: only the cat.
    else this.sfx.fadeOutMusic(2);
  }

  // ------------------------------------------------------------ stage lifecycle

  private loadStage(index: number) {
    if (this.stage) this.unloadStage();
    const pattern = this.mode === 'normal' ? patternAt(this.opts.runSeed, index) : undefined;
    const theme = this.opts.theme ?? pattern?.theme;
    const style = this.opts.style ?? (theme === pattern?.theme ? pattern?.style : undefined);
    const { plan, layout } = generateStage(this.opts.runSeed, index, theme, style);
    // Normal mode: is the black cat here? Met often enough before, this is the final map.
    let kind: StageKind = 'normal';
    let spot: CatSpot | null = null;
    if (this.mode === 'normal' && (this.opts.cat ?? catOnStage(this.opts.runSeed, index))) {
      const st = layout.extra.style;
      if (catPattern({ theme: layout.theme, style: typeof st === 'string' ? st : undefined })) spot = findCatSpot(layout);
      if (spot && this.catsMet >= CATS_TO_FINAL) {
        kind = 'final';
        spot = null;
      }
    }
    // (The canal city leaves the merlons out where the cat sleeps.)
    if (spot) layout.extra.catSpot = spot;
    const level = buildLevel(layout);
    const root = new THREE.Group();
    root.add(level.group);
    this.setScenery(level, root);

    const design = designKey(plan.keySeed);
    const pickups: KeyPickup[] =
      kind === 'final'
        ? []
        : layout.markers.keys.map((marker) => {
            let obj: THREE.Object3D = centred(buildPart(design, marker.part));
            obj.scale.setScalar(2.4);
            const at = marker.show ?? marker.pos;
            // On furniture: its lowest point clear of the top as it bobs (and turns: only about y).
            let size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
            // Too tall for the space over it: laid on its side (whichever side is lowest), turning flat.
            if (marker.headroom !== undefined && size.y + 0.2 > marker.headroom) {
              if (size.x < size.z) obj.rotation.z = Math.PI / 2;
              else obj.rotation.x = Math.PI / 2;
              obj = new THREE.Group().add(obj);
              size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
            }
            const y = marker.on !== undefined ? marker.on + size.y / 2 + 0.09 : (marker.y ?? KEY_HEIGHT);
            obj.position.set(at.x, level.groundAt(at.x, at.z) + y, at.z);
            if (level.keyUnderlight !== undefined) underlight(obj, level.keyUnderlight);
            root.add(obj);
            return { marker, obj, collected: false, baseY: obj.position.y };
          });

    // The entrance reuses the door just walked through; it never opens.
    const forced = this.opts.door ? allDoors().find((d) => d.id === this.opts.door) : undefined;
    const entranceDoor = buildDoor(forced ?? doorFromIndex(this.nextEntranceDoor));
    placeDoor(entranceDoor, layout, level, layout.markers.entrance.pos, layout.markers.entrance.angle);
    // On the final map the exit is the front door of a flat, standing half open.
    const exitDoor = kind === 'final' ? buildHomeDoor() : buildDoor(forced ?? doorFromIndex(plan.exitDoor));
    placeDoor(exitDoor, layout, level, layout.markers.exit.pos, layout.markers.exit.angle);
    if (kind === 'final') exitDoor.setOpen(AJAR);
    root.add(entranceDoor.root, exitDoor.root);
    this.scene.add(root);

    // Music: drawn from the tracks that suit this kind of map, each once before any again
    // (gen/run.ts: trackFor). Outside the normal run's fixed order, the stage index stands in for
    // the visit count.
    const st0 = layout.extra.style;
    const key = musicKey(layout.theme, typeof st0 === 'string' ? st0 : undefined);
    const visit = this.mode === 'normal' && !this.opts.theme ? visitsBefore(this.opts.runSeed, index, key) : index;
    const track = kind === 'final' ? -1 : trackFor(this.opts.runSeed, key, visit, this.sfx.trackCount);

    const st = layout.extra.style;
    this.stage = {
      kind,
      plan,
      layout,
      style: typeof st === 'string' && ['canal', 'hotel', 'spaceport', 'train'].includes(layout.theme) ? st : undefined,
      level,
      design,
      pickups,
      entranceDoor,
      exitDoor,
      exploration: new Exploration(layout.occluder),
      root,
      track,
      snapped: false,
    };
    if (kind === 'final') this.stage.cat = this.makeCat(layout, level, exitDoor, root);
    if (spot) {
      const model = new CatModel();
      root.add(model.root);
      this.stage.resting = { cat: new CatResting(model, spot), met: false };
    }
    this.enterStage(index, design);
  }

  /** The room at the end (after the final map). */
  private loadRoom(index: number) {
    if (this.stage) this.unloadStage();
    const layout = generateRoom();
    const level = buildLevel(layout);
    const root = new THREE.Group();
    root.add(level.group);
    this.setScenery(level, root);
    const entranceDoor = buildHomeDoor();
    placeDoor(entranceDoor, layout, level, layout.markers.entrance.pos, layout.markers.entrance.angle);
    root.add(entranceDoor.root);
    this.scene.add(root);
    const plan: StagePlan = { runSeed: this.opts.runSeed, stageIndex: index, seed: 0, theme: 'room', exitDoor: 0, keySeed: 0 };
    const design = designKey(1);
    this.stage = { kind: 'room', plan, layout, level, design, pickups: [], entranceDoor, exitDoor: null, exploration: new Exploration(layout.occluder), root, track: -1, snapped: true };
    this.homeMeowed = false;
    // The display opens on the last shot taken: the cat on the final map.
    this.slide = { index: Math.max(0, this.catSnapshot >= 0 ? this.catSnapshot : this.snapshots.length - 1), t: 0, frozen: false };
    this.drawScreens(true);
    this.enterStage(index, design);
  }

  private setScenery(level: BuiltLevel, root: THREE.Group) {
    this.scene.background = level.background;
    this.scene.fog = level.fog ? new THREE.Fog(level.fog.color, level.fog.near, level.fog.far) : null;
    this.sky = level.sky ? skyDome(level.sky.zenith, level.sky.horizon) : null;
    if (this.sky) root.add(this.sky);
    if (level.backdrop) root.add(level.backdrop);
  }

  /** Common to every stage kind: place the player, HUD, sound. */
  private enterStage(index: number, design: KeyDesign) {
    const s = this.stage;
    const layout = s.layout;
    this.player.place(layout.markers.spawn.pos, layout.markers.spawn.angle);
    this.player.radius = s.kind === 'room' ? ROOM_PLAYER_RADIUS : PLAYER_RADIUS;
    this.lastStep = this.player.walked;
    this.stageTime = 0;
    if (this.state !== 'title') {
      this.sfx.doorClose();
      this.playMusic();
    }
    this.minimap.reset(layout);
    this.minimap.hidden = s.kind === 'room';
    // The room at the end is real life, not a recording: no VHS there (the PS1-style FX stay).
    this.ps1.tapeStopped = s.kind === 'room';
    s.exploration.update(this.player.pos, true);
    this.minimap.reveal(s.exploration.takeDirty());
    this.keyHud.prepare(this.renderer, design);
    this.keyHud.setVisible(s.kind === 'normal');
    this.stageIndex = index;
  }

  /** The black cat, a few metres ahead on the way to the exit, and its path through the door. */
  private makeCat(layout: StageLayout, level: BuiltLevel, door: DoorInstance, root: THREE.Group): CatChase {
    const { spawn, exitApproach } = layout.markers;
    const route = findPath(layout.walkable, spawn.pos, exitApproach);
    const start = alongPath(route, 3.2).at;
    const path = findPath(layout.walkable, start, exitApproach);
    door.root.updateMatrixWorld(true);
    const w = door.meta.width;
    const local = (x: number, z: number) => {
      const v = door.root.localToWorld(new THREE.Vector3(x, 0, z));
      return { x: v.x, z: v.z };
    };
    // Through the gap on the latch side of the half-open leaf, into the dark behind it.
    const doorPath = [local(w / 2 - 0.08, 0.75), local(w / 2 - 0.07, 0.1), local(w / 2 - 0.15, -0.3)];
    const model = new CatModel();
    root.add(model.root);
    return new CatChase(model, path, doorPath, level.groundAt, { meow: (at, loud, short) => this.meowFrom(at, loud, short) }, spawn.pos, level.carryAt);
  }

  /** A meow from `at`: quieter with distance, panned to where the cat is. */
  private meowFrom(at: Vec2, loud: boolean, short = false) {
    const p = this.player.pos;
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    const right = { x: Math.cos(this.player.yaw), z: Math.sin(this.player.yaw) };
    const pan = d > 0.01 ? ((at.x - p.x) * right.x + (at.z - p.z) * right.z) / d : 0;
    this.sfx.meow((loud ? 0.7 : 0.45) / (1 + d / 8), pan * 0.8, short);
  }

  private unloadStage() {
    const s = this.stage;
    this.scene.remove(s.root);
    s.level.dispose();
    s.cat?.model.dispose();
    s.resting?.cat.model.dispose();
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

    this.updateTouch();
    if (this.state === 'playing') {
      this.stageTime += dt;
      this.updatePlaying(dt);
    } else if (this.state === 'unlocking') this.updateUnlocking(dt);
    else if (this.state === 'entering') this.updateEntering(dt);
    else if (this.state === 'ending') this.updateEnding(dt);

    // Key parts float and turn slowly.
    for (const p of s.pickups) {
      if (p.collected) continue;
      p.obj.rotation.y = this.time * 0.9;
      p.obj.position.y = p.baseY + Math.sin(this.time * 1.6 + p.marker.pos.x) * 0.06;
    }
    if (s.kind === 'room') this.updateHome(dt);

    this.placeCamera();
    this.sky?.position.copy(this.camera.position);
    s.level.backdrop?.position.copy(this.camera.position);
    s.level.update?.(this.time, this.camera.position);
    if (s.level.skyLive && this.sky) {
      const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
      u.uZenith.value.copy(s.level.skyLive.zenith);
      u.uHorizon.value.copy(s.level.skyLive.horizon);
    }
    // A snapshot needs a picture drawn in this very frame.
    if (this.snapNow) this.ps1.render(this.scene, this.camera, this.time);
    else this.ps1.renderFrame(this.scene, this.camera, this.time);
    if (this.snapNow) {
      this.snapNow = false;
      const cat = s.cat;
      if (this.snapAim && cat) {
        // One extra frame from the player's eye, looking at the cat; then the real view again.
        this.snapAim = false;
        const keep = this.camera.quaternion.clone();
        const c = cat.model.root.getWorldPosition(new THREE.Vector3());
        c.y += 0.3;
        this.camera.lookAt(c);
        this.ps1.render(this.scene, this.camera, this.time);
        this.takeSnapshot();
        this.camera.quaternion.copy(keep);
        this.ps1.render(this.scene, this.camera, this.time);
      } else this.takeSnapshot();
      if (cat) this.catSnapshot = this.snapshots.length - 1;
    }
    this.minimap.draw(this.player.pos, this.player.yaw);

    this.lockedCooldown = Math.max(0, this.lockedCooldown - dt);
    this.ui.locked.style.opacity = this.lockedCooldown > 0 ? String(Math.min(1, this.lockedCooldown * 2)) : '0';
    if (this.opts.debug) {
      const p = this.player.pos;
      this.ui.debug.textContent = `run ${this.opts.runSeed}  stage ${this.stageIndex}  seed ${s.plan.seed}  ${s.plan.theme}${s.style ? ` ${s.style}` : ''}  ${this.mode}  ${s.kind}${s.cat ? ` cat ${s.cat.state}` : ''}${this.mode === 'normal' ? `  met ${this.catsMet}${s.resting ? ` here ${s.resting.cat.spot.pose}${s.resting.met ? ' ✓' : ''}` : ''}` : ''}\n` +
        `pos ${p.x.toFixed(1)}, ${p.z.toFixed(1)}  yaw ${((this.player.yaw * 180) / Math.PI).toFixed(0)}°  ${(1 / Math.max(dt, 1e-3)).toFixed(0)} fps`;
    }
  }

  /** The camera at the player's eye (or on the ending's path). */
  private placeCamera() {
    if (this.camPose) {
      this.camera.position.copy(this.camPose.pos);
      this.camera.quaternion.copy(this.camPose.quat);
    } else {
      const ground = this.stage.level.groundAt(this.player.pos.x, this.player.pos.z);
      this.camera.position.set(this.player.pos.x, ground + EYE_HEIGHT, this.player.pos.z);
      this.camera.rotation.set(this.player.pitch, -this.player.yaw, 0);
    }
  }

  /** Keep one frame of what the player sees (the canvas is only readable right after rendering). */
  private takeSnapshot() {
    const src = this.renderer.domElement;
    const c = document.createElement('canvas');
    c.width = SCREEN_W;
    c.height = SCREEN_H;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    // Crop the middle to the display's 16:9.
    const want = SCREEN_W / SCREEN_H;
    let sw = src.width;
    let sh = src.height;
    if (sw / sh > want) sw = sh * want;
    else sh = sw / want;
    ctx.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, SCREEN_W, SCREEN_H);
    this.snapshots.push(c);
  }

  private updatePlaying(dt: number) {
    const s = this.stage;
    const w = s.layout.walkable;
    const blocked = (cx: number, cz: number) => !w.get(cx, cz);
    this.player.update(dt, blocked, w);
    if (s.level.carryAt) this.player.carry(dt, s.level.carryAt(this.player.pos.x, this.player.pos.z), blocked, w);
    // Footsteps by stride, on the ground under the player.
    const stride = this.player.running ? 1.05 : 0.85;
    if (this.player.walked - this.lastStep >= stride) {
      this.lastStep = this.player.walked;
      const g = s.layout.ground;
      const surface = surfaceOf(g.get(g.cx(this.player.pos.x), g.cz(this.player.pos.z)));
      if (surface) this.sfx.step(surface, this.player.running);
    }
    // A frame of play from every stage, for the display at home.
    // (On the final map, once the cat is in the middle of the view, so the display shows it.)
    if (!s.snapped && this.stageTime > 1.2 && (!s.cat || this.catInView(s.cat))) {
      s.snapped = true;
      this.snapNow = true;
    }
    // Never caught in view by the time it goes through the door: aim at it for the snapshot.
    if (!s.snapped && s.cat && (s.cat.state === 'door' || s.cat.state === 'gone')) {
      s.snapped = true;
      this.snapNow = true;
      this.snapAim = true;
    }

    if (s.exploration.update(this.player.pos)) {
      this.minimap.reveal(s.exploration.takeDirty());
      if (s.exploration.isExplored(s.layout.markers.exitApproach)) this.minimap.exitKnown = true;
    }

    if (s.kind === 'room') {
      const z = (s.layout.extra as unknown as RoomExtra).endZone;
      const p = this.player.pos;
      if (p.x > z.x0 && p.x < z.x1 && p.z > z.z0 && p.z < z.z1) this.beginEnding();
      return;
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
    s.cat?.update(dt, this.player.pos, this.player.running ? RUN_SPEED : WALK_SPEED);
    if (s.resting) this.updateResting(s.resting, dt);

    // Only the door's front counts (desert doors stand free and can be walked around).
    const ex = s.layout.markers.exit;
    const front = (this.player.pos.x - ex.pos.x) * Math.sin(ex.angle) - (this.player.pos.z - ex.pos.z) * Math.cos(ex.angle);
    if (front > 0 && dist(this.player.pos, ex.pos) < DOOR_RANGE) {
      if (s.kind === 'final') {
        // Through the door after the cat (it waits there, then goes in first).
        if (s.cat?.entered) this.beginEntering();
        this.minimap.exitKnown = true;
      } else if (this.hasKey()) this.beginUnlock();
      else {
        if (this.lockedCooldown <= 0) this.lockedCooldown = 1.5;
        this.minimap.exitKnown = true;
      }
    }
  }

  /** The cat resting on a normal map: touched like a key part, it leaves a paw print on the map. */
  private updateResting(r: NonNullable<Stage['resting']>, dt: number) {
    const p = this.player.pos;
    const eye = new THREE.Vector3(p.x, this.stage.level.groundAt(p.x, p.z) + EYE_HEIGHT, p.z);
    r.cat.update(dt, eye);
    if (r.met || !canTouch(this.stage.layout, p, r.cat.pos, PICKUP_RANGE + PLAYER_RADIUS)) return;
    r.met = true;
    this.catsMet++;
    this.minimap.pawSpots.push({ ...r.cat.pos });
    r.cat.notice();
    this.meowFrom(r.cat.pos, true);
  }

  private catInView(cat: CatChase): boolean {
    if (!cat.model.root.visible) return false;
    const pp = this.player.pos;
    const d = Math.hypot(cat.pos.x - pp.x, cat.pos.z - pp.z);
    if (d > 6) return false;
    // Not behind a wall (or a dune crest): line of sight on the occluder grid.
    const occ = this.stage.layout.occluder;
    for (let t = 0.3; t < d - 0.2; t += occ.cell * 0.5) {
      const x = pp.x + ((cat.pos.x - pp.x) * t) / d;
      const z = pp.z + ((cat.pos.z - pp.z) * t) / d;
      if (occ.get(occ.cx(x), occ.cz(z), 1)) return false;
    }
    // Where the player looks now (the camera still holds last frame's view until it is placed).
    this.placeCamera();
    this.camera.updateMatrixWorld();
    // (cat.pos, not the model: the model is moved to it only later in the frame.)
    const p = new THREE.Vector3(cat.pos.x, this.stage.level.groundAt(cat.pos.x, cat.pos.z) + 0.25, cat.pos.z);
    p.project(this.camera);
    return p.z < 1 && Math.abs(p.x) < 0.5 && Math.abs(p.y) < 0.6;
  }

  private hasKey(): boolean {
    return this.stage.pickups.every((p) => p.collected);
  }

  private beginUnlock() {
    this.state = 'unlocking';
    this.results.push({ stage: this.stageIndex, place: this.placeOf(this.stage), seconds: this.stageTime });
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
      this.sfx.doorOpen(s.exitDoor!.meta.open);
    }
    if (t > 1.2 && this.unlockKey) {
      this.unlockKey.visible = false;
      s.exitDoor!.setGlow(true);
      s.exitDoor!.setOpen(Math.min(1, (t - 1.2) / 1.0));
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
    if (t >= 3.4) this.resumeAfterFade();
  }

  private resumeAfterFade() {
    this.ui.fade.style.opacity = '0';
    this.ui.fade.style.background = '';
    this.state = (this.touch ? !this.touchHeld : document.pointerLockElement) ? 'playing' : 'paused';
    this.ui.pause.style.display = this.state === 'paused' ? 'flex' : 'none';
  }

  // ------------------------------------------------------------ the final map → home

  private beginEntering() {
    this.state = 'entering';
    this.results.push({ stage: this.stageIndex, place: this.placeOf(this.stage), seconds: this.stageTime });
    this.unlockT = 0;
    this.unlockSounded = false;
  }

  /** The front door swings open; a fade through black; inside the flat, the door shuts behind. */
  private updateEntering(dt: number) {
    const s = this.stage;
    this.unlockT += dt;
    const t = this.unlockT;
    if (!this.unlockSounded) {
      this.unlockSounded = true;
      this.sfx.doorOpen('single');
    }
    if (s.exitDoor) s.exitDoor.setOpen(AJAR + (1 - AJAR) * Math.min(1, t / 0.9));
    this.ui.fade.style.background = '#000';
    const fadeIn = Math.min(1, Math.max(0, (t - 0.5) / 0.8));
    const fadeOut = Math.min(1, Math.max(0, (t - 1.8) / 1.0));
    this.ui.fade.style.opacity = String(fadeIn * (1 - fadeOut));
    if (t >= 1.4 && s.kind === 'final') this.loadRoom(this.stageIndex + 1);
    if (t >= 2.8) this.resumeAfterFade();
  }

  /** At home: the displays run; the cat is only on the screen now, and meows from there. */
  private updateHome(dt: number) {
    const x = this.stage.layout.extra as unknown as RoomExtra;
    if (!this.homeMeowed && this.player.pos.x > x.innerDoor.a.x + 0.3) {
      this.homeMeowed = true;
      this.meowFrom(x.screen.pos, false);
    }
    this.slide.t += dt;
    if (!this.slide.frozen && this.slide.t > 2.6) {
      this.slide.t = 0;
      this.slide.index++;
      this.drawScreens(false);
    }
  }

  /** Left display: this game, a frame from each stage in turn. Right: the run as a text log. */
  private drawScreens(both: boolean) {
    const screens = this.stage.level.screens;
    if (!screens) return;
    const [left, right] = screens.canvases;
    const ctx = left.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    if (this.snapshots.length) {
      const img = this.snapshots[this.slide.index % this.snapshots.length];
      ctx.drawImage(img, 0, 0, SCREEN_W, SCREEN_H);
      // The game's HUD: three key circles over a small map.
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(SCREEN_W - 46 + k * 13, SCREEN_H - 50, 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(SCREEN_W - 52, SCREEN_H - 40, 36, 32);
    } else {
      // No stages played (started at home): the title screen.
      const g = ctx.createLinearGradient(0, 0, 0, SCREEN_H);
      g.addColorStop(0, '#281040');
      g.addColorStop(1, '#0a1e3c');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
      ctx.fillStyle = '#f4ead8';
      ctx.font = 'italic 26px "DM Serif Display", serif';
      ctx.textAlign = 'center';
      ctx.fillText('door to door to…', SCREEN_W / 2, SCREEN_H / 2);
      ctx.font = '12px VT323, monospace';
      ctx.fillText('ENTER', SCREEN_W / 2, SCREEN_H / 2 + 30);
    }
    screens.textures[0].needsUpdate = true;
    if (!both || !right) return;
    const r = right.getContext('2d')!;
    r.fillStyle = '#0c0c10';
    r.fillRect(0, 0, SCREEN_W, SCREEN_H);
    r.fillStyle = '#8af0a0';
    r.font = '14px VT323, monospace';
    r.textAlign = 'left';
    r.fillText('$ ./d2d2', 8, 16);
    const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    this.results.slice(-10).forEach((res, i) => r.fillText(`${String(res.stage + 1).padStart(2)}  ${res.place.padEnd(22)} ${fmt(res.seconds)}`, 8, 32 + i * 13));
    r.fillText('_', 8, 32 + Math.min(10, this.results.length) * 13);
    screens.textures[1].needsUpdate = true;
  }

  // ------------------------------------------------------------ ending

  private beginEnding() {
    this.state = 'ending';
    this.results.push({ stage: this.stageIndex, place: placeName('room'), seconds: this.stageTime });
    this.endT = 0;
    this.unlockSounded = false;
    this.camera.updateMatrixWorld();
    this.endFrom = { pos: this.camera.position.clone(), quat: this.camera.quaternion.clone() };
    this.camPose = { pos: this.endFrom.pos.clone(), quat: this.endFrom.quat.clone() };
    // The display holds the final map's frame, with the cat in it.
    this.slide = { index: Math.max(0, this.catSnapshot), t: 0, frozen: true };
    this.drawScreens(false);
  }

  /**
   * 0–2.4 s: the view sits down in the chair facing the left display; 2.6–5.2 s: it closes in until
   * the display (the final map, the cat in it) fills the screen; then white, and the end.
   */
  private updateEnding(dt: number) {
    this.endT += dt;
    const t = this.endT;
    const x = this.stage.layout.extra as unknown as RoomExtra;
    const sc = x.screen;
    const screenPos = new THREE.Vector3(sc.pos.x, 1.1, sc.pos.z);
    const look = (from: THREE.Vector3) => {
      const m = new THREE.Matrix4().lookAt(from, screenPos, new THREE.Vector3(0, 1, 0));
      return new THREE.Quaternion().setFromRotationMatrix(m);
    };
    const seat = new THREE.Vector3(sc.pos.x + sc.face.x * 0.85, 1.18, sc.pos.z + sc.face.z * 0.85);
    // Close enough that the 16:9 panel fills the view.
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const fill = (sc.width * 0.5) / (half * this.camera.aspect) * 0.92;
    const close = new THREE.Vector3(sc.pos.x + sc.face.x * fill, 1.1, sc.pos.z + sc.face.z * fill);
    const ease = (k: number) => k * k * (3 - 2 * k);
    const pose = this.camPose!;
    if (t < 2.4) {
      const k = ease(Math.min(1, t / 2.4));
      pose.pos.lerpVectors(this.endFrom!.pos, seat, k);
      pose.quat.slerpQuaternions(this.endFrom!.quat, look(seat), k);
    } else {
      const k = ease(Math.min(1, Math.max(0, (t - 2.6) / 2.6)));
      pose.pos.lerpVectors(seat, close, k);
      pose.quat.copy(look(pose.pos));
    }
    if (t > 0.8 && !this.unlockSounded) {
      this.unlockSounded = true;
      this.meowFrom(x.screen.pos, true);
    }
    this.ui.fade.style.background = '';
    this.ui.fade.style.opacity = String(Math.min(1, Math.max(0, (t - 5.0) / 1.2)));
    if (t >= 6.4) {
      this.endGame(true);
      this.ui.fade.style.transition = 'opacity 1.2s';
      this.ui.fade.style.opacity = '0';
    }
  }
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * A key part as if lit from below: over each of its meshes an additive copy, coloured `hex` at the
 * part's foot and fading to nothing a little over halfway up. (The same vertices, so the copy lies
 * exactly on the part and turns and bobs with it.)
 */
function underlight(part: THREE.Object3D, hex: number) {
  part.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(part);
  const y0 = box.min.y;
  const h = Math.max(1e-3, box.max.y - box.min.y);
  const c = new THREE.Color(hex);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const meshes: THREE.Mesh[] = [];
  part.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const v = new THREE.Vector3();
  for (const m of meshes) {
    const g = m.geometry.clone();
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const t = Math.max(0, 1 - (v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).y - y0) / (h * 0.6));
      const k = t * t * 0.85;
      col.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const glow = new THREE.Mesh(g, mat);
    glow.renderOrder = 1;
    m.add(glow);
  }
}
