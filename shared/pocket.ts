// Pocket Letter rules engine. Pure: no Node or DOM imports, so it runs on the server,
// in the browser and in a Web Worker. Semantics follow pocket_letter_check.py.

/** Three words plus the pocket letter. */
export type State = readonly [string, string, string, string];
export interface Move { row: number; col: number; from: string; to: string; in: string; out: string }
export interface Tap { row: number; col: number }
export interface Theme { id: string; name: string; clue: string; accepted: string[] }
export type Difficulty = 'easy' | 'medium' | 'hard';
export interface Puzzle {
  id: string; theme: string; words: string[]; pocket: string; par: number; solution: Move[];
  difficulty?: Difficulty; legalOpenings?: number; optimalOpenings?: number;
}
export interface Pack { version: number; dictionary: string[]; themes: Theme[]; examples: Puzzle[]; daily: Puzzle[]; duels: Puzzle[] }
export type Lexicon = ReadonlySet<string>;
export type IsFit = (word: string) => boolean;
export type Rejection = { ok: false; reason: 'outside' | 'unchanged' | 'not-a-word'; candidate?: string };

const ROWS = 3;
const COLS = 4;
const DAY_MS = 86_400_000;
const WORD = /^[A-Z]{4}$/;

// ---- Pack shape ----

function fail(what: string): never { throw new Error(`Invalid pocket pack: ${what}`); }
function obj(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(what);
  return v as Record<string, unknown>;
}
function arr(v: unknown, what: string): unknown[] { return Array.isArray(v) ? v : fail(what); }
function str(v: unknown, what: string): string { return typeof v === 'string' ? v : fail(what); }
function int(v: unknown, what: string): number { return typeof v === 'number' && Number.isInteger(v) ? v : fail(what); }
function up(v: unknown, what: string): string { return str(v, what).toUpperCase(); }

function normalizeMove(v: unknown, id: string): Move {
  const m = obj(v, `${id} move`);
  return {
    row: int(m.row, `${id} move row`), col: int(m.col, `${id} move col`),
    from: up(m.from, `${id} move from`), to: up(m.to, `${id} move to`), in: up(m.in, `${id} move in`), out: up(m.out, `${id} move out`),
  };
}

function normalizePuzzle(v: unknown): Puzzle {
  const p = obj(v, 'puzzle');
  const id = str(p.id, 'puzzle id');
  const out: Puzzle = {
    id, theme: str(p.theme, `${id} theme`),
    words: arr(p.words, `${id} words`).map((w) => up(w, `${id} word`)),
    pocket: up(p.pocket, `${id} pocket`),
    par: int(p.par, `${id} par`),
    solution: arr(p.solution, `${id} solution`).map((m) => normalizeMove(m, id)),
  };
  if (p.difficulty !== undefined) {
    const d = str(p.difficulty, `${id} difficulty`);
    if (d !== 'easy' && d !== 'medium' && d !== 'hard') fail(`${id} difficulty`);
    out.difficulty = d;
  }
  if (p.legalOpenings !== undefined) out.legalOpenings = int(p.legalOpenings, `${id} legalOpenings`);
  if (p.optimalOpenings !== undefined) out.optimalOpenings = int(p.optimalOpenings, `${id} optimalOpenings`);
  return out;
}

/** Uppercases every word, letter and move; throws on the wrong shape. */
export function normalizePack(raw: unknown): Pack {
  const r = obj(raw, 'root');
  return {
    version: int(r.version, 'version'),
    dictionary: arr(r.dictionary, 'dictionary').map((w) => up(w, 'dictionary word')),
    themes: arr(r.themes, 'themes').map((t) => {
      const o = obj(t, 'theme');
      return {
        id: str(o.id, 'theme id'), name: str(o.name, 'theme name'), clue: str(o.clue, 'theme clue'),
        accepted: arr(o.accepted, 'theme accepted').map((w) => up(w, 'accepted word')),
      };
    }),
    examples: arr(r.examples, 'examples').map(normalizePuzzle),
    daily: arr(r.daily, 'daily').map(normalizePuzzle),
    duels: arr(r.duels, 'duels').map(normalizePuzzle),
  };
}

