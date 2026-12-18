import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Db } from './db.ts';
import { buildServer } from './index.ts';
import { Content, PACK_FILE, importPack, readPack } from './handoff-content.ts';
import { SEA, FIRE } from '../shared/handoff.fixtures.ts';
import { analyze, bruteForceRoutes, type Allocation, type Pack, type Phrase, type Puzzle } from '../shared/handoff.ts';

// A small pack built from the brief's fixtures: three days of dailies plus a Catalog.
const as = (p: Puzzle, id: string, allocation: Allocation): Puzzle => ({ ...p, id, allocation });
const lexicon = (ps: Puzzle[]): Phrase[] => {
  const ids = [...new Set(ps.flatMap((p) => p.phraseIds))];
  return ids.map((id) => {
    const [left, right] = id.split('/');
    return { id, left, right, display: `${left}${right}`, sense: `sense of ${id}`, source: { publisher: 'Cambridge Dictionary', url: `https://dictionary.cambridge.org/dictionary/english/${left}${right}` } };
  });
};
const puzzles: Puzzle[] = [
  as(SEA, 'T-N001', { pool: 'daily', day: 1, slot: 1 }),
  as(SEA, 'T-N002', { pool: 'daily', day: 1, slot: 2 }),
  as(FIRE, 'T-H001', { pool: 'daily', day: 1, slot: 3 }),
  as(SEA, 'T-N003', { pool: 'daily', day: 2, slot: 1 }),
  as(SEA, 'T-N004', { pool: 'daily', day: 2, slot: 2 }),
  as(FIRE, 'T-H002', { pool: 'daily', day: 2, slot: 3 }),
  as(SEA, 'T-N005', { pool: 'daily', day: 3, slot: 1 }),
  as(SEA, 'T-N006', { pool: 'daily', day: 3, slot: 2 }),
  as(FIRE, 'T-H003', { pool: 'daily', day: 3, slot: 3 }),
  as(SEA, 'T-C001', { pool: 'catalog' }),
  as(SEA, 'T-C002', { pool: 'catalog' }),
  as(SEA, 'T-C003', { pool: 'catalog' }),
  as(FIRE, 'T-C004', { pool: 'catalog' }),
];
const PACK: Pack = { format: 'word-handoff/1', catalogVersion: 't1', phraseLexicon: lexicon(puzzles), puzzles };

const LAUNCH = '2026-12-18';
/** 09:30 India time on the launch day */
const T0 = Date.parse('2026-12-18T04:00:00Z');
const HOUR = 3_600_000;

let subN = 0;
const sub = () => `sub-${++subN}-${Math.random().toString(36).slice(2, 8)}`;

async function setup(pack: Pack | null = PACK) {
  const db = new Db(':memory:');
  db.seedAdmin('Host', 'host-code-1234');
  const clock = { t: T0 };
  const app = buildServer(db, { google: null, episodes: [], handoff: { now: () => clock.t, launchDate: LAUNCH, pack } });
  await app.ready();
  const login = async (name: string, code: string) => (await app.inject({ method: 'POST', url: '/glint/api/session', payload: { name, recoveryCode: code } })).json();
  const host = await login('Host', 'host-code-1234');
  const hostAuth = { authorization: `Bearer ${host.token}` };
  const newPlayer = async (name: string) => {
    const inv = (await app.inject({ method: 'POST', url: '/glint/api/admin/invites', headers: hostAuth, payload: { note: name } })).json();
    const u = (await app.inject({ method: 'POST', url: '/glint/api/users', payload: { name, invite: inv.code } })).json();
    return { authorization: `Bearer ${u.token}` };
  };
  const call = async (method: string, url: string, headers: Record<string, string> = {}, payload?: unknown) => {
    const r = await app.inject({ method: method as 'GET', url: `/handoff/api${url}`, headers, payload: payload as object });
    return { status: r.statusCode, body: r.json() };
  };
  const check = async (h: Record<string, string>, run: { id: number; revision: number }, row: number, word: string, subId = sub()) =>
    call('POST', `/runs/${run.id}/check`, h, { subId, rev: run.revision, row, word });
  /** Plays checks in order, carrying the revision; returns the last response. */
  const play = async (h: Record<string, string>, runId: number, moves: [number, string][], advance = 0) => {
    let run = (await call('GET', `/runs/${runId}`, h)).body;
    let last;
    for (const [row, word] of moves) {
      clock.t += advance;
      last = await check(h, run, row, word);
      assert.equal(last.status, 200, JSON.stringify(last.body));
      run = last.body.run;
    }
    return last!;
  };
  return { app, db, clock, host: hostAuth, newPlayer, call, check, play };
}

