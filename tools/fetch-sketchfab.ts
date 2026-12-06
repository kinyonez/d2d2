/**
 * Sketchfab door sourcing (design memo: 調達先の候補 / 未決事項 — ドアの数の確認).
 *
 *   (add --set statues to keep a separate candidate list, e.g. for statues instead of doors)
 *   npm run fetch:sketchfab -- search [queries...]   list downloadable CC0 / CC BY candidates
 *                                                    → assets-src/sketchfab/candidates.json
 *   npm run fetch:sketchfab -- sheet [from] [count]  contact sheet of candidate thumbnails
 *                                                    → assets-src/sketchfab/sheet-<from>.png
 *   npm run fetch:sketchfab -- get <uid> [...]       download glTF into assets-src/sketchfab/<uid>/
 *                                                    with source.json for the importer
 *
 * Needs SKETCHFAB_TOKEN (environment or .env.local, never committed) for downloads.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const DIR = join('assets-src', 'sketchfab');
const API = 'https://api.sketchfab.com/v3';
/** Sketchfab licence slug → the label the catalogue uses. Anything else is refused. */
const LICENSES: Record<string, string> = { cc0: 'CC0', by: 'CC-BY-4.0' };

function token(): string {
  if (process.env.SKETCHFAB_TOKEN) return process.env.SKETCHFAB_TOKEN;
  const env = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
  const m = env.match(/^SKETCHFAB_TOKEN=(.+)$/m);
  if (!m) throw new Error('SKETCHFAB_TOKEN missing (set it in .env.local)');
  return m[1].trim();
}

interface Candidate {
  uid: string;
  name: string;
  author: string;
  license: string;
  faces: number;
  likes: number;
  url: string;
  thumb: string;
  query: string;
  /** glTF archive size in bytes. */
  size: number;
}

async function api<T>(url: string, auth = false): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, auth ? { headers: { Authorization: `Token ${token()}` } } : {});
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return (await res.json()) as T;
  }
  throw new Error(`rate limited: ${url}`);
}

const argv = process.argv.slice(2);
const setAt = argv.indexOf('--set');
const set = setAt >= 0 ? argv[setAt + 1] : 'doors';
if (setAt >= 0) argv.splice(setAt, 2);
const [cmd, ...rest] = argv;
mkdirSync(DIR, { recursive: true });
const candPath = join(DIR, set === 'doors' ? 'candidates.json' : `${set}-candidates.json`);

if (cmd === 'search') {
  const queries = rest.length ? rest : ['door', 'wooden door', 'old door', 'doorway', 'gate', 'church door', 'temple door', 'castle door', 'front door', 'japanese door'];
  const found = new Map<string, Candidate>(existsSync(candPath) ? (JSON.parse(readFileSync(candPath, 'utf8')) as Candidate[]).map((c) => [c.uid, c]) : []);
  for (const q of queries)
    for (const slug of Object.keys(LICENSES)) {
      let url: string | null = `${API}/search?type=models&downloadable=true&license=${slug}&count=24&q=${encodeURIComponent(q)}`;
      for (let page = 0; url && page < (set === 'doors' ? 8 : 2); page++) {
        const r: {
          next: string | null;
          results: {
            uid: string;
            name: string;
            user: { displayName: string; username: string };
            license: { label: string } | null;
            faceCount: number;
            likeCount: number;
            viewerUrl: string;
            thumbnails: { images: { width: number; url: string }[] };
            archives?: { gltf?: { size: number } };
          }[];
        } = await api(url);
        for (const m of r.results) {
          if (found.has(m.uid)) continue;
          const img = [...m.thumbnails.images].sort((a, b) => Math.abs(a.width - 256) - Math.abs(b.width - 256))[0];
          found.set(m.uid, {
            uid: m.uid,
            name: m.name,
            author: m.user.displayName || m.user.username,
            license: LICENSES[slug],
            faces: m.faceCount,
            likes: m.likeCount,
            url: m.viewerUrl,
            thumb: img?.url ?? '',
            query: q,
            size: m.archives?.gltf?.size ?? 0,
          });
        }
        url = r.next;
      }
      console.log(`${q} / ${slug}: ${found.size} so far`);
    }
  const list = set === 'doors' ? [...found.values()].filter((c) => /door|gate|portal|entrance|doorway|porte|tür|puerta/i.test(c.name)) : [...found.values()];
  writeFileSync(candPath, JSON.stringify(list, null, 2));
  console.log(`${list.length} door-like candidates (of ${found.size} results) → ${candPath}`);
} else if (cmd === 'sheet') {
  const list = JSON.parse(readFileSync(candPath, 'utf8')) as Candidate[];
  const from = Number(rest[0] ?? 0);
  const count = Number(rest[1] ?? 40);
  const cols = 8;
  const W = 200;
  const H = 150;
  const tiles = await Promise.all(
    list.slice(from, from + count).map(async (c, i) => {
      let img: Buffer;
      try {
        img = await sharp(Buffer.from(await (await fetch(c.thumb)).arrayBuffer()))
          .resize(W, H, { fit: 'cover' })
          .png()
          .toBuffer();
      } catch {
        img = await sharp({ create: { width: W, height: H, channels: 3, background: '#444' } }).png().toBuffer();
      }
      const label = Buffer.from(
        `<svg width="${W}" height="${H}"><rect width="${W}" height="18" fill="black" opacity="0.7"/>` +
          `<text x="4" y="13" font-size="12" font-family="sans-serif" fill="white">${from + i} ${c.license === 'CC0' ? 'CC0' : 'BY'} ${Math.round(c.faces / 1000)}k</text></svg>`,
      );
      return { input: await sharp(img).composite([{ input: label }]).png().toBuffer(), left: (i % cols) * W, top: Math.floor(i / cols) * H };
    }),
  );
  const rows = Math.ceil(tiles.length / cols);
  const out = join(DIR, set === 'doors' ? `sheet-${from}.png` : `${set}-sheet-${from}.png`);
  await sharp({ create: { width: cols * W, height: rows * H, channels: 3, background: '#222' } })
    .composite(tiles)
    .png()
    .toFile(out);
  console.log(out);
} else if (cmd === 'get') {
  for (const uid of rest) {
    const info = await api<{ name: string; user: { displayName: string; username: string }; license: { slug: string; label: string } | null; viewerUrl: string }>(
      `${API}/models/${uid}`,
    );
    const lic = info.license && LICENSES[info.license.slug];
    if (!lic) {
      console.error(`${uid}: licence ${info.license?.label} not accepted, skipped`);
      continue;
    }
    const dl = await api<{ gltf?: { url: string } }>(`${API}/models/${uid}/download`, true);
    if (!dl.gltf) {
      console.error(`${uid}: no glTF archive`);
      continue;
    }
    const dir = join(DIR, set === 'doors' ? uid : join(set, uid));
    mkdirSync(dir, { recursive: true });
    const zip = join(dir, 'model.zip');
    writeFileSync(zip, Buffer.from(await (await fetch(dl.gltf.url)).arrayBuffer()));
    execFileSync('python3', ['-m', 'zipfile', '-e', zip, dir]);
    const gltf = readdirSync(dir).find((f) => f.endsWith('.gltf'));
    writeFileSync(
      join(dir, 'source.json'),
      JSON.stringify({ title: info.name, author: info.user.displayName || info.user.username, license: lic, source: info.viewerUrl, gltf }, null, 2),
    );
    console.log(`${uid}: ${info.name} (${lic}) → ${join(dir, gltf ?? '?')}`);
  }
} else {
  console.error('usage: npm run fetch:sketchfab -- search|sheet|get ...');
  process.exit(1);
}
