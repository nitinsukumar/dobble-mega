import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lexicon } from '../../../shared/pocket.ts';
import type { BoardView } from '../../../shared/pocket-api.ts';
import { LOAD_FAILED, LOST_SAVE, legacyKey, memoryStorage, openAttempt, progressOf, readSave, saveKey, writeSave, type OpenDeps, type Save } from './save.ts';
import { fitHash } from '../../../shared/pocket.ts';
import { emptyStats, liveStreak, loadStats, recordFinish, saveStats, type Finish } from './stats.ts';

// The public tutorial board: FAKE LOAN BUGS with C in the pocket. Three taps win it.
const LEX: Lexicon = new Set(['FAKE', 'LOAN', 'BUGS', 'CAKE', 'LOAF', 'BUNS', 'COAN', 'FOAN']);
const ROUTE = [{ row: 0, col: 0 }, { row: 1, col: 3 }, { row: 2, col: 2 }];
const board = (over: Partial<BoardView> = {}): BoardView => ({
  id: 'PL-007', version: 2, kind: 'daily', theme: { id: 'bakery', name: 'bakery', clue: 'c' },
  words: ['FAKE', 'LOAN', 'BUGS'], pocket: 'C', day: 7, date: '2026-01-07', fit: { salt: 's', hashes: [] }, ...over,
});
const save = (over: Partial<Save> = {}): Save => ({ schema: 2, version: 2, id: 'PL-007', date: '2026-01-07', taps: ROUTE.slice(0, 2), assisted: false, practice: false, ...over });
const deps = (over: Partial<OpenDeps> = {}): OpenDeps => ({
  loadLexicon: async () => LEX,
  fetchBoard: async () => { throw new Error('should not fetch'); },
  ...over,
});

test('a save round-trips through storage and restores by replay', async () => {
  const store = memoryStorage();
  writeSave(store, save({ assisted: true }));
  assert.deepEqual(readSave(store, 'PL-007'), save({ assisted: true }));
  const o = await openAttempt(store, board(), deps());
  assert.deepEqual(o.taps, ROUTE.slice(0, 2));
  assert.equal(o.assisted, true);
  assert.equal(o.notice, undefined);
});

test('malformed saves read as nothing', () => {
  const store = memoryStorage();
  for (const bad of ['not json', '{}', JSON.stringify({ ...save(), schema: 1 }), JSON.stringify({ ...save(), taps: [{ row: 'a' }] }), JSON.stringify({ ...save(), id: 'PL-008' })]) {
    store.setItem(saveKey('PL-007'), bad);
    assert.equal(readSave(store, 'PL-007'), null);
  }
});

test('a save that no longer replays is dropped quietly, with a notice', async () => {
  const store = memoryStorage();
  writeSave(store, save({ taps: [{ row: 0, col: 1 }] })); // FCKE is not a word
  const o = await openAttempt(store, board(), deps());
  assert.deepEqual(o.taps, []);
  assert.equal(o.notice, LOST_SAVE);
  assert.equal(store.getItem(saveKey('PL-007')), null);
});

test('a save from an older pack version replays on that version of the board', async () => {
  const store = memoryStorage();
  writeSave(store, save({ version: 1 }));
  const old = board({ version: 1 });
  const fetched: [string, number][] = [];
  const o = await openAttempt(store, board({ version: 2 }), deps({ fetchBoard: async (d, v) => (fetched.push([d, v]), old) }));
  assert.deepEqual(fetched, [['2026-01-07', 1]]);
  assert.equal(o.board.version, 1);
  assert.equal(o.taps.length, 2);
});

test('a network failure keeps the save; a 404 or a changed start discards it', async () => {
  const store = memoryStorage();
  writeSave(store, save({ version: 1 }));
  await assert.rejects(openAttempt(store, board(), deps({ fetchBoard: async () => { throw Object.assign(new Error('offline'), { status: 0 }); } })), { message: LOAD_FAILED });
  await assert.rejects(openAttempt(store, board(), deps({ fetchBoard: async () => board({ version: 1 }), loadLexicon: async () => { throw Object.assign(new Error('503'), { status: 503 }); } })), { message: LOAD_FAILED });
  assert.deepEqual(readSave(store, 'PL-007'), save({ version: 1 }));
  const gone = await openAttempt(store, board(), deps({ fetchBoard: async () => { throw Object.assign(new Error('404'), { status: 404 }); } }));
  assert.equal(gone.notice, LOST_SAVE);
  assert.equal(readSave(store, 'PL-007'), null);
  writeSave(store, save({ version: 1 }));
  const moved = await openAttempt(store, board(), deps({ fetchBoard: async () => board({ version: 1, words: ['LOAN', 'FAKE', 'BUGS'] }) }));
  assert.equal(moved.notice, LOST_SAVE); // the start differs, so the taps no longer replay
});