const SECRET_KEYS = ['solution', 'deadEnds', 'phraseIds', 'decoyEvidence', 'allocation'];
const leaks = (body: unknown) => SECRET_KEYS.filter((k) => JSON.stringify(body).includes(`"${k}"`));

test('imports the pack once: a second import and a split copy add nothing', () => {
  const db = new Db(':memory:');
  const first = importPack(db.sql, PACK, 'h1');
  assert.equal(first.imported, PACK.puzzles.length);
  assert.equal(importPack(db.sql, PACK, 'h1').skipped, true);
  const split: Pack = { ...PACK, catalogVersion: 't1-normal', puzzles: PACK.puzzles.filter((p) => p.difficulty === 'Normal') };
  const again = importPack(db.sql, split, 'h2');
  assert.equal(again.imported, 0);
  assert.equal(again.alreadyThere, split.puzzles.length);
  assert.equal(new Content(db.sql).size, PACK.puzzles.length);
});

test('a puzzle that fails the publish checks is not imported', () => {
  const db = new Db(':memory:');
  const bad: Puzzle = { ...SEA, id: 'T-BAD', phraseIds: [...SEA.phraseIds, 'bird/toy'], allocation: { pool: 'catalog' } }; // bird → toy → car: a second route
  const pack: Pack = { ...PACK, catalogVersion: 'bad', puzzles: [bad], phraseLexicon: lexicon([bad]) };
  const r = importPack(db.sql, pack, 'h');
  assert.equal(r.imported, 0);
  assert.match(r.rejected[0].problems.join(' '), /2 complete routes/);
});

test('day 1 is today: three puzzles, no words before Start, and guests can’t play ranked', async () => {
  const { call, host, app } = await setup();
  const t = (await call('GET', '/today')).body;
  assert.equal(t.dayNumber, 1);
  assert.equal(t.phase, 'live');
  assert.deepEqual(t.puzzles.map((p: { id: string; difficulty: string }) => [p.id, p.difficulty]), [['T-N001', 'Normal'], ['T-N002', 'Normal'], ['T-H001', 'Hard']]);
  const info = await call('GET', '/puzzles/T-N001', host);
  assert.equal(info.body.ranked, true);
  assert.equal(info.body.links, 3);
  assert.ok(!JSON.stringify(info.body).includes('"wordBank"') && !JSON.stringify(info.body).includes('dog'));
  assert.equal((await call('POST', '/puzzles/T-N001/start', {}, { kind: 'daily' })).status, 401);
  const run = await call('POST', '/puzzles/T-N001/start', host, { kind: 'daily' });
  assert.equal(run.status, 200);
  // the bank stays hidden until asked for
  assert.equal(run.body.wordBank, null);
  assert.equal(run.body.bankSize, SEA.wordBank.length);
  assert.equal(run.body.bankShown, false);
  assert.deepEqual(leaks(run.body), []);
  await app.close();
});

test('catalog isolation: today’s and future dailies stay out; they join after midnight', async () => {
  const { call, host, clock, app } = await setup();
  const ids = (b: { puzzles: { id: string }[] }) => b.puzzles.map((p) => p.id);
  let cat = (await call('GET', '/catalog')).body;
  assert.deepEqual(ids(cat).sort(), ['T-C001', 'T-C002', 'T-C003', 'T-C004']);
  assert.equal(cat.puzzles[0].tutorial, true);
  assert.equal((await call('POST', '/puzzles/T-N001/start', host, { kind: 'practice' })).status, 403);
  assert.equal((await call('GET', '/puzzles/T-N003', host)).status, 404);
  assert.equal((await call('POST', '/puzzles/T-N003/start', host, { kind: 'practice' })).status, 404);
  assert.equal((await call('POST', '/puzzles/T-N003/start', host, { kind: 'daily' })).status, 404);
  // midnight in India
  clock.t = Date.parse('2026-12-18T18:30:00Z');
  cat = (await call('GET', '/catalog')).body;
  assert.ok(ids(cat).includes('T-N001') && ids(cat).includes('T-H001'));
  assert.ok(!ids(cat).includes('T-N003'));
  assert.equal(cat.puzzles.find((p: { id: string }) => p.id === 'T-N001').date, '2026-12-18');
  assert.equal((await call('GET', '/today')).body.dayNumber, 2);
  assert.equal((await call('POST', '/puzzles/T-N001/start', host, { kind: 'daily' })).status, 409);
  assert.equal((await call('POST', '/puzzles/T-N001/start', host, { kind: 'practice' })).status, 200);
  await app.close();
});

