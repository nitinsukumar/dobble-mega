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
