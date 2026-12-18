/**
 * Word Handoff: the rules, shared by the server, the importer and the tests.
 *
 * A row is LEFT · ____ · RIGHT. A word W fits when both ordered pairs LEFT/W
 * and W/RIGHT are in the puzzle's phrase list. W then becomes the next LEFT.
 * Bank words are never used up. No puzzle data lives here: the boards stay on
 * the server (server/handoff-data, outside the repo).
 */

export type Difficulty = 'Normal' | 'Hard';
export const LINKS: Record<Difficulty, number> = { Normal: 3, Hard: 5 };
/** Seconds added per counted attempt beyond the required links. */
export const PENALTY_TENTHS = 50;
/** Seconds (in tenths) added once for showing the word bank in ranked play. */
export const BANK_TENTHS = 150;

export interface PhraseSource {
  publisher: string;
  url: string;
  lookupDate?: string;
}

export interface Phrase {
  /** "flower/pot" */
  id: string;
  left: string;
  right: string;
  /** dictionary spelling, e.g. "flowerpot" or "flower show" */
  display: string;
  sense: string;
  source: PhraseSource;
}

export interface Allocation {
  pool: 'daily' | 'catalog';
  day?: number;
  slot?: number;
}

export interface Puzzle {
  id: string;
  version: number;
  difficulty: Difficulty;
  startWord: string;
  rightClues: string[];
  wordBank: string[];
  phraseIds: string[];
  allocation: Allocation;
  solution: string[];
  deadEnds: string[][];
  decoyEvidence?: Record<string, string>;
  review?: Record<string, string>;
}

export interface Pack {
  format: string;
  catalogVersion: string;
  phraseLexicon: Phrase[];
  puzzles: Puzzle[];
}

