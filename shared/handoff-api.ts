/** What the Word Handoff API sends. Shared by the server and the web app; no puzzle data here. */
import type { Difficulty, Score } from './handoff.ts';

export type { Difficulty, Score };

export interface RunSummary {
  id: number;
  kind: 'daily' | 'practice' | 'duel';
  status: 'playing' | 'done' | 'abandoned';
  ranked: boolean;
  attempts: number;
  /** answered rows so far */
  rows: number;
  score: Score | null;
}

export interface Today {
  today: string;
  launch: string;
  dayNumber: number;
  scheduleDays: number;
  /** before the launch date, during the 20-day schedule, or after it ran out */
  phase: 'before' | 'live' | 'ended';
  nextRolloverAt: number;
  tutorialId: string | null;
  signedIn: boolean;
  puzzles: { id: string; slot: number; difficulty: Difficulty; links: number; run: RunSummary | null }[];
}

export interface CatalogEntry {
  id: string;
  difficulty: Difficulty;
  links: number;
  /** set for an expired daily */
  date: string | null;
  slot: number | null;
  tutorial: boolean;
  status: 'new' | 'playing' | 'tried' | 'solved';
}

/** The start screen: no words until Start. */
export interface PuzzleInfo {
  id: string;
  difficulty: Difficulty;
  links: number;
  /** one of today's dailies */
  ranked: boolean;
  date: string | null;
  slot: number | null;
  tutorial: boolean;
  daily: RunSummary | null;
  practice: RunSummary | null;
  lockedByDuel: boolean;
  closesAt: number | null;
}

export interface RunRowView {
  left: string;
  word: string;
  right: string;
  /** the two finished phrases, in dictionary spelling */
  phrases: [string, string];
}

export interface RunView {
  id: number;
  puzzleId: string;
  kind: 'daily' | 'practice' | 'duel';
  difficulty: Difficulty;
  links: number;
  ranked: boolean;
  status: 'playing' | 'done' | 'abandoned';
  day: string | null;
  duelId: string | null;
  startWord: string;
  rightClues: string[];
  /** hidden (null) until the player asks to see it */
  wordBank: string[] | null;
  bankSize: number;
  bankShown: boolean;
  path: string[];
  rows: RunRowView[];
  attempts: number;
  rewinds: number;
  hints: number;
  revealed: boolean;
  revision: number;
  startedAt: number;
  finishedAt: number | null;
  serverNow: number;
  /** the current row has no fitting bank word */
  deadEnd: boolean;
  /** hints, side feedback and Show solution are on */
  practice: boolean;
  score: Score | null;
}

export interface CheckResult {
  result: 'fit' | 'miss' | 'ignored';
  reason?: 'empty' | 'not-in-bank' | 'unchanged' | 'bad-row' | 'finished';
  row: number;
  word: string;
  phrases?: [string, string];
  replaced?: boolean;
  /** practice only */
  leftFits?: boolean;
  rightFits?: boolean;
  /** a ranked daily that was still open at midnight now continues as practice */
  notice?: 'rolled-over';
  /** the same submission id was seen before; nothing changed */
  duplicate: boolean;
  run: RunView;
}

export interface PhraseInfo {
  id: string;
  display: string;
  sense: string;
  publisher: string;
  url: string;
}

export interface Results {
  run: RunView;
  route: { left: string; word: string; right: string; phrases: [PhraseInfo, PhraseInfo] }[];
  place: { rank: number; of: number } | null;
  date: string | null;
  slot: number | null;
}

export interface DuelView {
  code: string;
  difficulty: Difficulty;
  links: number;
  createdAt: number;
  expiresAt: number;
  creator: string;
  opponent: string | null;
  role: 'creator' | 'opponent' | 'visitor';
  phase: 'open' | 'playing' | 'final';
  label: string;
  you: { state: PlayerState; runId: number | null } | null;
  them: { name: string; state: PlayerState } | null;
  /** only once the duel is over */
  result: { outcome: 'win' | 'loss' | 'draw' | 'none'; reason: 'time' | 'completion' | 'none'; you: Score | null; them: Score | null } | null;
  rematch: string | null;
  rematchOf: string | null;
  serverNow: number;
}
export type PlayerState = 'not-started' | 'playing' | 'finished' | 'gave-up';

export interface BoardRow {
  rank: number;
  name: string;
  clears: number;
  /** total adjusted time, tenths */
  total: number;
  you: boolean;
}

export interface Boards {
  difficulty: Difficulty;
  period: 'daily' | 'weekly';
  scope: 'everyone' | 'friends';
  day: string;
  from: string;
  to: string;
  today: string;
  max: number;
  rows: BoardRow[];
  puzzles: { id: string; date: string; slot: number }[];
}

export interface PuzzleBoard {
  id: string;
  date: string;
  slot: number;
  difficulty: Difficulty;
  rows: ({ rank: number; name: string; you: boolean } & Score)[];
}
