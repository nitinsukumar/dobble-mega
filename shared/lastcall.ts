/**
 * Last Call rules (pack lc-en-v1). Pure functions shared by the browser (Solo, tutorial)
 * and the server (Versus). The match clock and grace logic live in lastcall-match.ts.
 */

export const VERSION = 'lc-en-v1';
export const BOARD = 5;
export const BEATS = 15;
export const BEAT_MS = 4000;
export const GRACE_MS = 250;
export const COUNTDOWN_MS = 3000;
export const SPEED_TIE_MS = 100;
export const MATCH_MS = BEATS * BEAT_MS;

export type Tier = 'easy' | 'medium' | 'hard';
export const TIERS: Tier[] = ['easy', 'medium', 'hard'];
export interface Run { id: string; tier: Tier; stream: string }
export interface Pack { version: string; runs: Run[]; byId: Map<string, Run>; words: Set<string>; familiar: Set<string> }

export type WordError = 'characters' | 'length' | 'tiles' | 'dictionary' | 'used';
export type Checked = { ok: true; word: string; points: number; rescue: boolean } | { ok: false; error: WordError };

const lines = (txt: string) => txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

export function parsePack(sequences: unknown, wordsTxt: string, familiarTxt: string): Pack {
  const s = sequences as { version?: unknown; runs?: unknown };
  if (!s || typeof s.version !== 'string' || !Array.isArray(s.runs)) throw new Error('Last Call: bad sequences.json');
  const runs: Run[] = s.runs.map((r: { id: string; tier: Tier; stream: string }) => ({ id: r.id, tier: r.tier, stream: r.stream }));
  for (const r of runs) {
    if (!/^[A-Z]{19}$/.test(r.stream) || !['easy', 'medium', 'hard'].includes(r.tier)) throw new Error(`Last Call: bad run ${r.id}`);
  }
  return { version: s.version, runs, byId: new Map(runs.map((r) => [r.id, r])), words: new Set(lines(wordsTxt)), familiar: new Set(lines(familiarTxt)) };
}

/** Trim ASCII whitespace (space, tab, CR, LF) only, reject anything but ASCII letters, uppercase. */
export function normalize(raw: string): { word: string } | { error: 'characters' } {
  const word = raw.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  if (word && !/^[A-Za-z]+$/.test(word)) return { error: 'characters' };
  return { word: word.toUpperCase() };
}

function counts(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of s) m.set(c, (m.get(c) ?? 0) + 1);
  return m;
}

function fits(board: string, word: string): boolean {
  const have = counts(board);
  for (const c of word) {
    const n = have.get(c) ?? 0;
    if (n === 0) return false;
    have.set(c, n - 1);
  }
  return true;
}

/** Word points: length, plus 2 once if any occurrence can take the outgoing tile (board[0]). */
export function pointsFor(board: string, word: string): number {
  return word.length + (word.includes(board[0]) ? 2 : 0);
}

export function checkWord(board: string, raw: string, used: ReadonlySet<string>, words: ReadonlySet<string>): Checked {
  const n = normalize(raw);
  if ('error' in n) return { ok: false, error: 'characters' };
  const word = n.word;
  if (word.length < 3 || word.length > BOARD) return { ok: false, error: 'length' };
  if (!fits(board, word)) return { ok: false, error: 'tiles' };
  if (!words.has(word)) return { ok: false, error: 'dictionary' };
  if (used.has(word)) return { ok: false, error: 'used' };
  return { ok: true, word, points: pointsFor(board, word), rescue: word.includes(board[0]) };
}

/**
 * Which board tiles a draft uses, consuming each copy once and the outgoing tile (index 0)
 * first; `missing` lists the draft letters with no tile left, in draft order.
 */
export function allocate(board: string, draft: string): { tiles: boolean[]; missing: string[] } {
  const tiles = Array<boolean>(board.length).fill(false);
  const missing: string[] = [];
  for (const c of draft.toUpperCase()) {
    let at = -1;
    if (board[0] === c && !tiles[0]) at = 0;
    else for (let i = 1; i < board.length; i++) if (board[i] === c && !tiles[i]) { at = i; break; }
    if (at < 0) missing.push(c);
    else tiles[at] = true;
  }
  return { tiles, missing };
}

/** A grace-eligible prefix: 2–5 ASCII letters that the board's tiles can spell. Need not be a word. */
export function feasiblePrefix(board: string, draft: string): boolean {
  return /^[A-Z]{2,5}$/.test(draft) && fits(board, draft);
}

export const boardAt = (stream: string, beat: number) => stream.slice(beat, beat + BOARD);
export const previewAt = (stream: string, beat: number): string | null => (beat < BEATS - 1 ? stream[beat + BOARD] ?? null : null);

// ---- Daily calendar (pinned to v1) ----

const ANCHOR = Date.UTC(2026, 11, 19);
const DAY = 86_400_000;
const BLOCK = 'EMEMHEMEMHEM';

export function utcDateKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function daysSinceAnchor(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - ANCHOR) / DAY);
}

const cycles = new WeakMap<Pack, string[]>();
export function dailyCycle(pack: Pack): string[] {
  let c = cycles.get(pack);
  if (c) return c;
  const byTier = (t: Tier) => pack.runs.filter((r) => r.tier === t).map((r) => r.id).sort();
  const q = { E: byTier('easy'), M: byTier('medium'), H: byTier('hard') };
  const at = { E: 0, M: 0, H: 0 };
  c = [];
  for (let b = 0; b < 50; b++) for (const k of BLOCK as unknown as ('E' | 'M' | 'H')[]) c.push(q[k][at[k]++]);
  cycles.set(pack, c);
  return c;
}

export function dailyRunId(pack: Pack, dateKey: string): string {
  const c = dailyCycle(pack);
  const n = c.length;
  return c[(((daysSinceAnchor(dateKey)) % n) + n) % n];
}

// ---- Results helpers ----

export function legalWords(board: string, used: ReadonlySet<string>, words: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const w of words) if (w.length <= BOARD && !used.has(w) && fits(board, w)) out.push(w);
  return out.sort();
}

/** Best-scoring legal word; ties → familiar first, then ASCII order. */
export function bestWord(board: string, used: ReadonlySet<string>, pack: Pack): { word: string; points: number } | null {
  let best: { word: string; points: number; fam: boolean } | null = null;
  for (const w of legalWords(board, used, pack.words)) {
    const p = pointsFor(board, w);
    const fam = pack.familiar.has(w);
    if (!best || p > best.points || (p === best.points && fam && !best.fam)) best = { word: w, points: p, fam };
  }
  return best && { word: best.word, points: best.points };
}

export interface Miss { beat: number; best: string; bestPoints: number; played: string | null; gain: number }

/** The single most useful missed opportunity across completed beats (played[i] = accepted word on beat i). */
export function bestMiss(stream: string, played: (string | null)[], pack: Pack): Miss | null {
  const used = new Set<string>();
  let top: Miss | null = null;
  for (let i = 0; i < Math.min(played.length, BEATS); i++) {
    const board = boardAt(stream, i);
    const best = bestWord(board, used, pack);
    const w = played[i];
    const got = w ? pointsFor(board, w) : 0;
    if (best && best.points - got > 0 && (!top || best.points - got > top.gain)) {
      top = { beat: i, best: best.word, bestPoints: best.points, played: w, gain: best.points - got };
    }
    if (w) used.add(w);
  }
  return top;
}

export const rescueCount = (stream: string, played: (string | null)[]) =>
  played.filter((w, i) => w && w.includes(stream[i])).length;
