import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePack } from './lastcall.ts';
import { forgetDrafts, graceBeat, isOver, newMatch, noteDraft, settleUntil, submitWord, totals, type Match } from './lastcall-match.ts';

// Scenarios from lastcall-kit/qa/duel_scenarios.md. Times are server receipt ms from match start.
const kit = (p: string) => readFileSync(new URL(`../lastcall-kit/${p}`, import.meta.url), 'utf8');
const { words } = parsePack(JSON.parse(kit('content/sequences.json')), kit('content/words.txt'), kit('content/familiar.txt'));
const STREAM = 'HSTARE' + 'XXXXXXXXXXXXX'; // beat 0 HSTAR, beat 1 STARE
const A = 0, B = 1;
let n = 0;
const sub = (m: Match, seat: 0 | 1, beat: number, text: string, t: number, id = `a${n++}`) => submitWord(m, seat, beat, id, text, t, words);
const beat0 = (m: Match) => { settleUntil(m, 4250); return m.settled[0].points; };

test('fast versus valuable', () => {
  const m = newMatch(STREAM, 2);
  assert.equal(sub(m, A, 0, 'STAR', 1500).ok, true);
  assert.ok(m.accepted[0][A] && !m.accepted[0][B]);
  assert.equal(sub(m, B, 0, 'RASH', 1800).ok, true);
  assert.equal(settleUntil(m, 4249).length, 0);
  assert.deepEqual(beat0(m), [5, 6]);
});

test('same word: both accepted, earlier by 101 ms gets speed', () => {
  const m = newMatch(STREAM, 2);
  sub(m, A, 0, 'RASH', 1500); sub(m, B, 0, 'RASH', 1601);
  assert.deepEqual(beat0(m), [7, 6]);
  assert.equal(m.settled[0].speed, A);
});

test('tie boundary: exactly 100 ms awards no speed point', () => {
  const m = newMatch(STREAM, 2);
  sub(m, A, 0, 'RASH', 1500); sub(m, B, 0, 'RASH', 1600);
  assert.deepEqual(beat0(m), [6, 6]);
  assert.equal(m.settled[0].speed, null);
});

test('solo scorer gets the speed point', () => {
  const m = newMatch(STREAM, 2);
  sub(m, A, 0, 'STAR', 3999);
  assert.deepEqual(beat0(m), [5, 0]);
});

test('neither scores', () => {
  const m = newMatch(STREAM, 2);
  assert.deepEqual(beat0(m), [0, 0]);
});

test('correction: invalid attempt keeps the beat open', () => {
  const m = newMatch(STREAM, 2);
  assert.deepEqual(sub(m, A, 0, 'STARE', 2900), { attemptId: `a${n - 1}`, beat: 0, ok: false, error: 'tiles' });
  assert.equal(sub(m, A, 0, 'TRASH', 3800).ok, true);
  assert.deepEqual(beat0(m), [8, 0]);
});

test('idempotency: a retried attempt returns the original ack; a new one is locked', () => {
  const m = newMatch(STREAM, 2);
  const first = submitWord(m, A, 0, 'a1', 'RASH', 1400, words);
  assert.deepEqual(submitWord(m, A, 0, 'a1', 'RASH', 1800, words), first);
  assert.deepEqual(submitWord(m, A, 0, 'a2', 'TRASH', 1900, words), { attemptId: 'a2', beat: 0, ok: false, error: 'locked' });
  assert.deepEqual(beat0(m), [7, 0]);
});

test('grace at the bell', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', 3950);
  assert.equal(graceBeat(m, A, 4000), 0);
  assert.equal(sub(m, A, 0, 'RASH', 4000).ok, true);
  assert.equal(m.accepted[1][A], null);
  assert.deepEqual(beat0(m), [7, 0]);
});

test('last legal millisecond', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'TR', 3999);
  assert.equal(sub(m, B, 0, 'RASH', 3990).ok, true);
  assert.equal(sub(m, A, 0, 'TRASH', 4249).ok, true);
  assert.deepEqual(beat0(m), [7, 7]);
  assert.equal(m.settled[0].speed, B);
});

test('end of grace', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'TR', 3999);
  const r = sub(m, A, 0, 'TRASH', 4250);
  assert.equal(!r.ok && r.error, 'late');
  assert.equal(m.accepted[0][A], null);
  assert.equal(m.accepted[1][A], null);
  assert.deepEqual(beat0(m), [0, 0]);
});

test('no backdating: a draft that arrives at the bell cannot create eligibility', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', 4000);
  assert.equal(graceBeat(m, A, 4040), null);
  const r = sub(m, A, 0, 'RASH', 4040);
  assert.equal(!r.ok && r.error, 'late');
});

