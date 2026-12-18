// Saved attempts. Pure: every function takes a Storage-like object, so `node --test` runs them with no DOM.
import { replay, startOf, won, type Lexicon, type Tap } from '../../../shared/pocket.ts';
import type { BoardView } from '../../../shared/pocket-api.ts';
import { fitTester } from './api.ts';
import { loadProgress, recordFinish, saveProgress } from './progress.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** present on localStorage; lets the progress migration find old saves */
  readonly length?: number;
  key?(index: number): string | null;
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

/** For the path: a saved attempt that has moves and has not finished is "in progress". */
export function inProgress(store: StorageLike, id: string): boolean {
  const s = readSave(store, id);
  return Boolean(s && !s.finishedAt && s.taps.length > 0);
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

export const LOAD_FAILED = "Couldn't load your game. Retry";

export interface OpenDeps {
  loadLexicon(version: number): Promise<Lexicon>;
  fetchBoard(id: string, version: number): Promise<BoardView>;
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
  const discard = () => {
    clearSave(store, current.id);
    if (legacy) store.removeItem(legacyKey(current.id));
    return fresh(LOST_SAVE);
  };

  let board = current;
  let lexicon: Lexicon;
  try {
    if (save.version !== current.version) board = await deps.fetchBoard(current.id, save.version);
    lexicon = await deps.loadLexicon(board.version);
  } catch (e) {
    // The server saying the version or date is gone ends the save; a network or server failure keeps it for a retry.
    const status = (e as { status?: number }).status;
    if (status !== 404 && status !== 410) throw new Error(LOAD_FAILED);
    return discard();
  }
  const end = board.id === save.id && board.version === save.version ? replay(startOf(board), save.taps, lexicon) : null;
  if (!end) return discard();
  let { assisted, finishedAt } = save;
  if (legacy) {
    // A v1 save that is already won: v1 undo use is unknown, so it counts as assisted, once, for its own date.
    if (won(end.state, fitTester(board.fit))) {
      assisted = true;
      finishedAt = Date.now();
      const progress = loadProgress(store);
      const next = recordFinish(progress, { id: board.id, swaps: save.taps.length, assisted, at: finishedAt });
      if (next !== progress) saveProgress(store, next);
    }
    writeSave(store, { ...save, assisted, ...(finishedAt ? { finishedAt } : {}) });
    store.removeItem(legacyKey(save.id));
  }
  return { board, lexicon, taps: save.taps, assisted, practice: save.practice, ...(finishedAt ? { finishedAt } : {}) };
}

/**
 * openAttempt for the common case, with no waiting: the board and dictionary are already loaded and the save (if any)
 * is on the same pack version. Returns null when the full async path is needed (a v1 save, an older version, a save
 * that no longer replays).
 */
export function openAttemptNow(store: StorageLike, board: BoardView, lexicon: Lexicon): Opened | null {
  const save = readSave(store, board.id);
  if (!save) return readLegacy(store, board.id) ? null : { board, lexicon, taps: [], assisted: false, practice: false };
  if (save.version !== board.version) return null;
  if (!replay(startOf(board), save.taps, lexicon)) return null;
  return { board, lexicon, taps: save.taps, assisted: save.assisted, practice: save.practice, ...(save.finishedAt ? { finishedAt: save.finishedAt } : {}) };
}

/** In-memory fallback for browsers that block localStorage. */
export function memoryStorage(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
  };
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
