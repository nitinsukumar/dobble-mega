// Progress along the path. Pure, like save.ts: every function takes a Storage-like object (or the state itself).
import type { PathEntry } from '../../../shared/pocket-api.ts';
import type { StorageLike } from './save.ts';
import { readSave, saveKey } from './save.ts';

export interface Solved { at: number; swaps: number; par: number | null; assisted: boolean }
export interface Progress {
  solved: Record<string, Solved>;
  /** the lowest unassisted swap count seen on a board, from any attempt */
  bestUnassisted: Record<string, number>;
}

export const PROGRESS_KEY = 'pocket.progress.v1';
/** the retired date-keyed stats, read once to carry best scores over */
export const OLD_STATS_KEY = 'pocket.stats.v1';

export const emptyProgress = (): Progress => ({ solved: {}, bestUnassisted: {} });

const rec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parseProgress(raw: string | null): Progress | null {
  if (raw === null) return null;
  try {
    const j = JSON.parse(raw) as unknown;
    if (!rec(j) || !rec(j.solved) || !rec(j.bestUnassisted)) return null;
    const out = emptyProgress();
    for (const [id, s] of Object.entries(j.solved)) {
      if (rec(s) && num(s.at) && num(s.swaps) && (s.par === null || num(s.par)) && typeof s.assisted === 'boolean') {
        out.solved[id] = { at: s.at, swaps: s.swaps, par: s.par as number | null, assisted: s.assisted };
      }
    }
    for (const [id, n] of Object.entries(j.bestUnassisted)) if (num(n)) out.bestUnassisted[id] = n;
    return out;
  } catch {
    return null;
  }
}

export function saveProgress(store: StorageLike, p: Progress): void {
  try {
    store.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {
    /* blocked storage: progress just does not persist */
  }
}

/** The keys of a Storage-like object, when it can list them (localStorage and memoryStorage can). */
function keysOf(store: StorageLike): string[] {
  const s = store as StorageLike & { length?: number; key?(i: number): string | null };
  if (typeof s.length !== 'number' || typeof s.key !== 'function') return [];
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k !== null) out.push(k);
  }
  return out;
}

/**
 * First load with no progress yet: every saved attempt that finished counts as solved (par unknown until its
 * next reveal), and the old stats' best scores come along. The old keys are left alone.
 */
export function migrate(store: StorageLike): Progress {
  const p = emptyProgress();
  const SAVE_PREFIX = saveKey(''); // read here, not at load: save.ts and this file import each other
  for (const key of keysOf(store)) {
    if (!key.startsWith(SAVE_PREFIX)) continue;
    const s = readSave(store, key.slice(SAVE_PREFIX.length));
    if (s?.finishedAt) p.solved[s.id] = { at: s.finishedAt, swaps: s.taps.length, par: null, assisted: s.assisted };
  }
  try {
    const old = JSON.parse(store.getItem(OLD_STATS_KEY) ?? 'null') as unknown;
    if (rec(old) && rec(old.bestUnassisted)) {
      for (const [id, n] of Object.entries(old.bestUnassisted)) {
        if (num(n) && (p.bestUnassisted[id] === undefined || n < p.bestUnassisted[id])) p.bestUnassisted[id] = n;
      }
    }
  } catch {
    /* an unreadable old stats key is just ignored */
  }
  return p;
}

export function loadProgress(store: StorageLike): Progress {
  const raw = store.getItem(PROGRESS_KEY);
  const have = parseProgress(raw);
  if (have) return have;
  if (raw !== null) {
    // Present but unreadable: keep the bytes for rescue before rebuilding from saves.
    try {
      store.setItem(`${PROGRESS_KEY}.bad`, raw);
    } catch {
      /* nowhere to keep it */
    }
  }
  const p = migrate(store);
  saveProgress(store, p);
  return p;
}

export interface Finish {
  id: string;
  swaps: number;
  assisted: boolean;
  at: number;
}

/**
 * Records a finish. A board is solved on its first finish of any kind, recorded once. Any unassisted finish
 * (a replay or practice run too) may lower the board's best. Returns the same object when nothing changes.
 */
export function recordFinish(p: Progress, f: Finish): Progress {
  const first = !p.solved[f.id];
  const prev = p.bestUnassisted[f.id];
  const betters = !f.assisted && (prev === undefined || f.swaps < prev);
  if (!first && !betters) return p;
  return {
    solved: first ? { ...p.solved, [f.id]: { at: f.at, swaps: f.swaps, par: null, assisted: f.assisted } } : p.solved,
    bestUnassisted: betters ? { ...p.bestUnassisted, [f.id]: f.swaps } : p.bestUnassisted,
  };
}

/** Par is known only after a reveal; it is stored on the solved record the first time it is seen. */
export function recordPar(p: Progress, id: string, par: number): Progress {
  const s = p.solved[id];
  if (!s || s.par === par) return p;
  return { ...p, solved: { ...p.solved, [id]: { ...s, par } } };
}

/** Perfect: some unassisted finish matched par. */
export const isPerfect = (p: Progress, id: string): boolean => {
  const par = p.solved[id]?.par;
  const best = p.bestUnassisted[id];
  return par != null && best !== undefined && best <= par;
};

export type NodeState = 'unsolved' | 'progress' | 'solved' | 'perfect';

export function nodeState(p: Progress, id: string, inProgress: boolean): NodeState {
  if (p.solved[id]) return isPerfect(p, id) ? 'perfect' : 'solved';
  return inProgress ? 'progress' : 'unsolved';
}

/** The first unsolved board after `afterId` in path order, wrapping to the start; with no `afterId`, the first unsolved. Null when all are solved. */
export function nextUnsolved(path: PathEntry[], p: Progress, afterId?: string): PathEntry | null {
  const from = afterId === undefined ? 0 : path.findIndex((e) => e.id === afterId) + 1;
  for (let i = 0; i < path.length; i++) {
    const e = path[(from + i) % path.length];
    if (!p.solved[e.id]) return e;
  }
  return null;
}

export interface Tally { solved: number; total: number }
export function tally(path: PathEntry[], p: Progress, difficulty?: string): Tally {
  let solved = 0;
  let total = 0;
  for (const e of path) {
    if (difficulty && e.difficulty !== difficulty) continue;
    total++;
    if (p.solved[e.id]) solved++;
  }
  return { solved, total };
}

export const perfectCount = (path: PathEntry[], p: Progress): number => path.reduce((n, e) => n + (isPerfect(p, e.id) && p.solved[e.id] ? 1 : 0), 0);
