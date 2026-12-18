import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitHash } from '../../../shared/pocket.ts';
import { fitTester } from './api.ts';
import { PocketGame } from './game.ts';

// The public tutorial board: FAKE LOAN BUGS with C in the pocket, themed "bakery".
const LEX = new Set(['FAKE', 'LOAN', 'BUGS', 'CAKE', 'LOAF', 'BUNS', 'COAN', 'FOAN']);
const salt = 'test-salt';
const fit = fitTester({ salt, hashes: ['CAKE', 'LOAF', 'BUNS'].map((w) => fitHash(salt, w)) });
const board = { words: ['FAKE', 'LOAN', 'BUGS'], pocket: 'C' };
const fresh = () => new PocketGame(board, LEX, fit);

test('taps apply one after the other, even back to back', () => {
  const g = fresh();
  const a = g.tap(0, 0);
  const b = g.tap(1, 3); // reads the state the first tap just wrote: the pocket is F now
  assert.ok(a.ok && b.ok);
  assert.deepEqual(g.snapshot().state, ['CAKE', 'LOAF', 'BUGS', 'N']);
  assert.deepEqual(g.snapshot().fit, [true, true, false]);
  assert.equal(g.snapshot().won, false);
});

test('three swaps win, and the taps replay the route', () => {
  const g = fresh();
  g.tap(0, 0);
  g.tap(1, 3);
  const last = g.tap(2, 2);
  assert.ok(last.ok && last.won);
  const s = g.snapshot();
  assert.equal(s.won, true);
  assert.deepEqual(s.taps, [{ row: 0, col: 0 }, { row: 1, col: 3 }, { row: 2, col: 2 }]);
});

test('a rejected tap changes nothing, says why, and counts up so the same tile can shake twice', () => {
  const g = fresh();
  const r = g.tap(0, 1); // FCKE is not a word
  assert.ok(!r.ok && r.reason === 'not-a-word');
  assert.match(r.text, /isn't in the play dictionary/);
  const first = g.snapshot().shake!;
  g.tap(0, 1);
  assert.equal(g.snapshot().shake!.n, first.n + 1);
  assert.deepEqual(g.snapshot().state, ['FAKE', 'LOAN', 'BUGS', 'C']);
  assert.equal(g.snapshot().moves.length, 0);
});

test('a tap that would not change the word is rejected as such', () => {
  const g = new PocketGame({ words: ['FAKE', 'LOAN', 'BUGS'], pocket: 'A' }, LEX, fit);
  const r = g.tap(0, 1); // the A is already there
  assert.ok(!r.ok && r.reason === 'unchanged');
  assert.equal(r.text, "That wouldn't change the word");
});

test('undo restores the board exactly and is counted; reset clears the history', () => {
  const g = fresh();
  g.tap(0, 0);
  g.tap(1, 3);
  assert.equal(g.undo(), true);
  let s = g.snapshot();
  assert.deepEqual(s.state, ['CAKE', 'LOAN', 'BUGS', 'F']);
  assert.equal(s.undos, 1);
  assert.equal(s.lastMove, null);
  g.reset();
  s = g.snapshot();
  assert.deepEqual(s.state, ['FAKE', 'LOAN', 'BUGS', 'C']);
  assert.equal(s.moves.length, 0);
  assert.equal(g.undo(), false);
});

test('a finished board takes no more swaps', () => {
  const g = fresh();
  g.tap(0, 0);
  g.tap(1, 3);
  g.tap(2, 2);
  const r = g.tap(0, 0);
  assert.ok(!r.ok && r.reason === 'solved');
  assert.equal(g.snapshot().moves.length, 3);
  assert.equal(g.snapshot().shake, null);
});

test('saved taps restore silently', () => {
  const g = new PocketGame(board, LEX, fit, [{ row: 0, col: 0 }, { row: 1, col: 3 }]);
  const s = g.snapshot();
  assert.deepEqual(s.state, ['CAKE', 'LOAF', 'BUGS', 'N']);
  assert.equal(s.moves.length, 2);
  assert.equal(s.lastMove, null);
});
