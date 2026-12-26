/** Badly Put with friends: messages on /badly/ws (JSON, one object per frame). */
import type { Lang } from './films.ts';

export const MAX_PLAYERS = 8;
export const ROUNDS = 10;

export interface PlayerView {
  id: number;
  name: string;
  connected: boolean;
  score: number;
  /** has used their one guess this round */
  guessed: boolean;
}
export interface RoundView {
  n: number;
  /** only the clues shown so far */
  clues: string[];
  options: string[];
  yourGuess: string | null;
  /** set once the round is over */
  answer: { title: string; year: number; winner: number | null; points: number } | null;
}
export interface RoomView {
  code: string;
  you: number;
  host: number;
  phase: 'lobby' | 'playing' | 'finished';
  langs: Lang[];
  players: PlayerView[];
  round: RoundView | null;
  /** changes with every game, so a phone reports each one once */
  gameId: number;
}

export type ClientMsg =
  | { t: 'create'; name: string; langs: Lang[] }
  | { t: 'join'; code: string; name: string }
  | { t: 'resume'; code: string; token: string }
  | { t: 'langs'; langs: Lang[] }
  | { t: 'start' }
  | { t: 'guess'; n: number; title: string }
  /** the host moves on when nobody knows it; only once every clue is up */
  | { t: 'skip'; n: number }
  | { t: 'leave' };

export type ServerMsg =
  | { t: 'seated'; code: string; token: string }
  | { t: 'room'; view: RoomView }
  | { t: 'error'; message: string };
