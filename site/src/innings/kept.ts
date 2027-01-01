import type { About } from '../../../shared/innings/library.ts';
import { getSession } from '../../../web/src/api.ts';
import { disk } from './disk.ts';
import { Refused } from './refused.ts';
import KeptWorker from './kept.worker.ts?worker';

/** The phone's own copy of the player library. */
export interface KeptLibrary { v: string; size: number; zipped: ArrayBuffer }
const MARK = 'innings.library';
const mark = () => { try { return localStorage.getItem(MARK); } catch { return null; } };
/** Which library is here, if any. */
export const keptVersion = mark;

let worker: Worker | null = null;
let idle = 0;
let count = 0;
const asked = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
/** It takes up a lot of memory, so it goes when nobody has asked for a while. */
const stop = () => {
  worker?.terminate();
  worker = null;
  for (const a of asked.values()) a.no(new Refused('That didn’t load. Try again.', 0));
  asked.clear();
};
/** Answers from the phone. `path` is what the server would have been asked. */
export function fromKept(path: string): Promise<unknown> {
  if (!worker) {
    worker = new KeptWorker();
    worker.onerror = stop;
    worker.onmessage = (e: MessageEvent<{ id: number; got?: unknown; error?: string; status?: number }>) => {
      const a = asked.get(e.data.id);
      asked.delete(e.data.id);
      if (e.data.error === undefined) return a?.ok(e.data.got);
      a?.no(new Refused(e.data.status ? e.data.error : 'The players saved on this phone didn’t open. Connect to the internet once to fetch them again.', e.data.status ?? 0));
      if (!e.data.status) { try { localStorage.removeItem(MARK); } catch { /* private mode */ } stop(); }
    };
  }
  clearTimeout(idle);
  idle = window.setTimeout(() => { if (!asked.size) stop(); }, 30_000);
  const id = ++count;
  return new Promise((ok, no) => { asked.set(id, { ok, no }); worker!.postMessage({ id, path }); });
}
/** Fetches the library if this phone hasn't got the latest. */
export async function keepLibrary(now: NonNullable<About['library']>, got: (bytes: number) => void) {
  if (mark() === now.v) return;
  const halt = new AbortController();
  // As long as it takes, but not if nothing's arriving.
  let timer = setTimeout(() => halt.abort(), 30_000);
  const moving = () => { clearTimeout(timer); timer = setTimeout(() => halt.abort(), 30_000); };
  const r = await fetch('/innings/api/library', { signal: halt.signal, headers: { authorization: `Bearer ${getSession()?.token ?? ''}` } });
  if (!r.ok || !r.body) throw new Refused('The players didn’t download.', r.status);
  const zipped = new Uint8Array(now.zipped);
  const from = r.body.getReader();
  let n = 0;
  for (let p = await from.read(); !p.done; p = await from.read()) {
    if (n + p.value.length > zipped.length) throw new Refused('The players changed while they were downloading.', 0);
    moving();
    zipped.set(p.value, n);
    n += p.value.length;
    got(n);
  }
  clearTimeout(timer);
  if (n !== zipped.length) throw new Refused('The players didn’t all download.', 0);
  await disk.put('library', { v: now.v, size: now.size, zipped: zipped.buffer } satisfies KeptLibrary);
  localStorage.setItem(MARK, now.v);
  stop();
}
/** Someone who isn't let in any more doesn't keep the players. */
export async function dropLibrary() {
  try { localStorage.removeItem(MARK); } catch { /* private mode */ }
  stop();
  await disk.del('library');
}
