import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  // Generation tests sweep many stages; CI runners are slower than a desktop.
  test: { include: ['test/**/*.test.ts'], testTimeout: 60_000 },
});
