import { useEffect, useState } from 'react';
import { getSession, useSession } from '../../../web/src/api.ts';
import { fromKept, keptVersion } from './kept.ts';
import { Refused, unreached } from './refused.ts';

export { Refused };
/** Whoever has been let in before, and so can play from what's on this phone. */
const pass = (id: number) => `innings.in.${id}`;
export const letIn = (id: number): boolean => { try { return !!localStorage.getItem(pass(id)); } catch { return false; } };
export const setLetIn = (id: number, yes: boolean) => { try { if (yes) localStorage.setItem(pass(id), '1'); else localStorage.removeItem(pass(id)); } catch { /* private mode */ } };

interface Opts { method?: string; body?: unknown; signal?: AbortSignal; /** how long to wait for an answer, in ms */ wait?: number; /** only the server will do */ server?: boolean }
async function send<T>(path: string, opts: Opts): Promise<T> {
  const stop = new AbortController();
  const give = () => stop.abort();
  opts.signal?.addEventListener('abort', give);
  const timer = opts.wait ? setTimeout(give, opts.wait) : undefined;
  try {
    const r = await fetch(`/innings/api/${path}`, {
      method: opts.method ?? 'GET', signal: stop.signal, headers: { authorization: `Bearer ${getSession()?.token ?? ''}`, ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }) }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const body = await r.json().catch((e: Error) => { if (e.name === 'AbortError') throw e; return null; }) as (T & { error?: string }) | null;
    // No longer let in, whatever it was asking for.
    if (r.status === 403) dispatchEvent(new Event('innings-out'));
    if (!r.ok || !body) throw new Refused(body?.error ?? 'That didn’t load. Try again.', r.ok ? 0 : r.status);
    return body;
  } catch (e) {
    if (e instanceof Refused || opts.signal?.aborted) throw e;
    throw new Refused('That didn’t load. Check your connection and try again.', 0);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', give);
  }
}
/** Asks the game's server for something, or the phone's own copy when there's no way through. Throws a Refused with something worth showing. */
export async function ask<T>(path: string, opts: Opts = {}): Promise<T> {
  const here = !opts.server && !opts.method && !path.startsWith('saves') && !!keptVersion() && letIn(getSession()?.user.id ?? 0);
  if (!here) return send<T>(path, opts);
  if (!navigator.onLine) return fromKept(path) as Promise<T>;
  try {
    return await send<T>(path, { wait: 5000, ...opts });
  } catch (e) {
    if (!unreached(e)) throw e;
    return fromKept(path) as Promise<T>;
  }
}
/** Loads from the library, keeping the last answer on screen while the next one comes. */
export function useLibrary<T>(path: string | null): { data: T | null; error: string; status: number } {
  const token = useSession()?.token;
  const [got, setGot] = useState<{ data: T | null; error: string; status: number }>({ data: null, error: '', status: 0 });
  useEffect(() => {
    if (!path || !token) return;
    const stop = new AbortController();
    ask<T>(path, { signal: stop.signal }).then(
      (data) => setGot({ data, error: '', status: 200 }),
      (e: Refused) => { if (e.name !== 'AbortError') setGot((g) => ({ data: e.status ? null : g.data, error: e.message, status: e.status })); },
    );
    return () => stop.abort();
  }, [path, token]);
  return got;
}
