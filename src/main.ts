import { Game } from './game/game';

function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

const params = new URLSearchParams(location.search);
const seedParam = params.get('seed');
const runSeed = seedParam !== null && /^\d+$/.test(seedParam) ? Number(seedParam) >>> 0 : randomSeed();

new Game(document.getElementById('app')!, {
  runSeed,
  startStage: Number(params.get('stage') ?? 0) || 0,
  debug: params.has('debug'),
  theme: (['palace', 'desert', 'canal'] as const).find((t) => t === params.get('theme')),
  canalStyle: (['venice', 'chinese', 'levant'] as const).find((t) => t === params.get('style')),
  ps1: {
    enabled: params.get('fx') !== '0',
    ...(params.has('affine') ? { affine: Math.max(0, Math.min(1, Number(params.get('affine')) || 0)) } : {}),
    ...(params.has('lines') ? { height: Math.max(120, Number(params.get('lines')) || 240) } : {}),
  },
});
