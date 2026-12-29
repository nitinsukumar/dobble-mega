import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEEP, LEVEL, LEVELS, canMove, homes, hue, isHome, isSorted, isStuck, move, numbered, replay, solve, topRun, type Cols } from './game.ts';

/** Colours 0, 1, 2 with coins 0–4, 5–9, 10–14; three homes and two spares. */
const board = (...cols: Cols): Cols => cols;

test('coins go only onto their own colour or an empty column, and a run moves together', () => {
  const b = board([0, 5, 6], [7, 1], [], [], []);
  assert.equal(topRun(b[0]), 2);
  assert.equal(canMove(b, 0, 1), 0, 'blue on red');
  assert.equal(canMove(b, 0, 2), 2);
  assert.deepEqual(move(b, 0, 2), [[0], [7, 1], [5, 6], [], []]);
  assert.equal(move(b, 0, 1), b, 'a move that is not allowed changes nothing');
  assert.equal(canMove(b, 3, 2), 0, 'nothing to lift');
  assert.equal(canMove(b, 0, 0), 0);
  assert.equal(canMove(b, 9, 0), 0);
  assert.equal(canMove(b, 0, -1), 0);
});

test('only as many coins go across as there is room for', () => {
  const b = board([0, 5, 6], [10, 1, 7, 8], [], [], []);
  assert.equal(canMove(b, 0, 1), 1);
  assert.deepEqual(move(b, 0, 1), [[0, 5], [10, 1, 7, 8, 6], [], [], []]);
});

test('a colour is home only in its own column, and then it stays put', () => {
  const b = board([], [5, 6, 7, 8, 9], [0, 1, 2, 3, 4], [10, 11, 12, 13, 14], []);
  assert.equal(isHome(b, 1), true);
  assert.equal(isHome(b, 2), false, 'all one colour, but in the wrong column');
  assert.equal(homes(b), 1);
  assert.equal(isSorted(b), false);
  assert.equal(canMove(b, 1, 0), 0);
  assert.equal(isSorted(replay(b, [[2, 0], [3, 2]])), true);
});

test('a board with nowhere to go is stuck, and a sorted one is not', () => {
  const full = board([0, 1, 2, 3, 5], [6, 7, 8, 9, 10], [11, 12, 13, 14, 4]);
  assert.equal(isStuck(full), true);
  assert.equal(isStuck([...full, []]), false);
  assert.equal(isStuck([[0, 1, 2, 3, 4], [5, 6, 7, 8, 9], []]), false);
});

for (const level of LEVELS) {
  test(`${level}: every board is fair, well mixed, can be sorted in par, and is the same every time`, () => {
    const { colours, spare } = LEVEL[level];
    for (let n = 1; n <= 30; n++) {
      const d = numbered(level, n);
      assert.equal(d.cols.length, colours + spare);
      assert.deepEqual(d.cols.flat().sort((a, b) => a - b), Array.from({ length: colours * DEEP }, (_, i) => i));
      assert.ok(d.cols.slice(0, colours).every((c) => c.length === DEEP), 'five rows, spares empty');
      assert.ok(d.cols.every((c) => new Set(c.map(hue)).size !== 1), 'nothing starts done');
      const way = solve(d.cols, colours)!;
      assert.equal(way.length, d.par);
      assert.ok(isSorted(replay(d.cols, way)));
      if (n < 4) assert.deepEqual(numbered(level, n), d);
    }
    assert.notDeepEqual(numbered(level, 1).cols, numbered(level, 2).cols);
  });
}

test('the solver says when it cannot see a way', () => {
  assert.equal(solve([[0, 5], [6, 1]], 2), null);
});
