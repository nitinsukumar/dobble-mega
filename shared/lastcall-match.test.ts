import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BEAT_MS, GRACE_MS, MATCH_MS, parsePack } from './lastcall.ts';
import { forgetDrafts, graceBeat, isOver, newMatch, noteDraft, settleUntil, submitWord, totals, type Match } from './lastcall-match.ts';

// Scenarios from lastcall-kit/qa/duel_scenarios.md. Times are server receipt ms from match start.
const kit = (p: string) => readFileSync(new URL(`../lastcall-kit/${p}`, import.meta.url), 'utf8');
const { words } = parsePack(JSON.parse(kit('content/sequences.json')), kit('content/words.txt'), kit('content/familiar.txt'));
const STREAM = 'HSTARE' + 'XXXXXXXXXXXXX'; // beat 0 HSTAR, beat 1 STARE
const A = 0, B = 1;
let n = 0;
const sub = (m: Match, seat: 0 | 1, beat: number, text: string, t: number, id = `a${n++}`) => submitWord(m, seat, beat, id, text, t, words);
const settleFirst = BEAT_MS + GRACE_MS;
const settleFinal = MATCH_MS + GRACE_MS;
const beat0 = (m: Match) => { settleUntil(m, settleFirst); return m.settled[0].points; };

test('fast versus valuable', () => {
  const m = newMatch(STREAM, 2);
  assert.equal(sub(m, A, 0, 'STAR', 1500).ok, true);
  assert.ok(m.accepted[0][A].length && !m.accepted[0][B].length);
  assert.equal(sub(m, B, 0, 'RASH', 1800).ok, true);
  assert.equal(settleUntil(m, settleFirst - 1).length, 0);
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
  sub(m, A, 0, 'STAR', BEAT_MS - 1);
  assert.deepEqual(beat0(m), [5, 0]);
});

test('neither scores', () => {
  const m = newMatch(STREAM, 2);
  assert.deepEqual(beat0(m), [0, 0]);
});

test('correction: invalid attempt keeps the beat open', () => {
  const m = newMatch(STREAM, 2);
  assert.deepEqual(sub(m, A, 0, 'STARE', 2900), { attemptId: `a${n - 1}`, beat: 0, ok: false, error: 'tiles' });
  assert.equal(sub(m, A, 0, 'TRASH', BEAT_MS - 200).ok, true);
  assert.deepEqual(beat0(m), [8, 0]);
});

test('multiple words, deduplication by attempt and word, and the first-word speed bonus', () => {
  const m = newMatch(STREAM, 2);
  const first = submitWord(m, A, 0, 'a1', 'RASH', 1400, words);
  assert.deepEqual(submitWord(m, A, 0, 'a1', 'RASH', 1800, words), first);
  assert.equal(submitWord(m, A, 0, 'a2', 'TRASH', 1900, words).ok, true);
  assert.deepEqual(submitWord(m, A, 0, 'a3', 'TRASH', 2000, words), { attemptId: 'a3', beat: 0, ok: false, error: 'used' });
  assert.equal(sub(m, B, 0, 'STAR', 1601).ok, true);
  assert.deepEqual(beat0(m), [14, 4]);
  assert.deepEqual(m.settled[0].words, [['RASH', 'TRASH'], ['STAR']]);
  assert.equal(m.settled[0].speed, A);
});

test('grace at the bell', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', BEAT_MS - 50);
  assert.equal(graceBeat(m, A, BEAT_MS), 0);
  assert.equal(sub(m, A, 0, 'RASH', BEAT_MS).ok, true);
  assert.deepEqual(m.accepted[1][A], []);
  assert.deepEqual(beat0(m), [7, 0]);
});

test('last legal millisecond', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'TR', BEAT_MS - 1);
  assert.equal(sub(m, B, 0, 'RASH', BEAT_MS - 10).ok, true);
  assert.equal(sub(m, A, 0, 'TRASH', settleFirst - 1).ok, true);
  assert.deepEqual(beat0(m), [7, 7]);
  assert.equal(m.settled[0].speed, B);
});

test('end of grace', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'TR', BEAT_MS - 1);
  const r = sub(m, A, 0, 'TRASH', settleFirst);
  assert.equal(!r.ok && r.error, 'late');
  assert.deepEqual(m.accepted[0][A], []);
  assert.deepEqual(m.accepted[1][A], []);
  assert.deepEqual(beat0(m), [0, 0]);
});

test('no backdating: a draft that arrives at the bell cannot create eligibility', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', BEAT_MS);
  assert.equal(graceBeat(m, A, BEAT_MS + 40), null);
  const r = sub(m, A, 0, 'RASH', BEAT_MS + 40);
  assert.equal(!r.ok && r.error, 'late');
});

test('stale prefix: the latest draft had one letter', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', BEAT_MS - 200);
  noteDraft(m, A, 0, 'R', BEAT_MS - 30);
  const r = sub(m, A, 0, 'RASH', BEAT_MS + 10);
  assert.equal(!r.ok && r.error, 'late');
});

test('feasibility: AA is not spellable on HSTAR', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'AA', BEAT_MS - 10);
  const r = sub(m, A, 0, 'RASH', BEAT_MS + 20);
  assert.equal(!r.ok && r.error, 'late');
});

test('prefix switch: RASH does not extend TR', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'TR', BEAT_MS - 10);
  const r = sub(m, A, 0, 'RASH', BEAT_MS + 20);
  assert.equal(!r.ok && r.error, 'late');
});

