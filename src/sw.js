// Service worker: the whole built game is cached on install so it starts and plays offline.
// This is a template: the build (pwaPrecache in vite.config.ts) writes it to dist/sw.js with
// the PRECACHE placeholder below replaced by { version, files: { path: content hash } } for every file in dist.
// Files are served cache-first; a new build installs in the background (copying the files whose hash
// did not change from the previous cache, downloading the rest) and is what the next launch runs.

const PRECACHE = self.__PRECACHE__; // replaced at build
const PREFIX = 'd2d2-';
const CACHE = PREFIX + PRECACHE.version;
const FONTS = PREFIX + 'fonts';
const SCOPE = self.registration.scope;
const LIST = SCOPE + '__precache__.json';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const previous = [];
      for (const name of await caches.keys()) {
        if (!name.startsWith(PREFIX) || name === CACHE || name === FONTS) continue;
        const old = await caches.open(name);
        const list = await old.match(LIST);
        if (list) previous.push({ cache: old, files: await list.json() });
      }
      const queue = Object.entries(PRECACHE.files);
      const worker = async () => {
        for (let next = queue.pop(); next; next = queue.pop()) {
          const [path, hash] = next;
          const url = SCOPE + path;
          let res;
          for (const p of previous) if (p.files[path] === hash && (res = await p.cache.match(url))) break;
          if (!res) {
            res = await fetch(url, { cache: 'reload' });
            if (!res.ok) throw new Error(`precache ${path}: ${res.status}`);
          }
          await cache.put(url, res);
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      // Written last: a cache without its list is never taken as a source for the next install.
      await cache.put(LIST, new Response(JSON.stringify(PRECACHE.files)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(PREFIX) && name !== CACHE && name !== FONTS) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.href.startsWith(SCOPE)) {
    let path = url.pathname.slice(new URL(SCOPE).pathname.length);
    if (path === '' || path.endsWith('/')) path += 'index.html';
    if (!(path in PRECACHE.files)) return;
    event.respondWith(
      (async () => (await (await caches.open(CACHE)).match(SCOPE + path)) ?? fetch(req))(),
    );
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    // Stale-while-revalidate: the title's fonts come from the cache offline.
    event.respondWith(
      (async () => {
        const cache = await caches.open(FONTS);
        const hit = await cache.match(req);
        const net = fetch(req)
          .then((res) => {
            if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
            return res;
          })
          .catch(() => hit ?? Response.error());
        if (hit) {
          event.waitUntil(net);
          return hit;
        }
        return net;
      })(),
    );
  }
});
