import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlayView, RoundResultView } from '../../../shared/pocket-duel.ts';
import { backoffMs } from './duelSocket.ts';
import { startOf } from '../../../shared/pocket.ts';
import { msLeft, outcomeOf, predictTap, rebase, roundReason, routeWords, swapsLeft, type PendingTap } from './duelModel.ts';

const play = (over: Partial<PlayView> = {}): PlayView => ({
  state: ['CAKE', 'LOAF', 'BUNS', 'X'], swaps: 2, status: 'solved',
  moves: [
    { row: 0, col: 0, from: 'FAKE', to: 'CAKE', in: 'C', out: 'F' },
    { row: 1, col: 3, from: 'LOAN', to: 'LOAF', in: 'F', out: 'N' },
  ],
  ...over,
});
const result = (over: Partial<RoundResultView>): RoundResultView => ({
  round: 0, bids: [3, 5], mode: 'single', prover: 0, scored: [1, 0], plays: [play(), null], reason: 'solved', ...over,
});

test('time left counts from the server clock at receipt, not the local one', () => {
  // deadline 10 s past the server's now; 2.5 s of local time have passed since the view arrived
  assert.equal(msLeft(1_010_000, 1_000_000, 500, 3_000), 7_500);
  assert.equal(msLeft(1_000_000, 1_000_000, 500, 500), 0);
  assert.ok(msLeft(1_000_000, 1_000_000, 500, 900) < 0);
});

test('swaps left never go below zero', () => {
  assert.equal(swapsLeft(3, play({ swaps: 1 })), 2);
  assert.equal(swapsLeft(3, play({ swaps: 5 })), 0);
});

test('a route reads as word to word, one line per swap', () => {
  assert.deepEqual(routeWords(play()), ['FAKE \u2192 CAKE', 'LOAN \u2192 LOAF']);
});

test('round reasons name the right player', () => {
  const names: [string, string] = ['Ana', 'Bo'];
  assert.equal(roundReason(result({}), 0, names), 'You proved it in 2');
  assert.equal(roundReason(result({}), 1, names), 'Ana proved it in 2');
  assert.equal(roundReason(result({ reason: 'timeout' }), 1, names), 'Out of time');
  assert.equal(roundReason(result({ reason: 'conceded' }), 0, names), 'You conceded');
  assert.equal(roundReason(result({ reason: 'exhausted' }), 1, names), 'Ana ran out of swaps');
  assert.equal(roundReason(result({ reason: 'no-bids', bids: [null, null], mode: 'none' }), 0, names), 'Nobody bid in time');
  const equal = result({ mode: 'equal', reason: 'equal', prover: null, plays: [play(), play({ status: 'timeout', swaps: 1 })], scored: [1, 0] });
  assert.equal(roundReason(equal, 0, names), 'You solved it in 2; Bo ran out of time');
});

test('the outcome is from your seat', () => {
  assert.equal(outcomeOf({ winner: 0, you: 0 }), 'win');
  assert.equal(outcomeOf({ winner: 1, you: 0 }), 'lose');
  assert.equal(outcomeOf({ winner: 'draw', you: 1 }), 'draw');
  assert.equal(outcomeOf({ winner: null, you: 1 }), null);
});

test('reconnect backoff grows and caps', () => {
  const at = (n: number) => backoffMs(n, 0.5);
  assert.equal(at(0), 400);
  assert.equal(at(1), 800);
  assert.equal(at(3), 3200);
  assert.equal(at(10), 8000);
});

// The public tutorial board: FAKE LOAN BUGS with C in the pocket, bakery.
const LEX = new Set(['FAKE', 'LOAN', 'BUGS', 'CAKE', 'LOAF', 'BUNS', 'COAN', 'FOAN']);
const isFit = (w: string) => ['CAKE', 'LOAF', 'BUNS'].includes(w);
const start = startOf({ words: ['FAKE', 'LOAN', 'BUGS'], pocket: 'C' });
const committed = { state: start, moves: [] };
const tap = (id: string, row: number, col: number, at = 0, acked = false): PendingTap => ({ id, row, col, acked, round: 0, at });

