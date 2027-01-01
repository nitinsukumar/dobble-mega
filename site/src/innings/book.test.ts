import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Db } from '../../../server/db.ts';
import { buildServer } from '../../../server/index.ts';
import { saveBook, type Ask } from './book.ts';
import type { Disk } from './disk.ts';
import { Refused } from './refused.ts';

interface Game { name: string; n: number; stamp?: string }
/** One account on the real server, and as many phones as it takes. */
function setup() {
  const db = new Db(':memory:');
  db.seedAdmin('Host', 'host-code-1234');
  const { user, token } = db.signIn('Host', 'host-code-1234')!;
  const app = buildServer(db, { innings: { library: '/nowhere' } });
  let clock = 1_000;
  const phone = () => {
    const kept = new Map<string, unknown>();
    const net = { on: true, /** the next answer never arrives */ lose: false, hook: null as null | ((path: string, method: string) => Promise<unknown>) };
    const fault = { /** nothing more gets written, as if the app had been closed */ dead: false, /** there's no room */ full: false, /** it can't be read */ mute: false, del: null as null | (() => void) };
    let count = 0;
    const tabs = { lock: <T>(what: () => Promise<T>) => what(), count: () => count, wrote: () => ++count };
    const disk: Disk = {
      all: async (s) => { if (fault.mute) throw new Error('mute'); return [...kept].filter(([k]) => k.startsWith(s)).map(([k, v]) => [k, structuredClone(v)] as [string, unknown]); },
      get: async (k) => kept.get(k), put: async (k, v) => { if (fault.full) throw new Error('full'); if (!fault.dead) kept.set(k, structuredClone(v)); },
      del: async (k) => { if (!fault.dead) kept.delete(k); fault.del?.(); },
    };
    const ask: Ask = async <T>(path: string, o: { method?: string; body?: unknown } = {}) => {
      if (!net.on) throw new Refused('offline', 0);
      await net.hook?.(path, o.method ?? 'GET');
      const r = await app.inject({ method: (o.method ?? 'GET') as 'GET', url: `/innings/api/${path}`, headers: { authorization: `Bearer ${token}` }, ...(o.body ? { payload: o.body as object } : {}) });
      if (net.lose && o.method) { net.lose = false; throw new Refused('lost', 0); }
      if (r.statusCode !== 200) throw new Refused('no', r.statusCode);
      return r.json() as T;
    };
    /** As if the page had been closed and opened again. */
    const start = () => saveBook<Game>(user.id, disk, ask, () => ++clock, tabs);
    return { net, kept, fault, start };
  };
  const there = () => db.inningsSaves(user.id).filter((s) => !s.deleted).map((s) => [s.slot, s.name, (JSON.parse(db.inningsSave(user.id, s.slot)!.data) as Game).n]);
  return { db, user, app, phone, there };
}
const names = (b: { view(): { slot: number; name: string; deleted: number | null }[] }, deleted = false) => b.view().filter((r) => !!r.deleted === deleted).map((r) => `${r.slot} ${r.name}`);

test('a game started, played and renamed offline reaches the account when there’s a connection', async () => {
  const { phone, there, app } = setup();
  const p = phone();
  p.net.on = false;
  let a = p.start();
  const slot = (await a.free())!;
  a.store(slot, { name: 'Asha', n: 1 }, 'Just started', true);
  a.store(slot, { name: 'Asha', n: 2 }, 'Over 3');
  await a.flush();
  await a.rename(slot, 'Asha Rao');
  a = p.start(); // closed and opened, still with no connection
  assert.equal(await a.sync(), false);
  assert.deepEqual(names(a), ['1 Asha Rao']);
  assert.equal((await a.open(slot)).save.n, 2);
  a.close(slot);
  assert.deepEqual(there(), []);
  p.net.on = true;
  assert.equal(await a.sync(), true);
  assert.deepEqual(there(), [[1, 'Asha Rao', 2]]);
  assert.equal(a.unsent(), false);
  await app.close();
});

