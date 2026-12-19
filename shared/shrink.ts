/**
 * Shrink: your card and a centre card, find the one symbol they share. Every
 * match makes the symbols a little smaller. Three lives: a wrong tap costs one,
 * and so does letting a card's time run out. How far can you get?
 */
import { deckCards, sharedSymbol, type DeckId } from './deck.ts';
import { WRONG_PENALTY_MS } from './game.ts';
import { rng } from './rng.ts';

export const SHRINK_LIVES = 3;
export const SHRINK_CARD_MS = 10_000;
/** symbol size multiplier per match, and the smallest it gets */
export const SHRINK_STEP = 0.95;
export const SHRINK_MIN = 0.3;
export const SHRINK_LOCK_MS = WRONG_PENALTY_MS;
/** pause after a match or a timeout before the next pair */
export const SHRINK_CLEAR_MS = 450;
export const SHRINK_COUNTDOWN_MS = 3000;

export interface ShrinkState {
  deck: DeckId;
  seed: number;
  phase: 'countdown' | 'playing' | 'over';
  /** [your card, centre card] */
  cards: [number, number];
  symbol: number;
  score: number;
  lives: number;
  wrong: number;
  lockedUntil: number;
  /** clock taken off the current card by wrong taps; reset on every deal */
  penaltyMs: number;
  startedAt: number;
  dealtAt: number;
  /** when the current pair was matched or timed out; 0 while it is live */
  clearedAt: number;
  /** how the current pair ended */
  cleared: 'match' | 'timeout' | null;
  matchTimes: number[];
  endedAt: number;
  draw: number;
}

export const shrinkScale = (score: number) => Math.max(SHRINK_MIN, Math.pow(SHRINK_STEP, score));

function deal(s: ShrinkState, now: number) {
  const r = rng((s.seed + s.draw * 0x9e3779b1) >>> 0);
  s.draw++;
  const cards = deckCards(s.deck);
  const a = Math.floor(r() * cards.length);
  let b: number;
  do b = Math.floor(r() * cards.length);
  while (b === a);
  s.cards = [a, b];
  s.symbol = sharedSymbol(cards[a], cards[b]);
  s.dealtAt = now;
  s.penaltyMs = 0;
  s.clearedAt = 0;
  s.cleared = null;
}

export function createShrink(deck: DeckId, seed: number, now: number): ShrinkState {
  const startedAt = now + SHRINK_COUNTDOWN_MS;
  const s: ShrinkState = {
    deck, seed, phase: 'countdown', cards: [0, 1], symbol: 0, score: 0, lives: SHRINK_LIVES, wrong: 0, lockedUntil: 0, penaltyMs: 0,
    startedAt, dealtAt: startedAt, clearedAt: 0, cleared: null, matchTimes: [], endedAt: 0, draw: 0,
  };
  deal(s, startedAt);
  return s;
}

function loseLife(s: ShrinkState, now: number) {
  s.lives--;
  if (s.lives <= 0) {
    s.phase = 'over';
    s.endedAt = now;
  }
}

export function tickShrink(s: ShrinkState, now: number): ShrinkState {
  if (s.phase === 'countdown' && now >= s.startedAt) s.phase = 'playing';
  if (s.phase !== 'playing') return s;
  if (s.clearedAt) {
    if (now >= s.clearedAt + SHRINK_CLEAR_MS) deal(s, now);
    return s;
  }
  const due = s.dealtAt + SHRINK_CARD_MS - s.penaltyMs;
  if (now >= due) {
    s.clearedAt = due;
    s.cleared = 'timeout';
    loseLife(s, now);
  }
  return s;
}

export function tapShrink(s: ShrinkState, symbol: number, now: number): 'match' | 'wrong' | 'over' | 'ignored' {
  // A tap after a clear lands on the cards still showing, so it never counts
  // against the next deal, even when that deal is already due.
  if (s.clearedAt) return 'ignored';
  tickShrink(s, now);
  if (s.phase !== 'playing' || s.clearedAt || now < s.lockedUntil) return 'ignored';
  if (symbol !== s.symbol) {
    s.wrong++;
    s.lockedUntil = now + SHRINK_LOCK_MS;
    s.penaltyMs += WRONG_PENALTY_MS;
    loseLife(s, now);
    // The penalty can take the card past its deadline. That one mistake already cost
    // its life, so the card ends here as a timeout without costing a second.
    if (s.phase === 'playing' && now >= s.dealtAt + SHRINK_CARD_MS - s.penaltyMs) {
      s.clearedAt = now;
      s.cleared = 'timeout';
    }
    return s.lives <= 0 ? 'over' : 'wrong';
  }
  s.score++;
  s.matchTimes.push(now - s.dealtAt);
  s.clearedAt = now;
  s.cleared = 'match';
  return 'match';
}
