import type { Move, State } from './pocket.ts';
import type { BoardView } from './pocket-api.ts';

/**
 * Pocket Letter duel protocol (Bid & Prove). Shared by the server and the client.
 * Everything the client may see is in DuelView: never par, the solution, a token,
 * the other player's unrevealed bid or a future round's board.
 */

export type Seat = 0 | 1;
export type DuelPhase = 'lobby' | 'bidding' | 'reveal' | 'proving' | 'roundEnd' | 'finished';
export type PlayStatus = 'playing' | 'solved' | 'exhausted' | 'conceded' | 'timeout';

export const ROUNDS = 3;
export const MIN_BID = 1;
export const MAX_BID = 12;
export const NAME_RE = /^[A-Za-z0-9 ._-]{1,16}$/;

/** One player's attempt at a board. */
export interface PlayView {
  state: State;
  moves: Move[];
  swaps: number;
  status: PlayStatus;
}

export interface RoundResultView {
  round: number;
  /** by seat; null means no bid was made */
  bids: [number | null, number | null];
  mode: 'none' | 'single' | 'equal';
  /** single: the lower bidder, who proves */
  prover: Seat | null;
  /** what each seat scored this round */
  scored: [number, number];
  /** each seat's attempt, by seat (null if that seat never played) */
  plays: [PlayView | null, PlayView | null];
  reason: 'no-bids' | 'bid-timeout' | 'solved' | 'exhausted' | 'conceded' | 'timeout' | 'equal';
}

export interface DuelView {
  code: string;
  /** your seat */
  you: Seat;
  phase: DuelPhase;
  /** 0-based */
  round: number;
  rounds: number;
  names: [string | null, string | null];
  scores: [number, number];
  /** absolute ms; the client works out the time left from deadline - serverNow */
  deadline: number | null;
  /** how long the current phase runs in all (what the ring starts from); null when there is no deadline */
  phaseMs: number | null;
  serverNow: number;
  /** when the duel finished (ms, server clock), null until then: lets a reload tell a fresh finish from an old one */
  finishedAt: number | null;
  /** the current round's board, from bidding on */
  board: BoardView | null;
  yourBid: number | null;
  /** 'hidden' until they bid, 'submitted' once they have, the number once both bids are in or the deadline passed (null: they never bid) */
  opponentBid: 'hidden' | 'submitted' | number | null;
  /** both bids are in: the flip-card reveal and "3-2-1" run until startsAt; taps are refused until then */
  reveal: { mode: 'single' | 'equal'; prover: Seat | null; limit: number; startsAt: number } | null;
  /** while proving (the deadline is startsAt + proveMs) */
  prove: {
    mode: 'single' | 'equal';
    limit: number;
    role: 'prover' | 'watcher' | 'solo';
    /** your attempt (prover, solo) or the prover's attempt (watcher) */
    play: PlayView;
    /** equal bids only: whether the other player has finished, never their moves */
    opponentDone: boolean | null;
  } | null;
  /** finished rounds, the current one included from roundEnd on */
  results: RoundResultView[];
  /** finished: the winning seat, or 'draw' */
  winner: Seat | 'draw' | null;
  /** finished: the code of the rematch room, and who asked for it */
  rematch: string | null;
  rematchBy: string | null;
}

export type ClientMsg =
  | { t: 'bid'; roundId: number; actionId: string; bid: number }
  | { t: 'tap'; roundId: number; actionId: string; row: number; col: number }
  | { t: 'concede'; roundId: number; actionId: string }
  | { t: 'rematch'; actionId: string };

/** A liveness probe, outside the action protocol (no action id); the server answers with a ping. */
export type ClientPing = { t: 'ping' };

export type ServerMsg =
  | { t: 'view'; view: DuelView }
  | { t: 'ack'; actionId: string; duplicate?: true }
  | { t: 'reject'; actionId: string; reason: 'outside' | 'unchanged' | 'not-a-word'; candidate?: string }
  | { t: 'error'; code: 'stale' | 'not-your-turn' | 'invalid' | 'not-yet' | 'server'; actionId?: string }
  /** another tab took this seat */
  | { t: 'taken' }
  | { t: 'expired' }
  /** the rematch room; your seat token works there */
  | { t: 'rematch'; code: string }
  /** keepalive, every 10 s and in answer to a client ping */
  | { t: 'ping' };

export interface CreateRes { code: string; seatToken: string }
export interface JoinRes { seatToken: string; seat: Seat }
