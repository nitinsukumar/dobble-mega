import { LEVEL, isLevel, type Level, type Move } from '../../../shared/stack/game.ts';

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

/** Boards sorted at a level. They come in order, so the next one is this plus one. */
export const loadDone = (l: Level) => Number(read(`stack.done.${l}`)) || 0;
export const saveDone = (l: Level, n: number) => write(`stack.done.${l}`, String(n));

/** Moves made on an unfinished board, so you can put the phone down and come back. */
export function loadLog(l: Level, n: number): Move[] {
  try {
    const v = JSON.parse(read(`stack.hoops.${l}`) ?? 'null') as { n: number; log: unknown } | null;
    if (v?.n !== n || !Array.isArray(v.log)) return [];
    const cols = LEVEL[l].colours + LEVEL[l].spare;
    const ok = (x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) < cols;
    return v.log.every((m) => Array.isArray(m) && ok(m[0]) && ok(m[1])) ? (v.log as Move[]) : [];
  } catch {
    return [];
  }
}
export const saveLog = (l: Level, n: number, log: Move[]) => write(`stack.hoops.${l}`, JSON.stringify({ n, log }));

/** Marks on the hoops, for telling colours apart. */
export const loadShapes = () => read('stack.shapes') === '1';
export const saveShapes = (on: boolean) => write('stack.shapes', on ? '1' : '0');

export const loadLevel = (): Level => {
  const l = read('stack.level');
  return isLevel(l) ? l : 'medium';
};
export const saveLevel = (l: Level) => write('stack.level', l);

export const loadName = () => read('stack.name') ?? '';
export const saveName = (n: string) => write('stack.name', n);

export const loadSeat = (code: string): string | null => {
  try {
    return sessionStorage.getItem(`stack.seat.${code}`);
  } catch {
    return null;
  }
};
export const saveSeat = (code: string, token: string | null) => {
  try {
    if (token) sessionStorage.setItem(`stack.seat.${code}`, token);
    else sessionStorage.removeItem(`stack.seat.${code}`);
  } catch {
    /* a refresh will ask to join again */
  }
};