test('an illegal tap is refused locally and a legal one shows at once', () => {
  const bad = predictTap(committed, [], 0, 1, LEX, 3, isFit); // FCKE is not a word
  assert.ok(!bad.ok && bad.reason === 'rejected' && bad.text.length > 0);
  const good = predictTap(committed, [], 0, 0, LEX, 3, isFit);
  assert.ok(good.ok);
  assert.deepEqual(good.ok && good.state, ['CAKE', 'LOAN', 'BUGS', 'F']);
});

test('taps stack on pending moves, and stop at the limit', () => {
  const second = predictTap(committed, [tap('a', 0, 0, 0)], 1, 3, LEX, 3, isFit);
  assert.ok(second.ok && second.moves.length === 2 && second.state[1] === 'LOAF');
  const over = predictTap(committed, [tap('a', 0, 0, 0)], 1, 3, LEX, 1, isFit);
  assert.ok(!over.ok && over.reason === 'limit');
});

test('no more predicted swaps once the board is solved', () => {
  const pend = [tap('a', 0, 0, 0), tap('b', 1, 3, 1), tap('c', 2, 2, 2)];
  const r = rebase(committed, pend, LEX, 9);
  assert.deepEqual(r.state, ['CAKE', 'LOAF', 'BUNS', 'G']);
  const after = predictTap(committed, pend, 0, 0, LEX, 9, isFit);
  assert.ok(!after.ok && after.reason === 'solved');
});

test('rebase drops what the server committed and re-applies the rest', () => {
  const first = rebase(committed, [tap('a', 0, 0, 0), tap('b', 1, 3, 1)], LEX, 5);
  // the server's view now holds the first swap; its pending entry is dropped by the caller
  const view = rebase(committed, [tap('a', 0, 0, 0)], LEX, 5);
  const again = rebase(view, [tap('b', 1, 3, 1)], LEX, 5);
  assert.deepEqual(again.state, first.state);
  assert.equal(again.moves.length, 2);
  assert.equal(again.kept.length, 1);
});

test('a rolled back tap leaves the later ones that still apply', () => {
  const r = rebase(committed, [tap('b', 1, 3, 0), tap('a', 0, 0, 1)], LEX, 5); // pocket is C: LOAC is not a word, so b is dropped
  assert.deepEqual(r.kept.map((p) => [p.id, p.at]), [['a', 0]], 'kept taps are re-indexed');
  assert.deepEqual(r.state, ['CAKE', 'LOAN', 'BUGS', 'F']);
});

test('a tap the server committed whose ack was lost is not applied twice', () => {
  const a = tap('a', 0, 0, 0);
  const view = rebase(committed, [a], LEX, 5); // the server's view after the reconnect holds the move
  const r = rebase({ state: view.state, moves: view.moves }, [a], LEX, 5);
  assert.deepEqual(r.state, view.state);
  assert.equal(r.moves.length, 1);
  assert.equal(r.kept.length, 0);
});

test('a tap the server never got is still on show, and applied once', () => {
  const a = tap('a', 0, 0, 0);
  const r = rebase(committed, [a], LEX, 5);
  assert.equal(r.moves.length, 1);
  assert.deepEqual(r.kept.map((p) => p.id), ['a']);
  // sent again after the reconnect and committed: the next view has it, and the entry goes
  const next = rebase({ state: r.state, moves: r.moves }, r.kept, LEX, 5);
  assert.equal(next.moves.length, 1);
  assert.equal(next.kept.length, 0);
});

test('a view two moves ahead drops both pending taps and keeps a third', () => {
  const two = rebase(committed, [tap('a', 0, 0, 0), tap('b', 1, 3, 1)], LEX, 5);
  const r = rebase({ state: two.state, moves: two.moves }, [tap('a', 0, 0, 0), tap('b', 1, 3, 1), tap('c', 2, 2, 2)], LEX, 5);
  assert.deepEqual(r.kept.map((p) => p.id), ['c']);
  assert.equal(r.moves.length, 3);
  assert.deepEqual(r.state, ['CAKE', 'LOAF', 'BUNS', 'G']);
});