test('ranked: rewind costs attempts, refresh resumes the same timer, duplicates and stale tabs are harmless', async () => {
  const { call, check, host, clock, app } = await setup();
  const start = (await call('POST', '/puzzles/T-N001/start', host, { kind: 'daily' })).body;
  clock.t += 5_000;
  // refresh / second device: same run, same start time
  const again = (await call('POST', '/puzzles/T-N001/start', host, { kind: 'daily' })).body;
  assert.equal(again.id, start.id);
  assert.equal(again.startedAt, start.startedAt);

  let r = await check(host, start, 0, 'dog');
  assert.equal(r.body.result, 'fit');
  assert.deepEqual(r.body.phrases, ['seadog', 'doghouse']);
  // the same request delivered twice
  const subId = 'retry-me-123';
  const a = await check(host, r.body.run, 1, 'food', subId);
  const b = await check(host, r.body.run, 1, 'food', subId);
  assert.equal(a.body.result, 'fit');
  assert.equal(b.body.duplicate, true);
  assert.equal(b.body.run.attempts, 2);
  assert.equal(a.body.run.deadEnd, true);
  // a stale tab (old revision) can't overwrite
  const stale = await check(host, r.body.run, 1, 'toy');
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'stale');
  assert.deepEqual(stale.body.run.path, ['dog', 'food']);
  // ranked misses don't say which side fit
  const miss = await check(host, a.body.run, 0, 'car');
  assert.equal(miss.body.result, 'miss');
  assert.equal(miss.body.leftFits, undefined);
  assert.deepEqual(miss.body.run.path, ['dog', 'food']);
  // free: unchanged answer, word outside the bank, empty
  for (const w of ['dog', 'banana', '  ']) {
    const f = await check(host, miss.body.run, 0, w);
    assert.equal(f.body.result, 'ignored');
    assert.equal(f.body.run.attempts, 3);
  }
  // hints are off in ranked play
  assert.equal((await call('POST', `/runs/${start.id}/hint`, host)).status, 403);
  assert.equal((await call('POST', `/runs/${start.id}/reveal`, host)).status, 403);
  assert.equal((await call('GET', `/runs/${start.id}/results`, host)).status, 403);
  r = await check(host, miss.body.run, 1, 'toy');
  assert.equal(r.body.replaced, true);
  clock.t += 30_000;
  r = await check(host, r.body.run, 2, 'car');
  assert.equal(r.body.run.status, 'done');
  // 35 s, five attempts on a three-link board: two extra, +10 s
  assert.deepEqual(r.body.run.score, { tenths: 350, extra: 2, bank: 0, adjusted: 450 });
  const res = (await call('GET', `/runs/${start.id}/results`, host)).body;
  assert.deepEqual(res.route.map((x: { word: string }) => x.word), ['dog', 'toy', 'car']);
  assert.equal(res.route[0].phrases[0].sense, 'sense of sea/dog');
  assert.match(res.route[0].phrases[0].url, /^https:\/\/dictionary\.cambridge\.org\//);
  assert.deepEqual(res.place, { rank: 1, of: 1 });
  assert.equal((await check(host, r.body.run, 2, 'car')).status, 409);
  await app.close();
});

