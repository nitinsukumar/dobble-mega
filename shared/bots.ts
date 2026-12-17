import type { BotLevel, GameState } from './game.ts';
import { cardSymbols, targetFor, findPlayer } from './game.ts';
import { DECKS } from './deck.ts';

export const BOT_LEVELS: BotLevel[] = ['easy', 'normal', 'hard', 'insane'];

const PROFILE: Record<BotLevel, { median: number; spread: number; mistake: number }> = {
  easy: { median: 5200, spread: 0.35, mistake: 0.12 },
  normal: { median: 3400, spread: 0.3, mistake: 0.08 },
  hard: { median: 2300, spread: 0.25, mistake: 0.05 },
  insane: { median: 1450, spread: 0.2, mistake: 0.03 },
};

export const BOT_NAMES = ['Pip', 'Juno', 'Ziggy', 'Mochi', 'Rook', 'Nova', 'Bixby', 'Wren'];

export interface BotMove {
  at: number;
  symbol: number;
}

/**
 * Decides when a bot taps in the current round and what it taps. Bigger cards
 * take longer to scan, so time scales with symbols per card.
 */
export function planBotMove(state: GameState, botId: string, from: number, random: () => number): BotMove {
  const p = findPlayer(state, botId);
  const prof = PROFILE[p.bot ?? 'normal'];
  const per = DECKS[state.config.deck].symbolsPerCard;
  const sizeFactor = Math.pow(per / 8, 0.9);
  // log-normal around the median
  const gauss = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const delay = Math.max(450, prof.median * sizeFactor * Math.exp(prof.spread * gauss));
  const target = targetFor(state, botId);
  let symbol = target;
  if (random() < prof.mistake) {
    const own = cardSymbols(state, p.card).filter((s) => s !== target);
    symbol = own[Math.floor(random() * own.length)];
  }
  return { at: from + delay, symbol };
}
