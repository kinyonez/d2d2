/**
 * Download a Poly Haven model (CC0) as glTF with 1k textures, for the door importer.
 *
 *   npm run fetch:polyhaven -- large_castle_door [more_ids...]
 *
 * Files land in assets-src/polyhaven/<id>/ (not committed) with a source.json holding the
 * title, authors, licence and page URL that the importer records.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ids = process.argv.slice(2);
if (!ids.length) {
  console.error('usage: npm run fetch:polyhaven -- <asset_id> [...]');
  process.exit(1);
}

for (const id of ids) {
  const info = (await (await fetch(`https://api.polyhaven.com/info/${id}`)).json()) as { name: string; authors: Record<string, string> };
  const files = (await (await fetch(`https://api.polyhaven.com/files/${id}`)).json()) as {
    gltf: Record<string, { gltf: { url: string; include: Record<string, { url: string }> } }>;
  };
  const pick = files.gltf['1k'] ?? Object.values(files.gltf)[0];
  const dir = join('assets-src', 'polyhaven', id);
  mkdirSync(dir, { recursive: true });
  const get = async (url: string, to: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, Buffer.from(await res.arrayBuffer()));
  };
  await get(pick.gltf.url, join(dir, `${id}.gltf`));
  for (const [rel, f] of Object.entries(pick.gltf.include)) await get(f.url, join(dir, rel));
  writeFileSync(
    join(dir, 'source.json'),
    JSON.stringify({ title: info.name, author: Object.keys(info.authors).join(', '), license: 'CC0', source: `https://polyhaven.com/a/${id}` }, null, 2),
  );
  console.log(`fetched ${id} → ${dir}`);
}