test('Show words: +15 s once in ranked play, kept after refresh; free in practice; other tabs unaffected', async () => {
  const { call, check, host, clock, play, app } = await setup();
  const run = (await call('POST', '/puzzles/T-N001/start', host, { kind: 'daily' })).body;
  const shown = (await call('POST', `/runs/${run.id}/bank`, host)).body;
  assert.deepEqual(shown.wordBank, SEA.wordBank);
  assert.equal(shown.bankShown, true);
  await call('POST', `/runs/${run.id}/bank`, host); // twice: still one penalty
  // a tab that loaded the run before the bank was shown can still check
  const r = await check(host, run, 0, 'dog');
  assert.equal(r.status, 200);
  assert.deepEqual((await call('GET', `/runs/${run.id}`, host)).body.wordBank, SEA.wordBank);
  clock.t += 10_000;
  const done = await play(host, run.id, [[1, 'toy'], [2, 'car']]);
  assert.deepEqual(done.body.run.score, { tenths: 100, extra: 0, bank: 150, adjusted: 250 });
  const board = (await call('GET', '/boards?difficulty=Normal', host)).body;
  assert.equal(board.rows[0].total, 250);
  assert.equal((await call('GET', '/boards/puzzle/T-N001', host)).body.rows[0].bank, 150);
  // practice: free
  const pr = (await call('POST', '/puzzles/T-C002/start', host, { kind: 'practice' })).body;
  await call('POST', `/runs/${pr.id}/bank`, host);
  const pdone = await play(host, pr.id, [[0, 'dog'], [1, 'toy'], [2, 'car']]);
  assert.equal(pdone.body.run.score.bank, 0);
  // a typed word outside the bank is free
  const pr2 = (await call('POST', '/puzzles/T-C003/start', host, { kind: 'practice' })).body;
  const out = await check(host, pr2, 0, 'banana');
  assert.deepEqual([out.body.result, out.body.reason, out.body.run.attempts], ['ignored', 'not-in-bank', 0]);
  await app.close();
});

test('Hard: a clean five-link clear in five attempts', async () => {
  const { call, host, play, app } = await setup();
  const run = (await call('POST', '/puzzles/T-H001/start', host, { kind: 'daily' })).body;
  const last = await play(host, run.id, [[0, 'work'], [1, 'book'], [2, 'club'], [3, 'house'], [4, 'cat']], 2000);
  assert.equal(last.body.run.status, 'done');
  assert.equal(last.body.run.attempts, 5);
  assert.deepEqual(last.body.run.score, { tenths: 100, extra: 0, bank: 0, adjusted: 100 });
  await app.close();
});

test('rollover during play: the chain carries on as practice and no ranked score is posted', async () => {
  const { call, host, clock, play, app } = await setup();
  const run = (await call('POST', '/puzzles/T-N001/start', host, { kind: 'daily' })).body;
  await play(host, run.id, [[0, 'dog']]);
  clock.t = Date.parse('2026-12-18T18:30:05Z');
  const view = (await call('GET', `/runs/${run.id}`, host)).body;
  assert.equal(view.ranked, false);
  assert.equal(view.practice, true);
  const r = await play(host, run.id, [[1, 'toy'], [2, 'car']]);
  assert.equal(r.body.run.status, 'done');
  // the puzzle is in the Catalog now, and resumes this same chain
  assert.equal((await call('GET', '/puzzles/T-N001', host)).body.practice.id, run.id);
  const boards = (await call('GET', '/boards?difficulty=Normal&period=daily&day=2026-12-18', host)).body;
  assert.deepEqual(boards.rows, []);
  await app.close();
});

test('a late submission after midnight is flagged and unranked', async () => {
  const { call, host, clock, check, app } = await setup();
  const run = (await call('POST', '/puzzles/T-N001/start', host, { kind: 'daily' })).body;
  clock.t = Date.parse('2026-12-19T01:00:00Z');
  const r = await check(host, run, 0, 'dog');
  assert.equal(r.body.notice, 'rolled-over');
  assert.equal(r.body.run.ranked, false);
  await app.close();
});

