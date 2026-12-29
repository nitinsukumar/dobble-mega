/** Color Stack on two phones: messages on /stack/ws (JSON, one object per frame). */
import type { Cols, Level, Move } from './game.ts';

export const MAX_PLAYERS = 2;

export interface PlayerView {
  id: number;
  name: string;
  connected: boolean;
  /** races won in this room */
  wins: number;
  cols: Cols;
  moves: number;
}
export interface RoomView {
  code: string;
  you: number;
  phase: 'lobby' | 'playing' | 'finished';
  level: Level;
  players: PlayerView[];
  /** the board both players started from */
  start: Cols;
  /** your moves so far, for coming back after a dropped connection */
  log: Move[];
  /** ms until coins can move */
  startsIn: number;
  winner: number | null;
  /** changes with every race, so a phone reports each one once */
  gameId: number;
}

/** `g` is the race and `k` the moves already made, so a late or repeated message does nothing. */
export type ClientMsg =
  | { t: 'create'; name: string; level: Level }
  | { t: 'join'; code: string; name: string }
  | { t: 'resume'; code: string; token: string }
  | { t: 'level'; level: Level }
  | { t: 'start' }
  | { t: 'move'; g: number; k: number; from: number; to: number }
  | { t: 'undo'; g: number; k: number }
  | { t: 'leave' };

export type ServerMsg =
  | { t: 'seated'; code: string; token: string }
  | { t: 'room'; view: RoomView }
  | { t: 'error'; message: string };
