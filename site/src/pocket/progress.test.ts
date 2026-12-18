import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PathEntry } from '../../../shared/pocket-api.ts';
import { OLD_STATS_KEY, PROGRESS_KEY, emptyProgress, isPerfect, loadProgress, nextUnsolved, nodeState, perfectCount, recordFinish, recordPar, saveProgress, tally, type Finish } from './progress.ts';
import { memoryStorage, saveKey, writeSave, type Save } from './save.ts';

const fin = (id: string, over: Partial<Finish> = {}): Finish => ({ id, swaps: 5, assisted: false, at: 1000, ...over });
const path: PathEntry[] = [
  { id: 'a', n: 1, difficulty: 'easy', theme: 't' },
  { id: 'b', n: 2, difficulty: 'easy', theme: 't' },
  { id: 'c', n: 3, difficulty: 'medium', theme: 't' },
  { id: 'd', n: 4, difficulty: 'hard', theme: 't' },
];
const save = (id: string, over: Partial<Save> = {}): Save => ({ schema: 2, version: 2, id, date: '2026-01-07', taps: [{ row: 0, col: 0 }], assisted: false, practice: false, ...over });

test('the first finish of any kind solves a board, once', () => {
  const s = recordFinish(emptyProgress(), fin('a', { swaps: 6, at: 1 }));
  assert.deepEqual(s.solved.a, { at: 1, swaps: 6, par: null, assisted: false });
  assert.equal(s.bestUnassisted.a, 6);
  // a replay changes the best only, never the first solve
  const better = recordFinish(s, fin('a', { swaps: 4, at: 9 }));
  assert.deepEqual(better.solved.a, s.solved.a);
  assert.equal(better.bestUnassisted.a, 4);
  assert.equal(recordFinish(better, fin('a', { swaps: 4, at: 10 })), better, 'a tie changes nothing');
  assert.equal(recordFinish(better, fin('a', { swaps: 2, assisted: true })), better, 'assisted never sets a best');
});

test('an assisted first finish is solved with no best', () => {
  const s = recordFinish(emptyProgress(), fin('a', { assisted: true }));
  assert.equal(s.solved.a.assisted, true);
  assert.deepEqual(s.bestUnassisted, {});
});

test('perfect needs an unassisted finish at par, and par is known only after a reveal', () => {
  let s = recordFinish(emptyProgress(), fin('a', { swaps: 4 }));
  assert.equal(isPerfect(s, 'a'), false, 'par unknown');
  s = recordPar(s, 'a', 4);
  assert.equal(isPerfect(s, 'a'), true);
  assert.equal(nodeState(s, 'a', false), 'perfect');
  assert.equal(recordPar(s, 'a', 4), s);
  assert.equal(recordPar(s, 'zzz', 4), s, 'no par for an unsolved board');

  let h = recordPar(recordFinish(emptyProgress(), fin('b', { swaps: 4, assisted: true })), 'b', 4);
  assert.equal(isPerfect(h, 'b'), false, 'assisted at par is not perfect');
  assert.equal(nodeState(h, 'b', false), 'solved');
  h = recordFinish(h, fin('b', { swaps: 4 })); // a later clean replay at par makes it perfect
  assert.equal(isPerfect(h, 'b'), true);
});

test('node states: unsolved, in progress, solved, perfect', () => {
  const p = recordFinish(emptyProgress(), fin('a'));
  assert.equal(nodeState(p, 'b', false), 'unsolved');
  assert.equal(nodeState(p, 'b', true), 'progress');
  assert.equal(nodeState(p, 'a', true), 'solved');
});

test('next unsolved follows path order, wraps, and ends at null', () => {
  let p = emptyProgress();
  assert.equal(nextUnsolved(path, p)?.id, 'a');
  p = recordFinish(p, fin('a'));
  assert.equal(nextUnsolved(path, p)?.id, 'b');
  assert.equal(nextUnsolved(path, p, 'a')?.id, 'b');
  assert.equal(nextUnsolved(path, p, 'd')?.id, 'b', 'wraps to the first unsolved');
  p = recordFinish(recordFinish(p, fin('c')), fin('d'));
  assert.equal(nextUnsolved(path, p, 'c')?.id, 'b');
  p = recordFinish(p, fin('b'));
  assert.equal(nextUnsolved(path, p), null);
  assert.equal(nextUnsolved(path, p, 'b'), null);
});

