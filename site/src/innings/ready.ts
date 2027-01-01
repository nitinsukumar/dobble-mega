import { useSyncExternalStore } from 'react';
import type { About } from '../../../shared/innings/library.ts';
import { dropLibrary, keepLibrary, keptVersion } from './kept.ts';
import { sync } from './saves.ts';
import { withStars } from './stars.ts';
import { ask } from './load.ts';
import type { FamousRow } from '../../../shared/innings/famous.ts';

/** Gets everything the game needs onto the phone, so all of it works without a connection. */
export type Ready = { is: 'no' | 'ready' | 'full' } | { is: 'ask'; mb: number } | { is: 'getting'; part: number };
const KIT = 'innings.kit';
/** A cache of its own, so nothing that tidies up the other games can take a file away from this one. */
const KEPT = 'innings-v1';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
let now: Ready = { is: get(KIT) && keptVersion() ? 'ready' : 'no' };
const watchers = new Set<() => void>();
const set = (r: Ready) => { now = r; watchers.forEach((w) => w()); };
export const useReady = () => useSyncExternalStore((w) => (watchers.add(w), () => watchers.delete(w)), () => now);

interface Kit { build: string; files: { at: string; size: number }[] }
/** The page itself goes in last, once every file it needs is here, so a half-finished update never gets opened offline. */
async function keepFiles(kit: Kit, missing: Kit['files'], got: (bytes: number) => void) {
  const page = await fetch('/innings/', { cache: 'no-cache' });
  const html = await page.clone().text();
  const have = new Set(kit.files.map((f) => f.at));
  if (!page.ok || (html.match(/\/assets\/[^"]+/g) ?? []).some((a) => !have.has(a))) throw new Error('A new version is on its way');
  const cache = await caches.open(KEPT);
  const left = [...missing];
  let n = 0;
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let f = left.shift(); f; f = left.shift()) {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 90_000);
      const r = await fetch(f.at, { signal: stop.signal });
      if (!r.ok) throw new Error(`${f.at}: ${r.status}`);
      await cache.put(f.at, r);
      clearTimeout(timer);
      got(n += f.size);
    }
  }));
  await cache.put('/innings/', page);
  // What only the last version needed can go now.
  for (const r of await cache.keys()) { const at = new URL(r.url).pathname; if (at !== '/innings/' && !have.has(at)) await cache.delete(r); }
}
let busy = false;
/** Runs each time the game is opened with a connection. After the first time there's usually nothing to fetch. */
export async function getReady(about: About, sure = false) {
  if (busy || !about.library || !('serviceWorker' in navigator) || typeof caches === 'undefined' || typeof DecompressionStream === 'undefined') return;
  busy = true;
  const was = now;
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    const kit = await (await fetch('/innings-offline.json', { cache: 'no-cache' })).json() as Kit;
    const cache = await caches.open(KEPT);
    const here = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    const missing = kit.files.filter((f) => !here.has(f.at));
    const files = missing.reduce((s, f) => s + f.size, 0);
    const players = keptVersion() === about.library.v ? 0 : about.library.zipped;
    const all = files + players;
    // On a connection that's asked to go easy on data, it's their choice.
    if (!sure && all > 1e6 && (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return set({ is: 'ask', mb: Math.ceil(all / 1e6) });
    const got = { files: 0, players: 0 };
    const show = () => { if (was.is !== 'ready' && all) set({ is: 'getting', part: (got.files + got.players) / all }); };
    show();
    if (missing.length || get(KIT) !== kit.build || !here.has('/innings/')) await keepFiles(kit, missing, (n) => { got.files = n; show(); });
    await keepLibrary(about.library, (n) => { got.players = n; show(); });
    localStorage.setItem(KIT, kit.build);
    // So the phone doesn't clear it away when it's short of room.
    await navigator.storage?.persist?.().catch(() => false);
    await ask<{ rows: FamousRow[] }>('famous').then((f) => withStars(f.rows), () => {});
    await sync().catch(() => {});
    set({ is: 'ready' });
  } catch (e) {
    set((e as Error).name === 'QuotaExceededError' ? { is: 'full' } : was);
  } finally {
    busy = false;
  }
}
export const forget = () => { set({ is: 'no' }); void dropLibrary().catch(() => {}); };