test('every saved game is on the phone before it’s needed, deleted ones too', async () => {
  const { phone, app, there } = setup();
  const [p, q] = [phone(), phone()];
  const [a, b] = [p.start(), q.start()];
  await a.ready;
  for (const n of [1, 2]) a.store(n, { name: `G${n}`, n }, '');
  await a.sync();
  await a.remove(2);
  await a.sync();
  assert.equal(await b.sync(), true);
  q.net.on = false;
  const c = q.start();
  await c.ready;
  assert.equal((await c.open(1)).save.n, 1);
  c.close(1);
  const old = c.view().find((r) => r.deleted)!;
  await c.restore(old.id, 3);
  assert.deepEqual(names(c), ['1 G1', '3 G2']);
  assert.deepEqual(names(c, true), [], 'not still in the deleted ones');
  c.store(3, { name: 'G2', n: 22 }, 'played on');
  q.net.on = true;
  await c.sync();
  assert.deepEqual(there(), [[1, 'G1', 1], [3, 'G2', 22]]);
  await a.sync();
  assert.deepEqual(names(a), ['1 G1', '3 G2']);
  assert.deepEqual(names(a, true), []);
  await app.close();
});

test('two phones each start a game offline: both are kept', async () => {
  const { phone, there, app } = setup();
  const [p, q] = [phone(), phone()];
  const [a, b] = [p.start(), q.start()];
  await Promise.all([a.ready, b.ready]);
  a.store(1, { name: 'On A', n: 1 }, '');
  b.store(1, { name: 'On B', n: 2 }, '');
  await a.sync();
  await b.sync();
  assert.deepEqual(there(), [[1, 'On A', 1], [2, 'On B', 2]]);
  assert.deepEqual(names(b), ['1 On A', '2 On B']);
  assert.equal(b.trouble(), null);
  await app.close();
});

test('a game being played isn’t moved until it’s left', async () => {
  const { phone, there, app } = setup();
  const [a, b] = [phone().start(), phone().start()];
  await Promise.all([a.ready, b.ready]);
  b.store(1, { name: 'On B', n: 2 }, '');
  a.store(1, { name: 'On A', n: 1 }, '');
  await a.sync();
  assert.equal((await b.open(1)).save.name, 'On B');
  await b.sync();
  b.store(1, { name: 'On B', n: 3 }, '');
  assert.deepEqual(names(b), ['1 On B']);
  b.close(1);
  await b.sync();
  assert.deepEqual(there(), [[1, 'On A', 1], [2, 'On B', 3]]);
  await app.close();
});

test('with all five places taken, a game made offline waits on the phone for room', async () => {
  const { phone, there, app } = setup();
  const [a, b] = [phone().start(), phone().start()];
  await Promise.all([a.ready, b.ready]);
  for (let n = 1; n <= 5; n++) a.store(n, { name: `G${n}`, n }, '');
  b.store(1, { name: 'Extra', n: 9 }, '');
  await a.sync();
  await b.sync();
  assert.equal(there().length, 5);
  const extra = b.view().find((r) => r.name === 'Extra')!;
  assert.ok(extra.spare && extra.slot > 5);
  assert.equal((await b.open(extra.slot)).save.n, 9, 'and can still be played');
  b.store(extra.slot, { name: 'Extra', n: 10 }, '');
  b.close(extra.slot);
  await b.remove(4);
  await b.sync();
  assert.ok(there().some(([slot, name, n]) => slot === 4 && name === 'Extra' && n === 10), JSON.stringify(there()));
  assert.ok(!b.view().some((r) => r.spare));
  await app.close();
});

