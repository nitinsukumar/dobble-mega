import { fits, rejectText, step, won, type IsFit, type Lexicon, type Move, type State } from '../../../shared/pocket.ts';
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

// ---- prediction: the prover's own swaps show at once and the server's views catch up ----

/** A tap sent but not yet folded into a server view. `acked` taps are on the server; their view is still on the way. */
export interface PendingTap {
  id: string;
  row: number;
  col: number;
  acked: boolean;
  /** the round it was sent in, for sending it again after a reconnect */
  round: number;
  /** the index of the move it produces: swaps on show when it was tapped (committed plus the pending ahead of it) */
  at: number;
}
export interface Attempt { state: State; moves: Move[] }

/**
 * The committed attempt with pending taps applied on top, in order. A tap whose move is already in the
 * committed attempt (`at` below its length: the server took it, and the ack was lost with a dropped socket)
 * is dropped, so it never counts twice. So is a tap that no longer applies (the state moved under it, or
 * the limit is used up), which also makes a rollback just the same call without the tap. The ones kept
 * come back with their `at` updated to where they now sit.
 */
export function rebase(committed: Attempt, pending: readonly PendingTap[], lex: Lexicon, limit: number): Attempt & { kept: PendingTap[] } {
  if (pending.length === 0) return { ...committed, kept: [] };
  let state = committed.state;
  const moves = [...committed.moves];
  const kept: PendingTap[] = [];
  for (const p of pending) {
    if (p.at < committed.moves.length) continue; // already committed
    if (moves.length >= limit) break;
    const r = step(state, p.row, p.col, lex);
    if (!r.ok) continue;
    state = r.state;
    kept.push({ ...p, at: moves.length });
    moves.push(r.move);
  }
  return { state, moves, kept };
}

export type Prediction =
  | { ok: true; move: Move; state: State; moves: Move[] }
  | { ok: false; reason: 'limit' | 'solved' | 'rejected'; text: string };

/** What a tap does on what the player is looking at (committed plus pending). Illegal taps never leave the client. */
export function predictTap(committed: Attempt, pending: readonly PendingTap[], row: number, col: number, lex: Lexicon, limit: number, isFit: IsFit): Prediction {
  const base = rebase(committed, pending, lex, limit);
  if (won(base.state, isFit)) return { ok: false, reason: 'solved', text: '' };
  if (base.moves.length >= limit) return { ok: false, reason: 'limit', text: '' };
  const r = step(base.state, row, col, lex);
  if (!r.ok) return { ok: false, reason: 'rejected', text: rejectText(r) };
  return { ok: true, move: r.move, state: r.state, moves: [...base.moves, r.move] };
}
