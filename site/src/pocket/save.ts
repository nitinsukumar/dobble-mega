// Saved attempts. Pure: every function takes a Storage-like object, so `node --test` runs them with no DOM.
import { replay, startOf, type Lexicon, type Tap } from '../../../shared/pocket.ts';
import type { BoardView } from '../../../shared/pocket-api.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Save {
  schema: 2;
  version: number;
  id: string;
  date: string;
  taps: Tap[];
  assisted: boolean;
  practice: boolean;
  finishedAt?: number;
}

export const saveKey = (id: string) => `pocket.save.v2.${id}`;
export const legacyKey = (id: string) => `pocket-letter:${id}`;

const isTap = (t: unknown): t is Tap =>
  typeof t === 'object' && t !== null && Number.isInteger((t as Tap).row) && Number.isInteger((t as Tap).col);

function parse(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function readSave(store: StorageLike, id: string): Save | null {
  const s = parse(store.getItem(saveKey(id))) as Partial<Save> | null;
  if (
    !s || typeof s !== 'object' || s.schema !== 2 || s.id !== id || typeof s.version !== 'number' || typeof s.date !== 'string' ||
    !Array.isArray(s.taps) || !s.taps.every(isTap) || typeof s.assisted !== 'boolean' || typeof s.practice !== 'boolean' ||
    (s.finishedAt !== undefined && typeof s.finishedAt !== 'number')
  ) return null;
  return s as Save;
}

export function writeSave(store: StorageLike, save: Save): void {
  try {
    store.setItem(saveKey(save.id), JSON.stringify(save));
  } catch {
    /* storage full or blocked: the game still plays, it just will not resume */
  }
}

export function clearSave(store: StorageLike, id: string): void {
  try {
    store.removeItem(saveKey(id));
  } catch {
    /* nothing to clear */
  }
}

/** The v1 key held `{ moves: [{ row, col }] }` and nothing else. */
export function readLegacy(store: StorageLike, id: string): Tap[] | null {
  const s = parse(store.getItem(legacyKey(id))) as { moves?: unknown } | null;
  return s && Array.isArray(s.moves) && s.moves.every(isTap) ? s.moves.map((m: Tap) => ({ row: m.row, col: m.col })) : null;
}

export type Progress = 'done' | 'progress' | 'none';

/** For the archive list: a saved attempt that has moves and has not finished is "in progress". */
export function progressOf(store: StorageLike, id: string, completed: boolean): Progress {
  if (completed) return 'done';
  const s = readSave(store, id);
  return s && !s.finishedAt && s.taps.length > 0 ? 'progress' : 'none';
}

export interface Opened {
  /** the board to play: the save's own pack version when that differs from today's */
  board: BoardView;
  lexicon: Lexicon;
  taps: Tap[];
  assisted: boolean;
  practice: boolean;
  finishedAt?: number;
  notice?: string;
}

export interface OpenDeps {
  loadLexicon(version: number): Promise<Lexicon>;
  fetchBoard(date: string, version: number): Promise<BoardView>;
}

export const LOST_SAVE = "Couldn't restore your last game — starting fresh";

/**
 * Opens an attempt: restores the saved taps by replaying them on the save's own pack version, migrating
 * a v1 save when it replays. A save that no longer replays is dropped quietly, with a notice.
 */
export async function openAttempt(store: StorageLike, current: BoardView, deps: OpenDeps): Promise<Opened> {
  const date = current.date ?? '';
  let save = readSave(store, current.id);
  let legacy = false;
  if (!save) {
    const old = readLegacy(store, current.id);
    if (old) {
      save = { schema: 2, version: current.version, id: current.id, date, taps: old, assisted: false, practice: false };
      legacy = true;
    }
  }
  const fresh = async (notice?: string): Promise<Opened> => ({
    board: current, lexicon: await deps.loadLexicon(current.version), taps: [], assisted: false, practice: false, ...(notice ? { notice } : {}),
  });
  if (!save) return fresh();

  try {
    const board = save.version === current.version ? current : await deps.fetchBoard(date, save.version);
    const lexicon = await deps.loadLexicon(board.version);
    if (board.id !== save.id || board.version !== save.version || !replay(startOf(board), save.taps, lexicon)) throw new Error('stale save');
    if (legacy) {
      writeSave(store, save);
      store.removeItem(legacyKey(save.id));
    }
    return { board, lexicon, taps: save.taps, assisted: save.assisted, practice: save.practice, ...(save.finishedAt ? { finishedAt: save.finishedAt } : {}) };
  } catch {
    clearSave(store, current.id);
    if (legacy) store.removeItem(legacyKey(current.id));
    return fresh(LOST_SAVE);
  }
}

/** In-memory fallback for browsers that block localStorage. */
export function memoryStorage(): StorageLike {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

let browser: StorageLike | undefined;
export function appStorage(): StorageLike {
  if (!browser) {
    try {
      browser = localStorage;
      browser.getItem('pocket.probe');
    } catch {
      browser = memoryStorage();
    }
  }
  return browser;
}
