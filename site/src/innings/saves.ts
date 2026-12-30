import { useEffect, useState } from 'react';
import { getSession } from '../../../web/src/api.ts';
import { ask, Refused } from './load.ts';
import type { Keep } from './match.tsx';
import type { Career } from '../../../shared/innings/career.ts';

export const SLOTS = 5;
/** One saved game: a single match, or a whole career with perhaps a match in progress. */
export interface Save {
  v: 1;
  kind: 'match' | 'career';
  name: string;
  /** minutes played */
  mins: number;
  /** when this version was made: how a phone knows its own save when it sees it again */
  stamp?: number;
  keep?: Keep;
  career?: Career;
}
export interface SlotRow { id: number; slot: number; name: string; about: string; rev: number; at: number; deleted: number | null }
/** What this phone holds. `rev` is the server's revision it grew from; `sent` is false until the server has this one too. */
interface Held { rev: number; sent: boolean; /** the version last sent, whether or not the answer came back */ tried?: number; at: number; about: string; save: Save }

const key = (slot: number) => `innings.save.${getSession()?.user.id ?? 0}.${slot}`;
const read = (slot: number): Held | null => {
  try {
    return JSON.parse(localStorage.getItem(key(slot)) ?? 'null') as Held | null;
  } catch {
    return null;
  }
};
const memory = new Map<string, Held>();
const held = (slot: number) => memory.get(key(slot)) ?? read(slot);
function keep(slot: number, h: Held) {
  memory.set(key(slot), h);
  try {
    localStorage.setItem(key(slot), JSON.stringify(h));
  } catch {
    /* no room, or private mode: it still goes to the account */
  }
}
const drop = (slot: number) => {
  memory.delete(key(slot));
  try {
    localStorage.removeItem(key(slot));
  } catch {
    /* private mode */
  }
};

export type Trouble = 'clash' | 'offline' | null;
let trouble: Trouble = null;
const watchers = new Set<() => void>();
const tell = (t: Trouble) => {
  if (t === trouble) return;
  trouble = t;
  watchers.forEach((w) => w());
};
export function useTrouble(): Trouble {
  const [, again] = useState(0);
  useEffect(() => {
    const w = () => again((n) => n + 1);
    watchers.add(w);
    return () => void watchers.delete(w);
  }, []);
  return trouble;
}

