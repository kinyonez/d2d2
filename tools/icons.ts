// Draws the web app icons (manifest) from favicon.svg: the title screen's pixel door on the same dark
// ground as apple-touch-icon.png. Run with `npm run icons`; the PNGs are committed.
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const svg = readFileSync('public/favicon.svg');
const ground = { r: 23, g: 20, b: 15, alpha: 1 };

/** The 16-px door scaled by whole pixels and centred on a `grid`-cell square of `size` px. */
async function icon(file: string, size: number, grid: number): Promise<void> {
  const cell = Math.floor(size / grid);
  const door = await sharp(svg, { density: 72 })
    .resize(16, 16)
    .png()
    .toBuffer()
    .then((b) => sharp(b).resize(16 * cell, 16 * cell, { kernel: 'nearest' }).png().toBuffer());
  const off = Math.round((size - 16 * cell) / 2);
  await sharp({ create: { width: size, height: size, channels: 4, background: ground } })
    .composite([{ input: door, left: off, top: off }])
    .png()
    .toFile(file);
  console.log(file);
}

// "any": a one-cell margin, like apple-touch-icon.png.
await icon('public/icon-192.png', 192, 18);
await icon('public/icon-512.png', 512, 18);
// "maskable": the door (12 x 16, 20 across the diagonal) inside the 80 % safe circle.
await icon('public/icon-maskable-512.png', 512, 26);
