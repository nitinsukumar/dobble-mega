import { rng, shuffle } from '../rng.ts';

/** Hoops of each colour, and how many a post holds. */
export const DEEP = 5;

export const COLOURS = ['red', 'yellow', 'green', 'blue', 'purple', 'orange', 'pink', 'aqua'];

export type Level = 'easy' | 'medium' | 'hard';
export const LEVELS: readonly Level[] = ['easy', 'medium', 'hard'];
export const LEVEL: Record<Level, { name: string; colours: number; spare: number }> = {
  easy: { name: 'Easy', colours: 5, spare: 2 },
  medium: { name: 'Medium', colours: 6, spare: 2 },
  hard: { name: 'Hard', colours: 8, spare: 2 },
};
export const isLevel = (x: unknown): x is Level => LEVELS.includes(x as Level);

/** Posts of hoops, bottom first. A hoop is a number, so each one can be followed as it moves; its colour is `hue(hoop)`. */
export type Cols = number[][];
export type Move = [from: number, to: number];
export interface Deal {
  cols: Cols;
  /** moves in the shortest way through that the solver found */
  par: number;
}

export const hue = (hoop: number) => Math.floor(hoop / DEEP);

/** A post is done when it holds every hoop of one colour. Those hoops stay put. */
export const isDone = (cols: Cols, i: number) => topRun(cols[i]) === DEEP;

/** The hoops that move together: everything of one colour at the top of a post. */
export function topRun(col: number[]): number {
  let n = 0;
  while (n < col.length && hue(col[col.length - 1 - n]) === hue(col[col.length - 1])) n++;
  return n;
}

/** How many hoops would go across: 0 when the move isn't allowed. */
export function canMove(cols: Cols, from: number, to: number): number {
  const a = cols[from];
  const b = cols[to];
  if (!a?.length || !b || from === to || isDone(cols, from)) return 0;
  if (b.length && hue(b[b.length - 1]) !== hue(a[a.length - 1])) return 0;
  return Math.min(topRun(a), DEEP - b.length);
}

/** The board after a move; the same board when it isn't allowed. */
export function move(cols: Cols, from: number, to: number): Cols {
  const n = canMove(cols, from, to);
  if (!n) return cols;
  const next = cols.slice();
  next[from] = cols[from].slice(0, -n);
  next[to] = [...cols[to], ...cols[from].slice(-n)];
  return next;
}

export const replay = (cols: Cols, log: readonly Move[]): Cols => log.reduce((c, [from, to]) => move(c, from, to), cols);

/** Sorted: every colour has a post to itself. */
export const isSorted = (cols: Cols) => cols.every((col, i) => !col.length || isDone(cols, i));
export const doneCount = (cols: Cols) => cols.filter((_, i) => isDone(cols, i)).length;
export const isStuck = (cols: Cols) => !isSorted(cols) && !cols.some((_, a) => cols.some((_, b) => canMove(cols, a, b) > 0));

/** Runs of one colour on the board. A sorted board has one for each colour. */
const runs = (cols: Cols) => cols.reduce((n, col) => n + col.filter((c, j) => !j || hue(c) !== hue(col[j - 1])).length, 0);

/** Posts are interchangeable, and so are hoops of one colour. */
const key = (cols: Cols) => cols.map((col) => String.fromCharCode(...col.map((c) => 97 + hue(c)))).sort().join('.');

/** Finds a short way through, or null when it can't see one. `width` is how many boards it keeps in mind. */
export function solve(start: Cols, width = 300): Move[] | null {
  interface Node { cols: Cols; last: Move | null; back: Node | null; cost: number }
  let edge: Node[] = [{ cols: start, last: null, back: null, cost: 0 }];
  const seen = new Set([key(start)]);
  for (let depth = 0; edge.length && depth < 120; depth++) {
    const next: Node[] = [];
    for (const node of edge) {
      if (isSorted(node.cols)) {
        const path: Move[] = [];
        for (let n: Node | null = node; n?.last; n = n.back) path.unshift(n.last);
        return path;
      }
      for (let from = 0; from < node.cols.length; from++) {
        let triedEmpty = false;
        const whole = topRun(node.cols[from]) === node.cols[from].length;
        for (let to = 0; to < node.cols.length; to++) {
          if (!canMove(node.cols, from, to)) continue;
          if (!node.cols[to].length) {
            // One empty post is as good as another, and moving a whole pile to one does nothing.
            if (triedEmpty || whole) continue;
            triedEmpty = true;
          }
          const cols = move(node.cols, from, to);
          const k = key(cols);
          if (seen.has(k)) continue;
          seen.add(k);
          next.push({ cols, last: [from, to], back: node, cost: runs(cols) - 0.5 * cols.filter((c) => !c.length).length });
        }
      }
    }
    edge = next.sort((a, b) => a.cost - b.cost).slice(0, width);
  }
  return null;
}

/** A mixed-up board that can be sorted. The same level and seed always give the same one. */
export function deal(level: Level, seed: number): Deal {
  const { colours, spare } = LEVEL[level];
  const random = rng(seed);
  for (;;) {
    const hoops = shuffle(Array.from({ length: colours * DEEP }, (_, i) => i), random);
    const cols: Cols = Array.from({ length: colours + spare }, (_, i) => (i < colours ? hoops.slice(i * DEEP, (i + 1) * DEEP) : []));
    // Well mixed: no hoop starts on its own colour more than a couple of times.
    if (cols.reduce((n, col) => n + col.filter((c, j) => j > 0 && hue(c) === hue(col[j - 1])).length, 0) > 3) continue;
    const way = solve(cols);
    if (way) return { cols, par: way.length };
  }
}

/** Board number `n` of a level, the same on every phone. */
export const numbered = (level: Level, n: number): Deal => deal(level, (LEVELS.indexOf(level) + 1) * 1_000_003 + n * 7919);