test('the same game played on two phones asks which to keep, and never loses either by itself', async () => {
  const { phone, there, app } = setup();
  const [p, q] = [phone(), phone()];
  const [a, b] = [p.start(), q.start()];
  await a.ready;
  a.store(1, { name: 'Same', n: 1 }, '');
  await a.sync();
  await b.sync();
  q.net.on = false;
  b.store(1, { name: 'Same', n: 50 }, '');
  a.store(1, { name: 'Same', n: 2 }, '');
  await a.sync();
  q.net.on = true;
  await b.sync();
  assert.equal(b.trouble(), 'clash');
  assert.deepEqual(there(), [[1, 'Same', 2]]);
  const o = await b.open(1);
  assert.deepEqual([o.clash, o.save.n], [true, 50]);
  q.net.on = false;
  await assert.rejects(b.settle(1, true));
  assert.equal((await b.open(1)).save.n, 50, 'nothing lost by asking with no connection');
  q.net.on = true;
  await b.settle(1, true);
  await b.flush();
  b.close(1);
  await b.sync();
  assert.deepEqual(there(), [[1, 'Same', 50]]);
  await a.sync();
  assert.equal((await a.open(1)).save.n, 50);
  await app.close();
});

test('deleting offline: done on the account later, unless the game has been played further somewhere else', async () => {
  const { phone, there, app } = setup();
  const [p, q] = [phone(), phone()];
  const [a, b] = [p.start(), q.start()];
  await a.ready;
  for (const n of [1, 2, 3]) a.store(n, { name: `G${n}`, n }, '');
  await a.sync();
  await b.sync();
  q.net.on = false;
  for (const n of [1, 2, 3]) await b.remove(n);
  assert.deepEqual(names(b), []);
  b.store(1, { name: 'New', n: 7 }, '');
  const third = b.view().find((r) => r.name === 'G3')!;
  await b.restore(third.id, 2);
  assert.deepEqual(names(b), ['1 New', '3 G3'], 'changed their mind: it goes back where it was');
  a.store(2, { name: 'G2', n: 222 }, '');
  await a.sync();
  q.net.on = true;
  const c = q.start();
  await c.sync();
  assert.deepEqual(there(), [[1, 'New', 7], [2, 'G2', 222], [3, 'G3', 3]]);
  assert.deepEqual(names(c), ['1 New', '2 G2', '3 G3']);
  assert.deepEqual(names(c, true), ['1 G1']);
  await app.close();
});

test('what was played just before deleting comes back with it', async () => {
  const { phone, app, there } = setup();
  const p = phone();
  const a = p.start();
  await a.ready;
  a.store(1, { name: 'G', n: 1 }, '');
  await a.sync();
  p.net.on = false;
  a.store(1, { name: 'G', n: 2 }, '');
  await a.remove(1);
  p.net.on = true;
  await a.sync();
  assert.deepEqual(there(), []);
  await a.restore(a.view().find((r) => r.deleted)!.id, 1);
  await a.sync();
  assert.deepEqual(there(), [[1, 'G', 2]]);
  await app.close();
});

test('an answer that never arrives doesn’t make a clash or a second copy', async () => {
  const { phone, app, there } = setup();
  const p = phone();
  const a = p.start();
  await a.ready;
  p.net.lose = true;
  a.store(1, { name: 'G', n: 1 }, '');
  assert.equal(await a.sync(), false);
  a.store(1, { name: 'G', n: 2 }, '');
  await a.sync();
  p.net.lose = true;
  a.store(1, { name: 'G', n: 3 }, '');
  await a.sync();
  await a.sync();
  assert.equal(a.trouble(), null);
  await a.copy(1, 2);
  await a.sync();
  assert.deepEqual(there(), [[1, 'G', 3], [2, 'G copy', 3]]);
  p.net.lose = true;
  await a.remove(2);
  await a.sync();
  await a.sync();
  await a.restore(a.view().find((r) => r.deleted)!.id, 4);
  p.net.lose = true;
  await a.sync();
  await a.sync();
  assert.deepEqual(there(), [[1, 'G', 3], [4, 'G copy', 3]]);
  await app.close();
});

