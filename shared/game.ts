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
 *
 * Training: one player, a fixed number of rounds, no clock. Each new centre card
 * is picked so the match is one of the player's weak symbols (config.focus).
 */
import { DECKS, cardsWithSymbol, deckCards, sharedSymbol, type DeckId } from './deck.ts';
import { rng, shuffle } from './rng.ts';

export type Mode = 'rush' | 'sprint' | 'training';

export interface Modifiers {
  /** symbols drawn in greyscale: no matching by colour */
  mono: boolean;
  /** cards slowly turn while you play */
  spin: boolean;
  /** the centre card shows for a moment, then turns face down: match from memory */
  flash?: boolean;
}

/** How long Flash shows the centre card before turning it over. */
export const FLASH_SHOW_MS = 1000;
/** ...and shows it again this often, so a missed glance can't stall the round */
export const FLASH_CYCLE_MS = 4000;

export interface GameConfig {
  mode: Mode;
  deck: DeckId;
  modifiers: Modifiers;
  /** Rush and Training: rounds to play, 0 = whole deck (Rush only) */
  rounds: number;
  /** Sprint: starting clock */
  sprintMs: number;
  seed: number;
  /** Training: symbols to steer matches toward, weakest first */
  focus?: number[];
  /** Adaptive bots: starting median time to find a match on this deck, in ms */
  adaptiveBaseMs?: number;
  /** The Daily Glint this game is, as YYYY-MM-DD */
  daily?: string;
}

export const BOT_LEVELS = ['easy', 'normal', 'hard', 'insane', 'adaptive'] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];
export const isBotLevel = (v: unknown): v is BotLevel => BOT_LEVELS.includes(v as BotLevel);

export interface PlayerInit {
  id: string;
  name: string;
  bot?: BotLevel;
  /** registered user id, for saving results */
  userId?: number;
}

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
  /** wrong symbols tapped in the current round */
  roundWrong: number[];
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

/** One player's view of one finished round: what they were hunting and how it went. */
export interface RoundEntry {
  round: number;
  playerId: string;
  held: number;
  center: number;
  target: number;
  won: boolean;
  /** time to find it, for the winner only (client-measured when given) */
  ms: number;
  wrong: number[];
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
  /** every finished round, for coaching; never sent to clients */
  log: RoundEntry[];
  /** adaptive bots' speed multiplier: below 1 means faster than the base */
  botMult: number;
  /** Training: cards recently used, to avoid repeats */
  recent: number[];
}

export const COUNTDOWN_MS = 3000;
export const REVEAL_MS = 750;
/** a wrong tap locks the tapper out for this long, and in solo timed games costs this much clock */
export const WRONG_PENALTY_MS = 1000;
export const WRONG_LOCK_MS = WRONG_PENALTY_MS;
export const FREEZE_MS = 1600;
export const STREAK_FOR_REWARD = 3;
export const MAX_FREEZES = 2;
export const SPRINT_STREAK_BONUS_MS = 2000;
/** Sprint: a match slower than this breaks the streak */
export const SPRINT_STREAK_WINDOW_MS = 4000;
export const TRAINING_ROUNDS = 20;
/** Adaptive bots aim to let humans win this share of rounds, times humans / players */
const ADAPTIVE_EDGE = 1.2;
const ADAPTIVE_STEP = 0.18;
export const ADAPTIVE_MIN_MULT = 0.45;
export const ADAPTIVE_MAX_MULT = 2.2;

export const DEFAULT_MODIFIERS: Modifiers = { mono: false, spin: false, flash: false };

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
    roundWrong: [],
    reactionSum: 0,
    reactionCount: 0,
    fastest: 0,
    connected: true,
  }));
  const available = cards.length - players.length; // centre cards there are to win
  const totalRounds =
    config.mode === 'sprint'
      ? 0
      : config.mode === 'training'
        ? config.rounds > 0 ? config.rounds : TRAINING_ROUNDS
        : config.rounds > 0 ? Math.min(config.rounds, available) : available;
  const center = pile[drawPos++];
  const state: GameState = {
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
    log: [],
    botMult: 1,
    recent: [],
  };
  if (config.mode === 'training') {
    state.recent = [ps[0].card];
    state.center = pickTrainingCenter(state);
  }
  return state;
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
  /** penaltyMs is the clock time actually removed (0 when none) */
  | { kind: 'wrong'; lockMs: number; penaltyMs: number }
  | { kind: 'ignored'; reason: 'not-playing' | 'stale' | 'locked' | 'frozen' };

/**
 * A player tapped a symbol for the given round. `rtMs`, if given, is the
 * player's own measure of how long they took (from their device, so it leaves
 * out network delay); it's used for coaching, not for deciding who was first.
 */