test('leaderboards: clears first, then total adjusted time; ties share a rank; friends and weekly views', async () => {
  const { call, host, newPlayer, clock, play, app } = await setup();
  const asha = await newPlayer('Asha');
  const ben = await newPlayer('Ben');
  const dev = await newPlayer('Dev');
  const solve = async (h: Record<string, string>, id: string, ms: number, extra: [number, string][] = []) => {
    const run = (await call('POST', `/puzzles/${id}/start`, h, { kind: 'daily' })).body;
    clock.t += ms;
    return play(h, run.id, [...extra, [0, 'dog'], [1, 'toy'], [2, 'car']]);
  };
  await solve(host, 'T-N001', 40_000); // 40.0
  await solve(asha, 'T-N001', 30_000, [[0, 'bird']]); // 30.0 + 5 = 35.0
  await solve(asha, 'T-N002', 50_000); // two clears, 85.0
  await solve(ben, 'T-N001', 40_000); // ties Host at 40.0
  // Dev abandons: no clears, not on the board
  const dRun = (await call('POST', '/puzzles/T-N001/start', dev, { kind: 'daily' })).body;
  assert.equal((await call('POST', `/runs/${dRun.id}/abandon`, dev)).body.status, 'abandoned');
  // Host practises a Catalog puzzle: doesn't count
  const pr = (await call('POST', '/puzzles/T-C002/start', host, { kind: 'practice' })).body;
  await play(host, pr.id, [[0, 'dog'], [1, 'toy'], [2, 'car']]);

  const day = (await call('GET', '/boards?difficulty=Normal&period=daily', host)).body;
  assert.deepEqual(day.rows.map((r: { rank: number; name: string; clears: number; total: number }) => [r.rank, r.name, r.clears, r.total]), [
    [1, 'Asha', 2, 850],
    [2, 'Ben', 1, 400],
    [2, 'Host', 1, 400],
  ]);
  assert.equal(day.max, 2);
  const puzzle = (await call('GET', '/boards/puzzle/T-N001', host)).body;
  assert.deepEqual(puzzle.rows.map((r: { rank: number; name: string; adjusted: number }) => [r.rank, r.name, r.adjusted]), [
    [1, 'Asha', 350],
    [2, 'Ben', 400],
    [2, 'Host', 400],
  ]);
  // friends: Host adds Ben by name
  assert.equal((await call('POST', '/friends', host, { name: 'ben' })).status, 200);
  assert.equal((await call('POST', '/friends', host, { name: 'Nobody' })).status, 404);
  const fr = (await call('GET', '/boards?difficulty=Normal&period=daily&scope=friends', host)).body;
  assert.deepEqual(fr.rows.map((r: { name: string }) => r.name), ['Ben', 'Host']);
  // a week later: weekly view still sums the Monday–Sunday window
  clock.t += 24 * HOUR;
  await solve(host, 'T-N003', 20_000);
  const week = (await call('GET', '/boards?difficulty=Normal&period=weekly', host)).body;
  assert.equal(week.from, '2026-12-14');
  assert.equal(week.to, '2026-12-20');
  assert.deepEqual(week.rows.slice(0, 2).map((r: { name: string; clears: number }) => [r.name, r.clears]), [['Host', 2], ['Asha', 2]]);
  assert.equal((await call('GET', '/boards?difficulty=Hard', host)).body.rows.length, 0);
  assert.equal((await call('GET', '/boards')).status, 401);
  await app.close();
});

test('practice: guests can play the Catalog, with hints, side feedback and Show solution; replay starts fresh', async () => {
  const { call, check, app } = await setup();
  const guest = { 'x-handoff-guest': 'guest-key-abcdefghijklmnop' };
  const run = (await call('POST', '/puzzles/T-C001/start', guest, { kind: 'practice' })).body;
  assert.equal(run.practice, true);
  assert.equal(run.ranked, false);
  const miss = await check(guest, run, 0, 'food');
  assert.equal(miss.body.result, 'miss');
  assert.equal(miss.body.leftFits, false);
  const fit = await check(guest, miss.body.run, 0, 'bird');
  const hint = (await call('POST', `/runs/${run.id}/hint`, guest)).body;
  assert.deepEqual([hint.row, hint.letter, hint.offRoute], [0, 'D', true]);
  const sol = (await call('POST', `/runs/${run.id}/reveal`, guest)).body;
  assert.deepEqual(sol.route.map((x: { word: string }) => x.word), ['dog', 'toy', 'car']);
  // resume, then replay
  assert.equal((await call('POST', '/puzzles/T-C001/start', guest, { kind: 'practice' })).body.id, run.id);
  const fresh = (await call('POST', '/puzzles/T-C001/start', guest, { kind: 'practice', fresh: true })).body;
  assert.notEqual(fresh.id, run.id);
  assert.deepEqual(fresh.path, []);
  // someone else's run is invisible
  assert.equal((await call('GET', `/runs/${fit.body.run.id}`, { 'x-handoff-guest': 'another-guest-key-1234567' })).status, 404);
  // guests can't duel or see boards
  assert.equal((await call('POST', '/duels', guest, { difficulty: 'Normal' })).status, 401);
  await app.close();
});

