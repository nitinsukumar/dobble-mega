import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BEAT_MS, GRACE_MS, MATCH_MS } from '../../../shared/lastcall.ts';
import { phaseAt } from './soloClock.ts';
import { loadStore, recordFinish, type SoloRun } from './store.ts';
import { shouldSubmitKey } from './input.ts';
import { shareText } from './share.ts';

test('solo clock starts with the first input, gives a full board, and ends after final grace', () => {
  assert.equal(phaseAt(0).phase, 'playing');
  assert.equal(phaseAt(0).beat, 0);
  assert.equal(phaseAt(10_000).beat, 0);
  assert.equal(phaseAt(BEAT_MS - 1).beat, 0);
  assert.equal(phaseAt(BEAT_MS).beat, 1);
  assert.equal(phaseAt(MATCH_MS + GRACE_MS - 1).phase, 'playing');
  assert.equal(phaseAt(MATCH_MS + GRACE_MS - 1).beat, 14);
  assert.equal(phaseAt(MATCH_MS + GRACE_MS).phase, 'done');
  assert.equal(phaseAt(1500).inBeat, 1500);
});

test('solo clock: a tab that slept jumps to the right board or to the end', () => {
  assert.equal(phaseAt(2 * BEAT_MS + 10).beat, 2);
  assert.equal(phaseAt(9 * BEAT_MS + 1).beat, 9);
  assert.equal(phaseAt(10 * 60_000).phase, 'done');
});

class Mem implements Storage {
  m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}
const daily: SoloRun = { runId: 'LC1-E001', version: 'lc-en-v1', tier: 'easy', stream: 'X'.repeat(19), daily: '2026-12-19', replay: false };
const practice: SoloRun = { ...daily, runId: 'LC1-M004', tier: 'medium', daily: null };

test('store: malformed, wrong-shaped or throwing storage never throws', () => {
  const s = new Mem();
  s.setItem('lastcall.v1', '{not json');
  assert.deepEqual(loadStore(s), { best: {}, daily: {} });
  s.setItem('lastcall.v1', JSON.stringify({ best: { easy: 'x', hard: 12 }, daily: { '2026-12-19': { score: 'no' }, '2026-12-20': { runId: 'LC1-M001', version: 'lc-en-v1', score: 30, words: ['STAR', null] } } }));
  assert.deepEqual(loadStore(s), { best: { hard: 12 }, daily: { '2026-12-20': { runId: 'LC1-M001', version: 'lc-en-v1', score: 30, words: [['STAR'], []] } } });
  const boom = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } } as unknown as Storage;
  assert.deepEqual(loadStore(boom), { best: {}, daily: {} });
  assert.deepEqual(recordFinish(daily, 10, [], boom), { firstDaily: true, newBest: true });
  assert.deepEqual(loadStore(null), { best: {}, daily: {} });
});

test('store: the first daily per date is kept; bests are per tier', () => {
  const s = new Mem();
  assert.deepEqual(recordFinish(daily, 40, [['STAR', 'RASH']], s), { firstDaily: true, newBest: true });
  assert.deepEqual(recordFinish({ ...daily, replay: true }, 55, [], s), { firstDaily: false, newBest: true });
  assert.equal(loadStore(s).daily['2026-12-19'].score, 40);
  assert.deepEqual(loadStore(s).daily['2026-12-19'].words, [['STAR', 'RASH']]);
  assert.deepEqual(recordFinish(practice, 20, [], s), { firstDaily: false, newBest: true });
  assert.deepEqual(recordFinish(practice, 15, [], s), { firstDaily: false, newBest: false });
  assert.deepEqual(loadStore(s).best, { easy: 55, medium: 20 });
});

test('Enter that commits an IME composition does not submit', () => {
  assert.equal(shouldSubmitKey({ key: 'Enter', isComposing: false }), true);
  assert.equal(shouldSubmitKey({ key: 'Enter', isComposing: true }), false);
  assert.equal(shouldSubmitKey({ key: 'Enter', isComposing: false, keyCode: 229 }), false);
  assert.equal(shouldSubmitKey({ key: 'a', isComposing: false }), false);
});

test('share text is spoiler-free', () => {
  const d = shareText(daily, 42, 5);
  assert.match(d, /2026-12-19/);
  assert.match(d, /42 points/);
  assert.match(d, /5 rescues/);
  assert.doesNotMatch(d, /STAR/);
  assert.match(shareText(practice, 1, 1), /Medium/);
  assert.match(shareText(practice, 1, 1), /1 point,/);
  assert.match(shareText(practice, 1, 1), /1 rescue\b/);
});
