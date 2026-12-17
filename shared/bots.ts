import type { BotLevel, GameState } from './game.ts';
import { cardSymbols, targetFor, findPlayer } from './game.ts';
import { DECKS, type DeckId } from './deck.ts';

export { BOT_LEVELS } from './game.ts';

type FixedLevel = Exclude<BotLevel, 'adaptive'>;

/** Median time to find a match on an 8-symbol card. */
const PROFILE: Record<FixedLevel, { median: number; spread: number; mistake: number }> = {
  easy: { median: 5200, spread: 0.35, mistake: 0.12 },
  normal: { median: 3400, spread: 0.3, mistake: 0.08 },
  hard: { median: 2300, spread: 0.25, mistake: 0.05 },
  insane: { median: 1450, spread: 0.2, mistake: 0.03 },
};

export const BOT_LABELS: Record<BotLevel, string> = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
  insane: 'Insane',
  adaptive: 'Matches you',
};

export const BOT_NAMES = ['Pip', 'Juno', 'Ziggy', 'Mochi', 'Rook', 'Nova', 'Bixby', 'Wren', 'Kit'];

/** Bigger cards take longer to scan. */
export const sizeFactor = (deck: DeckId) => Math.pow(DECKS[deck].symbolsPerCard / 8, 0.9);

/** A sensible starting pace for an adaptive bot when the player has no history. */
export const defaultPaceMs = (deck: DeckId) => Math.round(PROFILE.normal.median * sizeFactor(deck));

export interface BotMove {
  at: number;
  symbol: number;
}

/** Decides when a bot taps in the current round and what it taps. */
export function planBotMove(state: GameState, botId: string, from: number, random: () => number): BotMove {
  const p = findPlayer(state, botId);
  const level = p.bot ?? 'normal';
  const deck = state.config.deck;
  let median: number;
  let spread: number;
  let mistake: number;
  if (level === 'adaptive') {
    // The base already reflects this deck, so no size factor here.
    median = (state.config.adaptiveBaseMs ?? defaultPaceMs(deck)) * state.botMult;
    spread = 0.25;
    mistake = 0.05;
  } else {
    const prof = PROFILE[level];
    median = prof.median * sizeFactor(deck);
    spread = prof.spread;
    mistake = prof.mistake;
  }
  // Flash: bots play from memory too, so they're slower and slip more.
  if (state.config.modifiers.flash) {
    median *= 1.25;
    mistake += 0.05;
  }
  // log-normal around the median
  const gauss = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const delay = Math.max(450, median * Math.exp(spread * gauss));
  const target = targetFor(state, botId);
  let symbol = target;
  if (random() < mistake) {
    const own = cardSymbols(state, p.card).filter((s) => s !== target);
    symbol = own[Math.floor(random() * own.length)];
  }
  return { at: from + delay, symbol };
}
