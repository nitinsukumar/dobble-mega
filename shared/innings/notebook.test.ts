import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../rng.ts';
import { bowl, BOWLERS } from './bowling.ts';
import { PITCHES } from './flight.ts';
import type { Match } from './match.ts';
import { ENOUGH, freshness, keepBook, knows, noticed, outsOf, scout, tagOf, tried, USUAL_OUTS, watchYou, weakOf, askAgain, type Tag } from './notebook.ts';

const who = (id: string, outs?: [number, number, number, number], sr = 80) => ({ id, sr, ...(outs ? { outs } : {}) });
test('someone who’s mostly bowled and leg before is weak through the gate, and a stumped hitter is weak in the air', () => {
  assert.equal(weakOf(who('a', [90, 60, 60, 1]), false, 'odi'), 'gate');
  assert.equal(weakOf(who('b', [10, 8, 120, 14], 125), true, 'odi'), 'skied');
  assert.equal(weakOf(who('c', [10, 8, 150, 0], 50), false, 'odi'), 'nick');
});
test('a thin record is mostly an estimate, and a long one is mostly their own', () => {
  for (const kind of ['test', 'odi', 't20'] as const) {
    const s = outsOf(who('x', [2, 0, 0, 0]), kind);
    assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) - 1) < 1e-9);
    assert.ok(s[0] < 0.4);
    assert.ok(outsOf(who('x', [200, 0, 0, 0]), kind)[0] > 0.85);
    assert.ok(Math.abs(USUAL_OUTS[kind].reduce((a, b) => a + b, 0) - 1) < 0.002);
  }
});
test('among people with no record, every weakness turns up', () => {
  const n = { nick: 0, gate: 0, skied: 0 };
  for (let i = 0; i < 600; i++) n[weakOf(who(`p${i}`), i % 2 > 0, 'odi')]++;
  for (const [w, k] of Object.entries(n)) assert.ok(k > 90, `${w} ${k}`);
});
test('you find a weakness by trying it, or by ruling the others out', () => {
  const m: Pick<Match, 'book'> = {};
  assert.equal(knows(m.book, 'z', false, 'gate'), false);
  assert.equal(tried(m, 'z', false, { id: 'nick', way: 'nick' }, 'gate'), false);
  assert.equal(tried(m, 'z', false, { id: 'pace', way: 'skied' }, 'gate'), true, 'only one left');
  assert.equal(knows(m.book, 'z', true, 'gate'), false, 'spin is another matter');
  const n: Pick<Match, 'book'> = {};
  assert.equal(tried(n, 'z', false, { id: 'back', way: 'gate' }, 'gate'), true);
  assert.equal(tried(n, 'z', false, { id: 'back', way: 'gate' }, 'gate'), false, 'only news once');
  scout(n, ['q']);
  assert.ok(knows(n.book, 'q', true, 'nick'));
  const kept = keepBook({ old: { pace: ['nick'] } }, n.book);
  assert.deepEqual(Object.keys(kept).sort(), ['old', 'q', 'z']);
  assert.equal(kept.z!.used, undefined, 'they forget today’s plans');
});
test('each repeat of a plan is worth less, but never nothing', () => {
  assert.equal(freshness(0), 1);
  for (let i = 1; i < 4; i++) assert.ok(freshness(i) < freshness(i - 1));
  assert.equal(freshness(50), freshness(3));
});
test('bowlers go after what gets you out, until you score off it', () => {
  const m: Pick<Match, 'eyes'> = {};
  const d = bowl(rng(3), BOWLERS.fast, 1, PITCHES.true, 1, 'bouncer');
  assert.equal(tagOf(d, 1), 'short');
  assert.equal(watchYou(m, 'me', d, 1, 0, true), null);
  assert.match(watchYou(m, 'me', d, 1, 0, true)!, /2 times out to the short ball/);
  assert.deepEqual(noticed(m.eyes!.me), { tag: 'short', times: 2 });
  let said: string | null = null;
  for (let n = 0; n < ENOUGH; n += 4) said = watchYou(m, 'me', d, 1, 4, false);
  assert.match(said!, /scored off the short ball/);
  assert.equal(noticed(m.eyes!.me), null);
});
test('every bowler asked for the same ball again bowls that kind, to either hand', () => {
  for (const id of ['fast', 'swing'] as const) for (const side of [1, -1] as const) for (const arm of [1, -1] as const) for (const tag of ['short', 'yorker', 'away', 'in'] as Tag[]) {
    const b = { ...BOWLERS[id], arm };
    let n = 0;
    for (let i = 0; i < 30; i++) if (tagOf(bowl(rng(i + 1), b, 1, PITCHES.true, side, askAgain(tag, b, side)!), side) === tag) n++;
    assert.ok(n >= 18, `${id} ${side} ${arm} ${tag}: ${n} of 30`);
  }
});
