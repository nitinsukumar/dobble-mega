import { cleanLangs, type Challenge } from '../../../shared/badly/game.ts';
import type { Lang } from '../../../shared/badly/films.ts';

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
};
const list = (key: string): string[] => {
  try {
    const v: unknown = JSON.parse(read(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export const loadBest = (c: Challenge) => Number(read(`badly.best.${c}`)) || 0;
export const saveBest = (c: Challenge, n: number) => write(`badly.best.${c}`, String(n));

export const loadLangs = (): Lang[] => {
  const l = cleanLangs(list('badly.langs'));
  return l.length ? l : ['english', 'hindi'];
};
export const saveLangs = (l: Lang[]) => write('badly.langs', JSON.stringify(l));

/** Film ids already asked on this phone, oldest first. */
export const loadSeen = () => list('badly.seen');
export const markSeen = (id: string) => write('badly.seen', JSON.stringify([...loadSeen().filter((x) => x !== id), id]));

export const loadName = () => read('badly.name') ?? '';
export const saveName = (n: string) => write('badly.name', n);

export const loadSeat = (code: string): string | null => {
  try {
    return sessionStorage.getItem(`badly.seat.${code}`);
  } catch {
    return null;
  }
};
export const saveSeat = (code: string, token: string | null) => {
  try {
    if (token) sessionStorage.setItem(`badly.seat.${code}`, token);
    else sessionStorage.removeItem(`badly.seat.${code}`);
  } catch {
    /* a refresh will ask to join again */
  }
};
