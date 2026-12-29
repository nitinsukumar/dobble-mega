import { rng, shuffle } from '../rng.ts';

/** Coins of each colour, and how many a column holds. */
export const DEEP = 5;

export const COLOURS = ['red', 'yellow', 'green', 'blue', 'purple', 'orange', 'black'];

export type Level = 'easy' | 'medium' | 'hard';
export const LEVELS: readonly Level[] = ['easy', 'medium', 'hard'];
export const LEVEL: Record<Level, { name: string; colours: number; spare: number }> = {
  easy: { name: 'Easy', colours: 5, spare: 3 },
  medium: { name: 'Medium', colours: 5, spare: 2 },
  hard: { name: 'Hard', colours: 7, spare: 2 },
};
export const isLevel = (x: unknown): x is Level => LEVELS.includes(x as Level);

/**
 * Columns of coins, bottom first. A coin is a number, so each one can be followed as it moves;
 * its colour is `hue(coin)`. Column i is the home of colour i, and the columns after those are spare.
 */
export type Cols = number[][];
export type Move = [from: number, to: number];
export interface Deal {
  cols: Cols;
  /** moves in the shortest way through that the solver found */
  par: number;
}

export const hue = (coin: number) => Math.floor(coin / DEEP);

/** A colour is home when all of its coins are in its own column. Those coins stay put. */
export const isHome = (cols: Cols, i: number) => cols[i].length === DEEP && cols[i].every((c) => hue(c) === i);

/** The coins that lift together: everything of one colour at the top of a column. */
export function topRun(col: number[]): number {
  let n = 0;
  while (n < col.length && hue(col[col.length - 1 - n]) === hue(col[col.length - 1])) n++;
  return n;
}

/** How many coins would go across: 0 when the move isn't allowed. */
export function canMove(cols: Cols, from: number, to: number): number {
  const a = cols[from];
  const b = cols[to];
  if (!a?.length || !b || from === to || isHome(cols, from)) return 0;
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

/** Sorted: every coin is in its own colour's column. */
export const isSorted = (cols: Cols) => cols.every((col, i) => !col.length || isHome(cols, i));
export const homes = (cols: Cols) => cols.filter((_, i) => isHome(cols, i)).length;
export const isStuck = (cols: Cols) => !isSorted(cols) && !cols.some((_, a) => cols.some((_, b) => canMove(cols, a, b) > 0));

/** Runs that still have to move at least once: a floor on the moves left. */
function runsAway(cols: Cols): number {
  let n = 0;
  cols.forEach((col, i) => {
    col.forEach((c, j) => {
      if (j === 0 ? hue(c) !== i : hue(c) !== hue(col[j - 1])) n++;
    });
  });
  return n;
}

/** Spare columns are interchangeable, and so are coins of one colour. */
function key(cols: Cols, colours: number): string {
  const s = cols.map((col) => String.fromCharCode(...col.map((c) => 97 + hue(c))));
  return `${s.slice(0, colours).join('.')}/${s.slice(colours).sort().join('.')}`;
}

/** Finds a short way through, or null when it can't see one. `width` is how many boards it keeps in mind. */
export function solve(start: Cols, colours: number, width = 120): Move[] | null {
  interface Node { cols: Cols; last: Move | null; back: Node | null; cost: number }
  let edge: Node[] = [{ cols: start, last: null, back: null, cost: 0 }];
  const seen = new Set([key(start, colours)]);
  for (let depth = 0; edge.length && depth < 120; depth++) {
    const next: Node[] = [];
    for (const node of edge) {
      if (isSorted(node.cols)) {
        const path: Move[] = [];
        for (let n: Node | null = node; n?.last; n = n.back) path.unshift(n.last);
        return path;
      }
      for (let from = 0; from < node.cols.length; from++) {
        let triedSpare = false;
        const whole = topRun(node.cols[from]) === node.cols[from].length;
        for (let to = 0; to < node.cols.length; to++) {
          if (!canMove(node.cols, from, to)) continue;
          if (to >= colours && !node.cols[to].length) {
            // One empty spare is as good as another, and swapping a whole pile between spares does nothing.
            if (triedSpare || (whole && from >= colours)) continue;
            triedSpare = true;
          }
          const cols = move(node.cols, from, to);
          const k = key(cols, colours);
          if (seen.has(k)) continue;
          seen.add(k);
          next.push({ cols, last: [from, to], back: node, cost: runsAway(cols) - 0.5 * cols.filter((c) => !c.length).length });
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
    const coins = shuffle(Array.from({ length: colours * DEEP }, (_, i) => i), random);
    const cols: Cols = Array.from({ length: colours + spare }, (_, i) => (i < colours ? coins.slice(i * DEEP, (i + 1) * DEEP) : []));
    // Well mixed: no coin starts on its own colour more than a couple of times.
    if (cols.reduce((n, col) => n + col.filter((c, j) => j > 0 && hue(c) === hue(col[j - 1])).length, 0) > 3) continue;
    const way = solve(cols, colours);
    if (way) return { cols, par: way.length };
  }
}

/** Board number `n` of a level, the same on every phone. */
export const numbered = (level: Level, n: number): Deal => deal(level, (LEVELS.indexOf(level) + 1) * 1_000_003 + n * 7919);
