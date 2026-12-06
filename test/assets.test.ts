import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SfxManifest } from '../src/game/audio';
import type { DoorCatalog } from '../src/game/doorCatalog';

// Design memo: ライセンスの扱い — only CC0 and CC BY, recorded per asset.
const LICENSES = ['CC0', 'CC-BY-3.0', 'CC-BY-4.0'];

describe('door catalogue', () => {
  const catalog = JSON.parse(readFileSync('public/doors/catalog.json', 'utf8')) as DoorCatalog;
  it('has a file, an allowed licence, a source and sane sizes for every door', () => {
    for (const d of catalog.doors) {
      expect(existsSync(`public/doors/${d.file}`), d.id).toBe(true);
      expect(LICENSES, d.id).toContain(d.license);
      expect(d.source, d.id).toMatch(/^https?:\/\//);
      expect(['single', 'double', 'sliding']).toContain(d.open);
      expect(d.width).toBeLessThanOrEqual(d.outer.width);
      expect(d.height).toBeLessThanOrEqual(d.outer.height);
      expect(d.outer.height).toBeGreaterThan(1.8);
      expect(d.outer.height).toBeLessThan(4);
      expect(d.triangles).toBeLessThanOrEqual(25000);
    }
  });
});

// The audio comes from the private assets repository (npm run assets / CI); skip without it.
const audioManifest = 'public/audio/manifest.json';
describe.skipIf(!existsSync(audioManifest))('sound manifest', () => {
  const m = existsSync(audioManifest) ? (JSON.parse(readFileSync(audioManifest, 'utf8')) as SfxManifest) : {};
  it('credits every sample with an allowed licence', () => {
    const files = [
      ...(m.pickup ?? []),
      ...(m.combine ?? []),
      ...(m.doorClose ?? []),
      ...Object.values(m.door ?? {}).flat(),
      ...Object.values(m.step ?? {}).flat(),
      ...(m.bgm ?? []),
    ] as string[];
    for (const f of files) {
      expect(existsSync(`public/audio/${f}`), f).toBe(true);
      const c = m.credits?.find((x) => x.file === f);
      expect(c, `credit for ${f}`).toBeDefined();
      // Sound sites with their own terms are named explicitly (効果音ラボ: free use, no credit needed,
      // no redistribution of the files as material).
      expect([...LICENSES, '効果音ラボ利用規約', 'Original']).toContain(c!.license);
    }
  });
});