test('duel: two players, one fresh puzzle, the same verdict for both; draws, expiry and rematch', async () => {
  const { call, host, newPlayer, clock, play, app } = await setup();
  const asha = await newPlayer('Asha');
  // Host has already opened T-C001 (the tutorial is never dealt anyway) and T-C002
  const opened = (await call('POST', '/puzzles/T-C002/start', host, { kind: 'practice' })).body;
  assert.ok(opened.id);
  const d = (await call('POST', '/duels', host, { difficulty: 'Normal' })).body;
  assert.equal(d.phase, 'open');
  assert.equal(d.label, 'Waiting for a friend to join.');
  const seen = (await call('GET', `/duels/${d.code}`, asha)).body;
  assert.equal(seen.difficulty, 'Normal');
  assert.ok(!JSON.stringify(seen).includes('wordBank'));
  assert.equal((await call('POST', `/duels/${d.code}/join`, host)).status, 400);
  const joined = (await call('POST', `/duels/${d.code}/join`, asha)).body;
  assert.equal(joined.phase, 'playing');
  // joining makes them friends
  assert.deepEqual((await call('GET', '/friends', host)).body.map((f: { name: string }) => f.name), ['Asha']);

  const hr = (await call('POST', `/duels/${d.code}/start`, host)).body;
  assert.equal(hr.puzzleId, 'T-C003'); // the only Normal neither has opened (the tutorial is never dealt)
  assert.equal(hr.practice, false);
  // the duel puzzle is locked in the Catalog while the duel is live
  assert.equal((await call('POST', `/puzzles/${hr.puzzleId}/start`, asha, { kind: 'practice' })).status, 403);
  // Host finishes in 20 s; Host waits, Asha is told it's her turn, no scores yet
  clock.t += 20_000;
  await play(host, hr.id, [[0, 'dog'], [1, 'toy'], [2, 'car']]);
  let hv = (await call('GET', `/duels/${d.code}`, host)).body;
  assert.equal(hv.label, 'Waiting for Asha.');
  assert.equal(hv.result, null);
  assert.equal((await call('GET', `/duels/${d.code}`, asha)).body.label, 'Host has finished. Your turn.');
  // Asha starts her own timer later: 15 s plus one extra attempt = 20.0 adjusted, a draw
  const ar = (await call('POST', `/duels/${d.code}/start`, asha)).body;
  assert.equal(ar.puzzleId, hr.puzzleId);
  await play(asha, ar.id, [[0, 'food']]);
  clock.t += 15_000;
  await play(asha, ar.id, [[0, 'dog'], [1, 'toy'], [2, 'car']]);
  hv = (await call('GET', `/duels/${d.code}`, host)).body;
  const av = (await call('GET', `/duels/${d.code}`, asha)).body;
  assert.equal(hv.phase, 'final');
  assert.deepEqual([hv.result.outcome, av.result.outcome, hv.result.reason], ['draw', 'draw', 'time']);
  assert.deepEqual(hv.result.you, { tenths: 200, extra: 0, bank: 0, adjusted: 200 });
  assert.deepEqual(av.result.you, { tenths: 150, extra: 1, bank: 0, adjusted: 200 });
  assert.deepEqual(hv.result.you, av.result.them);
  // Daily boards untouched by duels
  assert.equal((await call('GET', '/boards?difficulty=Normal', host)).body.rows.length, 0);

  // Rematch: no fresh Normal left for these two → offered Hard
  const no = await call('POST', `/duels/${d.code}/rematch`, asha);
  assert.equal(no.status, 409);
  assert.equal(no.body.code, 'no-fresh');
  assert.equal(no.body.other, 'Hard');
  const re = (await call('POST', `/duels/${d.code}/rematch`, asha, { difficulty: 'Hard' })).body;
  assert.equal(re.difficulty, 'Hard');
  assert.equal(re.phase, 'playing');
  assert.equal(re.rematchOf, d.code);
  assert.equal((await call('POST', `/duels/${d.code}/rematch`, host)).body.code, re.code);

  // Expiry: Asha finishes the rematch, Host never does → win by completion
  const ar2 = (await call('POST', `/duels/${re.code}/start`, asha)).body;
  await play(asha, ar2.id, [[0, 'work'], [1, 'book'], [2, 'club'], [3, 'house'], [4, 'cat']]);
  const hr2 = (await call('POST', `/duels/${re.code}/start`, host)).body;
  clock.t += 25 * HOUR;
  const late = await call('POST', `/runs/${hr2.id}/check`, host, { subId: 'late-move-1', rev: hr2.revision, row: 0, word: 'work' });
  assert.equal(late.status, 409);
  const fin = (await call('GET', `/duels/${re.code}`, asha)).body;
  assert.deepEqual([fin.phase, fin.result.outcome, fin.result.reason], ['final', 'win', 'completion']);
  assert.deepEqual([(await call('GET', `/duels/${re.code}`, host)).body.result.outcome], ['loss']);

  // An invite nobody joins expires with no winner
  const lonely = (await call('POST', '/duels', asha, { difficulty: 'Hard' }));
  assert.equal(lonely.status, 200);
  clock.t += 25 * HOUR;
  const gone = (await call('GET', `/duels/${lonely.body.code}`, asha)).body;
  assert.equal(gone.phase, 'final');
  assert.equal(gone.label, 'Expired: nobody joined.');
  assert.equal((await call('POST', `/duels/${lonely.body.code}/join`, host)).status, 410);
  await app.close();
});

