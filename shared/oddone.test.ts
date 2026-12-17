import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOddOne, dealOddOne, tapOddOne, tickOddOne, ODDONE_CLEAR_MS, ODDONE_LOCK_MS, ODDONE_MS } from './oddone.ts';
import { DECK_IDS, deckCards } from './deck.ts';
import { rng } from './rng.ts';

test('every deal has exactly one card that could be the odd one, on every deck', () => {
  for (const deck of DECK_IDS) {
    const cards = deckCards(deck);
    const random = rng(11);
    for (let i = 0; i < 1500; i++) {
      const d = dealOddOne(deck, random);
      assert.equal(new Set(d.cards).size, 4);
      // Removing a card leaves three that share a symbol only for the odd one.
      const answers = d.cards
        .map((_, pos) => pos)
        .filter((pos) => {
          const rest = d.cards.filter((_, p) => p !== pos).map((c) => cards[c]);
          return rest[0].some((s) => rest[1].includes(s) && rest[2].includes(s));
        });
      assert.deepEqual(answers, [d.odd], `${deck} deal ${i}`);
      assert.ok(!cards[d.cards[d.odd]].includes(d.shared));
    }
  }
});

test('a right tap scores and deals again; a wrong tap locks; the clock ends it', () => {
  const t0 = 1_000_000;
  const s = createOddOne('classic', 3, t0);
  const start = s.startedAt;
  assert.equal(tapOddOne(s, s.odd, t0), 'ignored', 'not during the countdown');
  tickOddOne(s, start);
  const wrongPos = (s.odd + 1) % 4;
  assert.equal(tapOddOne(s, wrongPos, start + 100), 'wrong');
  assert.equal(tapOddOne(s, s.odd, start + 200), 'ignored', 'locked');
  assert.equal(tapOddOne(s, s.odd, start + 100 + ODDONE_LOCK_MS), 'solved');
  assert.equal(s.score, 1);
  const before = s.cards.join();
  tickOddOne(s, start + 100 + ODDONE_LOCK_MS + ODDONE_CLEAR_MS);
  assert.notEqual(s.cards.join(), before, 'a fresh deal');
  tickOddOne(s, start + ODDONE_MS);
  assert.equal(s.phase, 'over');
});
