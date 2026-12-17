/** Messages between the browser and the room server, over one WebSocket. */
import type { DeckId } from './deck.ts';
import type { BotLevel, GameConfig, LastWin, Modifiers, Phase, Standing } from './game.ts';
import type { GameEvent } from './runner.ts';

export interface RoomSettings {
  deck: DeckId;
  modifiers: Modifiers;
  /** 0 = whole deck */
  rounds: number;
}

export const ROUND_OPTIONS = [15, 30, 50, 0] as const;
export const MAX_PLAYERS = 10;

export interface RoomPlayer {
  id: string;
  name: string;
  bot?: BotLevel;
  connected: boolean;
  /** palette slot, stable for the life of the room */
  color: number;
}

export interface RoomView {
  code: string;
  hostId: string;
  you: string;
  players: RoomPlayer[];
  settings: RoomSettings;
  status: 'lobby' | 'playing';
}

export interface PlayerView {
  id: string;
  name: string;
  bot?: BotLevel;
  card: number;
  score: number;
  streak: number;
  freezes: number;
  lockedUntil: number;
  frozenUntil: number;
  connected: boolean;
}

export interface GameView {
  config: GameConfig;
  phase: Phase;
  players: PlayerView[];
  center: number;
  round: number;
  totalRounds: number;
  phaseEndsAt: number;
  roundStartedAt: number;
  endsAt: number;
  lastWin: LastWin | null;
  standings: Standing[] | null;
}

export type ClientMsg =
  | { t: 'create'; settings: RoomSettings }
  | { t: 'join'; code: string }
  | { t: 'leave' }
  | { t: 'settings'; settings: RoomSettings }
  | { t: 'addBot'; level: BotLevel }
  | { t: 'kick'; id: string }
  | { t: 'start' }
  /** rt: the player's own measure of how long they took, from their device */
  | { t: 'claim'; symbol: number; round: number; rt?: number }
  | { t: 'freeze' }
  | { t: 'lobby' }
  | { t: 'ping'; c: number };

/** Room pop-ups that the server announces (game events come with the game). */
export interface Notice {
  kind: 'joined' | 'left' | 'host';
  name: string;
  color: number;
}

export type ServerMsg =
  | { t: 'welcome'; userId: number; name: string }
  | { t: 'room'; room: RoomView }
  | { t: 'left' }
  | { t: 'notice'; notice: Notice }
  | { t: 'game'; game: GameView; ev?: GameEvent; now: number }
  | { t: 'error'; code: string; message: string }
  | { t: 'pong'; c: number; s: number };