test('a v1 save is migrated to v2 when it replays', async () => {
  const store = memoryStorage();
  store.setItem(legacyKey('PL-007'), JSON.stringify({ moves: ROUTE.slice(0, 2) }));
  const o = await openAttempt(store, board(), deps());
  assert.deepEqual(o.taps, ROUTE.slice(0, 2));
  assert.equal(o.notice, undefined);
  assert.deepEqual(readSave(store, 'PL-007'), save());
  assert.equal(store.getItem(legacyKey('PL-007')), null);
});

test('a migrated v1 save that is already won counts once, as assisted, for its own date', async () => {
  const salt = 's';
  const won = board({ fit: { salt, hashes: ['CAKE', 'LOAF', 'BUNS'].map((w) => fitHash(salt, w)) } });
  const store = memoryStorage();
  store.setItem(legacyKey('PL-007'), JSON.stringify({ moves: ROUTE }));
  const o = await openAttempt(store, won, deps());
  assert.equal(o.assisted, true);
  assert.ok(o.finishedAt);
  const stats = loadStats(store);
  assert.equal(stats.completed['2026-01-07'].assisted, true);
  assert.deepEqual(stats.bestUnassisted, {});
  assert.equal(stats.streak.lastDate, null); // never touches the streak
  assert.equal(readSave(store, 'PL-007')?.finishedAt, o.finishedAt);
  // an existing completion for that date is never overwritten
  const first = recordFinish(emptyStats(), { id: 'PL-007', date: '2026-01-07', swaps: 3, assisted: false, practice: false, daily: true, at: 7 });
  saveStats(store, first);
  store.setItem(legacyKey('PL-007'), JSON.stringify({ moves: ROUTE }));
  store.removeItem(saveKey('PL-007'));
  await openAttempt(store, won, deps());
  assert.deepEqual(loadStats(store), first);
});

test('a v1 save that does not replay is dropped', async () => {
  const store = memoryStorage();
  store.setItem(legacyKey('PL-007'), JSON.stringify({ moves: [{ row: 0, col: 1 }] }));
  const o = await openAttempt(store, board(), deps());
  assert.equal(o.notice, LOST_SAVE);
  assert.equal(store.getItem(legacyKey('PL-007')), null);
  assert.equal(readSave(store, 'PL-007'), null);
});

test('progress: done beats a save, a save with moves is in progress, a finished or empty one is not', () => {
  const store = memoryStorage();
  assert.equal(progressOf(store, 'PL-007', false), 'none');
  writeSave(store, save());
  assert.equal(progressOf(store, 'PL-007', false), 'progress');
  assert.equal(progressOf(store, 'PL-007', true), 'done');
  writeSave(store, save({ finishedAt: 5 }));
  assert.equal(progressOf(store, 'PL-007', false), 'none');
  writeSave(store, save({ taps: [] }));
  assert.equal(progressOf(store, 'PL-007', false), 'none');
});

// ---- stats ----

const fin = (date: string, over: Partial<Finish> = {}): Finish => ({ id: `id-${date}`, date, swaps: 5, assisted: false, practice: false, daily: true, at: 1000, ...over });

test('the first non-practice finish of a date is recorded once', () => {
  let s = recordFinish(emptyStats(), fin('2026-01-07'));
  assert.deepEqual(s.completed['2026-01-07'], { firstFinishAt: 1000, swaps: 5, assisted: false });
  assert.equal(s.bestUnassisted['id-2026-01-07'], 5);
  assert.deepEqual(s.streak, { current: 1, best: 1, lastDate: '2026-01-07' });
  const again = recordFinish(s, fin('2026-01-07', { swaps: 5, at: 9 }));
  assert.equal(again, s); // a replay that is no better changes nothing
  assert.equal(recordFinish(s, fin('2026-01-07', { swaps: 3, at: 9 })).completed['2026-01-07'].swaps, 5); // a better one only lowers the best
  s = recordFinish(s, fin('2026-01-08', { practice: true }));
  assert.equal(s.completed['2026-01-08'], undefined);
});