/** Case and surrounding spaces don't matter when typing. */
export const norm = (w: string) => String(w ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
export const pairId = (left: string, right: string) => `${left}/${right}`;

/** A puzzle with its phrase list ready for lookups. */
export interface Board {
  puzzle: Puzzle;
  pairs: Set<string>;
  bank: Set<string>;
  links: number;
}

export function board(puzzle: Puzzle): Board {
  return { puzzle, pairs: new Set(puzzle.phraseIds), bank: new Set(puzzle.wordBank), links: puzzle.rightClues.length };
}

/** The left word of a row, given the answers so far. */
export const leftOf = (b: Board, path: string[], row: number) => (row === 0 ? b.puzzle.startWord : path[row - 1]);

export function sides(b: Board, row: number, left: string, w: string) {
  const right = b.puzzle.rightClues[row];
  return { left: b.pairs.has(pairId(left, w)), right: b.pairs.has(pairId(w, right)) };
}

export const fits = (b: Board, row: number, left: string, w: string) => {
  const s = sides(b, row, left, w);
  return s.left && s.right;
};

/** Bank words that fit a row. */
export const fitting = (b: Board, row: number, left: string) => b.puzzle.wordBank.filter((w) => fits(b, row, left, w));

/** The two phrases a fitting word makes on a row, as pair ids. */
export const phrasesFor = (b: Board, row: number, left: string, w: string): [string, string] => [pairId(left, w), pairId(w, b.puzzle.rightClues[row])];

// ---------------------------------------------------------------------------
// Checking a puzzle before it is published

export interface Analysis {
  /** every complete answer sequence (stops collecting after a few) */
  routes: string[][];
  routeCount: number;
  /** maximal locally valid prefixes that stop before the last row */
  deadEnds: string[][];
  /** distinct rows-with-a-left-word reachable from the start (the finish isn't a row) */
  reachableStates: number;
  /** bank words never usable on any reachable row */
  unused: string[];
}

export function analyze(p: Puzzle): Analysis {
  const b = board(p);
  const routes: string[][] = [];
  const deadEnds: string[][] = [];
  const states = new Set<string>();
  const used = new Set<string>();
  let routeCount = 0;
  const walk = (row: number, path: string[]) => {
    const left = leftOf(b, path, row);
    if (row === b.links) {
      routeCount++;
      if (routes.length < 5) routes.push([...path]);
      return;
    }
    states.add(`${row}:${left}`);
    const next = fitting(b, row, left);
    if (next.length === 0) {
      deadEnds.push([...path]);
      return;
    }
    for (const w of next) {
      used.add(w);
      walk(row + 1, [...path, w]);
    }
  };
  walk(0, []);
  return { routes, routeCount, deadEnds, reachableStates: states.size, unused: p.wordBank.filter((w) => !used.has(w)) };
}

/** Brute force over every bank sequence (tiles can repeat): the second, independent count. */
export function bruteForceRoutes(p: Puzzle): { routes: string[][]; checked: number } {
  const b = board(p);
  const routes: string[][] = [];
  let checked = 0;
  const seq: string[] = [];
  const go = (i: number) => {
    if (i === b.links) {
      checked++;
      let left = p.startWord;
      for (let r = 0; r < b.links; r++) {
        if (!fits(b, r, left, seq[r])) return;
        left = seq[r];
      }
      routes.push([...seq]);
      return;
    }
    for (const w of p.wordBank) {
      seq[i] = w;
      go(i + 1);
    }
  };
  go(0);
  return { routes, checked };
}

/**
 * Everything that stops a puzzle going live. An empty list means it can be
 * published: one complete route, at least one wrong turn, every bank word
 * either usable or a documented decoy, and phrase data that matches.
 */
export function publishProblems(p: Puzzle, lexicon: Map<string, Phrase>): string[] {
  const out: string[] = [];
  const need = p.difficulty === 'Hard' ? LINKS.Hard : LINKS.Normal;
  if (p.rightClues.length !== need) out.push(`${p.id}: ${p.difficulty} needs ${need} clues, has ${p.rightClues.length}`);
  if (new Set(p.wordBank).size !== p.wordBank.length) out.push(`${p.id}: repeated bank word`);
  for (const id of p.phraseIds) {
    const ph = lexicon.get(id);
    if (!ph) out.push(`${p.id}: phrase ${id} is not in the lexicon`);
    else if (pairId(ph.left, ph.right) !== id) out.push(`${p.id}: phrase ${id} has mismatched words`);
  }
  const a = analyze(p);
  const brute = bruteForceRoutes(p);
  if (a.routeCount === 0) out.push(`${p.id}: no complete route`);
  if (a.routeCount > 1) out.push(`${p.id}: ${a.routeCount} complete routes, e.g. ${a.routes.map((r) => r.join('→')).join(' and ')}`);
  if (brute.routes.length !== a.routeCount) out.push(`${p.id}: the two solvers disagree (${a.routeCount} vs ${brute.routes.length})`);
  if (a.routeCount === 1 && a.deadEnds.length === 0) out.push(`${p.id}: every move leads to the one route; there is no wrong turn`);
  if (a.routeCount === 1 && a.routes[0].join('/') !== p.solution.join('/')) {
    out.push(`${p.id}: listed solution ${p.solution.join('→')} differs from the solver's ${a.routes[0].join('→')}`);
  }
  const key = (d: string[][]) => d.map((x) => x.join('/')).sort().join('|');
  if (key(a.deadEnds) !== key(p.deadEnds ?? [])) out.push(`${p.id}: listed dead ends differ from the solver's`);
  for (const w of a.unused) {
    if (!p.decoyEvidence?.[w]) out.push(`${p.id}: bank word "${w}" is never usable and has no decoy evidence`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Playing

export interface RunState {
  /** accepted answers, row by row */
  path: string[];
  /** counted checks */
  attempts: number;
  /** times an earlier answer was replaced */
  rewinds: number;
  done: boolean;
}

export const freshRun = (): RunState => ({ path: [], attempts: 0, rewinds: 0, done: false });

export type Outcome =
  /** nothing changes and nothing is counted */
  | { kind: 'ignored'; reason: 'empty' | 'not-in-bank' | 'unchanged' | 'bad-row' | 'finished'; state: RunState }
  | { kind: 'fit'; row: number; word: string; phrases: [string, string]; replaced: boolean; state: RunState }
  | { kind: 'miss'; row: number; word: string; leftFits: boolean; rightFits: boolean; state: RunState };

/**
 * One deliberate Check of a word against a row. The row is the current one
 * (path.length) or an earlier one being edited. An earlier row keeps the chain
 * until a different word fits; then everything after it is dropped.
 */
export function submit(b: Board, s: RunState, row: number, raw: string): Outcome {
  const word = norm(raw);
  if (s.done) return { kind: 'ignored', reason: 'finished', state: s };
  if (!Number.isInteger(row) || row < 0 || row > s.path.length || row >= b.links) return { kind: 'ignored', reason: 'bad-row', state: s };
  if (!word) return { kind: 'ignored', reason: 'empty', state: s };
  if (!b.bank.has(word)) return { kind: 'ignored', reason: 'not-in-bank', state: s };
  if (row < s.path.length && s.path[row] === word) return { kind: 'ignored', reason: 'unchanged', state: s };
  const left = leftOf(b, s.path, row);
  const side = sides(b, row, left, word);
  const attempts = s.attempts + 1;
  if (!(side.left && side.right)) {
    return { kind: 'miss', row, word, leftFits: side.left, rightFits: side.right, state: { ...s, attempts } };
  }
  const replaced = row < s.path.length;
  const path = [...s.path.slice(0, row), word];
  return {
    kind: 'fit',
    row,
    word,
    phrases: phrasesFor(b, row, left, word),
    replaced,
    state: { path, attempts, rewinds: s.rewinds + (replaced ? 1 : 0), done: path.length === b.links },
  };
}

/** True when the player has reached a row no bank word can fill. */
export function deadEnd(b: Board, s: RunState): boolean {
  if (s.done || s.path.length >= b.links) return false;
  return fitting(b, s.path.length, leftOf(b, s.path, s.path.length)).length === 0;
}

/** First row where the chain leaves the solution, or the current row if it hasn't. */
export function offRoute(b: Board, path: string[]): number {
  const sol = b.puzzle.solution;
  for (let i = 0; i < path.length; i++) if (path[i] !== sol[i]) return i;
  return path.length;
}

// ---------------------------------------------------------------------------
// Scoring

export interface Score {
  /** elapsed time in tenths of a second */
  tenths: number;
  extra: number;
  /** penalty for showing the word bank in ranked play, tenths (0 or 150) */
  bank: number;
  /** elapsed + 5 s per extra attempt + 15 s if the bank was shown, in tenths */
  adjusted: number;
}

export function score(elapsedMs: number, attempts: number, links: number, bankPenalty = false): Score {
  const tenths = Math.max(0, Math.round(elapsedMs / 100));
  const extra = Math.max(0, attempts - links);
  const bank = bankPenalty ? BANK_TENTHS : 0;
  return { tenths, extra, bank, adjusted: tenths + PENALTY_TENTHS * extra + bank };
}

/** 453 → "45.3s", 1234 → "2:03.4" */
export function fmtTenths(t: number): string {
  const s = Math.floor(t / 10);
  const d = t % 10;
  if (s < 60) return `${s}.${d}s`;
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}.${d}`;
}

/** Standard competition ranks (1, 2, 2, 4) for an already-sorted list. */
export function ranks<T>(sorted: T[], same: (a: T, b: T) => boolean): number[] {
  const out: number[] = [];
  sorted.forEach((x, i) => out.push(i > 0 && same(sorted[i - 1], x) ? out[i - 1] : i + 1));
  return out;
}

// ---------------------------------------------------------------------------
// Days, in India time (the daily rolls over at midnight Asia/Kolkata)

const IST_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;

export const istDay = (now: number) => new Date(now + IST_MS).toISOString().slice(0, 10);
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) => new Date(dayMs(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((dayMs(to) - dayMs(from)) / DAY_MS);
/** The Monday of the week a day falls in. */
export const weekStart = (day: string) => addDays(day, -((new Date(dayMs(day)).getUTCDay() + 6) % 7));
/** When a day ends, as a timestamp. */
export const dayEnds = (day: string) => dayMs(day) + DAY_MS - IST_MS;
export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(dayMs(s));
