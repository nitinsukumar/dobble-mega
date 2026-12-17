/**
 * The game rules, as a pure state machine. The server runs it for rooms and the
 * browser runs it for solo play; both pass in the clock, so it never reads time.
 *
 * Rush: everyone holds one card face up. A centre card is shown; each player
 * hunts the one symbol their own card shares with it. First correct tap takes
 * the centre card, which becomes their new card (so their next match changes).
 * A wrong tap locks that player out briefly. Most cards won at the end wins.
 *
 * Sprint: one player, one clock. Match as many as you can before time runs out;
 * streaks add time.
 */
import { DECKS, deckCards, sharedSymbol, type DeckId } from './deck.ts';
import { rng, shuffle } from './rng.ts';

export type Mode = 'rush' | 'sprint';

export interface Modifiers {
  /** symbols drawn in greyscale: no matching by colour */
  mono: boolean;
  /** cards slowly turn while you play */
  spin: boolean;
}

export interface GameConfig {
  mode: Mode;
  deck: DeckId;
  modifiers: Modifiers;
  /** Rush: rounds to play, 0 = whole deck */
  rounds: number;
  /** Sprint: starting clock */
  sprintMs: number;
  seed: number;
}

export interface PlayerInit {
  id: string;
  name: string;
  bot?: BotLevel;
  /** registered user id, for saving results */
  userId?: number;
}

export type BotLevel = 'easy' | 'normal' | 'hard' | 'insane';

export interface PlayerState extends PlayerInit {
  /** index into the deck's cards of the card this player is holding */
  card: number;
  score: number;
  streak: number;
  bestStreak: number;
  freezes: number;
  lockedUntil: number;
  frozenUntil: number;
  wrong: number;
  /** total and count of winning reaction times, for averages */
  reactionSum: number;
  reactionCount: number;
  fastest: number;
  connected: boolean;
}

export type Phase = 'countdown' | 'playing' | 'reveal' | 'over';

export interface LastWin {
  playerId: string;
  symbol: number;
  /** the card the winner was holding, and the centre card they took */
  heldCard: number;
  centerCard: number;
  reactionMs: number;
}

export interface GameState {
  config: GameConfig;
  phase: Phase;
  players: PlayerState[];
  /** draw pile, as card indices; drawPos points at the next card */
  pile: number[];
  drawPos: number;
  center: number;
  round: number;
  totalRounds: number;
  phaseEndsAt: number;
  roundStartedAt: number;
  startedAt: number;
  /** Sprint only: when the clock runs out */
  endsAt: number;
  lastWin: LastWin | null;
}

export const COUNTDOWN_MS = 3000;
export const REVEAL_MS = 750;
export const WRONG_LOCK_MS = 1000;
export const FREEZE_MS = 1600;
export const STREAK_FOR_REWARD = 3;
export const MAX_FREEZES = 2;
export const SPRINT_STREAK_BONUS_MS = 2000;
/** Sprint: a match slower than this breaks the streak */
export const SPRINT_STREAK_WINDOW_MS = 4000;

export const DEFAULT_MODIFIERS: Modifiers = { mono: false, spin: false };

export function createGame(config: GameConfig, players: PlayerInit[], now: number): GameState {
  if (players.length === 0) throw new Error('Need at least one player');
  const cards = deckCards(config.deck);
  const random = rng(config.seed);
  const pile = shuffle(
    cards.map((_, i) => i),
    random,
  );
  let drawPos = 0;
  const ps: PlayerState[] = players.map((p) => ({
    ...p,
    card: pile[drawPos++],
    score: 0,
    streak: 0,
    bestStreak: 0,
    freezes: 0,
    lockedUntil: 0,
    frozenUntil: 0,
    wrong: 0,
    reactionSum: 0,
    reactionCount: 0,
    fastest: 0,
    connected: true,
  }));
  const center = pile[drawPos++];
  const available = cards.length - players.length; // centre cards there are to win
  const totalRounds =
    config.mode === 'sprint' ? 0 : config.rounds > 0 ? Math.min(config.rounds, available) : available;
  return {
    config,
    phase: 'countdown',
    players: ps,
    pile,
    drawPos,
    center,
    round: 1,
    totalRounds,
    phaseEndsAt: now + COUNTDOWN_MS,
    roundStartedAt: now + COUNTDOWN_MS,
    startedAt: now + COUNTDOWN_MS,
    endsAt: config.mode === 'sprint' ? now + COUNTDOWN_MS + config.sprintMs : 0,
    lastWin: null,
  };
}

export function cardSymbols(state: GameState, card: number): number[] {
  return deckCards(state.config.deck)[card];
}

/** The answer for a player right now. */
export function targetFor(state: GameState, playerId: string): number {
  const p = findPlayer(state, playerId);
  const cards = deckCards(state.config.deck);
  return sharedSymbol(cards[p.card], cards[state.center]);
}

export function findPlayer(state: GameState, id: string): PlayerState {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new Error(`No player ${id}`);
  return p;
}

export type ClaimResult =
  | { kind: 'win'; reactionMs: number; earnedFreeze: boolean; bonusMs: number }
  | { kind: 'wrong'; lockMs: number }
  | { kind: 'ignored'; reason: 'not-playing' | 'stale' | 'locked' | 'frozen' };

