import { fits, type State } from '../../../shared/pocket.ts';
import type { DuelView, PlayView, RoundResultView, Seat } from '../../../shared/pocket-duel.ts';
import { fitTester, type BoardView } from './api.ts';

/** Time left to a server deadline: deadline - (serverNow + (performance.now() - receivedAt)). */
export const msLeft = (deadline: number, serverNow: number, receivedAt: number, perfNow: number): number => deadline - (serverNow + (perfNow - receivedAt));

/** Fit marks for a board in play. Only ever asked for while proving or watching, never while bidding. */
export const fitMarks = (board: BoardView, state: State): [boolean, boolean, boolean] => fits(state, fitTester(board.fit));

export const swapsLeft = (limit: number, play: PlayView): number => Math.max(0, limit - play.swaps);

/** One line per swap, for a route: the word before and after, e.g. "BUGS to BUGLE". */
export const routeWords = (play: PlayView): string[] => play.moves.map((m) => `${m.from} \u2192 ${m.to}`);

/** The short reason line under a finished round. */
export function roundReason(r: RoundResultView, me: Seat, names: [string | null, string | null]): string {
  const who = (s: Seat) => (s === me ? 'You' : (names[s] ?? 'They'));
  const n = (s: Seat) => r.plays[s]?.swaps ?? 0;
  const p = r.prover;
  switch (r.reason) {
    case 'solved':
      return `${who(p!)} proved it in ${n(p!)}`;
    case 'exhausted':
      return `${who(p!)} ran out of swaps`;
    case 'conceded':
      return `${who(p!)} conceded`;
    case 'timeout':
      return 'Out of time';
    case 'bid-timeout': {
      const only: Seat = r.bids[0] !== null ? 0 : 1;
      return only === me ? 'Only you bid in time' : `Only ${names[only] ?? 'they'} bid in time`;
    }
    case 'no-bids':
      return 'Nobody bid in time';
    case 'equal': {
      const part = (s: Seat) => {
        const st = r.plays[s]?.status;
        return st === 'solved' ? `solved it in ${n(s)}` : st === 'conceded' ? 'conceded' : st === 'timeout' ? 'ran out of time' : 'ran out of swaps';
      };
      return `${who(me)} ${part(me)}; ${who(me === 0 ? 1 : 0)} ${part(me === 0 ? 1 : 0)}`;
    }
  }
}

export type Outcome = 'win' | 'lose' | 'draw';
export const outcomeOf = (v: Pick<DuelView, 'winner' | 'you'>): Outcome | null => (v.winner === null ? null : v.winner === 'draw' ? 'draw' : v.winner === v.you ? 'win' : 'lose');

/** Whether a seat scored in a round: for the round-end sound and tint. */
export const scoredBy = (r: RoundResultView, seat: Seat): boolean => r.scored[seat] > 0;
