import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { Db } from './db.ts';
import { buildServer } from './index.ts';
import { PACK_DIR, loadPacks } from './pocket-content.ts';
import { fitHash, normalizePack, replay, shortest, startOf, type Move, type Pack, type Puzzle, type Tap } from '../shared/pocket.ts';

// The pack holds every answer, so it is read from disk at runtime and these tests skip without it.
const store = loadPacks();
const pack = store.current;
const skip = pack ? false : `no pack in ${PACK_DIR}`;

const START = '2026-12-18';
const NOON = Date.parse(`${START}T12:00:00Z`);
const DAY = 86_400_000;

async function setup(opts: { now?: number; seasonStart?: string | null; packs?: typeof store } = {}) {
  const db = new Db(':memory:');
  const clock = { t: opts.now ?? NOON };
  const app = buildServer(db, {
    google: null, episodes: [], handoff: { pack: null },
    pocket: { now: () => clock.t, seasonStart: opts.seasonStart === undefined ? START : opts.seasonStart, packs: opts.packs ?? store },
  });
  await app.ready();
  const get = async (url: string) => {
    const r = await app.inject({ method: 'GET', url: `/pocket/api${url}` });
    return { status: r.statusCode, body: r.json(), headers: r.headers };
  };
  const post = async (url: string, payload: unknown) => {
    const r = await app.inject({ method: 'POST', url: `/pocket/api${url}`, payload: payload as object });
    return { status: r.statusCode, body: r.json() };
  };
  return { app, db, clock, get, post };
}

const tapsOf = (moves: Move[]): Tap[] => moves.map((m) => ({ row: m.row, col: m.col }));
const keysOf = (v: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysOf(x, out); }
  return out;
};
const daily = (i: number): Puzzle => pack!.daily[i];

test('season: before, live and complete follow the clock', { skip }, async () => {
  const before = await setup({ seasonStart: '2026-12-19' });
  const b = await before.get('/season');
  assert.equal(b.status, 200);
  assert.deepEqual(b.body, { version: pack!.version, start: '2026-12-19', today: START, day: 0, total: 600, status: 'before' });
  assert.deepEqual((await before.get('/daily')).body, { status: 'before', start: '2026-12-19' });

  const live = await setup();
  assert.deepEqual((await live.get('/season')).body, { version: pack!.version, start: START, today: START, day: 1, total: 600, status: 'live' });
  live.clock.t += 599 * DAY;
  const last = (await live.get('/season')).body;
  assert.equal(last.day, 600);
  assert.equal(last.status, 'live');
  assert.equal((await live.get('/daily')).body.id, 'PL-600');
  live.clock.t += DAY;
  assert.equal((await live.get('/season')).body.status, 'complete');
  assert.deepEqual((await live.get('/daily')).body, { status: 'complete' });
});

test('the day rolls over at UTC midnight', { skip }, async () => {
  const s = await setup({ now: Date.parse(`${START}T23:59:59.999Z`) });
  const a = (await s.get('/daily')).body;
  assert.equal(a.id, 'PL-001');
  assert.equal(a.date, START);
  s.clock.t += 1;
  const b = (await s.get('/daily')).body;
  assert.equal(b.id, 'PL-002');
  assert.equal(b.day, 2);
  assert.equal(b.date, '2026-12-19');
  assert.equal((await s.get('/season')).body.today, '2026-12-19');
});

test('first boot stores the season start, and a restart keeps it', { skip }, async () => {
  const saved = process.env.PL_SEASON_START;
  delete process.env.PL_SEASON_START;
  try {
    const s = await setup({ seasonStart: null });
    assert.equal((await s.get('/season')).body.start, START);
    const again = buildServer(s.db, { google: null, episodes: [], handoff: { pack: null }, pocket: { now: () => NOON + 40 * DAY, seasonStart: null, packs: store } });
    await again.ready();
    const r = await again.inject({ method: 'GET', url: '/pocket/api/season' });
    assert.equal(r.json().start, START);
    assert.equal(r.json().day, 41);
  } finally {
    if (saved !== undefined) process.env.PL_SEASON_START = saved;
  }
});