test('deleted on another phone: gone here too, unless it’s been played on here', async () => {
  const { phone, app, there } = setup();
  const [p, q] = [phone(), phone()];
  const [a, b] = [p.start(), q.start()];
  await a.ready;
  for (const n of [1, 2]) a.store(n, { name: `G${n}`, n }, '');
  await a.sync();
  await b.sync();
  q.net.on = false;
  b.store(2, { name: 'G2', n: 20 }, '');
  await a.remove(1);
  await a.remove(2);
  await a.sync();
  q.net.on = true;
  await b.sync();
  assert.deepEqual(names(b), ['2 G2']);
  assert.deepEqual(there(), [[2, 'G2', 20]]);
  await app.close();
});

test('someone who’s no longer let in keeps what’s on the phone, and is told', async () => {
  const { phone, app, db, user } = setup();
  const a = phone().start();
  await a.ready;
  a.store(1, { name: 'G', n: 1 }, '');
  db.sql.prepare('UPDATE users SET is_admin = 0 WHERE id = ?').run(user.id);
  await assert.rejects(a.sync(), (e: Refused) => e.status === 403);
  assert.deepEqual(names(a), ['1 G']);
  await app.close();
});

// ---------- ways a game could have been lost ----------
const pair = async () => {
  const s = setup();
  const [p, q] = [s.phone(), s.phone()];
  const [a, b] = [p.start(), q.start()];
  await Promise.all([a.ready, b.ready]);
  return { ...s, p, q, a, b };
};

test('a newer version that arrives after the game is open is asked about, not written over', async () => {
  const { a, b, q, there, app } = await pair();
  a.store(1, { name: 'G', n: 1 }, '');
  await a.sync();
  await b.sync();
  a.store(1, { name: 'G', n: 100 }, '');
  await a.sync();
  q.net.hook = async (path) => { if (path === 'saves/1') await new Promise((ok) => setTimeout(ok, 5300)); };
  const o = await b.open(1);
  await new Promise((ok) => setTimeout(ok, 600));
  q.net.hook = null;
  b.store(1, { ...o.save, n: 2 }, '');
  await b.flush();
  assert.equal(b.trouble(), 'clash');
  assert.deepEqual(there(), [[1, 'G', 100]]);
  await b.settle(1, false);
  assert.equal((await b.open(1)).save.n, 100);
  assert.deepEqual(names(b, true), ['1 G'], 'and the one not chosen can be brought back');
  await app.close();
});

test('a tunnel: an answer lost, then play carries on offline', async () => {
  for (const started of [true, false]) {
    const { a, p, there, app } = await pair();
    if (started) { a.store(1, { name: 'G', n: 1 }, ''); await a.sync(); }
    p.net.lose = true;
    a.store(1, { name: 'G', n: 2 }, '');
    await a.flush();
    p.net.on = false;
    for (const n of [3, 4, 5]) { a.store(1, { name: 'G', n }, ''); await a.flush(); }
    p.net.on = true;
    const c = p.start();
    await c.sync();
    assert.equal(c.trouble(), null);
    assert.deepEqual(there(), [[1, 'G', 5]]);
    await app.close();
  }
});

test('a different game in the same slot is never mistaken for this one', async () => {
  for (const played of [false, true]) {
    const { a, b, q, there, app } = await pair();
    a.store(1, { name: 'Old', n: 1 }, '');
    await a.sync();
    await b.sync();
    q.net.on = false;
    if (played) b.store(1, { name: 'Old', n: 5 }, '');
    await a.remove(1);
    await a.sync();
    a.store(1, { name: 'New', n: 77 }, '');
    await a.sync();
    q.net.on = true;
    await b.sync();
    assert.equal((await b.open(1)).save.name, 'New');
    assert.deepEqual(there(), played ? [[1, 'New', 77], [2, 'Old', 5]] : [[1, 'New', 77]]);
    await app.close();
  }
});

