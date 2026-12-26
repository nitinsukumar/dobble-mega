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

/**
 * Wrong answers come from the same language and about the same time, so the year and the style don't give it away.
 * `shown` lists titles already on screen, oldest first: those stay away until nothing fresh is left, because a title
 * you have ruled out once makes the next question easier. Films in `soon` are kept back, as they are about to be asked.
 */
export function ask(film: Film, random: () => number, shown: readonly string[] = [], soon: readonly Film[] = []): Question {
  const last = new Map(shown.map((t, i) => [t, i]));
  const rest = shuffle(FILMS.filter((f) => f.lang === film.lang && f.id !== film.id && !soon.includes(f)), random);
  const fresh = rest.filter((f) => !last.has(f.title));
  const pool = fresh.length >= OPTIONS - 1 ? fresh : rest.sort((a, b) => (last.get(a.title) ?? -1) - (last.get(b.title) ?? -1)).slice(0, OPTIONS - 1);
  const near = pool.sort((a, b) => Math.abs(a.year - film.year) - Math.abs(b.year - film.year)).slice(0, 16);
  const wrong = shuffle(near, random).slice(0, OPTIONS - 1);
  return { film, options: shuffle([film, ...wrong], random).map((f) => f.title) };
}

/** How many films ahead are kept out of the wrong answers. */
export const SOON = 12;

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
  /** every title put on screen, oldest first */
  shown: string[];
  random: () => number;
}

/** `shown` can carry over from the last run, so going again brings different options too. */
export function newRun(langs: readonly Lang[], seen: readonly string[], random: () => number, shown: readonly string[] = []): Run {
  const deck = deal(langs, seen, random);
  const question = ask(deck[0], random, shown, deck.slice(1, 1 + SOON));
  return { deck, asked: 1, score: 0, question, missed: [], shown: [...shown, ...question.options], random };
}

export function answer(run: Run, choice: string): boolean {
  const right = choice === run.question.film.title;
  if (right) run.score++;
  else run.missed.push(run.question.film);
  return right;
}

/** The next film; after the last one the deck starts again. */
export function next(run: Run): void {
  const at = run.asked % run.deck.length;
  run.question = ask(run.deck[at], run.random, run.shown, run.deck.slice(at + 1, at + 1 + SOON));
  run.shown.push(...run.question.options);
  run.asked++;
}