test('a malformed PL_SEASON_START is ignored, not fatal', { skip }, async () => {
  const s = await setup({ seasonStart: 'not-a-date' });
  const season = (await s.get('/season')).body;
  assert.equal(season.start, '2026-12-18', 'falls back to the first-boot date (today)');
  assert.equal(season.day, 1);
});

test('future boards are never served, even with a valid date', { skip }, async () => {
  const s = await setup({ now: NOON + 2 * DAY }); // day 3
  assert.equal((await s.get('/daily/2026-12-20')).body.id, 'PL-003');
  assert.equal((await s.get('/daily/2026-12-21')).status, 404);
  assert.equal((await s.get('/daily/2026-12-17')).status, 404);
  assert.equal((await s.get('/daily/2028-12-31')).status, 404);
  assert.equal((await s.get('/daily/not-a-date')).status, 404);
  assert.equal((await s.get('/daily/2026-02-30')).status, 404);
  assert.equal((await s.get('/daily/2026-12-18?v=999')).status, 404);
  const same = await s.get(`/daily/2026-12-18?v=${pack!.version}`);
  assert.equal(same.body.id, 'PL-001');
  assert.equal(same.body.version, pack!.version);
});

test('archive lists released dailies newest first and filters by difficulty', { skip }, async () => {
  const s = await setup({ now: NOON + 11 * DAY }); // day 12
  const all = (await s.get('/archive')).body as { id: string; day: number; date: string; difficulty: string; theme: string }[];
  assert.equal(all.length, 12);
  assert.deepEqual(all.map((e) => e.day), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.equal(all[0].date, '2026-12-29');
  assert.ok(!all.some((e) => e.day > 12 || e.id === 'PL-013'));
  assert.equal(all[11].theme, store.theme(pack!, daily(0).theme)!.name);
  for (const d of ['easy', 'medium', 'hard']) {
    const part = (await s.get(`/archive?difficulty=${d}`)).body as typeof all;
    assert.deepEqual(part.map((e) => e.id), all.filter((e) => e.difficulty === d).map((e) => e.id));
    assert.ok(part.every((e) => e.difficulty === d));
  }
  assert.equal((await s.get('/archive?difficulty=nope')).status, 400);
  const early = await setup({ seasonStart: '2026-12-19' });
  assert.deepEqual((await early.get('/archive')).body, []);
});

test('a board view carries no par, solution or opening counts', { skip }, async () => {
  const s = await setup({ now: NOON + 5 * DAY });
  const bodies = [
    (await s.get('/daily')).body,
    (await s.get('/daily/2026-12-18')).body,
    (await s.get('/archive')).body,
  ];
  for (const body of bodies) {
    const keys = [...keysOf(body)];
    assert.ok(!keys.some((k) => k === 'par' || k === 'solution' || /Openings/.test(k)), `leaked keys in ${JSON.stringify(keys)}`);
  }
  const today = bodies[0];
  assert.equal(today.kind, 'daily');
  assert.equal(today.fit.salt, `${pack!.version}:${today.id}`);
  assert.equal(today.words.length, 3);
  assert.deepEqual(Object.keys(today.theme).sort(), ['clue', 'id', 'name']);
  assert.ok(!JSON.stringify(today).includes('accepted'));
});

test('fit hashes are the salted, sorted hashes of the accepted words, with no collisions', { skip }, async () => {
  const s = await setup({ now: NOON + 2 * DAY });
  const raw = normalizePack(JSON.parse(readFileSync(resolve(PACK_DIR, 'pocket_letter_puzzles.json'), 'utf8')));
  for (const date of ['2026-12-18', '2026-12-19', '2026-12-20']) {
    const view = (await s.get(`/daily/${date}`)).body;
    const accepted = raw.themes.find((t) => t.id === view.theme.id)!.accepted;
    assert.deepEqual(view.fit.hashes, accepted.map((w) => fitHash(view.fit.salt, w)).sort());
    const rest = raw.dictionary.filter((w) => !accepted.includes(w)).map((w) => fitHash(view.fit.salt, w));
    assert.ok(rest.every((h) => !view.fit.hashes.includes(h)));
  }
});

test('examples carry their route; other ids are not examples', { skip }, async () => {
  const s = await setup();
  const t = await s.get('/examples/tutorial');
  assert.equal(t.status, 200);
  assert.deepEqual(t.body.words, ['FAKE', 'LOAN', 'BUGS']);
  assert.equal(t.body.pocket, 'C');
  assert.equal(t.body.kind, 'example');
  assert.equal(t.body.par, t.body.solution.length);
  assert.equal(t.body.theme.id, 'bakery');
  const a = await s.get('/examples/animals-demo');
  assert.deepEqual(a.body.words, ['HEAL', 'CARE', 'FALL']);
  assert.equal(a.body.pocket, 'S');
  assert.equal((await s.get('/examples/PL-001')).status, 404);
  assert.equal((await s.get(`/examples/${pack!.duels[0].id}`)).status, 404);
});

test('the dictionary is cacheable and versioned', { skip }, async () => {
  const s = await setup();
  const r = await s.get('/dictionary');
  assert.equal(r.status, 200);
  assert.equal(r.headers['cache-control'], 'public, max-age=86400');
  assert.equal(r.body.version, pack!.version);
  assert.deepEqual(r.body.words, pack!.dictionary);
  assert.equal((await s.get(`/dictionary?v=${pack!.version}`)).body.words.length, pack!.dictionary.length);
  assert.equal((await s.get('/dictionary?v=999')).status, 404);
});

test('reveal accepts any winning route, not just the stored one', { skip }, async () => {
  const s = await setup({ now: NOON + 3 * DAY });
  const p = daily(0);
  const solved = await s.post('/reveal', { id: p.id, version: pack!.version, taps: tapsOf(p.solution) });
  assert.equal(solved.status, 200);
  assert.equal(solved.body.par, p.par);
  assert.equal(solved.body.best, true);
  assert.equal(solved.body.yourSwaps, p.par);
  assert.deepEqual(solved.body.solution, p.solution);
  assert.deepEqual(solved.body.accepted, store.theme(pack!, p.theme)!.accepted);
  assert.equal(solved.body.legalOpenings, p.legalOpenings);
  assert.equal(solved.body.optimalOpenings, p.optimalOpenings);

  // a detour: tap, tap back, then the stored route
  const first = tapsOf(p.solution)[0];
  const detour = [first, first, ...tapsOf(p.solution)];
  const longer = await s.post('/reveal', { id: p.id, version: pack!.version, taps: detour });
  assert.equal(longer.status, 200);
  assert.equal(longer.body.yourSwaps, p.par + 2);
  assert.equal(longer.body.best, false);

  // the engine's own shortest route, whatever it is, wins at par
  const accepted = new Set(store.theme(pack!, p.theme)!.accepted);
  const route = shortest(startOf(p), (w) => accepted.has(w), store.lexicon(pack!))!;
  assert.equal(route.length, p.par);
  const bfs = await s.post('/reveal', { id: p.id, version: pack!.version, taps: route });
  assert.equal(bfs.status, 200);
  assert.equal(bfs.body.best, true);

  const tut = store.example(pack!, 'tutorial')!;
  const ex = await s.post('/reveal', { id: 'tutorial', version: pack!.version, taps: tapsOf(tut.solution) });
  assert.equal(ex.status, 200);
  assert.equal(ex.body.best, true);
});

test('reveal refuses an unsolved replay and a duel, and opens every daily-pool board', { skip }, async () => {
  const s = await setup(); // day 1
  const p = daily(0);
  const refused = { error: 'not-solved' };
  const taps = tapsOf(p.solution);
  for (const t of [[], taps.slice(0, -1), [{ row: 0, col: 9 }]]) {
    const r = await s.post('/reveal', { id: p.id, version: pack!.version, taps: t });
    assert.equal(r.status, 403);
    assert.deepEqual(r.body, refused);
  }
  const duel = pack!.duels[0];
  const d = await s.post('/reveal', { id: duel.id, version: pack!.version, taps: tapsOf(duel.solution) });
  assert.equal(d.status, 403);
  assert.deepEqual(d.body, refused);
  assert.equal((await s.post('/reveal', { id: 'nope', version: pack!.version, taps: taps })).status, 403);
  assert.equal((await s.post('/reveal', { id: p.id, version: 999, taps: taps })).status, 403);
  // a board that was "future" under the daily model is open now: the path has no dates
  const future = daily(1);
  const ok = await s.post('/reveal', { id: future.id, version: pack!.version, taps: tapsOf(future.solution) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.par, future.par);
});

test('reveal rejects malformed bodies and more than 500 taps', { skip }, async () => {
  const s = await setup();
  const p = daily(0);
  const tap = { row: 0, col: 0 };
  assert.equal((await s.post('/reveal', { id: p.id, version: pack!.version, taps: Array(501).fill(tap) })).status, 400);
  assert.equal((await s.post('/reveal', { id: p.id, version: pack!.version, taps: 'x' })).status, 400);
  assert.equal((await s.post('/reveal', { id: p.id, version: pack!.version, taps: [{ row: 'a', col: 0 }] })).status, 400);
  assert.equal((await s.post('/reveal', { id: 5, version: pack!.version, taps: [] })).status, 400);
  assert.equal((await s.post('/reveal', { version: pack!.version })).status, 400);
});

test('without a pack the server boots and every route answers 503 no-content', async () => {
  const empty = loadPacks(resolve(tmpdir(), 'pocket-no-such-folder'));
  assert.equal(empty.current, null);
  const s = await setup({ packs: empty });
  for (const url of ['/season', '/dictionary', '/examples/tutorial', '/daily', '/daily/2026-12-18', '/archive']) {
    const r = await s.get(url);
    assert.equal(r.status, 503, url);
    assert.deepEqual(r.body, { error: 'no-content' });
  }
  assert.equal((await s.post('/reveal', { id: 'x', version: 1, taps: [] })).status, 503);
  const health = await s.app.inject({ method: 'GET', url: '/glint/api/health' });
  assert.equal(health.statusCode, 200);
});

test('a pack that fails validation is skipped; a folder without packs is empty', { skip }, () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'pocket-'));
  const bad: Pack = JSON.parse(readFileSync(resolve(PACK_DIR, 'pocket_letter_puzzles.json'), 'utf8'));
  bad.daily[0].par += 1;
  writeFileSync(resolve(dir, 'bad.json'), JSON.stringify(bad));
  writeFileSync(resolve(dir, 'other.json'), JSON.stringify({ hello: 'world' }));
  writeFileSync(resolve(dir, 'broken.json'), '{');
  const quiet = console.error;
  const logged: string[] = [];
  console.error = (m: string) => { logged.push(m); };
  try {
    assert.equal(loadPacks(dir).current, null);
  } finally {
    console.error = quiet;
  }
  assert.ok(logged.some((l) => l.includes('bad.json') && l.includes('PL-001')), logged.join('\n'));
  assert.ok(logged.some((l) => l.includes('broken.json')));
});