test('stale prefix: the latest draft had one letter', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', 3800);
  noteDraft(m, A, 0, 'R', 3970);
  const r = sub(m, A, 0, 'RASH', 4010);
  assert.equal(!r.ok && r.error, 'late');
});

test('feasibility: AA is not spellable on HSTAR', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'AA', 3990);
  const r = sub(m, A, 0, 'RASH', 4020);
  assert.equal(!r.ok && r.error, 'late');
});

test('prefix switch: RASH does not extend TR', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'TR', 3990);
  const r = sub(m, A, 0, 'RASH', 4020);
  assert.equal(!r.ok && r.error, 'late');
});

test('new beat wins focus', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', 3980);
  noteDraft(m, A, 1, 'ST', 4020);
  const r = sub(m, A, 0, 'RASH', 4050);
  assert.equal(!r.ok && r.error, 'late');
  assert.equal(sub(m, A, 1, 'STARE', 4100).ok, true);
});

test('per-player history', () => {
  const m = newMatch(STREAM, 2);
  sub(m, A, 0, 'STAR', 1000);
  const again = sub(m, A, 1, 'STAR', 5000);
  assert.equal(!again.ok && again.error, 'used');
  assert.equal(sub(m, B, 1, 'STAR', 5100).ok, true);
  assert.equal(sub(m, A, 1, 'STARE', 5200).ok, true);
});

test('reconnect (reducer half): retrying the same attempt adds nothing', () => {
  const m = newMatch(STREAM, 2);
  const first = submitWord(m, A, 0, 'r1', 'RASH', 1000, words);
  assert.deepEqual(submitWord(m, A, 0, 'r1', 'RASH', 2000, words), first);
  assert.deepEqual(beat0(m), [7, 0]);
});

test('final grace settles once at 60250', () => {
  const m = newMatch('XXXXXXXXXXXXXX' + 'HSTAR', 2);
  settleUntil(m, 59_999);
  noteDraft(m, A, 14, 'RA', 59_990);
  assert.equal(sub(m, A, 14, 'RASH', 60_249).ok, true);
  assert.equal(settleUntil(m, 60_249).length, 0);
  assert.equal(isOver(m), false);
  const last = settleUntil(m, 60_250);
  assert.equal(last.length, 1);
  assert.deepEqual(last[0].points, [7, 0]);
  assert.equal(isOver(m), true);
  assert.deepEqual(totals(m), [7, 0]);
  assert.equal(settleUntil(m, 70_000).length, 0);
});

test('complete timed match: B wins 6 to 5', () => {
  const m = newMatch(STREAM, 2);
  sub(m, A, 0, 'STAR', 1000);
  sub(m, B, 0, 'RASH', 1300);
  settleUntil(m, 60_250);
  assert.equal(m.settled.length, 15);
  assert.deepEqual(totals(m), [5, 6]);
});

test('typing through grace: old-beat drafts that extend the frozen prefix keep eligibility', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', 3950);
  noteDraft(m, A, 0, 'RAS', 4100);
  noteDraft(m, A, 0, 'RASH', 4200);
  assert.equal(sub(m, A, 0, 'RASH', 4200).ok, true);
});

test('an explicit clear during grace revokes it', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', 3950);
  noteDraft(m, A, 0, '', 4050);
  assert.equal(graceBeat(m, A, 4060), null);
  const r = sub(m, A, 0, 'RASH', 4100);
  assert.equal(!r.ok && r.error, 'late');
});

test('reconnect drops unconfirmed drafts', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', 3950);
  forgetDrafts(m, A);
  const r = sub(m, A, 0, 'RASH', 4100);
  assert.equal(!r.ok && r.error, 'late');
});

test('submitting on the new beat relinquishes old grace', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', 3950);
  assert.equal(sub(m, A, 1, 'STARE', 4010).ok, true);
  const r = sub(m, A, 0, 'RASH', 4020);
  assert.equal(!r.ok && r.error, 'late');
});

test('early and over', () => {
  const m = newMatch(STREAM, 2);
  const early = sub(m, A, 1, 'STARE', 1000);
  assert.equal(!early.ok && early.error, 'early');
  const pre = sub(m, A, 0, 'STAR', -10);
  assert.equal(!pre.ok && pre.error, 'early');
  const over = sub(m, A, 15, 'STAR', 61_000);
  assert.equal(!over.ok && over.error, 'over');
});

test('solo matches never award speed points and settling is idempotent', () => {
  const m = newMatch(STREAM, 1);
  sub(m, A, 0, 'STAR', 1000);
  settleUntil(m, 4250);
  settleUntil(m, 4250);
  assert.equal(m.settled.length, 1);
  assert.deepEqual(m.settled[0].points, [4]);
  assert.equal(m.settled[0].speed, null);
});