test('deleting one offline never deletes another that took its place', async () => {
  const { a, b, q, there, app } = await pair();
  a.store(1, { name: 'Old', n: 1 }, '');
  await a.sync();
  await b.sync();
  q.net.on = false;
  await b.remove(1);
  await a.remove(1);
  await a.sync();
  a.store(1, { name: 'New', n: 77 }, '');
  await a.sync();
  q.net.on = true;
  await b.sync();
  assert.deepEqual(there(), [[1, 'New', 77]]);
  await app.close();
});

test('deleting at any moment of a sync leaves it deleted, and everything else working', async () => {
  for (const what of ['new', 'known', 'back'] as const) for (let when = 1; when <= 8; when++) {
    const { a, b, q, there, app } = await pair();
    a.store(1, { name: 'A', n: 1 }, '');
    await a.sync();
    if (what === 'new') b.store(1, { name: 'B', n: 2 }, '');
    else {
      b.store(2, { name: 'B', n: 1 }, '');
      await b.sync();
      if (what === 'known') b.store(2, { name: 'B', n: 2 }, '');
      else { await b.remove(2); await b.sync(); await b.restore(b.view().find((r) => r.deleted)!.id, 2); }
    }
    let n = 0;
    q.net.hook = async () => { const r = ++n === when && b.view().find((x) => x.name === 'B' && !x.deleted); if (r) await b.remove(r.slot); };
    await b.sync();
    q.net.hook = null;
    await b.sync();
    await b.sync();
    const c = q.start();
    await c.ready;
    if (n >= when) {
      assert.deepEqual(names(c), ['1 A'], `${what} at ${when}`);
      assert.deepEqual(there(), [[1, 'A', 1]], `${what} at ${when}`);
      assert.ok(names(c, true).some((x) => x.endsWith(' B')), `${what} at ${when}: can come back`);
    }
    await app.close();
  }
});

test('deleted with play the account hasn’t had, while another phone played on: both can be had', async () => {
  const { a, b, q, there, app } = await pair();
  a.store(1, { name: 'G', n: 1 }, '');
  await a.sync();
  await b.sync();
  q.net.on = false;
  b.store(1, { name: 'G', n: 500 }, '');
  await b.remove(1);
  a.store(1, { name: 'G', n: 2 }, '');
  await a.sync();
  q.net.on = true;
  await b.sync();
  assert.deepEqual(there(), [[1, 'G', 2]]);
  await b.restore(b.view().find((r) => r.deleted)!.id, 2);
  await b.sync();
  assert.deepEqual(there(), [[1, 'G', 2], [2, 'G', 500]]);
  await app.close();
});

test('a delete whose answer is lost still ends up deleted', async () => {
  for (const known of [true, false]) {
    const { a, p, there, app } = await pair();
    if (known) { a.store(1, { name: 'G', n: 1 }, ''); await a.sync(); p.net.on = false; }
    else p.net.lose = true;
    a.store(1, { name: 'G', n: 2 }, '');
    await a.flush();
    await a.remove(1);
    p.net.on = true;
    p.net.lose = known;
    for (let k = 0; k < 3; k++) await a.sync();
    assert.deepEqual(there(), []);
    assert.deepEqual(names(a), []);
    assert.equal(names(a, true).length, 1);
    await app.close();
  }
});

test('two tabs: the one that’s behind doesn’t win', async () => {
  const { a, p, app, there } = await pair();
  a.store(1, { name: 'G', n: 1 }, '');
  await a.sync();
  p.net.on = false;
  a.store(1, { name: 'G', n: 2 }, '');
  const b = p.start();
  const o = await b.open(1);
  b.store(1, { ...o.save, n: 50 }, '');
  await b.flush();
  b.close(1);
  assert.equal((await a.open(1)).save.n, 50);
  a.close(1);
  p.net.on = true;
  await a.sync();
  assert.deepEqual(there(), [[1, 'G', 50]]);
  await b.remove(1);
  await b.sync();
  await a.sync();
  assert.deepEqual(names(a), []);
  await app.close();
});

