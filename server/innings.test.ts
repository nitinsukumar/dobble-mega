import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildServer } from './index.ts';
import { Db } from './db.ts';

/** Two made-up players, in the shape scripts/cricket/4-library.py writes. */
function library(): string {
  const file = join(mkdtempSync(join(tmpdir(), 'innings-')), 'library.db');
  const d = new DatabaseSync(file);
  d.exec(`create table player(id text primary key, name text, sort text, full_name text, born text, country text, birth_place text, hand text, arm text, bowls text, role text, height int, first int, last int, debut int, best int, source text, career text, clubs text);
    create table rating(player text, year int, format text, bat int, bowl int, avg real, sr real, bavg real, econ real, guess int, load real);
    create table season(player text, year int, format text, level text, matches int, innings int, outs int, runs int, balls int, fours int, sixes int, bowled int, cost int, wickets int, fives int, caught int, stumped int);
    create table split(player text, format text, side text, what text, balls int, runs int, outs int, dots int);
    create table squad(team text, level text, year int, format text, player text, matches int, sure int);
    create table place(player text, format text, place real);
    create table about(key text, value text);
    insert into about values ('matches', '2'), ('upto', '2026-12-21');
    insert into player values ('a', 'Ada Opener', 'ada opener', null, '1990-01-01', 'Northland', null, 'L', null, null, 'batter', 180, 2010, 2020, 2010, 90, 'both', '{}', '[]');
    insert into player values ('b', 'Bo Quick', 'bo quick', null, '1991-01-01', 'Southland', null, 'R', 'R', 'fast', 'bowler', null, 2011, 2020, 2011, 80, 'both', '{}', '[]');
    insert into rating values ('a', 2015, 'odi', 90, 5, 50, 95, 40, 6, 0, 0), ('b', 2015, 'odi', 12, 80, 9, 70, 24, 4.5, 0, 55);
    insert into season values ('a', 2015, 'odi', 'international', 2, 2, 1, 120, 110, 9, 2, 0, 0, 0, 0, 1, 0);
    insert into split values ('a', 'odi', 'out', 'bowled', 0, 0, 6, 0), ('a', 'test', 'out', 'bowled', 0, 0, 3, 0), ('a', 'odi', 'out', 'caught and bowled', 0, 0, 1, 0), ('a', 'odi', 'out', 'caught', 0, 0, 4, 0), ('a', 'odi', 'out', 'run out', 0, 0, 2, 0);
    insert into squad values ('Northland', 'international', 2015, 'odi', 'a', 2, 1);`);
  d.close();
  return file;
}