// ---- Rules ----

export function startOf(p: Pick<Puzzle, 'words' | 'pocket'>): State {
  return [p.words[0], p.words[1], p.words[2], p.pocket];
}

/** Taps (row, col): the pocket letter goes in, the displaced letter becomes the pocket. */
export function step(s: State, row: number, col: number, lex: Lexicon):
  | { ok: true; state: State; move: Move } | Rejection {
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= ROWS || col < 0 || col >= COLS) {
    return { ok: false, reason: 'outside' };
  }
  const old = s[row];
  const pocket = s[3];
  const word = old.slice(0, col) + pocket + old.slice(col + 1);
  if (word === old) return { ok: false, reason: 'unchanged' };
  if (!lex.has(word)) return { ok: false, reason: 'not-a-word', candidate: word };
  const next: [string, string, string, string] = [s[0], s[1], s[2], old[col]];
  next[row] = word;
  return { ok: true, state: next, move: { row, col, from: old, to: word, in: pocket, out: old[col] } };
}

export function fits(s: State, isFit: IsFit): [boolean, boolean, boolean] {
  return [isFit(s[0]), isFit(s[1]), isFit(s[2])];
}

export function won(s: State, isFit: IsFit): boolean {
  return isFit(s[0]) && isFit(s[1]) && isFit(s[2]);
}

/** Every legal tap, in the checker's order: rows 0..2, columns 0..3. */
export function* neighbors(s: State, lex: Lexicon): Generator<{ tap: Tap; state: State; move: Move }> {
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const r = step(s, row, col, lex);
      if (r.ok) yield { tap: { row, col }, state: r.state, move: r.move };
    }
  }
}

/** BFS to any finish. [] if already won, null if none is reachable. */
export function shortest(s: State, isFit: IsFit, lex: Lexicon): Tap[] | null {
  const key = (x: State) => x.join('|');
  const parent = new Map<string, { from: State; tap: Tap } | null>([[key(s), null]]);
  let queue: State[] = [s];
  for (let head = 0; head < queue.length; head++) {
    const here = queue[head];
    if (won(here, isFit)) {
      const taps: Tap[] = [];
      let cur: State = here;
      for (let link = parent.get(key(cur)); link; link = parent.get(key(cur))) { taps.push(link.tap); cur = link.from; }
      return taps.reverse();
    }
    for (const n of neighbors(here, lex)) {
      const k = key(n.state);
      if (!parent.has(k)) { parent.set(k, { from: here, tap: n.tap }); queue.push(n.state); }
    }
    if (head > 1024 && head * 2 > queue.length) { queue = queue.slice(head + 1); head = -1; }
  }
  return null;
}

export function replay(start: State, taps: Tap[], lex: Lexicon): { state: State; moves: Move[] } | null {
  let state = start;
  const moves: Move[] = [];
  for (const t of taps) {
    const r = step(state, t.row, t.col, lex);
    if (!r.ok) return null;
    state = r.state;
    moves.push(r.move);
  }
  return { state, moves };
}

export function sameLetters(a: State, b: State): boolean {
  return [...a.join('')].sort().join('') === [...b.join('')].sort().join('');
}

export function difficultyOf(par: number): Difficulty {
  if (par >= 3 && par <= 4) return 'easy';
  if (par >= 5 && par <= 6) return 'medium';
  if (par >= 7 && par <= 9) return 'hard';
  throw new Error(`Unsupported minimum for daily board: ${par}`);
}

/**
 * Independent bounded search on a flat 13-letter board (pocket last). Counts the legal first
 * taps and how many of them still reach a finish in par - 1 more moves. Throws, like the
 * checker, if a shorter solution exists or par is unreachable.
 */
