import type { Tier } from '../../../shared/lastcall.ts';

export interface SoloRun {
  runId: string;
  version: string;
  tier: Tier;
  stream: string;
  /** the UTC date for a Daily, captured at Start; null for Practice */
  daily: string | null;
  /** a Daily already finished on this date: played, not recorded */
  replay: boolean;
}
export interface DailyRecord { runId: string; version: string; score: number; words: string[][] }
export interface Store { best: Partial<Record<Tier, number>>; daily: Record<string, DailyRecord> }

const KEY = 'lastcall.v1';
const TIERS: Tier[] = ['easy', 'medium', 'hard'];

export function localStore(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const isScore = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;

/** Never throws. Anything malformed is dropped, field by field. */
export function loadStore(storage: Storage | null = localStore()): Store {
  const out: Store = { best: {}, daily: {} };
  let raw: unknown;
  try {
    const s = storage?.getItem(KEY);
    raw = s ? JSON.parse(s) : null;
  } catch {
    return out;
  }
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { best?: unknown; daily?: unknown };
  if (r.best && typeof r.best === 'object') {
    for (const t of TIERS) {
      const v = (r.best as Record<string, unknown>)[t];
      if (isScore(v)) out.best[t] = v;
    }
  }
  if (r.daily && typeof r.daily === 'object') {
    for (const [date, v] of Object.entries(r.daily as Record<string, unknown>)) {
      const d = v as Partial<DailyRecord> | null;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !d || typeof d.runId !== 'string' || typeof d.version !== 'string' || !isScore(d.score)) continue;
      // v1 saved a single string or null for each board. Keep previous Daily results readable.
      const words = Array.isArray(d.words) ? d.words.map((w) =>
        typeof w === 'string' ? [w] : Array.isArray(w) ? w.filter((entry) => typeof entry === 'string') : [],
      ) : [];
      out.daily[date] = { runId: d.runId, version: d.version, score: d.score, words };
    }
  }
  return out;
}

function save(s: Store, storage: Storage | null) {
  try {
    storage?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode or full: the game still works, it just doesn't remember */
  }
}

/** Records a finished Solo run: the first Daily per date, and the best score per tier. */
export function recordFinish(run: SoloRun, score: number, words: string[][], storage: Storage | null = localStore()) {
  const s = loadStore(storage);
  let firstDaily = false;
  if (run.daily && !run.replay && !s.daily[run.daily]) {
    s.daily[run.daily] = { runId: run.runId, version: run.version, score, words };
    firstDaily = true;
  }
  const newBest = score > (s.best[run.tier] ?? -1);
  if (newBest) s.best[run.tier] = score;
  save(s, storage);
  return { firstDaily, newBest };
}

const LAST = 'lastcall.lastPractice';
export function lastPractice(tier: Tier): string | null {
  try {
    return (JSON.parse(localStore()?.getItem(LAST) ?? '{}') as Record<string, string>)[tier] ?? null;
  } catch {
    return null;
  }
}
export function setLastPractice(tier: Tier, id: string) {
  try {
    const s = localStore();
    const cur = JSON.parse(s?.getItem(LAST) ?? '{}') as Record<string, string>;
    s?.setItem(LAST, JSON.stringify({ ...cur, [tier]: id }));
  } catch {
    /* ignore */
  }
}
