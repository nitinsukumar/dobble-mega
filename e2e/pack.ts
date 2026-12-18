// The puzzle pack is read from disk at test time: its words and routes are never written into a tracked file.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizePack, shortest, startOf, type Puzzle, type Tap } from '../shared/pocket.ts';

const FILE = resolve(import.meta.dirname, '../server/pocket-data/pocket_letter_puzzles.json');

export const packPresent = existsSync(FILE);
export const SKIP_REASON = 'server/pocket-data/pocket_letter_puzzles.json is missing: these tests read routes from the puzzle pack';

export const pack = packPresent ? normalizePack(JSON.parse(readFileSync(FILE, 'utf8'))) : null;
export const lex = new Set(pack?.dictionary ?? []);

/** A shortest route to any accepted finish, found by the engine rather than copied from the pack. */
export function routeOf(p: Pick<Puzzle, 'words' | 'pocket' | 'theme'>): Tap[] {
  const accepted = new Set(pack!.themes.find((t) => t.id === p.theme)!.accepted);
  const route = shortest(startOf(p), (w) => accepted.has(w), lex);
  if (!route) throw new Error('no route for a board in the pack');
  return route;
}

/** The path as the app lays it out: Easy, Medium, Hard, each in pack order. `pathBoard(1)` is "#1". */
export const pathBoards = (): Puzzle[] => (['easy', 'medium', 'hard'] as const).flatMap((d) => pack!.daily.filter((p) => p.difficulty === d));
export const pathBoard = (n: number) => pathBoards()[n - 1];
export const pathRoute = (n: number) => routeOf(pathBoard(n));
export const example = (id: string) => pack!.examples.find((e) => e.id === id)!;

/** The board as a duel page shows it: rows read off the tiles, the pocket off the pocket tile. */
export function duelBoard(words: string[], pocket: string): Puzzle {
  const p = pack!.duels.find((d) => d.words.join() === words.join() && d.pocket === pocket);
  if (!p) throw new Error('the duel board on screen is not in the pack');
  return p;
}
