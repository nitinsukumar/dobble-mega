/** Last Call Versus: the messages on /lastcall/ws (JSON, one object per frame). */
import type { Tier } from './lastcall.ts';
import type { Ack, Seat } from './lastcall-match.ts';

export type Phase = 'lobby' | 'countdown' | 'playing' | 'finished';
export interface SeatView { name: string; connected: boolean; ready: boolean; rematch: boolean }
/** Opponent words and points appear only after the board settles. */
export interface BeatView { settled: boolean; scored: boolean[]; words: string[][]; points: number[]; speed: Seat | null }
export interface MatchView {
  id: string;
  runId: string;
  version: string;
  tier: Tier;
  stream: string;
  /** server clock (ms) when beat 0 starts */
  startAt: number;
  beats: BeatView[];
  /** settled points only */
  totals: number[];
  winner: Seat | 'draw' | null;
}
export interface RoomView {
  code: string;
  you: Seat;
  host: Seat;
  tier: Tier;
  phase: Phase;
  seats: (SeatView | null)[];
  match: MatchView | null;
  /** the opponent left the room on purpose */
  left: boolean;
  serverNow: number;
}

export const RULES_VERSION = 2;

export type ClientMsg =
  | { t: 'create'; name: string; tier: Tier; rulesVersion?: number }
  | { t: 'join'; code: string; name: string; rulesVersion?: number }
  | { t: 'resume'; code: string; token: string; rulesVersion?: number }
  | { t: 'tier'; tier: Tier }
  | { t: 'ready'; ready: boolean }
  | { t: 'rematch' }
  | { t: 'leave' }
  | { t: 'ping'; c: number }
  | { t: 'draft'; matchId: string; beat: number; text: string }
  | { t: 'submit'; matchId: string; beat: number; attemptId: string; text: string };

export type ErrorCode = 'invalid' | 'expired' | 'full' | 'taken' | 'bad' | 'version';
export type ServerMsg =
  | { t: 'seated'; code: string; seat: Seat; token: string }
  | { t: 'snap'; rev: number; view: RoomView }
  | { t: 'ack'; matchId: string; ack: Ack }
  | { t: 'pong'; c: number; s: number }
  | { t: 'error'; code: ErrorCode; message: string };

/** No I or O, so a code read aloud can't be misheard as 1 or 0. */
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LENGTH = 5;

/** Accepts "abcde", " AB CDE ", or a pasted invite link ending in /r/ABCDE. */
export function normalizeCode(raw: string): string | null {
  const tail = (raw.split('/r/').pop() ?? '').split(/[?#/]/)[0];
  const code = tail.replace(/\s+/g, '').toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_LETTERS.includes(c)) ? code : null;
}

export const NAME_MAX = 16;
export function cleanName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, NAME_MAX) : '';
  return s || 'Guest';
}
