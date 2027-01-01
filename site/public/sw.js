/*
 * Offline support for nitinsugu.io (every game).
 *
 * - Pages and built assets are cached as they're used (assets are content-hashed, so
 *   cache-first is safe); each game's start page is fetched ahead so it opens offline.
 * - API reads go to the network first and fall back to the last copy.
 * - A few writes are held while offline and sent, in order, once the network is back:
 *   Glint game results and Case Closed? progress. Other writes answer "you're offline".
 */
// Invalidate page shells without dropping the cached API data or hashed assets.
const PAGES = 'pages-v4';
const ASSETS = 'assets-v1';
const API = 'api-v1';
/** The Long Innings' page and every file it needs, put here by the game itself: the page last, once all the files are in. */
const INNINGS = 'innings-v1';
const SHELLS = ['/', '/glint/', '/case/', '/handoff/', '/pocket/', '/bellwether/', '/lastcall/', '/excuse/', '/badly/', '/loveall/', '/stack/', '/innings/', '/scores/'];

/** Writes worth keeping for later: path pattern → what the app gets back meanwhile. */
const QUEUED = [
  { method: 'POST', re: /^\/glint\/api\/games$/, reply: { id: 0, queued: true } },
  { method: 'POST', re: /^\/glint\/api\/activity$/, reply: { ok: true, queued: true } },
  { method: 'PUT', re: /^\/case\/api\/episodes\/[^/]+\/progress$/, reply: { queued: true }, coalesce: true },
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const pages = await caches.open(PAGES);
      const assets = await caches.open(ASSETS);
      for (const p of SHELLS) {
        try {
          const res = await fetch(p, { cache: 'no-cache' });
          if (!res.ok) continue;
          await pages.put(p, res.clone());
          // Cache what the page loads up front: scripts, styles, preloads, icons.
          const html = await res.text();
          const urls = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css|svg|png|webmanifest))"/g)].map((m) => m[1]);
          await Promise.all(urls.map((u) => assets.add(u).catch(() => {})));
        } catch {
          /* offline during install: pages get cached as they're visited */
        }
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      const keep = new Set([PAGES, ASSETS, API, INNINGS]);
      for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

// ---------- the write queue (IndexedDB, since workers have no localStorage) ----------

