import { standings, type GameState } from './game.ts';
import type { GameView } from './protocol.ts';

/** What players see of a game: everything but the draw pile. */
export function toGameView(g: GameState): GameView {
  return {
    config: g.config,
    phase: g.phase,
    players: g.players.map((p) => ({
      id: p.id, name: p.name, bot: p.bot, card: p.card, score: p.score, streak: p.streak,
      freezes: p.freezes, lockedUntil: p.lockedUntil, frozenUntil: p.frozenUntil, connected: p.connected,
    })),
    center: g.center,
    round: g.round,
    totalRounds: g.totalRounds,
    phaseEndsAt: g.phaseEndsAt,
    roundStartedAt: g.roundStartedAt,
    endsAt: g.endsAt,
    lastWin: g.lastWin,
    standings: g.phase === 'over' ? standings(g) : null,
  };
}