test('duel: when neither finishes before expiry there is no winner', async () => {
  const { call, host, newPlayer, clock, app } = await setup();
  const asha = await newPlayer('Asha');
  const d = (await call('POST', '/duels', host, { difficulty: 'Hard' })).body;
  await call('POST', `/duels/${d.code}/join`, asha);
  await call('POST', `/duels/${d.code}/start`, host);
  clock.t += 25 * HOUR;
  const v = (await call('GET', `/duels/${d.code}`, host)).body;
  assert.deepEqual([v.phase, v.result.outcome, v.result.reason], ['final', 'none', 'none']);
  await app.close();
});

test('duel: giving up ends it at once — a finish beats a give-up, two give-ups have no winner', async () => {
  const { call, host, newPlayer, play, app } = await setup();
  const asha = await newPlayer('Asha');
  const d = (await call('POST', '/duels', host, { difficulty: 'Normal' })).body;
  await call('POST', `/duels/${d.code}/join`, asha);
  const ar = (await call('POST', `/duels/${d.code}/start`, asha)).body;
  await play(asha, ar.id, [[0, 'dog'], [1, 'toy'], [2, 'car']]);
  const hr = (await call('POST', `/duels/${d.code}/start`, host)).body;
  assert.equal((await call('POST', `/runs/${hr.id}/abandon`, host)).body.status, 'abandoned');
  const hv = (await call('GET', `/duels/${d.code}`, host)).body;
  const av = (await call('GET', `/duels/${d.code}`, asha)).body;
  assert.deepEqual([hv.phase, hv.result.outcome, hv.result.reason], ['final', 'loss', 'completion']);
  assert.deepEqual([av.phase, av.result.outcome, av.result.reason], ['final', 'win', 'completion']);
  assert.deepEqual(av.result.you, hv.result.them);
  // both give up
  const re = (await call('POST', `/duels/${d.code}/rematch`, host, { difficulty: 'Hard' })).body;
  for (const h of [host, asha]) {
    const r = (await call('POST', `/duels/${re.code}/start`, h)).body;
    await call('POST', `/runs/${r.id}/abandon`, h);
  }
  const both = (await call('GET', `/duels/${re.code}`, asha)).body;
  assert.deepEqual([both.phase, both.result.outcome], ['final', 'none']);
  await app.close();
});

