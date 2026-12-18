// Completion stats and the daily streak. Pure, like save.ts.
import { dayOrdinal } from '../../../shared/pocket.ts';
import type { StorageLike } from './save.ts';

export interface Completion { firstFinishAt: number; swaps: number; assisted: boolean }
export interface Stats {
  completed: Record<string, Completion>;
  bestUnassisted: Record<string, number>;
  streak: { current: number; best: number; lastDate: string | null };
}

export const STATS_KEY = 'pocket.stats.v1';

export const emptyStats = (): Stats => ({ completed: {}, bestUnassisted: {}, streak: { current: 0, best: 0, lastDate: null } });

const rec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function loadStats(store: StorageLike): Stats {
  try {
    const raw = JSON.parse(store.getItem(STATS_KEY) ?? 'null') as unknown;
    if (!rec(raw) || !rec(raw.completed) || !rec(raw.bestUnassisted) || !rec(raw.streak)) return emptyStats();
    const s = raw.streak;
    if (typeof s.current !== 'number' || typeof s.best !== 'number' || (s.lastDate !== null && typeof s.lastDate !== 'string')) return emptyStats();
    return raw as unknown as Stats;
  } catch {
    return emptyStats();
  }
}

export function saveStats(store: StorageLike, stats: Stats): void {
  try {
    store.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    /* blocked storage: stats just do not persist */
  }
}

export interface Finish {
  id: string;
  date: string;
  swaps: number;
  assisted: boolean;
  /** a replay or restart after a legal move: never counts */
  practice: boolean;
  /** true for today's board played from the front page; archive boards never touch the streak */
  daily: boolean;
  at: number;
}

/**
 * Records a finish. Completion, streak and first-finish count once per date, for the first non-practice finish only.
 * Any unassisted finish (practice, replay or archive too) may lower the board's best. Returns the same object when nothing changes.
 */
export function recordFinish(stats: Stats, f: Finish): Stats {
  const prev = stats.bestUnassisted[f.id];
  const betters = !f.assisted && (prev === undefined || f.swaps < prev);
  const counts = !f.practice && !stats.completed[f.date];
  if (!counts && !betters) return stats;
  const next: Stats = {
    completed: stats.completed,
    bestUnassisted: betters ? { ...stats.bestUnassisted, [f.id]: f.swaps } : stats.bestUnassisted,
    streak: stats.streak,
  };
  if (!counts) return next;
  next.completed = { ...stats.completed, [f.date]: { firstFinishAt: f.at, swaps: f.swaps, assisted: f.assisted } };
  const last = stats.streak.lastDate;
  if (f.daily && (last === null || dayOrdinal(f.date) > dayOrdinal(last))) {
    const current = last !== null && dayOrdinal(f.date) - dayOrdinal(last) === 1 ? stats.streak.current + 1 : 1;
    next.streak = { current, best: Math.max(stats.streak.best, current), lastDate: f.date };
  }
  return next;
}

/** The streak to show: it lapses once a whole UTC day has passed with no daily finish. */
export function liveStreak(stats: Stats, today: string): number {
  const last = stats.streak.lastDate;
  return last !== null && dayOrdinal(today) - dayOrdinal(last) <= 1 ? stats.streak.current : 0;
}
