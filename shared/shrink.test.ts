import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createShrink, shrinkScale, tapShrink, tickShrink, SHRINK_CARD_MS, SHRINK_CLEAR_MS, SHRINK_LOCK_MS, SHRINK_MIN } from './shrink.ts';
import { deckCards } from './deck.ts';

test('symbols shrink with every match, down to a floor', () => {
  assert.equal(shrinkScale(0), 1);
  assert.ok(shrinkScale(5) < shrinkScale(4));
  assert.equal(shrinkScale(500), SHRINK_MIN);
});

test('matches score; a wrong tap or a timeout costs a life; three lives and out', () => {
  const t0 = 5_000_000;
  const s = createShrink('mega', 9, t0);
  let now = s.startedAt;
  tickShrink(s, now);
  const cards = deckCards('mega');
  assert.ok(cards[s.cards[0]].includes(s.symbol) && cards[s.cards[1]].includes(s.symbol));
  assert.equal(tapShrink(s, s.symbol, now + 500), 'match');
  assert.equal(s.score, 1);
  const stale = cards[s.cards[0]].find((x) => x !== s.symbol)!;
  assert.equal(tapShrink(s, stale, now + 500 + SHRINK_CLEAR_MS + 50), 'ignored', 'a tap on the old pair never costs a life');
  assert.equal(s.lives, 3);
  now += 500 + SHRINK_CLEAR_MS;
  tickShrink(s, now);
  assert.equal(s.clearedAt, 0, 'next pair is live');
  const wrong = cards[s.cards[0]].find((x) => x !== s.symbol)!;
  assert.equal(tapShrink(s, wrong, now + 10), 'wrong');
  assert.equal(s.lives, 2);
  assert.equal(tapShrink(s, s.symbol, now + 20), 'ignored', 'locked');
  // Let this card run out: second life gone.
  now = s.dealtAt + SHRINK_CARD_MS;
  tickShrink(s, now);
  assert.equal(s.cleared, 'timeout');
  assert.equal(s.lives, 1);
  now += SHRINK_CLEAR_MS;
  tickShrink(s, now);
  const wrong2 = cards[s.cards[0]].find((x) => x !== s.symbol)!;
  assert.equal(tapShrink(s, wrong2, now + SHRINK_LOCK_MS), 'over');
  assert.equal(s.phase, 'over');
  assert.equal(s.score, 1);
});

const shrinkWrong = (s: ReturnType<typeof createShrink>) => deckCards(s.deck)[s.cards[0]].find((x) => x !== s.symbol)!;

test('a wrong tap costs a life, locks a second, and brings the card timeout forward a second', () => {
  const s = createShrink('mega', 9, 0);
  tickShrink(s, s.startedAt);
  const t = s.dealtAt + 2000;
  assert.equal(SHRINK_LOCK_MS, 1000);
  assert.equal(tapShrink(s, shrinkWrong(s), t), 'wrong');
  assert.equal(s.lives, 2);
  assert.equal(s.lockedUntil, t + 1000);
  assert.equal(s.penaltyMs, 1000);
  const deadline = s.dealtAt + SHRINK_CARD_MS - 1000;
  tickShrink(s, deadline - 1);
  assert.equal(s.cleared, null);
  tickShrink(s, deadline);
  assert.equal(s.cleared, 'timeout');
  assert.equal(s.lives, 1);
});

test('matchTimes still records the real time taken, and penaltyMs resets on the next deal', () => {
  const s = createShrink('mega', 9, 0);
  tickShrink(s, s.startedAt);
  const dealt = s.dealtAt;
  assert.equal(tapShrink(s, shrinkWrong(s), dealt + 1000), 'wrong');
  assert.equal(tapShrink(s, s.symbol, dealt + 3000), 'match');
  assert.deepEqual(s.matchTimes, [3000]);
  assert.equal(s.penaltyMs, 1000);
  tickShrink(s, dealt + 3000 + SHRINK_CLEAR_MS);
  assert.equal(s.penaltyMs, 0);
});

test('a penalty past the remaining card time clears the card for one life, not two', () => {
  const s = createShrink('mega', 9, 0);
  tickShrink(s, s.startedAt);
  const t = s.dealtAt + SHRINK_CARD_MS - 400;
  assert.equal(tapShrink(s, shrinkWrong(s), t), 'wrong');
  assert.equal(s.lives, 2);
  assert.equal(s.cleared, 'timeout');
  assert.equal(s.clearedAt, t);
  tickShrink(s, t + 10);
  assert.equal(s.lives, 2, 'the timeout does not cost another life');
  tickShrink(s, t + SHRINK_CLEAR_MS);
  assert.equal(s.cleared, null, 'next pair dealt');
  assert.equal(s.lives, 2);
});

test('a plain timeout, with no penalty involved, still costs a life', () => {
  const s = createShrink('mega', 9, 0);
  tickShrink(s, s.startedAt);
  tickShrink(s, s.dealtAt + SHRINK_CARD_MS);
  assert.equal(s.cleared, 'timeout');
  assert.equal(s.lives, 2);
});

test('a wrong tap in the countdown or the clear pause costs nothing', () => {
  const s = createShrink('mega', 9, 0);
  assert.equal(tapShrink(s, shrinkWrong(s), 100), 'ignored');
  assert.equal(s.penaltyMs, 0);
  assert.equal(s.lives, 3);
  tickShrink(s, s.startedAt);
  assert.equal(tapShrink(s, s.symbol, s.dealtAt + 100), 'match');
  assert.equal(tapShrink(s, shrinkWrong(s), s.dealtAt + 200), 'ignored');
  assert.equal(s.penaltyMs, 0);
  assert.equal(s.lives, 3);
});
