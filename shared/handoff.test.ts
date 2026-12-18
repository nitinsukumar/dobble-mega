import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEA, FIRE, fixture } from './handoff.fixtures.ts';
import {
  addDays, analyze, board, bruteForceRoutes, daysBetween, deadEnd, dayEnds, fmtTenths, freshRun, istDay, offRoute,
  publishProblems, ranks, score, submit, weekStart, type Phrase, type Puzzle, type RunState,
} from './handoff.ts';

const lex = (p: Puzzle) => new Map<string, Phrase>(p.phraseIds.map((id) => {
  const [left, right] = id.split('/');
  return [id, { id, left, right, display: left + right, sense: '', source: { publisher: 'x', url: 'x' } }];
}));

/** Plays [row, word] checks and returns the final state, asserting each kind. */
function play(p: Puzzle, moves: [number, string, 'fit' | 'miss' | 'ignored'][]): RunState {
  const b = board(p);
  let s = freshRun();
  for (const [row, word, kind] of moves) {
    const o = submit(b, s, row, word);
    assert.equal(o.kind, kind, `row ${row} ${word}: expected ${kind}, got ${o.kind}`);
    s = o.state;
  }
  return s;
}

test('SEA: DOG → TOY → CAR clears in three attempts', () => {
  const s = play(SEA, [[0, 'dog', 'fit'], [1, 'toy', 'fit'], [2, 'car', 'fit']]);
  assert.deepEqual(s, { path: ['dog', 'toy', 'car'], attempts: 3, rewinds: 0, done: true });
});

test('SEA: FOOD is accepted, dead-ends, and changing it to TOY clears in four', () => {
  const b = board(SEA);
  let s = play(SEA, [[0, 'dog', 'fit'], [1, 'food', 'fit']]);
  assert.equal(deadEnd(b, s), true);
  s = submit(b, s, 1, 'toy').state;
  assert.equal(deadEnd(b, s), false);
  s = submit(b, s, 2, 'car').state;
  assert.deepEqual(s, { path: ['dog', 'toy', 'car'], attempts: 4, rewinds: 1, done: true });
});

test('SEA: BIRD → FEED, then changing row one drops FEED; clears in five', () => {
  const b = board(SEA);
  let s = play(SEA, [[0, 'bird', 'fit'], [1, 'feed', 'fit']]);
  assert.equal(deadEnd(b, s), true);
  const o = submit(b, s, 0, 'dog');
  assert.equal(o.kind, 'fit');
  assert.deepEqual(o.state.path, ['dog']);
  s = o.state;
  s = submit(b, s, 1, 'toy').state;
  s = submit(b, s, 2, 'car').state;
  assert.equal(s.done, true);
  assert.equal(s.attempts, 5);
});

test('FIRE: ENGINE → REPAIR are both accepted, then a third-row dead end; rewind to row one', () => {
  const b = board(FIRE);
  let s = play(FIRE, [[0, 'engine', 'fit'], [1, 'repair', 'fit']]);
  assert.equal(deadEnd(b, s), true);
  const o = submit(b, s, 0, 'work');
  assert.equal(o.kind, 'fit');
  assert.deepEqual(o.state.path, ['work']);
});

test('FIRE: WORK BOOK CLUB DINNER dead-ends at row five; HOUSE then CAT finishes in six', () => {
  const b = board(FIRE);
  let s = play(FIRE, [[0, 'work', 'fit'], [1, 'book', 'fit'], [2, 'club', 'fit'], [3, 'dinner', 'fit']]);
  assert.equal(deadEnd(b, s), true);
  s = submit(b, s, 3, 'house').state;
  s = submit(b, s, 4, 'cat').state;
  assert.equal(s.done, true);
  assert.equal(s.attempts, 6);
});

test('FIRE: the clean five-word route clears in five', () => {
  const s = play(FIRE, [[0, 'work', 'fit'], [1, 'book', 'fit'], [2, 'club', 'fit'], [3, 'house', 'fit'], [4, 'cat', 'fit']]);
  assert.equal(s.done, true);
  assert.equal(s.attempts, 5);
});

test('a miss on an earlier row keeps the chain and counts one attempt', () => {
  const b = board(SEA);
  const s = play(SEA, [[0, 'dog', 'fit'], [1, 'food', 'fit']]);
  const o = submit(b, s, 0, 'car');
  assert.equal(o.kind, 'miss');
  assert.deepEqual(o.state.path, ['dog', 'food']);
  assert.equal(o.state.attempts, 3);
});

