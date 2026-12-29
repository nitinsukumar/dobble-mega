import type { AnyGame } from './activity.ts';

export interface ScoreRow {
  userId: number;
  name: string;
  score: number;
}
export interface Board {
  id: string;
  game: AnyGame;
  title: string;
  /** what the number is: one, many; 'time' is tenths of a second */
  unit: [string, string] | 'time';
  /** fewer or faster wins */
  low?: boolean;
  rows: ScoreRow[];
}

/** Bests a phone may send in, for games that keep progress there, with the most each can be. */
export const PHONE_BESTS: Record<string, number> = {
  'pocket.solved': 600,
  'bellwether.solved': 600,
  'lastcall.easy': 1000,
  'lastcall.medium': 1000,
  'lastcall.hard': 1000,
  'lastcall.daily': 1000,
  'excuse.solo': 1000,
  'badly.60': 100,
  'badly.120': 200,
  'loveall.ladder': 1000,
  'loveall.rally': 2000,
  'stack.easy': 10000,
  'stack.medium': 10000,
  'stack.hard': 10000,
};

export const formatScore = (score: number, unit: Board['unit']): string => {
  if (unit !== 'time') return `${score} ${score === 1 ? unit[0] : unit[1]}`;
  const s = score / 10;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

/** Ties share a place: 1, 2, 2, 4. */
export const places = (rows: ScoreRow[]): number[] => rows.map((r) => rows.findIndex((x) => x.score === r.score) + 1);
