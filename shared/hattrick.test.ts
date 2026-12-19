import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHatTrick, dealThree, tapHatTrick, tickHatTrick, HATTRICK_BONUS_MS, HATTRICK_LOCK_MS, HATTRICK_MS } from './hattrick.ts';
import { DECK_IDS, deckCards, sharedSymbol } from './deck.ts';
import { rng } from './rng.ts';

test('every deal has three different matches, on every deck', () => {
  for (const deck of DECK_IDS) {
    const cards = deckCards(deck);
    const random = rng(7);
    for (let i = 0; i < 2000; i++) {
      const [x, y, z] = dealThree(deck, random);
      assert.equal(new Set([x, y, z]).size, 3);
      const s = new Set([sharedSymbol(cards[x], cards[y]), sharedSymbol(cards[x], cards[z]), sharedSymbol(cards[y], cards[z])]);
      assert.equal(s.size, 3, `${deck} deal ${i} shares one symbol across all three cards`);
    }
  }
});

test('finding all three matches clears the deal, adds time, and deals again', () => {
  const g = createHatTrick('mega', 42, 0);
  tickHatTrick(g, 3000);
  assert.equal(g.phase, 'playing');
  const first = [...g.cards];
  const syms = g.pairs.map((p) => p.symbol);
  assert.equal(tapHatTrick(g, syms[0], 3100), 'found');
  assert.equal(tapHatTrick(g, syms[0], 3150), 'ignored', 'tapping a found match again does nothing');
  assert.equal(tapHatTrick(g, syms[1], 3200), 'found');
  assert.equal(tapHatTrick(g, syms[2], 3300), 'cleared');
  assert.equal(g.score, 3);
  assert.equal(g.deals, 1);
  assert.equal(g.endsAt, 3000 + HATTRICK_MS + HATTRICK_BONUS_MS);
  assert.equal(tapHatTrick(g, syms[0], 3400), 'ignored', 'no taps while the cleared deal is shown');
  tickHatTrick(g, 4000);
  assert.notDeepEqual(g.cards, first);
  assert.ok(g.pairs.every((p) => !p.found));
});

test('a wrong tap locks briefly, and the clock ends the game', () => {
  const g = createHatTrick('classic', 3, 0);
  tickHatTrick(g, 3000);
  const cards = deckCards('classic');
  const pairSyms = new Set(g.pairs.map((p) => p.symbol));
  const miss = cards[g.cards[0]].find((x) => !pairSyms.has(x))!;
  assert.equal(tapHatTrick(g, miss, 3100), 'wrong');
  assert.equal(tapHatTrick(g, g.pairs[0].symbol, 3500), 'ignored', 'locked');
  assert.equal(tapHatTrick(g, g.pairs[0].symbol, 4100), 'found');
  tickHatTrick(g, 3000 + HATTRICK_MS);
  assert.equal(g.phase, 'over');
  assert.equal(g.wrong, 1);
});

test('the same seed deals the same cards', () => {
  const a = createHatTrick('mega', 99, 0);
  const b = createHatTrick('mega', 99, 0);
  assert.deepEqual(a.cards, b.cards);
});

const hatMiss = (g: ReturnType<typeof createHatTrick>) => {
  const pairSyms = new Set(g.pairs.map((p) => p.symbol));
  return deckCards(g.deck)[g.cards[0]].find((x) => !pairSyms.has(x))!;
};

test('a wrong tap costs one second of clock and locks for one second', () => {
  const g = createHatTrick('classic', 3, 0);
  tickHatTrick(g, 3000);
  const ends = g.endsAt;
  assert.equal(HATTRICK_LOCK_MS, 1000);
  assert.equal(tapHatTrick(g, hatMiss(g), 5000), 'wrong');
  assert.equal(g.endsAt, ends - 1000);
  assert.equal(g.lockedUntil, 6000);
});

test('a wrong tap with under a second left empties the clock, and the next tick ends the game', () => {
  const g = createHatTrick('classic', 3, 0);
  tickHatTrick(g, 3000);
  g.endsAt = 5300;
  assert.equal(tapHatTrick(g, hatMiss(g), 5000), 'wrong');
  assert.equal(g.endsAt, 5000);
  tickHatTrick(g, 5000);
  assert.equal(g.phase, 'over');
});

test('a wrong tap in the countdown costs nothing', () => {
  const g = createHatTrick('classic', 3, 0);
  const ends = g.endsAt;
  assert.equal(tapHatTrick(g, hatMiss(g), 1000), 'ignored');
  assert.equal(g.endsAt, ends);
  assert.equal(g.wrong, 0);
});

test('a wrong tap in the clear pause costs nothing', () => {
  const g = createHatTrick('classic', 3, 0);
  tickHatTrick(g, 3000);
  const miss = hatMiss(g);
  for (const p of g.pairs) tapHatTrick(g, p.symbol, 3500);
  assert.ok(g.clearedAt);
  const ends = g.endsAt;
  assert.equal(tapHatTrick(g, miss, 3600), 'ignored');
  assert.equal(g.endsAt, ends);
});
