import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptSnap, estimateOffset } from './versusSync.ts';

test('server offset comes from the lowest round-trip sample', () => {
  const samples = [
    { c0: 100, s: 5_000, c1: 300 }, // rtt 200
    { c0: 400, s: 5_340, c1: 420 }, // rtt 20 → offset 5340 − 410 = 4930
    { c0: 500, s: 5_600, c1: 640 }, // rtt 140
  ];
  assert.equal(estimateOffset(samples), 4930);
  assert.equal(estimateOffset([]), 0);
});

test('stale snapshots are dropped', () => {
  assert.equal(acceptSnap(4, { rev: 5 }), true);
  assert.equal(acceptSnap(5, { rev: 5 }), false);
  assert.equal(acceptSnap(6, { rev: 5 }), false);
});