test('after the 20-day schedule the home page says so and every daily is in the Catalog', async () => {
  const { call, clock, app } = await setup();
  clock.t += 30 * 24 * HOUR;
  const t = (await call('GET', '/today')).body;
  assert.equal(t.phase, 'ended');
  assert.deepEqual(t.puzzles, []);
  assert.equal((await call('GET', '/catalog')).body.puzzles.length, PACK.puzzles.length);
  await app.close();
});

// ---------------------------------------------------------------------------
// The real pack (kept out of the repo). Skipped when it isn't on this machine.

const real = existsSync(PACK_FILE);

test('real pack: imported data matches the supplied validator’s report', { skip: !real && 'no pack' }, () => {
  const db = new Db(':memory:');
  const { pack, hash } = readPack()!;
  const r = importPack(db.sql, pack, hash);
  assert.deepEqual(r.rejected, []);
  const c = new Content(db.sql);
  const all = [...c.latest.values()].map((b) => b.puzzle);
  assert.equal(all.filter((p) => p.difficulty === 'Normal').length, 66);
  assert.equal(all.filter((p) => p.difficulty === 'Hard').length, 34);
  assert.equal(c.scheduleDays, 20);
  const report = JSON.parse(readFileSync(resolve(PACK_FILE, '..', 'validation_report.json'), 'utf8')) as {
    reachableDeadEnds: number; candidateSequences: number; puzzles: { id: string; routes: number; reachableDeadEnds: number; candidateSequences: number; reachableStates: number }[];
  };
  let dead = 0;
  let seqs = 0;
  for (const want of report.puzzles) {
    const p = c.latest.get(want.id)!.puzzle;
    const a = analyze(p);
    const brute = bruteForceRoutes(p);
    assert.equal(a.routeCount, 1, want.id);
    assert.equal(brute.routes.length, want.routes, want.id);
    assert.deepEqual(a.routes[0], p.solution, want.id);
    assert.equal(a.deadEnds.length, want.reachableDeadEnds, want.id);
    assert.equal(a.reachableStates, want.reachableStates, want.id);
    assert.equal(brute.checked, want.candidateSequences, want.id);
    dead += a.deadEnds.length;
    seqs += brute.checked;
  }
  assert.equal(dead, report.reachableDeadEnds);
  assert.equal(seqs, report.candidateSequences);
});

// The words come from the private pack, so no daily answer is written into this public file.
test('real pack: the first Normal daily — its wrong turn is accepted, dead-ends, and a rewind clears in four', { skip: !real && 'no pack' }, async () => {
  const { pack } = readPack()!;
  const { call, host, play, app } = await setup(pack);
  const first = (await call('GET', '/today')).body.puzzles[0].id as string;
  const p = pack.puzzles.find((x) => x.id === first)!;
  const sol = p.solution;
  const wrong = p.deadEnds.find((d) => d.length === 2 && d[0] === sol[0])!;
  assert.ok(wrong, 'the first daily has a second-row wrong turn');
  const shown = (a: string, b: string) => pack.phraseLexicon.find((x) => x.id === `${a}/${b}`)!.display;
  const run = (await call('POST', `/puzzles/${first}/start`, host, { kind: 'daily' })).body;
  assert.equal(run.startWord, p.startWord);
  let r = await play(host, run.id, [[0, sol[0]]]);
  assert.deepEqual(r.body.phrases, [shown(p.startWord, sol[0]), shown(sol[0], p.rightClues[0])]);
  r = await play(host, run.id, [[1, wrong[1]]]);
  assert.equal(r.body.result, 'fit');
  assert.deepEqual(r.body.phrases, [shown(sol[0], wrong[1]), shown(wrong[1], p.rightClues[1])]);
  assert.equal(r.body.run.deadEnd, true);
  r = await play(host, run.id, [[1, sol[1]]]);
  assert.equal(r.body.replaced, true);
  r = await play(host, run.id, [[2, sol[2]]]);
  assert.deepEqual(r.body.phrases, [shown(sol[1], sol[2]), shown(sol[2], p.rightClues[2])]);
  assert.equal(r.body.run.status, 'done');
  assert.equal(r.body.run.attempts, 4);
  await app.close();
});
