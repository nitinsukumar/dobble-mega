import type { Disk } from './disk.ts';
import { Refused, unreached } from './refused.ts';

/**
 * One person's saved games. Everything happens on the phone first, with or without a connection, and the account is
 * brought into line afterwards. Two rules run through all of it: nothing is written over a game that has moved on
 * somewhere else, and nothing leaves the phone until it's safely somewhere else.
 */
export const SLOTS = 5;
/** Slots past the fifth hold a game made offline when the account turned out to be full. They wait there for room. */
const SPARE = 10;
const KEPT = 30 * 86_400_000;

export interface SlotRow { id: number; slot: number; name: string; about: string; rev: number; at: number; deleted: number | null; /** only on this phone until there's room for it */ spare?: boolean }
interface Named { name: string; stamp?: string }
interface Game<S> {
  /** which game on the account this is, and the version of it this grew from. 0 when the account hasn't got it. */
  id?: number; rev: number;
  /** false until the account has this one too */
  sent: boolean;
  /** versions sent without hearing back: any of them may have arrived */
  tries?: string[];
  at: number; about: string; save: S;
  /** tells games on this phone apart, whatever slot they're in */
  born?: number;
  /** goes up each time it's written down, so the latest is known */
  ver?: number;
}
interface Held<S> extends Game<S> { /** the deleted game on the account that this is */ back?: number }
/** Deleted here, and the account hasn't been told. One it never had stays here for its 30 days. */
interface Gone<S> extends Game<S> { key: number; slot: number; on: number }
export type Ask = <T>(path: string, opts?: { method?: string; body?: unknown; wait?: number }) => Promise<T>;
/** 'disk' is a phone that won't let the game write anything down. */
export type Trouble = 'clash' | 'disk' | null;
interface There<S> { id?: number; rev: number; at: number; name: string; data: S }
export interface Tabs {
  /** only one tab at a time talks to the account */
  lock<T>(what: () => Promise<T>): Promise<T>;
  /** how many times anything's been written down, by any tab */
  count(): number;
  /** counts one more, and says how many that makes */
  wrote(): number;
}
const ALONE: Tabs = { lock: (what) => what(), count: () => 0, wrote: () => 0 };

