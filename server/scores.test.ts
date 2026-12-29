import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildServer } from './index.ts';
import { Db } from './db.ts';
import { ALL_GAMES } from '../shared/activity.ts';
import { formatScore, places, type Board } from '../shared/scores.ts';

test('every game has high scores, best first, one row per player', async () => {
  const db = new Db(':memory:');
  db.seedAdmin('Host', 'HOST-CODE-1234');
  const host = db.signIn('Host', 'HOST-CODE-1234')!;
  const join = (name: string) => {
    const r = db.createUser(name, db.createInvite(host.user.id, name).code);
    if ('error' in r) throw new Error(r.error);
    return r;
  };
  const ada = join('Ada');
  const bo = join('Bo');
  const [a, b] = [ada.user.id, bo.user.id];
  const app = buildServer(db);
  const as = (t: string) => ({ authorization: `Bearer ${t}` });
  const boards = async () => (await app.inject({ url: '/scores/api/boards', headers: as(ada.token) })).json().boards as Board[];
  const rows = async (id: string) => (await boards()).find((x) => x.id === id)!.rows.map((r) => [r.name, r.score]);
  const bests = (payload: object, t = ada.token) => app.inject({ method: 'POST', url: '/scores/api/bests', headers: as(t), payload });

  assert.equal((await app.inject({ url: '/scores/api/boards' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/scores/api/bests', payload: {} })).statusCode, 401);
  assert.deepEqual([...new Set((await boards()).map((x) => x.game))], [...ALL_GAMES]);

  // Glint
  const sprint = (id: number, score: number, modifiers = {}) =>
    db.saveGame({
      mode: 'sprint', deck: 'mega', modifiers, rounds: 0, roomCode: null, startedAt: 1, endedAt: 2, seed: 1,
      standings: [{ id: 'you', name: 'x', userId: id, rank: 1, score, bestStreak: 1, avgReactionMs: 900, fastestMs: 500, wrong: 0 }],
    } as never);
  sprint(a, 20); sprint(a, 31); sprint(b, 25); sprint(b, 99, { flash: true });
  assert.deepEqual(await rows('glint.sprint-mega'), [['Ada', 31], ['Bo', 25]]);

  // Word Handoff: fastest first, ranked dailies only
  const run = (id: number, adjusted: number, ranked: number, puzzle: string) =>
    db.sql
      .prepare("INSERT INTO wh_runs (owner, user_id, puzzle_id, puzzle_version, difficulty, kind, ranked, status, adjusted, started_at, updated_at) VALUES (?, ?, ?, 1, 'Normal', 'daily', ?, 'done', ?, 1, 1)")
      .run(`u${id}`, id, puzzle, ranked, adjusted);
  run(a, 900, 1, 'p1'); run(b, 700, 1, 'p1'); run(a, 100, 0, 'p2');
  assert.deepEqual(await rows('handoff.normal'), [['Bo', 700], ['Ada', 900]]);

  db.saveCaseProgress(a, 'ep1', { done: 2, stars: [3, 2] });
  assert.deepEqual(await rows('case.stars'), [['Ada', 5]]);

  // Games on the phone: the same puzzle twice is one puzzle
  for (const label of ['Puzzle 1', 'Puzzle 1', 'Puzzle 2']) db.recordActivity(a, 'pocket', 'path', label, 4, 'solved');
  assert.deepEqual(await rows('pocket.solved'), [['Ada', 2]]);
  db.recordActivity(b, 'lastcall', 'practice', 'Easy tier', 50, null);
  db.recordActivity(b, 'lastcall', 'practice', 'Hard tier', 80, null);
  db.recordActivity(b, 'bellwether', 'versus', 'vs Ada', 20, 'won');
  assert.deepEqual(await rows('lastcall.easy'), [['Bo', 50]]);
  assert.deepEqual(await rows('bellwether.races'), [['Bo', 1]]);

  // Bests already on the phone count, never lower a score, and nonsense is ignored.
  assert.equal((await bests({ 'lastcall.easy': 72, 'pocket.solved': 40, 'excuse.solo': 1e9, 'made.up': 5, 'lastcall.hard': 'x' })).statusCode, 200);
  await bests({ 'lastcall.easy': 10 });
  assert.deepEqual(await rows('lastcall.easy'), [['Ada', 72], ['Bo', 50]]);
  assert.deepEqual(await rows('pocket.solved'), [['Ada', 40]]);
  assert.deepEqual(await rows('excuse.solo'), []);

  // Excuse Me's own list agrees with this page.
  await bests({ 'excuse.solo': 12 });
  db.recordActivity(b, 'excuse', 'solo', null, 9, null);
  assert.deepEqual(await rows('excuse.solo'), [['Ada', 12], ['Bo', 9]]);
  const station = (await app.inject({ url: '/excuse/api/station', headers: as(ada.token) })).json();
  assert.deepEqual(station.best.map((r: { name: string; score: number }) => [r.name, r.score]), [['Ada', 12], ['Bo', 9]]);

  db.recordActivity(b, 'badly', 'solo', '60 seconds', 11, null);
  db.recordActivity(b, 'badly', 'solo', '2 minutes', 19, null);
  await bests({ 'badly.60': 14 });
  db.recordActivity(a, 'badly', 'room', 'vs Bo', 12, 'won');
  assert.deepEqual(await rows('badly.60'), [['Ada', 14], ['Bo', 11]]);
  assert.deepEqual(await rows('badly.120'), [['Bo', 19]]);
  assert.deepEqual(await rows('badly.room'), [['Ada', 1]]);
  // Love All: a won match counts for its rung, a lost one for nothing.
  db.recordActivity(b, 'loveall', 'match', 'vs Netji', 4, 'won');
  db.recordActivity(a, 'loveall', 'match', 'vs Lobby Lata', null, 'lost');
  db.recordActivity(b, 'loveall', 'rally', null, 31, null);
  await bests({ 'loveall.rally': 44 });
  assert.deepEqual(await rows('loveall.ladder'), [['Bo', 4]]);
  assert.deepEqual(await rows('loveall.rally'), [['Ada', 44], ['Bo', 31]]);
  // Color Stack: a board counts once however often it is sorted, and only for its own level.
  for (const label of ['Easy 1', 'Easy 1', 'Easy 2', 'Hard 1']) db.recordActivity(b, 'stack', 'solo', label, 24, 'solved');
  await bests({ 'stack.easy': 5 });
  db.recordActivity(a, 'stack', 'room', 'vs Bo', 27, 'won');
  assert.deepEqual(await rows('stack.easy'), [['Ada', 5], ['Bo', 2]]);
  assert.deepEqual(await rows('stack.medium'), []);
  assert.deepEqual(await rows('stack.hard'), [['Bo', 1]]);
  assert.deepEqual(await rows('stack.room'), [['Ada', 1]]);

  db.setDisabled(b, true);
  assert.deepEqual(await rows('excuse.solo'), [['Ada', 12]]);
  await app.close();
});

test('scores read naturally, and ties share a place', () => {
  assert.equal(formatScore(1, ['win', 'wins']), '1 win');
  assert.equal(formatScore(425, 'time'), '42.5s');
  assert.equal(formatScore(1259, 'time'), '2:05');
  const r = (score: number) => ({ userId: score, name: 'x', score });
  assert.deepEqual(places([r(9), r(7), r(7), r(3)]), [1, 2, 2, 4]);
});
