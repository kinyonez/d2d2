import type { CanalExtra } from './canal';
import type { PalaceExtra } from './palace';
import { Ground } from './types';
import type { StageLayout, Vec2 } from './types';

/** Pure RGBA rendering of a StageLayout for eyeballing generator output (Node and browser). */

export interface Image {
  width: number;
  height: number;
  data: Uint8Array;
}

const KEY_COLORS: Record<string, [number, number, number]> = {
  handle: [255, 80, 200],
  shaft: [80, 220, 255],
  bit: [255, 200, 40],
};

export function renderLayout(layout: StageLayout, scale = 4): Image {
  const g = layout.walkable;
  const width = g.w * scale;
  const height = g.h * scale;
  const data = new Uint8Array(width * height * 4);
  const doorway = (layout.extra as Partial<PalaceExtra>).doorway;

  const put = (px: number, py: number, c: [number, number, number]) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    const i = (py * width + px) * 4;
    data[i] = c[0];
    data[i + 1] = c[1];
    data[i + 2] = c[2];
    data[i + 3] = 255;
  };

  for (let z = 0; z < g.h; z++)
    for (let x = 0; x < g.w; x++) {
      const region = layout.regionMap.get(x, z, -1);
      const kind = region >= 0 ? layout.regions[region].kind : null;
      let c: [number, number, number];
      const hf = layout.heightfield;
      if (hf) {
        // Sand shaded by height; blocked dunes darker and redder.
        const h = hf.get(x, z);
        const k = Math.max(0, Math.min(1, h / 9));
        c = g.get(x, z)
          ? [Math.round(240 - 30 * k), Math.round(215 - 40 * k), Math.round(150 - 50 * k)]
          : [Math.round(200 - 90 * k), Math.round(150 - 80 * k), Math.round(90 - 50 * k)];
        if (!g.get(x, z) && !layout.occluder.get(x, z)) c = [215, 180, 120];
        if (layout.ground.get(x, z) === Ground.Water) c = [70, 130, 190];
        if (layout.ground.get(x, z) === Ground.Clay) c = [236, 232, 222];
      } else if (layout.theme === 'canal') {
        const gr = layout.ground.get(x, z);
        const bh = (layout.extra as unknown as CanalExtra).buildingHeight.get(x, z);
        if (gr === Ground.Water) c = [70, 130, 190];
        else if (gr === Ground.Bridge) c = [170, 120, 70];
        else if (kind === 'plaza') c = [235, 215, 160];
        else if (g.get(x, z)) c = [220, 220, 210];
        else c = [Math.round(40 + bh * 4), Math.round(40 + bh * 4), Math.round(50 + bh * 4)];
      } else if (doorway?.get(x, z)) c = [230, 190, 90];
      else if (!g.get(x, z)) c = [40, 40, 48];
      else if (kind === 'corridor') c = [215, 215, 200];
      else c = roomColor(region);
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) put(x * scale + dx, z * scale + dy, c);
    }

  const toPx = (p: Vec2): [number, number] => [((p.x - g.ox) / g.cell) * scale, ((p.z - g.oz) / g.cell) * scale];
  const dot = (p: Vec2, r: number, c: [number, number, number]) => {
    const [cx, cy] = toPx(p);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) put(Math.round(cx + x), Math.round(cy + y), c);
  };
  const m = layout.markers;
  dot(m.entrance.pos, scale * 1.5, [40, 200, 60]);
  dot(m.spawn.pos, scale * 0.8, [120, 255, 140]);
  dot(m.exit.pos, scale * 1.5, [230, 40, 40]);
  dot(m.exitApproach, scale * 0.6, [255, 140, 140]);
  for (const k of m.keys) dot(k.pos, scale * 1.2, KEY_COLORS[k.part]);
  return { width, height, data };
}

function roomColor(id: number): [number, number, number] {
  const h = ((id * 137.508) % 360) / 360;
  const s = 0.35;
  const l = 0.62;
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** Tile several images into one sheet. */
export function contactSheet(images: Image[], columns: number, gap = 8): Image {
  const cw = Math.max(...images.map((i) => i.width));
  const chh = Math.max(...images.map((i) => i.height));
  const rows = Math.ceil(images.length / columns);
  const width = columns * cw + (columns + 1) * gap;
  const height = rows * chh + (rows + 1) * gap;
  const data = new Uint8Array(width * height * 4).fill(255);
  images.forEach((img, n) => {
    const ox = gap + (n % columns) * (cw + gap);
    const oy = gap + Math.floor(n / columns) * (chh + gap);
    for (let y = 0; y < img.height; y++) {
      const src = img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4);
      data.set(src, ((oy + y) * width + ox) * 4);
    }
  });
  return { width, height, data };
}