test('an unassisted practice or replay finish can lower the best, but never counts as a completion or streak day', () => {
  const s = recordFinish(emptyStats(), fin('2026-01-07', { swaps: 5 }));
  const practice = recordFinish(s, fin('2026-01-07', { swaps: 4, practice: true, at: 9 }));
  assert.equal(practice.bestUnassisted['id-2026-01-07'], 4);
  assert.deepEqual(practice.completed, s.completed);
  assert.deepEqual(practice.streak, s.streak);
  const replay = recordFinish(practice, fin('2026-01-07', { swaps: 3, at: 10 })); // a finished date again
  assert.equal(replay.bestUnassisted['id-2026-01-07'], 3);
  assert.equal(replay.completed['2026-01-07'].swaps, 5, 'the first finish stays');
  assert.equal(recordFinish(replay, fin('2026-01-07', { swaps: 3, practice: true })), replay, 'a tie changes nothing');
  assert.equal(recordFinish(replay, fin('2026-01-07', { swaps: 2, practice: true, assisted: true })), replay, 'assisted never sets a best');
  const fresh = recordFinish(emptyStats(), fin('2026-01-08', { swaps: 6, practice: true }));
  assert.equal(fresh.bestUnassisted['id-2026-01-08'], 6);
  assert.equal(fresh.completed['2026-01-08'], undefined);
});

test('the streak counts consecutive UTC dates, resets on a gap, and keeps its best', () => {
  let s = emptyStats();
  for (const d of ['2026-01-07', '2026-01-08', '2026-01-09']) s = recordFinish(s, fin(d));
  assert.deepEqual(s.streak, { current: 3, best: 3, lastDate: '2026-01-09' });
  s = recordFinish(s, fin('2026-01-11'));
  assert.deepEqual(s.streak, { current: 1, best: 3, lastDate: '2026-01-11' });
  s = recordFinish(s, fin('2026-01-31'));
  assert.deepEqual(s.streak, { current: 1, best: 3, lastDate: '2026-01-31' });
  s = recordFinish(emptyStats(), fin('2026-02-28'));
  s = recordFinish(s, fin('2026-03-01')); // month boundary
  assert.equal(s.streak.current, 2);
});

test('archive finishes record completion and best, but never touch the streak', () => {
  let s = recordFinish(emptyStats(), fin('2026-01-05', { daily: false, swaps: 6 }));
  assert.equal(s.completed['2026-01-05'].swaps, 6);
  assert.equal(s.bestUnassisted['id-2026-01-05'], 6);
  assert.deepEqual(s.streak, emptyStats().streak);
  s = recordFinish(s, fin('2026-01-07'));
  s = recordFinish(s, fin('2026-01-06', { daily: false }));
  assert.deepEqual(s.streak, { current: 1, best: 1, lastDate: '2026-01-07' });
});

test('an assisted finish counts as complete but sets no unassisted best', () => {
  const s = recordFinish(emptyStats(), fin('2026-01-07', { assisted: true }));
  assert.equal(s.completed['2026-01-07'].assisted, true);
  assert.deepEqual(s.bestUnassisted, {});
});

test('the live streak lapses after a missed day, and is zero before any daily finish', () => {
  const s = recordFinish(emptyStats(), fin('2026-01-07'));
  assert.equal(liveStreak(emptyStats(), '2026-01-07'), 0);
  assert.equal(liveStreak(s, '2026-01-07'), 1);
  assert.equal(liveStreak(s, '2026-01-08'), 1);
  assert.equal(liveStreak(s, '2026-01-09'), 0);
});

test('stats round-trip through storage and survive junk', () => {
  const store = memoryStorage();
  const s = recordFinish(emptyStats(), fin('2026-01-07'));
  saveStats(store, s);
  assert.deepEqual(loadStats(store), s);
  store.setItem('pocket.stats.v1', '{"completed":3}');
  assert.deepEqual(loadStats(store), emptyStats());
  store.setItem('pocket.stats.v1', 'nope');
  assert.deepEqual(loadStats(store), emptyStats());
});
