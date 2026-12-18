// REST payloads for /pocket/api, shared by the server and the client.
import type { Difficulty, Move } from './pocket.ts';

export type BoardKind = 'example' | 'daily' | 'duel';

/** A board as the client first sees it: no par, no solution, no opening counts. */
export interface BoardView {
  id: string;
  version: number;
  kind: BoardKind;
  theme: { id: string; name: string; clue: string };
  words: string[];
  pocket: string;
  difficulty?: Difficulty;
  /** 1-based season day (dailies only) */
  day?: number;
  /** UTC date of the daily, YYYY-MM-DD */
  date?: string;
  /** 1-based place on the path (path boards only) */
  n?: number;
  /** Accepted words reach the client only as salted hashes: fitHash(salt, word). */
  fit: { salt: string; hashes: string[] };
}

/** The two public examples carry their route, since they teach the game. */
export type ExampleView = BoardView & { par: number; solution: Move[] };

export interface Reveal {
  id: string;
  version: number;
  par: number;
  solution: Move[];
  legalOpenings?: number;
  optimalOpenings?: number;
  accepted: string[];
  yourSwaps: number;
  best: boolean;
}

export type SeasonStatus = 'before' | 'live' | 'complete';
export interface Season { version: number; start: string; today: string; day: number; total: number; status: SeasonStatus }
export interface DictionaryView { version: number; words: string[] }
export type DailyView = BoardView | { status: 'before'; start: string } | { status: 'complete' };
export interface ArchiveEntry { id: string; day: number; date: string; difficulty: Difficulty; theme: string }

/** One stop on the path. No words, par, solution or openings: just where it sits and what it is called. */
export interface PathEntry { id: string; n: number; difficulty: Difficulty; theme: string }
export interface PathView { version: number; boards: PathEntry[] }