export function saveBook<S extends Named>(user: number, disk: Disk, ask: Ask, now = Date.now, tabs = ALONE, patience = 4000) {
  const at = `save.${user}.`;
  const held = new Map<number, Held<S>>();
  const gone = new Map<number, Gone<S>>();
  /** Deleted games the account still has, kept here too so they can come back without a connection. */
  const bin = new Map<number, S>();
  let rows: SlotRow[] = [];
  const clashes = new Set<number>();
  let playing = 0;
  /** Once a game is open, nothing may change it but playing it. */
  let opened = false;
  let reached = true;
  const watchers = new Set<() => void>();
  const tell = () => watchers.forEach((w) => w());

  // ---------- the phone ----------
  let clock = 0;
  const tick = () => (clock = Math.max(now(), clock + 1));
  const me = `${tick()}.${Math.random()}`;
  let loaded = false;
  /** The count when this tab last knew everything that was there. */
  let seen = -1;
  const wrote = () => { const upToDate = tabs.count() === seen; const n = tabs.wrote(); if (upToDate) seen = n; };
  const writing = new Set<Promise<void>>();
  /** What the phone wouldn't write down. */
  const failed = new Set<string>();
  const touch = (key: string, what: () => Promise<void>) => {
    // Until what's there has been read, writing could cover something up.
    if (!loaded) { failed.add(key); return; }
    const p: Promise<void> = what().then(() => { failed.delete(key); wrote(); if (failed.size) redo(); tell(); }, () => { failed.add(key); tell(); }).finally(() => writing.delete(p));
    writing.add(p);
  };
  /** There may be room again: what couldn't be written is tried once more, as it stands now. */
  const redo = () => {
    for (const key of [...failed]) {
      failed.delete(key);
      const [what, n] = key.split('.');
      const v = what === 'held' ? held.get(Number(n)) : what === 'gone' ? gone.get(Number(n)) : what === 'bin' ? bin.get(Number(n)) : rows;
      if (v) write(key, v);
      else wipe(key);
    }
  };
  const write = (key: string, v: unknown) => touch(key, () => disk.put(at + key, v));
  const wipe = (key: string) => touch(key, () => disk.del(at + key));
  const keep = (slot: number, h: Held<S>) => { const x = { ...h, born: h.born ?? tick(), ver: tick() }; held.set(slot, x); write(`held.${slot}`, x); return x; };
  const drop = (slot: number) => { held.delete(slot); clashes.delete(slot); wipe(`held.${slot}`); };
  const bury = (g: Gone<S>) => { const x = { ...g, ver: tick() }; gone.set(g.key, x); write(`gone.${g.key}`, x); return x; };
  const dig = (key: number) => { gone.delete(key); wipe(`gone.${key}`); };
  const soon = <T>(p: Promise<T>, ms: number): Promise<T> => {
    let t: ReturnType<typeof setTimeout>;
    return Promise.race([p, new Promise<T>((_, no) => { t = setTimeout(() => no(new Error('Too slow')), ms); })]).finally(() => clearTimeout(t));
  };
  /** Takes in what's on the phone, which another tab may have added to. */
  const read = async () => {
    if (loaded && tabs.count() === seen) return;
    await soon(Promise.allSettled([...writing]), patience).catch(() => {});
    const by = tabs.count();
    const list = await soon(disk.all(at), patience);
    seen = by;
    const first = !loaded;
    loaded = true;
    const there = new Map(list.filter(([, v]) => v && typeof v === 'object').map(([k, v]) => [k.slice(at.length), v]));
    for (const [k, v] of there) {
      const [what, n] = k.split('.') as [string, string];
      const ver = (v as Game<S>).ver ?? 0;
      clock = Math.max(clock, ver);
      if (what === 'held') {
        const slot = Number(n);
        const h = v as Held<S>;
        if (!h.save) continue;
        const mine = held.get(slot);
        if (mine && mine.born !== h.born && first) {
          // Started here before the phone would say what it had: both are kept.
          for (let s = 1; s <= SPARE; s++) if (!held.has(s) && !there.has(`held.${s}`)) { keep(s, h); break; }
        } else if (!mine || (ver > (mine.ver ?? 0) && !(playing === slot && opened && h.at !== mine.at))) held.set(slot, h);
      } else if (what === 'gone') { if (ver >= (gone.get(Number(n))?.ver ?? 0)) gone.set(Number(n), v as Gone<S>); }
      else if (what === 'bin') bin.set(Number(n), v as S);
      else if (what === 'rows' && (!first || !rows.length)) rows = v as SlotRow[];
    }
    // Cleared away by another tab, unless it's only missing because it couldn't be written.
    if (!first) {
      for (const slot of held.keys()) if (slot !== playing && !there.has(`held.${slot}`) && !failed.has(`held.${slot}`)) held.delete(slot);
      for (const key of gone.keys()) if (!there.has(`gone.${key}`) && !failed.has(`gone.${key}`)) gone.delete(key);
    }
    // Closed halfway through moving one: it's in both places, and the later is the one.
    for (const [s, h] of held) for (const [t, o] of held) if (s !== t && h.born !== undefined && h.born === o.born && (h.ver ?? 0) < (o.ver ?? 0) && s !== playing) drop(s);
    if (first) redo();
  };
  const ready = read().catch(() => { /* it's tried again each time; until then the account still works */ });

  /** Goes with each version sent, so this phone knows its own. The time alone won't do: another phone could have the same. */
  const mark = (h: Game<S>) => `${h.at}.${me}`;
  const later = (t: number) => Math.max(now(), t + 1);
  const liveAt = (slot: number) => rows.find((r) => r.slot === slot && !r.deleted);
  const same = (g: Game<S>, r: SlotRow) => (g.id ? g.id === r.id : g.rev === r.rev);
  const buried = (r: SlotRow) => [...gone.values()].some((g) => g.rev && g.slot === r.slot && same(g, r));
  const view = (): SlotRow[] => {
    const out: SlotRow[] = [];
    for (let slot = 1; slot <= SPARE; slot++) {
      const h = held.get(slot);
      const r = liveAt(slot);
      const there = r && !buried(r) ? r : undefined;
      if (h && (!h.sent || !there || (h.id && h.id !== there.id))) out.push({ id: 0, slot, name: h.save.name, about: h.about, rev: h.rev, at: h.at, deleted: null, ...(slot > SLOTS ? { spare: true } : {}) });
      else if (there) out.push(there);
    }
    for (const g of gone.values()) out.push({ id: g.key, slot: g.slot, name: g.save.name, about: g.about, rev: g.rev, at: g.at, deleted: g.on });
    const coming = new Set([...held.values()].map((h) => h.back));
    return [...out, ...rows.filter((r) => r.deleted && !coming.has(r.id)).sort((a, b) => b.deleted! - a.deleted!)];
  };
  const free = (): number | null => {
    const used = new Set(view().filter((r) => !r.deleted).map((r) => r.slot));
    for (let s = 1; s <= SLOTS; s++) if (!used.has(s) && !held.has(s)) return s;
    return null;
  };

  // ---------- the account ----------
  /** One conversation with the account at a time, so versions stay in order. */
  let line: Promise<unknown> = Promise.resolve();
  const turn = <T>(what: () => Promise<T>): Promise<T> => {
    const go = () => tabs.lock(async () => { await read().catch(() => {}); return what(); });
    const mine = line.then(go, go);
    line = mine.catch(() => {});
    mine.then(() => { reached = true; }, (e: unknown) => { if (unreached(e)) { reached = false; tell(); } });
    return mine;
  };
  const list = async () => {
    rows = (await ask<{ saves: SlotRow[] }>('saves', { wait: 8000 })).saves;
    write('rows', rows);
  };
  const there = async (slot: number): Promise<There<S> | null> => {
    try {
      return await ask<There<S>>(`saves/${slot}`, { wait: 30_000 });
    } catch (e) {
      if (e instanceof Refused && e.status === 404) return null;
      throw e;
    }
  };
  /** Writes one down on the account. 'clash' when it's been played on elsewhere, 'other' when a different game is there. */
  const put = async (slot: number, h: Game<S>): Promise<{ rev: number; id?: number } | 'clash' | 'other'> => {
    const body = JSON.parse(JSON.stringify({ name: h.save.name, about: h.about, data: { ...h.save, stamp: mark(h) } })) as object;
    const go = (base: number, id?: number) => ask<{ rev: number; id?: number }>(`saves/${slot}`, { method: 'PUT', body: { ...body, base, ...(id ? { id } : {}) }, wait: 30_000 });
    let t: There<S> | null = null;
    let [base, id] = [h.rev, h.id];
    // It can change again between asking and writing, so a few goes.
    for (let k = 0; k < 4; k++) {
      try {
        return await go(base, id);
      } catch (e) {
        if (!(e instanceof Refused && e.status === 409)) throw e;
      }
      t = await there(slot);
      // Deleted somewhere else, but played on here: it's worth keeping.
      if (!t) [base, id] = [0, undefined];
      // One of our own, that got there without us hearing back.
      else if (t.data.stamp !== undefined && h.tries?.includes(t.data.stamp)) [base, id] = [t.rev, t.id];
      else break;
    }
    if (!t) throw new Refused('Your account is busy. It’ll be tried again.', 0);
    return h.rev && (!h.id || !t.id || h.id === t.id) ? 'clash' : 'other';
  };
  const trying = (h: Game<S>) => [...new Set([...(h.tries ?? []), mark(h)])].slice(-2000);
  const erase = (slot: number, r: { rev: number; id?: number }) => ask(`saves/${slot}?rev=${r.rev}${r.id ? `&id=${r.id}` : ''}`, { method: 'DELETE', wait: 15_000 })
    .catch((e: unknown) => { if (!(e instanceof Refused && (e.status === 404 || e.status === 409))) throw e; });
  /** A game the account has no place for here: to the next free slot, or to wait for one. */
  const move = (slot: number): number | null => {
    const h = held.get(slot);
    if (!h || playing === slot) return null;
    let to = 0;
    for (let s = 1; s <= SPARE && !to; s++) if (s !== slot && !held.has(s) && !liveAt(s)) to = s;
    if (!to || (slot > SLOTS && to > SLOTS)) return null;
    keep(to, h);
    drop(slot);
    return to;
  };
  const rehome = async (slot: number): Promise<void> => {
    await list();
    const to = move(slot);
    if (to && to <= SLOTS) await send(to);
  };
  const send = async (slot: number): Promise<void> => {
    let h = held.get(slot);
    if (!h || h.sent || slot > SLOTS || clashes.has(slot)) return;
    if (h.back) {
      const id = h.back;
      let rev = h.rev;
      let where: number | undefined = slot;
      try {
        await ask('saves/restore', { method: 'POST', body: { id, to: slot }, wait: 15_000 });
      } catch (e) {
        if (!(e instanceof Refused && e.status === 409)) throw e;
        await list();
        const r = rows.find((x) => x.id === id);
        if (r?.deleted) { const to = move(slot); return to && to <= SLOTS ? send(to) : undefined; }
        where = r?.slot;
      }
      const l = held.get(slot);
      if (l?.back !== id) { if (where === slot) await erase(slot, { rev, id }); return; }
      // Already back somewhere else, or gone for good: then this is a game of its own.
      if (where !== slot) rev = 0;
      const { back: _, id: __, ...rest } = l;
      h = keep(slot, { ...rest, rev, ...(rev ? { id } : {}) });
    }
    h = keep(slot, { ...h, tries: trying(h) });
    const got = await put(slot, h);
    const l = held.get(slot);
    if (l?.born !== h.born) {
      // Deleted here while that was on its way. What was deleted is now this version.
      const g = [...gone.values()].find((x) => x.born === h.born);
      if (g && typeof got === 'object') bury({ ...g, ...got, sent: g.at === h.at, tries: [] });
      return;
    }
    // More may have been played while it was on its way, too.
    if (typeof got === 'object') return void keep(slot, { ...l!, ...got, sent: l!.at === h.at, tries: [] });
    if (got === 'clash') { clashes.add(slot); return tell(); }
    const { id: _, ...rest } = l!;
    keep(slot, { ...rest, rev: 0 });
    await rehome(slot);
  };
  const pull = async (slot: number) => {
    const was = held.get(slot);
    const t = await there(slot);
    if (!t || held.get(slot) !== was || (playing === slot && opened)) return;
    keep(slot, { ...(t.id ? { id: t.id } : {}), rev: t.rev, sent: true, at: t.at, about: liveAt(slot)?.about ?? was?.about ?? '', save: { ...t.data, name: t.name }, ...(was?.id && was.id === t.id && was.born ? { born: was.born } : {}) });
  };
  /** Tells the account about one deleted here. */
  const lay = async (g: Gone<S>): Promise<void> => {
    const alone = () => { const { id: _, ...rest } = g; bury({ ...rest, rev: 0, tries: [] }); };
    if (!g.rev) {
      if (g.on < now() - KEPT) return dig(g.key);
      // New, and deleted before hearing whether it arrived.
      if (!g.tries?.length) return;
      const t = liveAt(g.slot) && await there(g.slot);
      if (!t || t.data.stamp === undefined || !g.tries.includes(t.data.stamp)) return alone();
      g = bury({ ...g, rev: t.rev, ...(t.id ? { id: t.id } : {}) });
    }
    const r = liveAt(g.slot);
    // Deleted there as well. Anything only this phone has stays here, in case it's wanted.
    if (!r || (g.id && g.id !== r.id)) return g.sent ? dig(g.key) : alone();
    if (!g.sent) {
      g = bury({ ...g, tries: trying(g) });
      const got = await put(g.slot, g);
      if (typeof got !== 'object') return alone();
      g = bury({ ...g, ...got, sent: true, tries: [] });
    } else if (r.rev !== g.rev) return dig(g.key); // played on somewhere else since: it stays
    await erase(g.slot, g);
    dig(g.key);
  };
  const bring = async () => {
    await list();
    tell();
    if (gone.size) {
      for (const g of [...gone.values()]) await lay(g);
      await list();
    }
    for (let s = SLOTS + 1; s <= SPARE; s++) if (held.has(s)) move(s);
    for (let s = 1; s <= SLOTS; s++) await send(s);
    await list();
    for (let s = 1; s <= SLOTS; s++) {
      const [h, r] = [held.get(s), liveAt(s)];
      if (s === playing || (r && buried(r))) continue;
      if (h?.sent && !r) drop(s);
      else if (r && (!h || (h.sent && (h.rev !== r.rev || (h.id && h.id !== r.id))))) await pull(s);
      else if (r && h?.sent && (h.save.name !== r.name || h.id !== r.id)) keep(s, { ...h, id: r.id, save: { ...h.save, name: r.name } });
    }
    const old = rows.filter((r) => r.deleted);
    for (const id of bin.keys()) if (!old.some((r) => r.id === id)) { bin.delete(id); wipe(`bin.${id}`); }
    for (const r of old) if (!bin.has(r.id)) {
      const t = await ask<There<S>>(`saves/deleted/${r.id}`, { wait: 30_000 }).catch((e: unknown) => { if (unreached(e)) throw e; return null; });
      if (t) { bin.set(r.id, { ...t.data, name: t.name }); write(`bin.${r.id}`, bin.get(r.id)); }
    }
  };
  let syncing: Promise<boolean> | null = null;
  let again = false;
  /** Brings this phone and the account into line. False if the account couldn't be reached. */
  const sync = (): Promise<boolean> => {
    if (syncing) { again = true; return syncing; }
    syncing = ready.then(() => turn(bring)).then(() => true, (e: unknown) => { if (unreached(e)) return false; throw e; }).finally(() => {
      syncing = null;
      tell();
      // Something changed while that was going on.
      if (again && reached) void sync().catch(() => {});
      again = false;
    });
    return syncing;
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting = 0;
  const flush = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    const slot = waiting;
    waiting = 0;
    return slot ? turn(() => send(slot)).catch(() => { /* it's kept, and goes next time */ }) : Promise.resolve();
  };
  const need = async (slot: number): Promise<Held<S>> => {
    await ready;
    // Another tab may have played it since.
    await read().catch(() => {});
    if (!held.has(slot)) await turn(() => pull(slot));
    const h = held.get(slot);
    if (!h) throw new Refused('There’s nothing saved there.', 404);
    return h;
  };
  const entomb = (slot: number, h: Held<S>, alone: boolean) => {
    let key = -now();
    while (gone.has(key)) key--;
    bury({ key, slot, rev: alone ? 0 : h.rev, ...(h.id && !alone ? { id: h.id } : {}), sent: h.sent && !alone, tries: h.tries ?? [], born: h.born ?? tick(), on: now(), at: h.at, about: h.about, save: h.save });
  };
  /** Not shown as done until it's written down. */
  const settled = async () => { await soon(Promise.allSettled([...writing]), patience).catch(() => {}); tell(); };
  const copyOf = (s: S): S => JSON.parse(JSON.stringify(s)) as S;

  return {
    ready, view, sync, flush,
    free: async () => { await ready; return free(); },
    trouble: (): Trouble => (clashes.size ? 'clash' : failed.size ? 'disk' : null),
    /** False when what's being played is being kept nowhere: not on the phone, and not on the account. */
    safe: () => !failed.size || reached,
    clashed: (slot: number) => clashes.has(slot),
    watch: (w: () => void) => { watchers.add(w); return () => void watchers.delete(w); },
    unsent: () => [...held.values()].some((h) => !h.sent) || [...gone.values()].some((g) => g.rev || g.tries?.length),
    /** Kept on the phone at once, and sent to the account a couple of seconds later. */
    store(slot: number, save: S, about: string, now_ = false) {
      const h = held.get(slot);
      keep(slot, { ...h, rev: h?.rev ?? 0, sent: false, at: later(h?.at ?? 0), about, save });
      if (waiting && waiting !== slot) void flush();
      waiting = slot;
      if (now_) void flush();
      else timer ??= setTimeout(() => void flush(), 2500);
    },
    /** Opens a game, from whichever is further on: this phone or the account. A poor connection doesn't hold it up. */
    async open(slot: number): Promise<{ save: S; clash: boolean }> {
      playing = slot;
      opened = false;
      await ready;
      await read().catch(() => {});
      if (held.has(slot)) {
        await soon(turn(async () => {
          const h = held.get(slot);
          if (!h || !h.sent) return send(slot);
          await list();
          const r = liveAt(slot);
          if (r && (r.rev !== h.rev || (h.id && r.id !== h.id))) await pull(slot);
        }), 5000).catch(() => {});
      }
      const h = await need(slot);
      // From here on, a newer one that turns up late is a clash to ask about.
      if (playing === slot) opened = true;
      return { save: h.save, clash: clashes.has(slot) };
    },
    /** Out of that game: anything that had to wait can be sorted out now. */
    close(slot: number) { if (playing === slot) { playing = 0; opened = false; } },
    /** Two phones have both played on. Keep one: this phone's, or the account's. */
    async settle(slot: number, mine: boolean): Promise<S> {
      return turn(async () => {
        const t = await there(slot);
        const h = held.get(slot)!;
        clashes.delete(slot);
        const { id: _, ...rest } = h;
        // The one not chosen can still be brought back for 30 days, whichever it is.
        if (mine && t) entomb(slot, { rev: 0, sent: false, at: t.at, about: liveAt(slot)?.about ?? h.about, save: { ...t.data, name: t.name } }, true);
        if (mine || !t) keep(slot, { ...rest, ...(t?.id ? { id: t.id } : {}), rev: t?.rev ?? 0, sent: false, at: later(h.at) });
        else {
          if (!h.sent) entomb(slot, { ...h, tries: [] }, true);
          keep(slot, { ...(t.id ? { id: t.id } : {}), rev: t.rev, sent: true, at: t.at, about: h.about, save: { ...t.data, name: t.name } });
        }
        tell();
        if (mine) { waiting = slot; setTimeout(() => void flush()); }
        return held.get(slot)!.save;
      });
    },
    async remove(slot: number) {
      const h = await need(slot);
      if (waiting === slot) { clearTimeout(timer); timer = undefined; waiting = 0; }
      // One on its way back from the account's deleted games is still there; what was played since stays here.
      entomb(slot, h, !!h.back || slot > SLOTS || !h.rev);
      drop(slot);
      await settled();
    },
    async rename(slot: number, name: string) {
      const h = await need(slot);
      keep(slot, { ...h, sent: false, at: later(h.at), save: { ...h.save, name } });
      await settled();
    },
    async copy(slot: number, to: number) {
      const h = await need(slot);
      if (held.has(to)) throw new Refused('That slot isn’t free.', 409);
      const save = copyOf(h.save);
      keep(to, { rev: 0, sent: false, at: now(), about: h.about, save: { ...save, name: `${save.name.slice(0, 34)} copy` } });
      await settled();
    },
    async restore(key: number, to: number) {
      await ready;
      await turn(async () => {
        const g = gone.get(key);
        const place = () => { const s = held.has(to) || liveAt(to) ? free() : to; if (!s) throw new Refused('There’s no free slot for it.', 409); return s; };
        if (g) {
          const { key: _, slot, on: __, ...game } = g;
          if (g.rev && !held.has(slot)) keep(slot, game);
          else { const { id: ___, ...rest } = game; keep(place(), { ...rest, rev: 0, sent: false, born: tick() }); }
          // What the account is still to be told to delete stays on the list until it has been.
          if (!g.rev || held.get(slot)?.born === g.born) dig(key);
          return;
        }
        const r = rows.find((x) => x.id === key);
        if (!r) throw new Refused('That one isn’t there any more.', 404);
        if (!bin.has(key)) { const t = await ask<There<S>>(`saves/deleted/${key}`, { wait: 30_000 }); bin.set(key, { ...t.data, name: t.name }); }
        keep(place(), { rev: r.rev, sent: false, back: key, at: now(), about: r.about, save: copyOf(bin.get(key)!) });
      });
      await settled();
    },
  };
}