export function openingCounts(start: State, accepted: string[], lex: Lexicon, par: number): { legal: number; optimal: number } {
  const distCache = new Map<string, number>();
  const wordDistance = (word: string): number => {
    let d = distCache.get(word);
    if (d === undefined) {
      d = 4;
      for (const goal of accepted) {
        let diff = 0;
        for (let i = 0; i < 4; i++) if (word[i] !== goal[i]) diff++;
        if (diff < d) d = diff;
      }
      distCache.set(word, d);
    }
    return d;
  };
  const legal = (board: string): string[] => {
    const out: string[] = [];
    const pocket = board[12];
    for (let tile = 0; tile < 12; tile++) {
      const letter = board[tile];
      if (letter === pocket) continue;
      const base = tile - (tile % 4);
      const word = board.slice(base, tile) + pocket + board.slice(tile + 1, base + 4);
      if (lex.has(word)) out.push(board.slice(0, tile) + pocket + board.slice(tile + 1, 12) + letter);
    }
    return out;
  };
  const memo = new Map<string, boolean>();
  const reachable = (board: string, remaining: number): boolean => {
    // One move repairs at most one tile, so the row-wise distance sum is a lower bound.
    const lower = wordDistance(board.slice(0, 4)) + wordDistance(board.slice(4, 8)) + wordDistance(board.slice(8, 12));
    if (lower === 0) return true;
    if (remaining < lower) return false;
    const key = `${board}|${remaining}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let ok = false;
    for (const nxt of legal(board)) if (reachable(nxt, remaining - 1)) { ok = true; break; }
    memo.set(key, ok);
    return ok;
  };
  const flat = start.join('');
  const options = legal(flat);
  if (reachable(flat, par - 1)) throw new Error(`${start.join(' ')} has a shorter solution`);
  let optimal = 0;
  for (const o of options) if (reachable(o, par - 1)) optimal++;
  if (optimal === 0) throw new Error(`${start.join(' ')} cannot reach a finish at par`);
  return { legal: options.length, optimal };
}

// ---- Pack validation (every check validate() in the checker makes) ----

export function validatePack(pack: Pack): string[] {
  const problems: string[] = [];
  const bad = (cond: boolean, msg: string) => { if (!cond) problems.push(msg); };
  bad(pack.version === 1 || pack.version === 2, 'Unknown data version');
  const words = new Set(pack.dictionary);
  bad(words.size === pack.dictionary.length && pack.dictionary.every((w) => WORD.test(w)), 'Invalid lexicon');
  const themes = new Map<string, Set<string>>(pack.themes.map((t) => [t.id, new Set(t.accepted)]));
  bad(themes.size === pack.themes.length && [...themes.values()].every((a) => a.size > 0 && [...a].every((w) => words.has(w))), 'Invalid theme data');
  const v2 = pack.version === 2;
  if (v2) {
    bad(pack.examples.length === 2 && pack.duels.length === 12, 'Incorrect side-pool counts');
    bad(pack.daily.length === 600 && pack.daily.every((p, i) => p.id === `PL-${String(i + 1).padStart(3, '0')}`), 'Daily IDs or schedule order');
    const tiers: Record<string, number> = {};
    for (const p of pack.daily) tiers[String(p.difficulty)] = (tiers[String(p.difficulty)] ?? 0) + 1;
    bad(tiers.easy === 250 && tiers.medium === 250 && tiers.hard === 100 && Object.keys(tiers).length === 3, `Wrong difficulty quotas: ${JSON.stringify(tiers)}`);
  }
  const dailyIds = new Set(pack.daily.map((p) => p.id));
  const seen = new Set<string>();
  const boards = new Set<string>();
  for (const p of [...pack.examples, ...pack.daily, ...pack.duels]) {
    const id = p.id;
    if (seen.has(id)) { problems.push(`Duplicate ID ${id}`); continue; }
    seen.add(id);
    const start = startOf(p);
    const startOk = p.words.length === 3 && p.words.every((w) => words.has(w)) && /^[A-Z]$/.test(p.pocket);
    bad(startOk, `${id} start`);
    if (!startOk) continue;
    const sorted = [...p.words].sort().join('|');
    const boardKey = v2 ? sorted : `${sorted}#${p.pocket}`;
    bad(!boards.has(boardKey), `${id} duplicates a board`);
    boards.add(boardKey);
    const accepted = themes.get(p.theme);
    if (!accepted) { problems.push(`${id} has an unknown theme`); continue; }
    const isFit = (w: string) => accepted.has(w);
    const path = shortest(start, isFit, words);
    bad(path !== null && path.length === p.par && p.par === p.solution.length, `${id} incorrect par`);
    if (v2 && dailyIds.has(id)) {
      bad(!p.words.some(isFit), `${id} starts with a themed word`);
      bad(new Set(p.words).size === 3, `${id} duplicate start words`);
      let tier = true;
      try { tier = p.difficulty === difficultyOf(p.par); } catch { tier = false; }
      bad(tier, `${id} difficulty mismatch`);
      try {
        const c = openingCounts(start, [...accepted], words, p.par);
        bad(c.legal === p.legalOpenings && c.optimal === p.optimalOpenings, `${id} opening counts`);
      } catch (e) {
        problems.push(`${id} opening counts: ${(e as Error).message}`);
      }
    }
    let state: State = start;
    let traceOk = true;
    for (const m of p.solution) {
      if (won(state, isFit)) { problems.push(`${id} already solved`); traceOk = false; break; }
      const r = step(state, m.row, m.col, words);
      if (!r.ok) { problems.push(`${id} trace mismatch`); traceOk = false; break; }
      const mv = r.move;
      if (state[m.row] !== m.from || mv.to !== m.to || state[3] !== m.in || mv.out !== m.out) { problems.push(`${id} trace mismatch`); traceOk = false; break; }
      if (!sameLetters(start, r.state)) { problems.push(`${id} letter conservation`); traceOk = false; break; }
      const back = step(r.state, m.row, m.col, words);
      if (!back.ok || back.state.join('|') !== state.join('|')) { problems.push(`${id} swap reversal`); traceOk = false; break; }
      state = r.state;
    }
    if (traceOk) bad(won(state, isFit), `${id} incomplete`);
  }
  return problems;
}

