import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DECKS, DECK_IDS, deckCards, buildPlane } from './deck.ts';

for (const id of DECK_IDS) {
  const spec = DECKS[id];
  test(`${spec.name} deck: ${spec.cards} cards, ${spec.symbolsPerCard} distinct symbols each, every pair shares exactly one`, () => {
    const cards = deckCards(id);
    assert.equal(cards.length, spec.cards);
    const symbolCount = spec.cards; // a projective plane has as many points as lines
    for (const card of cards) {
      assert.equal(card.length, spec.symbolsPerCard);
      assert.equal(new Set(card).size, spec.symbolsPerCard);
      for (const s of card) assert.ok(s >= 0 && s < symbolCount);
    }
    for (let i = 0; i < cards.length; i++) {
      const a = new Set(cards[i]);
      for (let j = i + 1; j < cards.length; j++) {
        let shared = 0;
        for (const s of cards[j]) if (a.has(s)) shared++;
        assert.equal(shared, 1, `cards ${i} and ${j} share ${shared} symbols`);
      }
    }
    // every symbol appears on exactly q + 1 cards
    const counts = new Array(symbolCount).fill(0);
    for (const card of cards) for (const s of card) counts[s]++;
    assert.ok(counts.every((c) => c === spec.symbolsPerCard));
  });
}

test('rejects an order with no field', () => {
  assert.throws(() => buildPlane(6));
});
