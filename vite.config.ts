import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  // Generation tests sweep many stages; CI runners (two cores, every test file at once) take three or
  // four times as long as a desktop: the canal sweep runs about 40 s here, up to 80 s there.
  test: { include: ['test/**/*.test.ts'], testTimeout: 240_000 },
});