test('closed halfway through moving a game: it’s still there, once', async () => {
  const { a, b, q, there, app } = await pair();
  a.store(1, { name: 'A', n: 1 }, '');
  await a.sync();
  b.store(1, { name: 'B', n: 2 }, '');
  q.net.hook = async (path, method) => { if (method === 'PUT' && path === 'saves/2') { q.net.on = false; throw new Refused('gone', 0); } };
  q.fault.del = () => { q.fault.dead = true; };
  await b.sync();
  Object.assign(q.fault, { dead: false, del: null });
  Object.assign(q.net, { on: true, hook: null });
  const c = q.start();
  await c.sync();
  assert.deepEqual(there(), [[1, 'A', 1], [2, 'B', 2]]);
  await app.close();
});

test('a phone that won’t keep anything says so, and one that answers late loses nothing', async () => {
  const { a, p, app, there } = await pair();
  a.store(1, { name: 'Kept', n: 1 }, '');
  p.net.on = false;
  p.fault.full = true;
  a.store(2, { name: 'Not kept', n: 1 }, '');
  await a.flush();
  await new Promise((ok) => setTimeout(ok));
  assert.equal(a.trouble(), 'disk');
  assert.equal(a.safe(), false);
  p.fault.full = false;
  a.store(2, { name: 'Kept now', n: 2 }, '');
  await new Promise((ok) => setTimeout(ok));
  assert.equal(a.trouble(), null);
  p.fault.mute = true;
  const b = p.start();
  await b.ready;
  b.store(1, { name: 'Started blind', n: 9 }, '');
  p.fault.mute = false;
  p.net.on = true;
  await b.sync();
  assert.deepEqual(there().map((x) => x[1]).sort(), ['Kept', 'Kept now', 'Started blind']);
  await app.close();
});

