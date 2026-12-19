/**
 * Odd one out: four cards on the table. Three of them share a symbol; tap the
 * card that doesn't have it.
 *
 * In a projective plane any two cards share exactly one symbol, so two of the
 * three that share S share nothing else. The odd card therefore can't share one
 * symbol with all three, and the answer is always unique.
 */
import { cardsWithSymbol, deckCards, type DeckId } from './deck.ts';
import { WRONG_PENALTY_MS } from './game.ts';
import { rng } from './rng.ts';

export const ODDONE_MS = 60_000;
export const ODDONE_LOCK_MS = WRONG_PENALTY_MS;
/** pause after a solve, so the shared symbol can be seen */
export const ODDONE_CLEAR_MS = 650;
export const ODDONE_COUNTDOWN_MS = 3000;

export interface OddOneState {
  deck: DeckId;
  seed: number;
  phase: 'countdown' | 'playing' | 'over';
  /** four card indexes, in table order */
  cards: number[];
  /** position (0 to 3) of the odd card */
  odd: number;
  /** the symbol the other three share */
  shared: number;
  score: number;
  wrong: number;
  /** position tapped by mistake, for the shake */
  wrongAt: number;
  lockedUntil: number;
  startedAt: number;
  endsAt: number;
  dealtAt: number;
  solvedAt: number;
  solveTimes: number[];
  /** private: the random stream for dealing */
  draw: number;
}

/** Three cards through one symbol plus one card that misses it, shuffled. */
export function dealOddOne(deck: DeckId, random: () => number): { cards: number[]; odd: number; shared: number } {
  const cards = deckCards(deck);
  const through = cardsWithSymbol(deck);
  const shared = Math.floor(random() * through.length);
  const pool = through[shared].slice();
  const three: number[] = [];
  while (three.length < 3) three.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  let odd: number;
  do odd = Math.floor(random() * cards.length);
  while (cards[odd].includes(shared));
  const table = [...three, odd];
  for (let i = table.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [table[i], table[j]] = [table[j], table[i]];
  }
  return { cards: table, odd: table.indexOf(odd), shared };
}

function deal(s: OddOneState, now: number) {
  const r = rng((s.seed + s.draw * 0x9e3779b1) >>> 0);
  s.draw++;
  Object.assign(s, dealOddOne(s.deck, r));
  s.dealtAt = now;
  s.solvedAt = 0;
  s.wrongAt = -1;
}

export function createOddOne(deck: DeckId, seed: number, now: number): OddOneState {
  const startedAt = now + ODDONE_COUNTDOWN_MS;
  const s: OddOneState = {
    deck, seed, phase: 'countdown', cards: [], odd: 0, shared: 0, score: 0, wrong: 0, wrongAt: -1, lockedUntil: 0,
    startedAt, endsAt: startedAt + ODDONE_MS, dealtAt: startedAt, solvedAt: 0, solveTimes: [], draw: 0,
  };
  deal(s, startedAt);
  return s;
}

export function tickOddOne(s: OddOneState, now: number): OddOneState {
  if (s.phase === 'countdown' && now >= s.startedAt) s.phase = 'playing';
  if (s.phase !== 'playing') return s;
  if (now >= s.endsAt) {
    s.phase = 'over';
    return s;
  }
  if (s.solvedAt && now >= s.solvedAt + ODDONE_CLEAR_MS) deal(s, now);
  return s;
}

/** A tap on the card at a table position. */
export function tapOddOne(s: OddOneState, position: number, now: number): 'solved' | 'wrong' | 'ignored' {
  // A tap after a clear lands on the cards still showing, so it never counts
  // against the next deal, even when that deal is already due.
  if (s.solvedAt) return 'ignored';
  tickOddOne(s, now);
  if (s.phase !== 'playing' || s.solvedAt || now < s.lockedUntil) return 'ignored';
  if (position !== s.odd) {
    s.wrong++;
    s.wrongAt = position;
    s.lockedUntil = now + ODDONE_LOCK_MS;
    s.endsAt = Math.max(now, s.endsAt - WRONG_PENALTY_MS);
    return 'wrong';
  }
  s.score++;
  s.solveTimes.push(now - s.dealtAt);
  s.solvedAt = now;
  return 'solved';
}