test('tallies count per section and perfect boards', () => {
  let p = recordPar(recordFinish(emptyProgress(), fin('a', { swaps: 3 })), 'a', 3);
  p = recordFinish(p, fin('c'));
  assert.deepEqual(tally(path, p), { solved: 2, total: 4 });
  assert.deepEqual(tally(path, p, 'easy'), { solved: 1, total: 2 });
  assert.deepEqual(tally(path, p, 'hard'), { solved: 0, total: 1 });
  assert.equal(perfectCount(path, p), 1);
  assert.equal(perfectCount(path, recordFinish(emptyProgress(), fin('zzz'))), 0, 'ids off the path do not count');
});

test('progress round-trips through storage and survives junk', () => {
  const store = memoryStorage();
  const p = recordPar(recordFinish(emptyProgress(), fin('a', { swaps: 3 })), 'a', 3);
  saveProgress(store, p);
  assert.deepEqual(loadProgress(store), p);
  store.setItem(PROGRESS_KEY, '{"solved":3}');
  assert.deepEqual(loadProgress(store), emptyProgress(), 'junk falls back to a migration of an empty store');
  assert.equal(store.getItem(`${PROGRESS_KEY}.bad`), '{"solved":3}', 'the unreadable bytes are kept');
});

test('a corrupt progress key is copied aside before rebuilding; an absent one is not', () => {
  const store = memoryStorage();
  loadProgress(store);
  assert.equal(store.getItem(`${PROGRESS_KEY}.bad`), null, 'nothing to rescue when the key was absent');
  store.setItem(PROGRESS_KEY, 'not json');
  loadProgress(store);
  assert.equal(store.getItem(`${PROGRESS_KEY}.bad`), 'not json');
  assert.ok(parse(store.getItem(PROGRESS_KEY)), 'a fresh, valid progress is stored');
});
const parse = (raw: string | null) => (raw ? (JSON.parse(raw) as unknown) : null);

test('migration: finished saves become solved, old best scores carry over, old keys stay', () => {
  const store = memoryStorage();
  writeSave(store, save('a', { finishedAt: 50, taps: [{ row: 0, col: 0 }, { row: 1, col: 1 }], assisted: true }));
  writeSave(store, save('b')); // in progress: not solved
  writeSave(store, save('c', { finishedAt: 60, practice: true }));
  store.setItem('unrelated', 'x');
  const old = { completed: { '2026-01-07': { firstFinishAt: 1, swaps: 3, assisted: false } }, bestUnassisted: { c: 3, zz: 4 }, streak: { current: 2, best: 2, lastDate: '2026-01-08' } };
  store.setItem(OLD_STATS_KEY, JSON.stringify(old));
  const p = loadProgress(store);
  assert.deepEqual(Object.keys(p.solved).sort(), ['a', 'c']);
  assert.deepEqual(p.solved.a, { at: 50, swaps: 2, par: null, assisted: true });
  assert.equal(p.solved.c.par, null);
  assert.deepEqual(p.bestUnassisted, { c: 3, zz: 4 });
  assert.ok(store.getItem(saveKey('a')) && store.getItem(OLD_STATS_KEY), 'old keys are left alone');
  assert.ok(store.getItem(PROGRESS_KEY), 'the result is stored, so it runs once');
  // a later load reads the stored progress and does not scan again
  writeSave(store, save('d', { finishedAt: 70 }));
  assert.equal(loadProgress(store).solved.d, undefined);
  // par arrives with the next reveal, and perfect follows
  assert.equal(isPerfect(recordPar(p, 'c', 3), 'c'), true);
});

test('migration with no old data gives an empty, stored progress', () => {
  const store = memoryStorage();
  assert.deepEqual(loadProgress(store), emptyProgress());
  assert.ok(store.getItem(PROGRESS_KEY));
});
