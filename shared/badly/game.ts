import { shuffle } from '../rng.ts';
import { FILMS, LANGS, type Film, type Lang } from './films.ts';

export const CLUES = 3;
export const LIVES = 3;
export const OPTIONS = 4;
/** How long each clue is up before the next one, in ms. */
export const FIRST_STEP = 4000;
export const FASTEST_STEP = 2600;

export interface Question {
  film: Film;
  /** four titles in the same language, one of them right */
  options: string[];
  /** ms per clue; time runs out after three of them */
  step: number;
}

export const stepFor = (asked: number) => Math.max(FASTEST_STEP, FIRST_STEP - asked * 60);

/** What a right answer is worth now: 3, 2, 1, then 0 once time is up. It is also how many clues are still to go, counting this one. */
export const worth = (elapsed: number, step: number) => Math.max(0, CLUES - Math.floor(Math.max(0, elapsed) / step));

export const cleanLangs = (raw: unknown): Lang[] => (Array.isArray(raw) ? LANGS.filter((l) => raw.includes(l)) : []);

/** Wrong answers come from the same language and about the same time, so the year and the style don't give it away. */
export function ask(film: Film, step: number, random: () => number): Question {
  const near = FILMS.filter((f) => f.lang === film.lang && f.id !== film.id)
    .sort((a, b) => Math.abs(a.year - film.year) - Math.abs(b.year - film.year))
    .slice(0, 16);
  const wrong = shuffle(near, random).slice(0, OPTIONS - 1);
  return { film, options: shuffle([film, ...wrong], random).map((f) => f.title), step };
}

/** Films in play order: ones not in `seen` first, then the ones seen longest ago (`seen` is oldest first). */
export function deal(langs: readonly Lang[], seen: readonly string[], random: () => number): Film[] {
  const at = new Map(seen.map((id, i) => [id, i]));
  const pool = shuffle(FILMS.filter((f) => langs.includes(f.lang)), random);
  return [...pool.filter((f) => !at.has(f.id)), ...pool.filter((f) => at.has(f.id)).sort((a, b) => at.get(a.id)! - at.get(b.id)!)];
}

export interface Run {
  deck: Film[];
  asked: number;
  score: number;
  lives: number;
  question: Question;
  /** films you got wrong or ran out of time on */
  missed: Film[];
  random: () => number;
}

export function newRun(langs: readonly Lang[], seen: readonly string[], random: () => number): Run {
  const deck = deal(langs, seen, random);
  return { deck, asked: 1, score: 0, lives: LIVES, question: ask(deck[0], stepFor(0), random), missed: [], random };
}

/** Answers the current question; `choice` is null when time ran out. Returns the points won. */
export function answer(run: Run, choice: string | null, elapsed: number): number {
  const { film, step } = run.question;
  const points = choice === film.title ? worth(elapsed, step) : 0;
  run.score += points;
  if (!points) {
    run.lives--;
    run.missed.push(film);
  }
  return points;
}

export const isOver = (run: Run) => run.lives <= 0 || run.asked >= run.deck.length;

export function next(run: Run): void {
  run.question = ask(run.deck[run.asked], stepFor(run.asked), run.random);
  run.asked++;
}
