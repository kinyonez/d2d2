import { Sfx } from './game/audio';
import { loadCatAsset } from './game/cat';
import { loadDoorAssets } from './game/doorCatalog';
import { loadFilmSetting, loadFxSetting } from './game/ps1';
import { loadVhsSetting } from './game/vhs';
import { loadVhsMusicSetting } from './game/vhsSound';
import { Game } from './game/game';
import { loadStatueAssets } from './game/statueCatalog';
import { loadFurnitureAssets } from './game/furnitureCatalog';
import { isTouchDevice } from './game/touch';
import { startTitleSlides } from './title';

function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

const params = new URLSearchParams(location.search);
const seedParam = params.get('seed');
const runSeed = seedParam !== null && /^\d+$/.test(seedParam) ? Number(seedParam) >>> 0 : randomSeed();

startTitleSlides();

// PWA: the service worker caches the built game for offline play. Not on localhost (a cache-first
// worker would keep serving the previous `vite preview` build) unless ?sw is given.
if ('serviceWorker' in navigator && import.meta.env.PROD && (params.has('sw') || !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname))) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('service worker', e));
}

// Door models and sound samples load before the first stage is built.
const sfx = new Sfx();
await Promise.all([loadDoorAssets(), loadStatueAssets(), loadFurnitureAssets(), loadCatAsset(), sfx.load()]);

new Game(
  document.getElementById('app')!,
  {
    runSeed,
    startStage: Number(params.get('stage') ?? 0) || 0,
    debug: params.has('debug'),
    theme: (['palace', 'desert', 'canal', 'museum', 'islamic', 'namib', 'hotel', 'spaceport', 'office', 'train'] as const).find((t) => t === params.get('theme')),
    door: params.get('door') ?? undefined,
    style: params.get('style') ?? undefined,
    room: params.has('room'),
    touch: isTouchDevice(params),
    cats: params.has('cats') ? Math.max(0, Number(params.get('cats')) || 0) : undefined,
    cat: params.has('cat') ? params.get('cat') !== '0' : undefined,
    ps1: {
      // ?fx=0 / ?fx=1 overrides the player's setting for this visit.
      enabled: params.has('fx') ? params.get('fx') !== '0' : loadFxSetting(),
      // Likewise ?vhs=0 / ?vhs=1.
      vhs: params.has('vhs') ? params.get('vhs') !== '0' : loadVhsSetting(),
      // And ?film=0 / ?film=1 (only with the VHS tape).
      film: params.has('film') ? params.get('film') !== '0' : loadFilmSetting(),
      ...(params.has('affine') ? { affine: Math.max(0, Math.min(1, Number(params.get('affine')) || 0)) } : {}),
      ...(params.has('lines') ? { height: Math.max(120, Number(params.get('lines')) || 240) } : {}),
    },
    // And ?vhsmusic=0 / ?vhsmusic=1 (only with the VHS tape).
    vhsMusic: params.has('vhsmusic') ? params.get('vhsmusic') !== '0' : loadVhsMusicSetting(),
  },
  sfx,
);
