/**
 * Copy the private audio (../d2d2-assets/audio, or $ASSETS_DIR/audio) into public/audio for local
 * development. CI does the same from a checkout of the private repository. public/audio is never
 * committed: the sound files may not be redistributed (効果音ラボ terms).
 *
 *   npm run assets
 */
import { cpSync, existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const from = join(resolve(process.env.ASSETS_DIR ?? '../d2d2-assets'), 'audio');
if (!existsSync(from)) {
  console.error(`no private audio at ${from} (clone kinyonez/d2d2-assets next to this repository); the game will synthesise its sounds`);
  process.exit(0);
}
rmSync('public/audio', { recursive: true, force: true });
cpSync(from, 'public/audio', { recursive: true });
console.log(`copied ${from} → public/audio`);
