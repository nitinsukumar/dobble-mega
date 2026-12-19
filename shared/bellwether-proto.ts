import type { Input, Tier } from './bellwether.ts';

/**
 * Bellwether Versus over one WebSocket at /bellwether/ws (plain JSON).
 *
 * The round runs on one shared tick clock: tick 0 is the end of the countdown (`startAt`, server
 * time), 180 ticks a second. Each player plays attempts. An attempt starts at a round tick (`at`)
 * from the puzzle's rest state, and its inputs are [attempt tick, target] pairs. A claim names the
 * attempt tick of the winning strike. The server replays the attempt with the shared reducer and
 * ranks solves by round tick (`at` + solve tick). Inputs are relayed to the opponent, whose phone
 * simulates them as a ghost.
 */

export const CODE_LENGTH = 5;
export const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH);
export const NAME_MAX = 20;
export const cleanName = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '');

export const COUNTDOWN_MS = 3000;
/** After the first solve, how long the server waits for an equal or earlier one. */
export const JUDGE_MS = 1500;
export const ROUND_MS = 3 * 60_000;
/** A player gone this long during a round forfeits it. */
export const FORFEIT_MS = 30_000;

export type Seat = 0 | 1;
export type Phase = 'lobby' | 'countdown' | 'playing' | 'judging' | 'over';
export type EndReason = 'solved' | 'tie' | 'forfeit' | 'timeout' | 'abandoned';

export interface PlayerView {
  name: string;
  connected: boolean;
  ready: boolean;
  rematch: boolean;
  left: boolean;
  /** attempts started this round */
  attempts: number;
  /** round tick of this player's accepted solve */
  solvedAt: number | null;
}
export interface RoomView {
  code: string;
  rev: number;
  you: Seat;
  host: Seat;
  phase: Phase;
  tier: Tier;
  round: number;
  puzzleId: string | null;
  packVersion: number;
  physicsVersion: number;
  /** server time the countdown ends (round tick 0) */
  startAt: number | null;
  /** server time the round times out */
  endsAt: number | null;
  players: [PlayerView | null, PlayerView | null];
  result: { winner: Seat | null; reason: EndReason } | null;
}

export type ClientMsg =
  | { t: 'create'; name: string }
  | { t: 'join'; code: string; name: string }
  | { t: 'resume'; code: string; token: string }
  | { t: 'tier'; tier: Tier }
  | { t: 'ready' }
  | { t: 'attempt'; round: number; n: number; at: number }
  | { t: 'in'; round: number; n: number; k: Input[] }
  | { t: 'claim'; round: number; n: number; tick: number }
  | { t: 'rematch' }
  | { t: 'leave' }
  | { t: 'ping'; c: number };

export type ErrorCode = 'invalid' | 'expired' | 'full' | 'taken' | 'bad' | 'version';

export type ServerMsg =
  | { t: 'seated'; code: string; seat: Seat; token: string }
  | { t: 'room'; view: RoomView }
  | { t: 'opp'; round: number; n: number; at?: number; k?: Input[] }
  | { t: 'claimed'; round: number; n: number; ok: boolean; at?: number }
  | { t: 'error'; code: ErrorCode; message: string }
  | { t: 'pong'; c: number; s: number };
