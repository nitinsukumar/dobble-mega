import { PACK_VERSION } from '../../../shared/bellwether.ts';

/**
 * Progress lives in this browser, keyed by pack version and puzzle ID, so a future pack can never
 * inherit marks for a different tower with the same ID.
 */

const PROGRESS = 'bellwether.progress.v1';
const DAILY = 'bellwether.daily.v1';
const TUTORIAL = 'bellwether.tutorial.v1';

export interface Mark { attempts: number; ticks: number; assisted: boolean; at: number }
export interface DailyRec { id: string; attempts: number; solved: Mark | null; assisted: boolean }

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode or full: progress is best effort */
  }
}

export const markKey = (id: string, version = PACK_VERSION) => `${version}:${id}`;
export const allMarks = () => read<Record<string, Mark>>(PROGRESS, {});
export const markOf = (id: string): Mark | undefined => allMarks()[markKey(id)];

/** Keeps the best solve: unassisted beats assisted, then fewer attempts, then less time. */
export function recordSolve(id: string, m: Omit<Mark, 'at'>) {
  const all = allMarks();
  const k = markKey(id);
  const old = all[k];
  const better = !old || (old.assisted && !m.assisted) || (old.assisted === m.assisted && (m.attempts < old.attempts || (m.attempts === old.attempts && m.ticks < old.ticks)));
  if (better) all[k] = { ...m, at: Date.now() };
  write(PROGRESS, all);
}

export const tutorialDone = () => read<boolean>(TUTORIAL, false);
export const setTutorialDone = () => write(TUTORIAL, true);

export const dailyRecs = () => read<Record<string, DailyRec>>(DAILY, {});
export function saveDaily(date: string, rec: DailyRec) {
  const all = dailyRecs();
  all[date] = rec;
  write(DAILY, all);
}
