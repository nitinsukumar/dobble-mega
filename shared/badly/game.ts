import { shuffle } from '../rng.ts';
import { FILMS, LANGS, type Film, type Lang } from './films.ts';

export const CLUES = 3;
export const OPTIONS = 4;

/** Solo challenges: how many films can you get in this many seconds? */
export const CHALLENGES = [60, 120] as const;
export type Challenge = (typeof CHALLENGES)[number];
export const CHALLENGE_NAME: Record<Challenge, string> = { 60: '60 seconds', 120: '2 minutes' };
/** Seconds a wrong guess costs, so tapping at random doesn't pay. */
export const WRONG_COSTS = 5;

export interface Question {
  film: Film;
  /** four titles in the same language, one of them right */
  options: string[];
}

export const cleanLangs = (raw: unknown): Lang[] => (Array.isArray(raw) ? LANGS.filter((l) => raw.includes(l)) : []);

/** Wrong answers come from the same language and about the same time, so the year and the style don't give it away. */
export function ask(film: Film, random: () => number): Question {
  const near = FILMS.filter((f) => f.lang === film.lang && f.id !== film.id)
    .sort((a, b) => Math.abs(a.year - film.year) - Math.abs(b.year - film.year))
    .slice(0, 16);
  const wrong = shuffle(near, random).slice(0, OPTIONS - 1);
  return { film, options: shuffle([film, ...wrong], random).map((f) => f.title) };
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
  /** films guessed right */
  score: number;
  question: Question;
  missed: Film[];
  random: () => number;
}

export function newRun(langs: readonly Lang[], seen: readonly string[], random: () => number): Run {
  const deck = deal(langs, seen, random);
  return { deck, asked: 1, score: 0, question: ask(deck[0], random), missed: [], random };
}

export function answer(run: Run, choice: string): boolean {
  const right = choice === run.question.film.title;
  if (right) run.score++;
  else run.missed.push(run.question.film);
  return right;
}

/** The next film; after the last one the deck starts again. */
export function next(run: Run): void {
  run.question = ask(run.deck[run.asked % run.deck.length], run.random);
  run.asked++;
}