test('free actions: empty, outside the bank, the unchanged answer; a retried miss counts again', () => {
  const b = board(SEA);
  let s = play(SEA, [[0, 'dog', 'fit']]);
  for (const w of ['', '   ', 'cat', 'dog house']) {
    const o = submit(b, s, 1, w);
    assert.equal(o.kind, 'ignored');
    assert.equal(o.state.attempts, 1);
  }
  const same = submit(b, s, 0, ' DOG ');
  assert.equal(same.kind, 'ignored');
  assert.equal(same.kind === 'ignored' && same.reason, 'unchanged');
  s = submit(b, s, 1, 'car').state;
  s = submit(b, s, 1, 'car').state;
  assert.equal(s.attempts, 3);
  // typing is case- and space-insensitive
  assert.equal(submit(b, s, 1, '  Toy ').kind, 'fit');
});

test('a miss reports which side fits (shown only in practice)', () => {
  const o = submit(board(SEA), freshRun(), 0, 'food');
  assert.ok(o.kind === 'miss' && !o.leftFits && !o.rightFits);
  // work/repair isn't a phrase, repair shop is
  const o2 = submit(board(FIRE), { path: ['work'], attempts: 1, rewinds: 0, done: false }, 1, 'repair');
  assert.ok(o2.kind === 'miss' && !o2.leftFits && o2.rightFits);
});

test('the fixtures pass the publish checks, with their dead ends', () => {
  assert.deepEqual(publishProblems(SEA, lex(SEA)), []);
  assert.deepEqual(publishProblems(FIRE, lex(FIRE)), []);
  assert.deepEqual(analyze(SEA).deadEnds, [['bird', 'feed'], ['dog', 'food']]);
  assert.deepEqual(analyze(FIRE).deadEnds, [['engine', 'repair'], ['work', 'book', 'club', 'dinner']]);
  assert.equal(bruteForceRoutes(SEA).checked, 6 ** 3);
});

test('two routes that merge before the last row are rejected', () => {
  const p = fixture('T-MERGE', 'a', ['x', 'y', 'z'], ['b', 'c', 'd', 'e', 'f'],
    ['a/b', 'b/x', 'a/c', 'c/x', 'b/d', 'c/d', 'd/y', 'd/e', 'e/z', 'b/f', 'f/y'], ['b', 'd', 'e']);
  const problems = publishProblems(p, lex(p));
  assert.ok(problems.some((m) => m.includes('2 complete routes')), problems.join('\n'));
});

test('no route, or no wrong turn, is rejected with the reason', () => {
  const none = fixture('T-NONE', 'a', ['x', 'y', 'z'], ['b', 'c'], ['a/b', 'b/x', 'b/c', 'c/y'], ['b', 'c', 'b']);
  assert.ok(publishProblems(none, lex(none)).some((m) => m.includes('no complete route')));
  const straight = fixture('T-STRAIGHT', 'a', ['x', 'y', 'z'], ['b', 'c', 'd'], ['a/b', 'b/x', 'b/c', 'c/y', 'c/d', 'd/z'], ['b', 'c', 'd']);
  assert.ok(publishProblems(straight, lex(straight)).some((m) => m.includes('no wrong turn')));
});

test('off-route finds the first wrong answer', () => {
  assert.equal(offRoute(board(SEA), ['dog', 'food']), 1);
  assert.equal(offRoute(board(SEA), ['dog', 'toy']), 2);
  assert.equal(offRoute(board(SEA), ['bird', 'feed']), 0);
});

test('adjusted time: 40 s with four attempts on Normal is 45 s; tenths decide ranks', () => {
  assert.deepEqual(score(40_000, 4, 3), { tenths: 400, extra: 1, bank: 0, adjusted: 450 });
  assert.deepEqual(score(40_049, 3, 3), { tenths: 400, extra: 0, bank: 0, adjusted: 400 });
  // showing the word bank in ranked play adds 15 s
  assert.deepEqual(score(40_000, 4, 3, true), { tenths: 400, extra: 1, bank: 150, adjusted: 600 });
  assert.equal(fmtTenths(453), '45.3s');
  assert.equal(fmtTenths(1234), '2:03.4');
  assert.deepEqual(ranks([400, 450, 450, 500], (a, b) => a === b), [1, 2, 2, 4]);
});

test('days roll over at midnight India time; weeks start on Monday', () => {
  // 18:29:59 UTC is 23:59:59 IST
  assert.equal(istDay(Date.parse('2026-12-18T18:29:59Z')), '2026-12-18');
  assert.equal(istDay(Date.parse('2026-12-18T18:30:00Z')), '2026-12-19');
  assert.equal(dayEnds('2026-12-18'), Date.parse('2026-12-18T18:30:00Z'));
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(daysBetween('2026-12-18', '2027-01-06'), 19);
  assert.equal(weekStart('2026-12-18'), '2026-12-14'); // a Friday → Monday
  assert.equal(weekStart('2026-12-20'), '2026-12-14'); // Sunday
  assert.equal(weekStart('2026-12-21'), '2026-12-21'); // Monday
});
