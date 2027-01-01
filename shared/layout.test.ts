import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DECK_IDS, deckCards } from './deck.ts';
import { layoutCard, CHAOS } from './layout.ts';
import { SYMBOL_RADII } from './symbols.ts';

const SEEDS = [1, 2, 99];

for (const id of DECK_IDS) {
  test(`${id} deck: spread layout is deterministic, clear, inside the card and consistent`, () => {
    deckCards(id).forEach((card) => {
      for (const seed of SEEDS) {
        const placed = layoutCard(card, seed, CHAOS[id]);
        assert.deepEqual(layoutCard(card, seed, CHAOS[id]), placed, 'deterministic');
        assert.equal(placed.length, card.length);
        assert.deepEqual(placed.map((p) => p.symbol).sort((a, b) => a - b), card.slice().sort((a, b) => a - b));
        for (const p of placed) {
          assert.ok(Math.hypot(p.x, p.y) + p.r <= 1 - 0.04, 'inside card');
          assert.ok(Math.abs(p.r - p.half * SYMBOL_RADII[p.symbol]) < 1e-9, 'r = half x content radius');
        }
        for (let a = 0; a < placed.length; a++)
          for (let b = a + 1; b < placed.length; b++)
            assert.ok(
              Math.hypot(placed[a].x - placed[b].x, placed[a].y - placed[b].y) >= placed[a].r + placed[b].r + 0.05,
              'no touching',
            );
      }
    });
  });
}

test('all 133 Insane cards lay out fast', () => {
  const cards = deckCards('insane');
  // The best of three: other tests run at the same time, and this is about the layout, not how busy the machine is.
  let ms = Infinity;
  for (let k = 0; k < 3; k++) {
    const t0 = performance.now();
    for (const c of cards) layoutCard(c, 1, CHAOS.insane);
    ms = Math.min(ms, performance.now() - t0);
  }
  console.log(`insane layout: ${ms.toFixed(0)} ms`);
  assert.ok(ms < 300, `took ${ms} ms`);
});
