/**
 * Batch-render generated layouts to PNG for visual inspection (design memo: 実装順序 1).
 *
 *   npm run layouts -- [--theme palace|desert] [--count 48] [--run <seed>] [--out out/layouts] [--scale 3] [--columns 6]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contactSheet, renderLayout, type Image } from '../src/gen/debugImage';
import { generateStage } from '../src/gen/stage';
import type { ThemeId } from '../src/gen/types';
import { validateLayout } from '../src/gen/validate';
import { encodePng } from './png';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const count = Number(arg('count', '48'));
const runSeed = Number(arg('run', '1'));
const out = arg('out', 'out/layouts');
const scale = Number(arg('scale', '3'));
const columns = Number(arg('columns', '6'));
const theme = arg('theme', '') as ThemeId | '';
mkdirSync(out, { recursive: true });

const images: Image[] = [];
const stats = { attempts: 0, maxAttempts: 0, rooms: 0, exit: 0, ms: 0 };
for (let i = 0; i < count; i++) {
  const t0 = performance.now();
  const { layout, attempts, plan } = generateStage(runSeed, i, theme || undefined);
  const ms = performance.now() - t0;
  const v = validateLayout(layout);
  const rooms = layout.regions.filter((r) => r.kind === 'room').length;
  stats.attempts += attempts;
  stats.maxAttempts = Math.max(stats.maxAttempts, attempts);
  stats.rooms += rooms;
  stats.exit += v.exitDistance;
  stats.ms += ms;
  const img = renderLayout(layout, scale);
  images.push(img);
  writeFileSync(join(out, `stage-${String(i).padStart(3, '0')}.png`), encodePng(img.width, img.height, img.data));
  console.log(
    `stage ${i}  seed=${plan.seed}  theme=${plan.theme}  attempts=${attempts}  rooms=${rooms}  exit=${v.exitDistance.toFixed(1)}m  ${ms.toFixed(1)}ms`,
  );
}
const sheet = contactSheet(images, columns);
writeFileSync(join(out, 'sheet.png'), encodePng(sheet.width, sheet.height, sheet.data));
console.log(
  `\n${count} stages  avg attempts=${(stats.attempts / count).toFixed(2)} (max ${stats.maxAttempts})  avg rooms=${(stats.rooms / count).toFixed(1)}  avg exit=${(stats.exit / count).toFixed(1)}m  avg ${(stats.ms / count).toFixed(1)}ms`,
);
console.log(`wrote ${out}/sheet.png`);
