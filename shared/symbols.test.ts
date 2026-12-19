import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYMBOL_LABELS, SYMBOL_RADII, SYMBOL_SET } from './symbols.ts';

test('symbol set has 133 unique labels', () => {
  assert.equal(SYMBOL_LABELS.length, 133);
  assert.equal(new Set(SYMBOL_LABELS).size, 133);
});

test('every symbol has a measured radius in range', () => {
  assert.equal(SYMBOL_RADII.length, 133);
  for (const r of SYMBOL_RADII) assert.ok(r >= 0.6 && r <= 1.5, `radius ${r}`);
});

test('symbol set version and ends of the list', () => {
  assert.equal(SYMBOL_SET, 2);
  assert.deepEqual(SYMBOL_LABELS.slice(0, 3), ['Auto rickshaw', 'Chai', 'Cricket bat']);
  assert.equal(SYMBOL_LABELS[132], 'Tent');
});