function db() {
  return new Promise((ok, fail) => {
    const r = indexedDB.open('offline-queue', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('q', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function store(mode, fn) {
  const d = await db();
  return new Promise((ok, fail) => {
    const t = d.transaction('q', mode);
    const out = fn(t.objectStore('q'));
    t.oncomplete = () => ok(out?.result ?? out);
    t.onerror = () => fail(t.error);
  });
}
const all = () => store('readonly', (s) => s.getAll());

async function enqueue(item, coalesce) {
  if (coalesce) {
    // Keep only the latest save per URL unless it moves "done" forward (each step must reach the server).
    const items = await all();
    const last = items.filter((x) => x.url === item.url).pop();
    const doneOf = (b) => {
      try {
        return JSON.parse(b).done ?? null;
      } catch {
        return null;
      }
    };
    if (last && doneOf(last.body) === doneOf(item.body)) {
      await store('readwrite', (s) => s.put({ ...item, id: last.id }));
      return;
    }
  }
  await store('readwrite', (s) => s.add(item));
}

/** Keep the cached episode list in step with a Case Closed? save held offline, so reopening resumes there. */
async function patchCachedCase(path, body) {
  const m = path.match(/^\/case\/api\/episodes\/([^/]+)\/progress$/);
  if (!m) return;
  try {
    const cache = await caches.open(API);
    const key = (await cache.keys()).find((r) => new URL(r.url).pathname === '/case/api/episodes');
    if (!key) return;
    const list = await (await cache.match(key)).json();
    const saved = JSON.parse(body);
    const ep = list.find((e) => e.id === decodeURIComponent(m[1]));
    if (!ep) return;
    const p = ep.progress;
    if (typeof saved.done === 'number' && saved.done > p.done) {
      p.stars = [...p.stars.slice(0, p.done), ...(saved.stars ?? []).slice(p.done, saved.done)];
      p.done = saved.done;
    }
    if (saved.current) p.current = saved.current;
    await cache.put(key, json(list));
  } catch {
    /* the cached list is a convenience; the queued save is what counts */
  }
}

let flushing = null;
function flush() {
  flushing ??= (async () => {
    try {
      for (const item of await all()) {
        let res;
        try {
          res = await fetch(item.url, { method: item.method, headers: item.headers, body: item.body });
        } catch {
          return; // still offline: try again later
        }
        // Sent (or refused for good, e.g. a stale sign-in): either way it leaves the queue.
        if (res.ok || (res.status >= 400 && res.status < 500)) await store('readwrite', (s) => s.delete(item.id));
        else return;
      }
      const left = (await all()).length;
      for (const c of await self.clients.matchAll()) c.postMessage({ type: 'queue', left });
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

self.addEventListener('message', (e) => {
  if (e.data === 'flush') e.waitUntil(flush());
  if (e.data === 'count') e.waitUntil(all().then((q) => e.source?.postMessage({ type: 'queue', left: q.length })));
});

// ---------- fetch ----------

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const OFFLINE = { error: 'You’re offline. This needs a connection; try again when you’re back online.', offline: true };

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  const isApi = /^\/(glint|case|handoff|pocket|bellwether|excuse|badly|scores)\/api\//.test(path);
  if (path === '/glint/api/ws' || path.endsWith('/health') || path === '/sw.js') return;
  // The Long Innings keeps its own saves on the phone, and its player data is private: never a stale or shared copy.
  if (path.startsWith('/innings/api/')) return;

  if (isApi && req.method !== 'GET') {
    const q = QUEUED.find((x) => x.method === req.method && x.re.test(path));
    e.respondWith(
      (async () => {
        const body = await req.clone().text();
        try {
          const res = await fetch(req);
          e.waitUntil(flush());
          return res;
        } catch {
          if (!q) return json(OFFLINE, 503);
          const headers = {};
          for (const h of ['authorization', 'content-type', 'x-handoff-guest']) if (req.headers.get(h)) headers[h] = req.headers.get(h);
          await enqueue({ url: req.url, method: req.method, headers, body, at: Date.now() }, q.coalesce);
          await patchCachedCase(path, body);
          const left = (await all()).length;
          for (const c of await self.clients.matchAll()) c.postMessage({ type: 'queue', left });
          return json(q.reply);
        }
      })(),
    );
    return;
  }

  if (isApi) {
    // Reads: fresh when online, the last copy when not.
    e.respondWith(
      (async () => {
        const cache = await caches.open(API);
        try {
          const res = await withTimeout(fetch(req), 6000);
          if (res.ok) cache.put(req, res.clone());
          e.waitUntil(flush());
          return res;
        } catch {
          return (await cache.match(req)) ?? json(OFFLINE, 503);
        }
      })(),
    );
    return;
  }

  if (req.method !== 'GET') return;

  if (/\/assets\//.test(path) || /\.(svg|png|webmanifest|woff2?)$/.test(path)) {
    e.respondWith(
      (async () => {
        const cache = await caches.open(ASSETS);
        const hit = (await cache.match(req, { ignoreVary: true })) ?? (await (await caches.open(INNINGS)).match(req, { ignoreVary: true }));
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })(),
    );
    return;
  }

  if (req.mode === 'navigate') {
    // Each game is a single-page app: any route inside it falls back to its start page.
    const shell = SHELLS.find((s) => s !== '/' && (path === s.slice(0, -1) || path.startsWith(s))) ?? '/';
    e.respondWith(
      (async () => {
        const cache = await caches.open(PAGES);
        const whole = shell === '/innings/' ? await (await caches.open(INNINGS)).match(shell, { ignoreVary: true }) : null;
        // The latest page couldn't get all its files, so the page has asked for the one that's complete.
        if (whole && url.searchParams.has('kept')) return whole;
        // Kept even when it comes too late to show, so a slow phone isn't left on an old page.
        const fresh = fetch(req).then((res) => {
          if (res.ok) cache.put(shell, res.clone());
          return res;
        });
        e.waitUntil(fresh.catch(() => {}));
        try {
          const res = await withTimeout(fresh, 6000);
          return whole && res.status >= 500 ? whole : res;
        } catch {
          return whole ?? (await cache.match(shell)) ?? (await cache.match('/')) ?? new Response('Offline', { status: 503 });
        }
      })(),
    );
  }
});
