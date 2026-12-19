/**
 * Hat-trick: three cards on the table at once. Every pair of cards shares
 * exactly one symbol, so there are three matches to find. Find all three and a
 * fresh deal lands, with a little time back on the clock.
 *
 * Three cards from a projective plane can all pass through the same symbol,
 * which would make the three matches one symbol; those deals are skipped.
 */
import { deckCards, sharedSymbol, type DeckId } from './deck.ts';
import { WRONG_PENALTY_MS } from './game.ts';
import { rng } from './rng.ts';

export const HATTRICK_MS = 60_000;
export const HATTRICK_BONUS_MS = 3000;
export const HATTRICK_LOCK_MS = WRONG_PENALTY_MS;
/** pause after a cleared deal, so the last match can be seen */
export const HATTRICK_CLEAR_MS = 450;
export const HATTRICK_COUNTDOWN_MS = 3000;

export interface HatPair {
  /** positions (0, 1, 2) of the two cards on the table */
  a: number;
  b: number;
  symbol: number;
  found: boolean;
}

export interface HatTrickState {
  deck: DeckId;
  seed: number;
  phase: 'countdown' | 'playing' | 'over';
  cards: number[];
  pairs: HatPair[];
  /** matches found */
  score: number;
  /** deals cleared */
  deals: number;
  wrong: number;
  wrongSymbols: number[];
  lockedUntil: number;
  startedAt: number;
  endsAt: number;
  dealtAt: number;
  /** when the current deal was cleared, until the next one lands */
  clearedAt: number;
  dealTimes: number[];
  /** private: the random stream for dealing */
  draw: number;
}

/** Three distinct cards whose three shared symbols are all different. */
export function dealThree(deck: DeckId, random: () => number): number[] {
  const cards = deckCards(deck);
  for (;;) {
    const pick = new Set<number>();
    while (pick.size < 3) pick.add(Math.floor(random() * cards.length));
    const [x, y, z] = [...pick];
    const s = new Set([sharedSymbol(cards[x], cards[y]), sharedSymbol(cards[x], cards[z]), sharedSymbol(cards[y], cards[z])]);
    if (s.size === 3) return [x, y, z];
  }
}

function pairsOf(deck: DeckId, three: number[]): HatPair[] {
  const cards = deckCards(deck);
  return [
    [0, 1],
    [0, 2],
    [1, 2],
  ].map(([a, b]) => ({ a, b, symbol: sharedSymbol(cards[three[a]], cards[three[b]]), found: false }));
}

const randomFor = (s: HatTrickState) => {
  const r = rng((s.seed + s.draw * 0x9e3779b1) >>> 0);
  s.draw++;
  return r;
};

function deal(s: HatTrickState, now: number) {
  s.cards = dealThree(s.deck, randomFor(s));
  s.pairs = pairsOf(s.deck, s.cards);
  s.dealtAt = now;
  s.clearedAt = 0;
}

export function createHatTrick(deck: DeckId, seed: number, now: number): HatTrickState {
  const s: HatTrickState = {
    deck, seed, phase: 'countdown', cards: [], pairs: [], score: 0, deals: 0, wrong: 0, wrongSymbols: [],
    lockedUntil: 0, startedAt: now + HATTRICK_COUNTDOWN_MS, endsAt: now + HATTRICK_COUNTDOWN_MS + HATTRICK_MS,
    dealtAt: now + HATTRICK_COUNTDOWN_MS, clearedAt: 0, dealTimes: [], draw: 0,
  };
  deal(s, s.startedAt);
  return s;
}

/** Moves the clock on: starts play, lands the next deal, ends the game. */
export function tickHatTrick(s: HatTrickState, now: number): HatTrickState {
  if (s.phase === 'countdown' && now >= s.startedAt) s.phase = 'playing';
  if (s.phase !== 'playing') return s;
  if (now >= s.endsAt) {
    s.phase = 'over';
    return s;
  }
  if (s.clearedAt && now >= s.clearedAt + HATTRICK_CLEAR_MS) deal(s, now);
  return s;
}

export type TapResult = 'found' | 'cleared' | 'wrong' | 'ignored';

/** A tap on a symbol, on any of the three cards. */
export function tapHatTrick(s: HatTrickState, symbol: number, now: number): TapResult {
  // A tap after a clear lands on the cards still showing, so it never counts
  // against the next deal, even when that deal is already due.
  if (s.clearedAt) return 'ignored';
  tickHatTrick(s, now);
  if (s.phase !== 'playing' || s.clearedAt || now < s.lockedUntil) return 'ignored';
  const pair = s.pairs.find((p) => p.symbol === symbol);
  if (pair?.found) return 'ignored';
  if (!pair) {
    s.wrong++;
    s.wrongSymbols.push(symbol);
    s.lockedUntil = now + HATTRICK_LOCK_MS;
    s.endsAt = Math.max(now, s.endsAt - WRONG_PENALTY_MS);
    return 'wrong';
  }
  pair.found = true;
  s.score++;
  if (s.pairs.every((p) => p.found)) {
    s.deals++;
    s.dealTimes.push(now - s.dealtAt);
    s.clearedAt = now;
    s.endsAt += HATTRICK_BONUS_MS;
    return 'cleared';
  }
  return 'found';
}