export function claim(state: GameState, playerId: string, symbol: number, round: number, now: number, rtMs?: number): ClaimResult {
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
    if (p.roundWrong.length < 12) p.roundWrong.push(symbol);
    // Solo Sprint only: a shared multiplayer clock is never reduced.
    let penaltyMs = 0;
    if (state.config.mode === 'sprint' && state.players.filter((x) => !x.bot).length === 1) {
      const next = Math.max(now, state.endsAt - WRONG_PENALTY_MS);
      penaltyMs = state.endsAt - next;
      state.endsAt = next;
    }
    return { kind: 'wrong', lockMs: WRONG_LOCK_MS, penaltyMs };
  }

  const reactionMs = Math.max(0, now - state.roundStartedAt);
  const measured = rtMs !== undefined && Number.isFinite(rtMs) && rtMs > 0 && rtMs < 120_000 ? Math.round(rtMs) : reactionMs;
  const isSprint = state.config.mode === 'sprint';
  if (isSprint && reactionMs > SPRINT_STREAK_WINDOW_MS) p.streak = 0;
  p.streak++;
  p.bestStreak = Math.max(p.bestStreak, p.streak);
  p.score++;
  p.reactionSum += measured;
  p.reactionCount++;
  p.fastest = p.fastest === 0 ? measured : Math.min(p.fastest, measured);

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

  // Log the round for everyone before the winner's card changes.
  for (const other of state.players) {
    state.log.push({
      round: state.round,
      playerId: other.id,
      held: other.card,
      center: state.center,
      target: targetFor(state, other.id),
      won: other.id === p.id,
      ms: other.id === p.id ? measured : 0,
      wrong: other.roundWrong,
    });
    other.roundWrong = [];
  }
  adaptBots(state, !p.bot);

  state.lastWin = { playerId, symbol, heldCard: p.card, centerCard: state.center, reactionMs };
  p.card = state.center;
  state.phase = 'reveal';
  state.phaseEndsAt = now + REVEAL_MS;
  return { kind: 'win', reactionMs, earnedFreeze, bonusMs };
}

/**
 * Rubber-bands adaptive bots toward a fair game: if humans win more than their
 * share, the bots speed up a little; if bots win more, they slow down.
 */
function adaptBots(state: GameState, humanWon: boolean) {
  if (!state.players.some((p) => p.bot === 'adaptive')) return;
  const humans = state.players.filter((p) => !p.bot).length;
  const target = Math.min(0.8, (ADAPTIVE_EDGE * humans) / state.players.length);
  const err = (humanWon ? 1 : 0) - target;
  state.botMult = Math.min(ADAPTIVE_MAX_MULT, Math.max(ADAPTIVE_MIN_MULT, state.botMult * Math.exp(-ADAPTIVE_STEP * err)));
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
  const mode = state.config.mode;
  if (mode === 'rush') {
    if (state.round >= state.totalRounds || state.drawPos >= state.pile.length) {
      state.phase = 'over';
      return;
    }
    state.center = state.pile[state.drawPos++];
  } else if (mode === 'training') {
    if (state.round >= state.totalRounds) {
      state.phase = 'over';
      return;
    }
    state.center = pickTrainingCenter(state);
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

/**
 * Training: choose the next centre card so the match is one of the focus
 * symbols on the player's card. Two cards that both hold symbol s share only s,
 * so any other card through s works. Weighted toward the weakest symbols, with
 * some chance of an ordinary card so it doesn't become predictable.
 */
function pickTrainingCenter(state: GameState): number {
  const random = rng((state.config.seed ^ Math.imul(state.round + 1, 0x9e3779b1)) >>> 0);
  const held = state.players[0].card;
  const cards = deckCards(state.config.deck);
  const through = cardsWithSymbol(state.config.deck);
  const focus = state.config.focus ?? [];
  const rank = new Map(focus.map((s, i) => [s, i]));
  const recent = new Set(state.recent);
  // The held card always contains the symbol just matched; don't serve it straight back.
  const lastTargets = new Set(state.log.slice(-3).map((e) => e.target));
  const options = cards[held].filter((s) => rank.has(s) && !lastTargets.has(s));
  let center = -1;
  if (options.length && random() < 0.85) {
    // weight 1/(rank+1): the weakest symbol is most likely
    const weights = options.map((s) => 1 / (rank.get(s)! + 1));
    let r = random() * weights.reduce((a, b) => a + b, 0);
    let s = options[0];
    for (let i = 0; i < options.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        s = options[i];
        break;
      }
    }
    const candidates = through[s].filter((c) => c !== held && !recent.has(c));
    const pool = candidates.length ? candidates : through[s].filter((c) => c !== held);
    center = pool[Math.floor(random() * pool.length)];
  }
  if (center < 0) {
    const fresh = (c: number) => c !== held && !lastTargets.has(sharedSymbol(cards[held], cards[c]));
    let pool = cards.map((_, i) => i).filter((c) => fresh(c) && !recent.has(c));
    if (!pool.length) pool = cards.map((_, i) => i).filter(fresh);
    // Set up the next round: a centre card carrying a focus symbol becomes the
    // player's card, so next time there's a weak symbol to aim at.
    const setsUp = pool.filter((c) => cards[c].some((x) => rank.has(x) && x !== sharedSymbol(cards[held], cards[c])));
    if (setsUp.length && random() < 0.9) pool = setsUp;
    center = pool[Math.floor(random() * pool.length)];
  }
  state.recent = [...state.recent, center].slice(-12);
  return center;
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
  /** room games between people: rating after this game, and the change */
  rating?: number;
  ratingDelta?: number;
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