// ---- UTC days ----

export function dayOrdinal(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new Error(`Invalid date: ${isoDate}`);
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== isoDate) throw new Error(`Invalid date: ${isoDate}`);
  return Math.floor(ms / DAY_MS);
}

export function isoOfOrdinal(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

export function utcToday(nowMs: number): string {
  return isoOfOrdinal(Math.floor(nowMs / DAY_MS));
}

/** 1-based day of the season; 0 or below before launch. */
export function seasonDay(seasonStart: string, nowMs: number): number {
  return Math.floor(nowMs / DAY_MS) - dayOrdinal(seasonStart) + 1;
}

// ---- Hashing and text ----

/** Two independent 32-bit FNV-1a runs (different offset bases and primes) over `${salt}\0${word}`. */
export function fitHash(salt: string, word: string): string {
  const bytes = new TextEncoder().encode(`${salt}\u0000${word}`);
  let a = 0x811c9dc5;
  let b = 0x9747b28c;
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 0x01000193) >>> 0;
    b = Math.imul(b ^ byte, 0x01000197) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

export function announce(before: State, move: Move): string {
  void before;
  return `${move.from} became ${move.to}. ${move.in} went in. ${move.out} is in your pocket.`;
}

export function rejectText(r: { reason: string; candidate?: string }): string {
  if (r.reason === 'not-a-word') return `${r.candidate ?? 'That'} isn't in the play dictionary`;
  if (r.reason === 'unchanged') return "That wouldn't change the word";
  return "That tile isn't on the board";
}

export function shareText(o: { id: string; swaps: number; par: number; assisted: boolean; url?: string }): string {
  const squares = '🟧'.repeat(Math.max(1, Math.min(o.swaps, 20)));
  const line = `Solved in ${o.swaps} · Best possible ${o.par}${o.assisted ? ' · with help' : ''}`;
  return `Pocket Letter ${o.id}\n${line}\n${squares}\n${o.url ?? 'nitinsugu.io/pocket'}`;
}