test('the pack is exposed by version, with older versions kept', { skip }, () => {
  assert.equal(store.get(pack!.version), pack);
  assert.equal(store.get(pack!.version + 1), undefined);
  assert.equal(store.find(pack!, 'tutorial')!.kind, 'example');
  assert.equal(store.find(pack!, 'PL-001')!.kind, 'daily');
  assert.equal(store.find(pack!, pack!.duels[0].id)!.kind, 'duel');
  assert.equal(store.view(pack!, pack!.duels[0].id)!.kind, 'duel');
  assert.ok(store.lexicon(pack!).has(pack!.dictionary[0]));
  assert.equal(store.lexicon(pack!), store.lexicon(pack!));
  assert.ok(replay(startOf(daily(0)), [], store.lexicon(pack!)));
});

test('the path is every daily-pool board: Easy, Medium, Hard, each in pack order, numbered 1..N', { skip }, async () => {
  const s = await setup();
  const r = await s.get('/path');
  assert.equal(r.status, 200);
  assert.equal(r.body.version, pack!.version);
  const boards = r.body.boards as { id: string; n: number; difficulty: string; theme: string }[];
  assert.equal(boards.length, pack!.daily.length);
  assert.deepEqual(boards.map((b) => b.n), boards.map((_, i) => i + 1));
  const want = ['easy', 'medium', 'hard'].flatMap((d) => pack!.daily.filter((p) => p.difficulty === d).map((p) => p.id));
  assert.deepEqual(boards.map((b) => b.id), want);
  assert.deepEqual([...new Set(boards.map((b) => b.difficulty))], ['easy', 'medium', 'hard']);
  assert.equal(new Set(boards.map((b) => b.id)).size, boards.length);
  assert.ok(boards.every((b) => typeof b.theme === 'string' && b.theme.length > 0));
  const duelIds = new Set(pack!.duels.map((d) => d.id));
  assert.ok(boards.every((b) => !duelIds.has(b.id)));
  // no date gating: the same list before and after the clock moves
  s.clock.t += 3 * DAY;
  assert.deepEqual((await s.get('/path')).body, r.body);
});