/** A player tapped a symbol for the given round. */
export function claim(state: GameState, playerId: string, symbol: number, round: number, now: number): ClaimResult {
  if (state.phase !== 'playing') return { kind: 'ignored', reason: 'not-playing' };
  if (round !== state.round) return { kind: 'ignored', reason: 'stale' };
  const p = findPlayer(state, playerId);
  if (now < p.frozenUntil) return { kind: 'ignored', reason: 'frozen' };
  if (now < p.lockedUntil) return { kind: 'ignored', reason: 'locked' };

  const target = targetFor(state, playerId);
  if (symbol !== target) {
    p.lockedUntil = now + WRONG_LOCK_MS;
    p.streak = 0;
    p.wrong++;
    return { kind: 'wrong', lockMs: WRONG_LOCK_MS };
  }

  const reactionMs = Math.max(0, now - state.roundStartedAt);
  const isSprint = state.config.mode === 'sprint';
  if (isSprint && reactionMs > SPRINT_STREAK_WINDOW_MS) p.streak = 0;
  p.streak++;
  p.bestStreak = Math.max(p.bestStreak, p.streak);
  p.score++;
  p.reactionSum += reactionMs;
  p.reactionCount++;
  p.fastest = p.fastest === 0 ? reactionMs : Math.min(p.fastest, reactionMs);

  let earnedFreeze = false;
  let bonusMs = 0;
  if (p.streak % STREAK_FOR_REWARD === 0) {
    if (isSprint) {
      bonusMs = SPRINT_STREAK_BONUS_MS;
      state.endsAt += bonusMs;
    } else if (state.players.length > 1 && p.freezes < MAX_FREEZES) {
      p.freezes++;
      earnedFreeze = true;
    }
  }
  // Someone else winning breaks your streak.
  for (const other of state.players) if (other.id !== p.id) other.streak = 0;

  state.lastWin = { playerId, symbol, heldCard: p.card, centerCard: state.center, reactionMs };
  p.card = state.center;
  state.phase = 'reveal';
  state.phaseEndsAt = now + REVEAL_MS;
  return { kind: 'win', reactionMs, earnedFreeze, bonusMs };
}

/** Spend a freeze: every opponent's cards blur and their taps are ignored briefly. */
export function useFreeze(state: GameState, playerId: string, now: number): boolean {
  if (state.phase !== 'playing' && state.phase !== 'reveal') return false;
  const p = findPlayer(state, playerId);
  if (p.freezes <= 0) return false;
  p.freezes--;
  for (const other of state.players) {
    if (other.id !== p.id) other.frozenUntil = Math.max(other.frozenUntil, now) + FREEZE_MS;
  }
  return true;
}

/**
 * Moves the game along the clock: countdown -> playing, reveal -> next round,
 * Sprint clock -> over. Returns true if anything changed. Call it whenever the
 * timer from nextDeadline() fires.
 */
export function tick(state: GameState, now: number): boolean {
  if (state.phase === 'countdown' && now >= state.phaseEndsAt) {
    state.phase = 'playing';
    state.roundStartedAt = state.phaseEndsAt;
    return true;
  }
  if (state.config.mode === 'sprint' && state.phase !== 'over' && state.phase !== 'countdown' && now >= state.endsAt) {
    state.phase = 'over';
    return true;
  }
  if (state.phase === 'reveal' && now >= state.phaseEndsAt) {
    nextRound(state, now);
    return true;
  }
  return false;
}

function nextRound(state: GameState, now: number) {
  if (state.config.mode === 'rush') {
    if (state.round >= state.totalRounds || state.drawPos >= state.pile.length) {
      state.phase = 'over';
      return;
    }
    state.center = state.pile[state.drawPos++];
  } else {
    // Sprint never runs dry: cycle the pile, skipping the card in hand.
    const held = state.players[0].card;
    do {
      state.center = state.pile[state.drawPos % state.pile.length];
      state.drawPos++;
    } while (state.center === held);
  }
  state.round++;
  state.phase = 'playing';
  state.roundStartedAt = now;
}

/** The next time tick() needs to run, or null if nothing is pending. */
export function nextDeadline(state: GameState): number | null {
  if (state.phase === 'over') return null;
  const deadlines: number[] = [];
  if (state.phase === 'countdown' || state.phase === 'reveal') deadlines.push(state.phaseEndsAt);
  if (state.config.mode === 'sprint' && state.phase !== 'countdown') deadlines.push(state.endsAt);
  return deadlines.length ? Math.min(...deadlines) : null;
}

export interface Standing {
  id: string;
  name: string;
  userId?: number;
  bot?: BotLevel;
  rank: number;
  score: number;
  bestStreak: number;
  avgReactionMs: number;
  fastestMs: number;
  wrong: number;
}

export function standings(state: GameState): Standing[] {
  const avg = (p: PlayerState) => (p.reactionCount ? Math.round(p.reactionSum / p.reactionCount) : 0);
  const sorted = state.players
    .slice()
    .sort((a, b) => b.score - a.score || (avg(a) || Infinity) - (avg(b) || Infinity));
  let rank = 0;
  let prev: PlayerState | null = null;
  return sorted.map((p, i) => {
    if (!prev || prev.score !== p.score) rank = i + 1;
    prev = p;
    return {
      id: p.id,
      name: p.name,
      userId: p.userId,
      bot: p.bot,
      rank,
      score: p.score,
      bestStreak: p.bestStreak,
      avgReactionMs: avg(p),
      fastestMs: p.fastest,
      wrong: p.wrong,
    };
  });
}

export function deckSpec(state: GameState) {
  return DECKS[state.config.deck];
}
