import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Writes dist/sw.js from src/sw.js with the list of every built file and its content hash (PWA). */
function pwaPrecache(): Plugin {
  let root = '.';
  let outDir = 'dist';
  return {
    name: 'pwa-precache',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(root, config.build.outDir);
    },
    closeBundle() {
      const files: Record<string, string> = {};
      const walk = (dir: string): void => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const full = join(dir, e.name);
          if (e.isDirectory()) walk(full);
          else {
            const path = relative(outDir, full).split(sep).join('/');
            if (path === 'sw.js' || path.endsWith('.map')) continue;
            files[path] = createHash('sha256').update(readFileSync(full)).digest('hex').slice(0, 16);
          }
        }
      };
      walk(outDir);
      const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
      const version = createHash('sha256').update(JSON.stringify(sorted)).digest('hex').slice(0, 12);
      const src = readFileSync(resolve(root, 'src/sw.js'), 'utf8');
      writeFileSync(join(outDir, 'sw.js'), src.replace('self.__PRECACHE__;', () => JSON.stringify({ version, files: sorted }) + ';'));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [pwaPrecache()],
  // Generation tests sweep many stages; CI runners (two cores, every test file at once) take three or
  // four times as long as a desktop: the canal sweep runs about 40 s here, up to 80 s there.
  test: { include: ['test/**/*.test.ts'], testTimeout: 240_000 },
});
