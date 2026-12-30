import { useEffect, useState } from 'react';
import { getSession, useSession } from '../../../web/src/api.ts';

export class Refused extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
/** Asks the game's server for something. Throws a Refused with something worth showing. */
export async function ask<T>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/innings/api/${path}`, {
      method: opts.method ?? 'GET', signal: opts.signal, headers: { authorization: `Bearer ${getSession()?.token ?? ''}`, ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }) }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Refused('That didn’t load. Check your connection and try again.', 0);
  }
  const body = await r.json().catch(() => null) as (T & { error?: string }) | null;
  if (!r.ok || !body) throw new Refused(body?.error ?? 'That didn’t load. Try again.', r.ok ? 0 : r.status);
  return body;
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