test('the path leaks no par, solution, openings or words', { skip }, async () => {
  const s = await setup();
  const path = (await s.get('/path')).body;
  const board = (await s.get(`/board/${path.boards[0].id}`)).body;
  for (const body of [path, board]) {
    const keys = keysOf(body);
    for (const k of ['par', 'solution', 'legalOpenings', 'optimalOpenings', 'accepted']) assert.ok(!keys.has(k), `${k} leaked`);
  }
  assert.ok(!keysOf(path).has('words'));
  // the path never carries a board's words or any accepted answer
  const text = JSON.stringify(path);
  const p0 = pack!.daily.find((p) => p.id === path.boards[0].id)!;
  for (const w of p0.words) assert.ok(!text.includes(`"${w}"`));
  const accepted = pack!.themes.find((t) => t.id === p0.theme)!.accepted;
  assert.ok(accepted.every((w) => !JSON.stringify(board).includes(`"${w}"`)));
});

test('/board serves any daily-pool board with its path number, and refuses duels, examples and strangers', { skip }, async () => {
  const s = await setup(); // day 1: PL-002 is not "released" under the old model
  const path = (await s.get('/path')).body.boards as { id: string; n: number; difficulty: string }[];
  const hard = path[path.length - 1];
  const r = await s.get(`/board/${hard.id}?v=${pack!.version}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.id, hard.id);
  assert.equal(r.body.n, path.length);
  assert.equal(r.body.difficulty, 'hard');
  assert.deepEqual(r.body.words, pack!.daily.find((p) => p.id === hard.id)!.words);
  assert.equal((await s.get(`/board/${pack!.duels[0].id}`)).status, 404);
  assert.equal((await s.get('/board/tutorial')).status, 404);
  assert.equal((await s.get('/board/nope')).status, 404);
  assert.equal((await s.get(`/board/${hard.id}?v=999`)).status, 404);
});

const shell = resolve(import.meta.dirname, '..', 'dist-site', 'pocket', 'index.html');
test('the app shell is served for /pocket/* routes', { skip: existsSync(shell) ? false : 'dist-site/pocket/index.html is not built yet' }, async () => {
  const s = await setup();
  const r = await s.app.inject({ method: 'GET', url: '/pocket/archive' });
  assert.equal(r.statusCode, 200);
  assert.equal(r.headers['cache-control'], 'no-cache');
  const redirect = await s.app.inject({ method: 'GET', url: '/pocket' });
  assert.equal(redirect.statusCode, 302);
});