function setup(file = library()) {
  const db = new Db(':memory:');
  db.seedAdmin('Host', 'host-code-1234');
  const host = db.signIn('Host', 'host-code-1234')!;
  const guest = db.createUser('Guest', db.createInvite(host.user.id, '').code) as { user: { id: number }; token: string };
  const app = buildServer(db, { innings: { library: file } });
  const get = async (url: string, token?: string) => {
    const r = await app.inject({ url, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { code: r.statusCode, body: r.json(), cache: r.headers['cache-control'] };
  };
  const post = (url: string, token: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: { authorization: `Bearer ${token}` } });
  return { app, db, host, guest, get, post };
}

test('only the host and people the host lets in can read the library', async () => {
  const { app, host, guest, get, post } = setup();
  const urls = ['about', 'players', 'players/a', 'teams?year=2015', 'squad?team=Northland&year=2015'].map((u) => `/innings/api/${u}`);
  for (const u of urls) {
    assert.equal((await get(u)).code, 401, u);
    assert.equal((await get(u, guest.token)).code, 403, u);
    assert.equal((await get(u, host.token)).code, 200, u);
  }
  const allow = `/glint/api/admin/members/${guest.user.id}/innings`;
  assert.equal((await post(allow, guest.token, { allowed: true })).statusCode, 403, 'guests can’t let themselves in');
  assert.equal((await get(urls[0]!, guest.token)).code, 403);
  assert.equal((await post(allow, host.token, { allowed: true })).statusCode, 200);
  assert.equal((await get(urls[0]!, guest.token)).code, 200);
  await post(allow, host.token, { allowed: false });
  assert.equal((await get(urls[0]!, guest.token)).code, 403, 'and it can be taken back');
  await app.close();
});

test('finds players by name, by year and by trade', async () => {
  const { app, host, get } = setup();
  const names = async (q: string) => ((await get(`/innings/api/players?${q}`, host.token)).body.rows as { name: string }[]).map((r) => r.name);
  assert.deepEqual(await names('year=2015&format=odi&sort=bat'), ['Ada Opener', 'Bo Quick']);
  assert.deepEqual(await names('year=2015&format=odi&sort=bowl'), ['Bo Quick', 'Ada Opener']);
  assert.deepEqual(await names('year=2015&format=t20'), []);
  assert.deepEqual(await names('q=QUI&year=2001'), ['Bo Quick'], 'a name finds them in any year');
  assert.deepEqual(await names(`q=${encodeURIComponent("%' OR 1=1 --")}`), [], 'odd characters are only text');
  assert.deepEqual(await names('year=2015&format=odi&country=Southland'), ['Bo Quick']);
  const { body, cache } = await get('/innings/api/players/a', host.token);
  assert.equal(body.seasons[0].runs, 120);
  assert.equal(body.teams[0].team, 'Northland');
  assert.deepEqual(body.career, {});
  assert.match(String(cache), /no-store/);
  assert.equal((await get('/innings/api/players/nobody', host.token)).code, 404);
  await app.close();
});

test('says so when the library isn’t there', async () => {
  const { app, host, get } = setup('/nowhere/library.db');
  assert.equal((await get('/innings/api/about', host.token)).code, 503);
  await app.close();
});

test('saved games: five slots each, no overwriting a newer one, and a deleted one comes back', async () => {
  const { app, db, host, guest } = setup();
  const call = async (method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, token = host.token) => {
    const r = await app.inject({ method, url: `/innings/api/saves${url}`, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
    return { code: r.statusCode, body: r.json() };
  };
  const put = (slot: number, base: number, data: object, name = 'Mine') => call('PUT', `/${slot}`, { base, name, about: 'Over 3', data });
  assert.equal((await call('GET', '', undefined, guest.token)).code, 403);
  assert.equal((await put(1, 0, { n: 1 })).body.rev, 1);
  assert.equal((await put(1, 1, { n: 2 })).body.rev, 2);
  assert.equal((await put(1, 1, { n: 'old phone' })).code, 409);
  assert.deepEqual((await call('GET', '/1')).body.data, { n: 2 });
  assert.equal((await put(6, 0, { n: 1 })).code, 400);
  assert.equal((await put(0, 0, { n: 1 })).code, 400);
  assert.equal((await call('PATCH', '/1', { name: '  Kohli   2008 ' })).code, 200);
  assert.equal((await call('POST', '/1/copy', { to: 3 })).code, 200);
  assert.equal((await call('POST', '/1/copy', { to: 3 })).code, 409);
  assert.deepEqual((await call('GET', '')).body.saves.map((s: { slot: number; name: string }) => [s.slot, s.name]), [[1, 'Kohli 2008'], [3, 'Kohli 2008 copy']]);
  assert.equal((await call('DELETE', '/1')).code, 200);
  assert.equal((await call('GET', '/1')).code, 404);
  const fresh = (await put(1, 0, { n: 'new' })).body;
  assert.equal(fresh.rev, 1);
  assert.equal((await call('PUT', '/1', { base: 1, id: fresh.id + 100, name: 'Mine', about: '', data: { n: 'another game' } })).code, 409, 'a different game is there now');
  assert.equal((await call('DELETE', `/1?id=${fresh.id + 100}`)).code, 409);
  assert.equal((await call('DELETE', `/1?id=${fresh.id}&rev=9`)).code, 409);
  const gone = (await call('GET', '')).body.saves.find((s: { deleted: number | null }) => s.deleted);
  assert.equal((await call('POST', '/restore', { id: gone.id, to: 1 })).code, 409, 'not over the top of another');
  db.setInnings(guest.user.id, true);
  assert.equal((await call('POST', '/restore', { id: gone.id, to: 2 }, guest.token)).code, 409, 'not someone else’s');
  assert.equal((await call('POST', '/restore', { id: gone.id, to: 2 })).code, 200);
  assert.deepEqual((await call('GET', '/2')).body.data, { n: 2 });
  await call('DELETE', '/2');
  assert.equal(db.inningsSaves(host.user.id, Date.now() + 31 * 86_400_000).filter((s) => s.deleted).length, 0, 'gone after 30 days');
  await app.close();
});

test('famous matches: listed with your best stars, sent with everyone who played, and private', async () => {
  const file = library();
  const d = new DatabaseSync(file);
  const ids = (k: string) => Array.from({ length: 11 }, (_, n) => (k === 'a' && !n ? 'a' : `${k}${n}`));
  const f = { id: 'one', title: 'A close one', year: 2015, day: '2015-01-01', kind: 'odi', overs: 50, event: '', stage: '', ground: 'Here', pitch: 'true', sky: 'sun', side: 0, me: 'a', goal: 'win', real: '', did: '', left: 0, toss: { won: 0, chose: 'bat' }, teams: [{ name: 'Northland', ids: ids('a') }, { name: 'Southland', ids: ids('b') }], innings: [] };
  d.exec('create table famous(id text primary key, place int, data text); create table edge(player text primary key, spin real, lefts real); insert into edge values (\'a\', 0.5, 0);');
  d.prepare('insert into famous values (?, 0, ?)').run('one', JSON.stringify(f));
  d.close();
  const { app, host, guest, get, post } = setup(file);
  assert.equal((await get('/innings/api/famous', guest.token)).code, 403);
  const stars = (n: number, id = 'one') => post(`/innings/api/famous/${id}/stars`, host.token, { stars: n });
  assert.equal((await stars(2)).statusCode, 200);
  await stars(1);
  assert.equal((await stars(4)).statusCode, 400);
  assert.equal((await stars(1, 'none')).statusCode, 400);
  const list = await get('/innings/api/famous', host.token);
  assert.deepEqual(list.body.rows.map((r: { title: string; who: string; stars: number }) => [r.title, r.who, r.stars]), [['A close one', 'Ada Opener', 2]], 'the best try counts');
  const one = await get('/innings/api/famous/one', host.token);
  assert.deepEqual(one.body.squads.map((s: { id: string }[]) => s.map((c) => c.id)), [ids('a'), ids('b')]);
  assert.equal(one.body.squads[0][0].bat, 90);
  assert.equal(one.body.squads[0][0].spin, 0.5);
  assert.equal((await get('/innings/api/famous/none', host.token)).code, 404);
  await app.close();
});

test('a squad comes with how each of them really gets out', async () => {
  const { get, host } = setup();
  const { squad } = (await get('/innings/api/candidates?team=Northland&year=2015&format=odi', host.token)).body as unknown as { squad: { id: string; outs?: number[] }[] };
  assert.deepEqual(squad.find((p) => p.id === 'a')!.outs, [9, 0, 5, 0], 'every format together, and run-outs left out');
  assert.ok(squad.filter((p) => p.id !== 'a').every((p) => !p.outs), 'nobody else has a record');
});