test('new beat wins focus', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', BEAT_MS - 20);
  noteDraft(m, A, 1, 'ST', BEAT_MS + 20);
  const r = sub(m, A, 0, 'RASH', BEAT_MS + 50);
  assert.equal(!r.ok && r.error, 'late');
  assert.equal(sub(m, A, 1, 'STARE', BEAT_MS + 100).ok, true);
});

test('per-player history', () => {
  const m = newMatch(STREAM, 2);
  sub(m, A, 0, 'STAR', 1000);
  const again = sub(m, A, 1, 'STAR', BEAT_MS + 1000);
  assert.equal(!again.ok && again.error, 'used');
  assert.equal(sub(m, B, 1, 'STAR', BEAT_MS + 1100).ok, true);
  assert.equal(sub(m, A, 1, 'STARE', BEAT_MS + 1200).ok, true);
});

test('reconnect (reducer half): retrying the same attempt adds nothing', () => {
  const m = newMatch(STREAM, 2);
  const first = submitWord(m, A, 0, 'r1', 'RASH', 1000, words);
  assert.deepEqual(submitWord(m, A, 0, 'r1', 'RASH', 2000, words), first);
  assert.deepEqual(beat0(m), [7, 0]);
});

test('final grace settles once, one second after the last bell', () => {
  const m = newMatch('XXXXXXXXXXXXXX' + 'HSTAR', 2);
  settleUntil(m, MATCH_MS - 1);
  noteDraft(m, A, 14, 'RA', MATCH_MS - 10);
  assert.equal(sub(m, A, 14, 'RASH', settleFinal - 1).ok, true);
  assert.equal(settleUntil(m, settleFinal - 1).length, 0);
  assert.equal(isOver(m), false);
  const last = settleUntil(m, settleFinal);
  assert.equal(last.length, 1);
  assert.deepEqual(last[0].points, [7, 0]);
  assert.equal(isOver(m), true);
  assert.deepEqual(totals(m), [7, 0]);
  assert.equal(settleUntil(m, settleFinal + 1000).length, 0);
});

test('complete timed match: B wins 6 to 5', () => {
  const m = newMatch(STREAM, 2);
  sub(m, A, 0, 'STAR', 1000);
  sub(m, B, 0, 'RASH', 1300);
  settleUntil(m, settleFinal);
  assert.equal(m.settled.length, 15);
  assert.deepEqual(totals(m), [5, 6]);
});

test('typing through grace: old-beat drafts that extend the frozen prefix keep eligibility', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', BEAT_MS - 50);
  noteDraft(m, A, 0, 'RAS', BEAT_MS + 100);
  noteDraft(m, A, 0, 'RASH', BEAT_MS + 200);
  assert.equal(sub(m, A, 0, 'RASH', BEAT_MS + 200).ok, true);
});

test('an explicit clear during grace revokes it', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', BEAT_MS - 50);
  noteDraft(m, A, 0, '', BEAT_MS + 50);
  assert.equal(graceBeat(m, A, BEAT_MS + 60), null);
  const r = sub(m, A, 0, 'RASH', BEAT_MS + 100);
  assert.equal(!r.ok && r.error, 'late');
});

test('reconnect drops unconfirmed drafts', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', BEAT_MS - 50);
  forgetDrafts(m, A);
  const r = sub(m, A, 0, 'RASH', BEAT_MS + 100);
  assert.equal(!r.ok && r.error, 'late');
});

test('submitting on the new beat relinquishes old grace', () => {
  const m = newMatch(STREAM, 2);
  noteDraft(m, A, 0, 'RA', BEAT_MS - 50);
  assert.equal(sub(m, A, 1, 'STARE', BEAT_MS + 10).ok, true);
  const r = sub(m, A, 0, 'RASH', BEAT_MS + 20);
  assert.equal(!r.ok && r.error, 'late');
});

test('early and over', () => {
  const m = newMatch(STREAM, 2);
  const early = sub(m, A, 1, 'STARE', 1000);
  assert.equal(!early.ok && early.error, 'early');
  const pre = sub(m, A, 0, 'STAR', -10);
  assert.equal(!pre.ok && pre.error, 'early');
  const over = sub(m, A, 15, 'STAR', settleFinal + 1000);
  assert.equal(!over.ok && over.error, 'over');
});

test('solo matches never award speed points and settling is idempotent', () => {
  const m = newMatch(STREAM, 1);
  sub(m, A, 0, 'STAR', 1000);
  settleUntil(m, settleFirst);
  settleUntil(m, settleFirst);
  assert.equal(m.settled.length, 1);
  assert.deepEqual(m.settled[0].points, [4]);
  assert.equal(m.settled[0].speed, null);
});

test('another word can finish in grace after a prior score, but grace cannot start a third', () => {
  const m = newMatch(STREAM, 1);
  assert.equal(sub(m, A, 0, 'STAR', BEAT_MS - 400).ok, true);
  noteDraft(m, A, 0, 'RA', BEAT_MS - 30);
  assert.equal(graceBeat(m, A, BEAT_MS), 0);
  assert.equal(sub(m, A, 0, 'RASH', BEAT_MS + 700).ok, true);
  assert.equal(graceBeat(m, A, BEAT_MS + 701), null);
  assert.equal(sub(m, A, 0, 'TRASH', BEAT_MS + 720).ok, false);
  assert.deepEqual(beat0(m), [10]);
});