/** Anything at all, in any order, on two phones with a terrible connection. */
async function muddle(seed: number, steps: number) {
  let r = seed;
  const random = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 2 ** 32; };
  const any = <T>(l: T[]): T | undefined => l[Math.floor(random() * l.length)];
  const s = setup();
  const phones = [s.phone(), s.phone()].map((p) => ({ p, b: p.start(), open: 0, save: null as Game | null }));
  let n = 0;
  /** every bit of play, until something further on has grown from it */
  const ends = new Map<number, string>();
  const log: string[] = [];
  for (const x of phones) {
    await x.b.ready;
    x.p.net.hook = async () => {
      const k = random();
      if (k < 0.04) { x.p.net.on = false; throw new Refused('cut off', 0); }
      if (k < 0.1) x.p.net.lose = true;
      // Something else happens while that's on its way.
      if (k > 0.9) { const row = any(x.b.view().filter((v) => !v.deleted && v.slot !== x.open)); if (row) { log.push(`mid-sync delete ${row.slot} ${row.name}`); void x.b.remove(row.slot).catch(() => {}); } }
      if (k > 0.85 && k < 0.9 && x.open && x.save) play(x);
    };
  }
  const play = (x: (typeof phones)[0]) => {
    const was = x.save!.n;
    x.save = { ...x.save!, n: ++n };
    ends.delete(was);
    ends.set(n, `phone ${phones.indexOf(x)} slot ${x.open} from ${was}`);
    x.b.store(x.open, x.save, '');
    log.push(`${phones.indexOf(x)} play ${was} -> ${n} in ${x.open}`);
  };
  for (let k = 0; k < steps; k++) {
    const x = any(phones)!;
    const who = phones.indexOf(x);
    const live = x.b.view().filter((v) => !v.deleted);
    const what = random();
    if (what < 0.12) { x.p.net.on = !x.p.net.on; log.push(`${who} net ${x.p.net.on}`); }
    else if (what < 0.5 && x.open) { if (!x.b.clashed(x.open)) play(x); }
    else if (what < 0.6) { const slot = x.open ? 0 : any(live)?.slot; if (slot) { const o = await x.b.open(slot).catch(() => null); if (o) { x.open = slot; x.save = structuredClone(o.save); log.push(`${who} open ${slot} at ${o.save.n}${o.clash ? ' clash' : ''}`); } else x.b.close(slot); } }
    else if (what < 0.68 && x.open) { x.b.close(x.open); x.open = 0; log.push(`${who} close`); }
    else if (what < 0.73 && !x.open) { const slot = await x.b.free(); if (slot) { ends.set(++n, `phone ${who} new`); x.b.store(slot, { name: `G${n}`, n }, ''); log.push(`${who} new ${n} in ${slot}`); } }
    else if (what < 0.78) { const v = any(live.filter((y) => y.slot !== x.open)); if (v) { await x.b.remove(v.slot).catch(() => {}); log.push(`${who} delete ${v.slot} ${v.name}`); } }
    else if (what < 0.83) { const v = any(x.b.view().filter((y) => y.deleted)); const to = await x.b.free(); if (v && to) { await x.b.restore(v.id, to).catch(() => {}); log.push(`${who} restore ${v.name}`); } }
    else if (what < 0.86) { await x.b.flush(); if (x.open) x.b.close(x.open); x.open = 0; await new Promise((ok) => setTimeout(ok)); x.b = x.p.start(); await x.b.ready; log.push(`${who} reopened`); }
    else if (what < 0.9 && x.open && x.b.clashed(x.open)) { const save = await x.b.settle(x.open, random() < 0.5).catch(() => null); if (save) { x.save = structuredClone(save); log.push(`${who} settled at ${save.n}`); } }
    else { await x.b.sync(); log.push(`${who} sync`); }
  }
  for (const x of phones) { x.p.net.hook = null; x.p.net.lose = false; x.p.net.on = true; if (x.open) x.b.close(x.open); x.open = 0; }
  for (let k = 0; k < 3; k++) for (const x of phones) await x.b.sync();
  for (const x of phones) { await new Promise((ok) => setTimeout(ok)); x.b.view(); }
  const found = new Set<number>(s.db.sql.prepare('SELECT data FROM innings_saves').all().map((v) => (JSON.parse((v as { data: string }).data) as Game).n));
  for (const x of phones) for (const [key, v] of x.p.kept) if (/held|gone/.test(key)) found.add((v as { save: Game }).save.n);
  const lost = [...ends].filter(([k]) => !found.has(k));
  await s.app.close();
  return { lost, log };
}
test('whatever two phones do, and however bad the connection, no play is ever lost', async () => {
  for (let seed = 1; seed <= 120; seed++) {
    const { lost, log } = await muddle(seed, 120);
    assert.deepEqual(lost, [], `seed ${seed}:\n${log.slice(-60).join('\n')}`);
  }
});

test('two phones whose clocks are behind the account’s never take each other’s play for their own', async () => {
  const { a, b, p, q, there, app } = await pair();
  a.store(1, { name: 'G', n: 1 }, '');
  await a.sync();
  await b.sync();
  // Both now count on from the account's time, which is later than either of theirs.
  await a.open(1);
  await b.open(1);
  b.store(1, { name: 'G', n: 50 }, '');
  p.net.on = false;
  a.store(1, { name: 'G', n: 2 }, '');
  q.net.on = false;
  await b.flush();
  p.net.on = true;
  await a.sync();
  q.net.on = true;
  await b.sync();
  assert.equal(b.trouble(), 'clash');
  assert.deepEqual(there(), [[1, 'G', 2]]);
  await app.close();
});