let busy: Promise<void> | null = null;
let timer = 0;
let waiting: number | null = null;
/** Sends the latest to the account. Only one goes at a time, so revisions stay in order. */
async function send(slot: number): Promise<void> {
  if (busy) await busy;
  const h = held(slot);
  if (!h || h.sent) return;
  const body = JSON.parse(JSON.stringify({ name: h.save.name, about: h.about, data: { ...h.save, stamp: h.at } })) as object;
  keep(slot, { ...h, tried: h.at });
  busy = (async () => {
    try {
      const put = (base: number) => ask<{ rev: number }>(`saves/${slot}`, { method: 'PUT', body: { ...body, base } });
      const { rev } = await put(h.rev).catch(async (e: unknown) => {
        if (!(e instanceof Refused && e.status === 409) || !h.tried) throw e;
        // It may be our own last save that got there without us hearing back.
        const there = await ask<{ rev: number; data: Save }>(`saves/${slot}`);
        if (there.data.stamp !== h.tried) throw e;
        return put(there.rev);
      });
      const now = held(slot);
      // More may have been played while that was on its way.
      if (now) keep(slot, { ...now, rev, sent: now.at === h.at });
      tell(null);
    } catch (e) {
      tell(e instanceof Refused && e.status === 409 ? 'clash' : 'offline');
    }
  })();
  await busy;
  busy = null;
}
export function flush() {
  clearTimeout(timer);
  timer = 0;
  if (waiting !== null) {
    const slot = waiting;
    waiting = null;
    return send(slot);
  }
  return busy ?? Promise.resolve();
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.hidden && void flush());
  addEventListener('online', () => { for (let s = 1; s <= SLOTS; s++) if (held(s) && !held(s)!.sent) void send(s); });
}
/** Written to the phone at once, and to the account a couple of seconds later. */
export function store(slot: number, save: Save, about: string, soon = false) {
  const h = held(slot);
  keep(slot, { rev: h?.rev ?? 0, sent: false, at: Date.now(), about, save });
  waiting = slot;
  if (soon) return void flush();
  timer ||= window.setTimeout(() => void flush(), 2500);
}
/** The slots, from the account where it can be reached, with anything newer that's only on this phone. */
export async function slots(): Promise<{ rows: SlotRow[]; offline: boolean }> {
  let rows: SlotRow[] = [];
  let offline = false;
  try {
    rows = (await ask<{ saves: SlotRow[] }>('saves')).saves;
  } catch (e) {
    if (e instanceof Refused && e.status) throw e;
    offline = true;
  }
  for (let slot = 1; slot <= SLOTS; slot++) {
    const h = held(slot);
    const there = rows.find((r) => r.slot === slot && !r.deleted);
    if (!h) continue;
    // Sent, and since deleted somewhere else: it's gone here too.
    if (!offline && !there && h.sent) { drop(slot); continue; }
    if (!there) rows.push({ id: 0, slot, name: h.save.name, about: h.about, rev: h.rev, at: h.at, deleted: null });
    else if (!h.sent && h.rev === there.rev) Object.assign(there, { name: h.save.name, about: h.about, at: h.at });
  }
  return { rows, offline };
}
/** Opens a game, taking whichever is further on: this phone's or the account's. */
export async function open(slot: number): Promise<{ save: Save; clash: boolean }> {
  await flush();
  const h = held(slot);
  try {
    const there = await ask<{ rev: number; at: number; name: string; data: Save }>(`saves/${slot}`);
    if (!h || h.sent || there.rev < h.rev) {
      keep(slot, { rev: there.rev, sent: true, at: there.at, about: h?.about ?? '', save: { ...there.data, name: there.name } });
      return { save: held(slot)!.save, clash: false };
    }
    if (there.rev === h.rev) return { save: h.save, clash: false };
    if (h.tried && there.data.stamp === h.tried) {
      keep(slot, { ...h, rev: there.rev });
      return { save: h.save, clash: false };
    }
    return { save: h.save, clash: true };
  } catch (e) {
    if (h && !(e instanceof Refused && (e.status === 401 || e.status === 403))) return { save: h.save, clash: false };
    throw e;
  }
}
/** Two phones have both played on. Keep one: this phone's, or the account's. */
export async function settle(slot: number, mine: boolean): Promise<Save> {
  const there = await ask<{ rev: number; at: number; name: string; data: Save }>(`saves/${slot}`);
  const h = held(slot);
  tell(null);
  if (mine && h) {
    keep(slot, { ...h, rev: there.rev, sent: false });
    await send(slot);
    return h.save;
  }
  keep(slot, { rev: there.rev, sent: true, at: there.at, about: h?.about ?? '', save: { ...there.data, name: there.name } });
  return there.data;
}
export async function remove(slot: number) {
  await flush();
  await send(slot);
  await ask(`saves/${slot}`, { method: 'DELETE' });
  drop(slot);
}
export async function rename(slot: number, name: string) {
  await flush();
  await ask(`saves/${slot}`, { method: 'PATCH', body: { name } });
  const h = held(slot);
  if (h) keep(slot, { ...h, save: { ...h.save, name } });
}
export async function copy(slot: number, to: number) {
  await flush();
  await send(slot);
  await ask(`saves/${slot}/copy`, { method: 'POST', body: { to } });
}
export const restore = (id: number, to: number) => ask('saves/restore', { method: 'POST', body: { id, to } });
/** The first empty slot, or null when all five are full. */
export async function freeSlot(): Promise<number | null> {
  const { rows } = await slots();
  for (let s = 1; s <= SLOTS; s++) if (!rows.some((r) => r.slot === s && !r.deleted)) return s;
  return null;
}
