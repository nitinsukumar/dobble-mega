import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lexicon } from '../../../shared/pocket.ts';
import type { BoardView } from '../../../shared/pocket-api.ts';
import { LOAD_FAILED, LOST_SAVE, inProgress, legacyKey, memoryStorage, openAttempt, readSave, saveKey, writeSave, type OpenDeps, type Save } from './save.ts';
import { fitHash } from '../../../shared/pocket.ts';
import { emptyProgress, loadProgress, recordFinish, saveProgress } from './progress.ts';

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
  assert.deepEqual(fetched, [['PL-007', 1]]);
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

test('a migrated v1 save that is already won is solved once, as assisted', async () => {
  const salt = 's';
  const won = board({ fit: { salt, hashes: ['CAKE', 'LOAF', 'BUNS'].map((w) => fitHash(salt, w)) } });
  const store = memoryStorage();
  store.setItem(legacyKey('PL-007'), JSON.stringify({ moves: ROUTE }));
  const o = await openAttempt(store, won, deps());
  assert.equal(o.assisted, true);
  assert.ok(o.finishedAt);
  const p = loadProgress(store);
  assert.equal(p.solved['PL-007'].assisted, true);
  assert.deepEqual(p.bestUnassisted, {});
  assert.equal(readSave(store, 'PL-007')?.finishedAt, o.finishedAt);
  // an existing solve is never overwritten
  const first = recordFinish(emptyProgress(), { id: 'PL-007', swaps: 3, assisted: false, at: 7 });
  saveProgress(store, first);
  store.setItem(legacyKey('PL-007'), JSON.stringify({ moves: ROUTE }));
  store.removeItem(saveKey('PL-007'));
  await openAttempt(store, won, deps());
  assert.deepEqual(loadProgress(store), first);
});

test('a v1 save that does not replay is dropped', async () => {
  const store = memoryStorage();
  store.setItem(legacyKey('PL-007'), JSON.stringify({ moves: [{ row: 0, col: 1 }] }));
  const o = await openAttempt(store, board(), deps());
  assert.equal(o.notice, LOST_SAVE);
  assert.equal(store.getItem(legacyKey('PL-007')), null);
  assert.equal(readSave(store, 'PL-007'), null);
});

test('in progress: a save with moves that has not finished', () => {
  const store = memoryStorage();
  assert.equal(inProgress(store, 'PL-007'), false);
  writeSave(store, save());
  assert.equal(inProgress(store, 'PL-007'), true);
  writeSave(store, save({ finishedAt: 5 }));
  assert.equal(inProgress(store, 'PL-007'), false);
  writeSave(store, save({ taps: [] }));
  assert.equal(inProgress(store, 'PL-007'), false);
});
