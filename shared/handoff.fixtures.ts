/** The build brief's logic fixtures (SEA and FIRE). Test-only; not part of the published pack. */
import type { Puzzle } from './handoff.ts';

/** A test board from the brief's fixtures (not part of the published pack). */
export function fixture(id: string, start: string, clues: string[], bank: string[], pairs: string[], solution: string[], deadEnds: string[][] = []): Puzzle {
  return {
    id, version: 1, difficulty: clues.length === 5 ? 'Hard' : 'Normal', startWord: start, rightClues: clues,
    wordBank: bank, phraseIds: pairs, allocation: { pool: 'catalog' }, solution, deadEnds,
  };
}

export const SEA = fixture('T-SEA', 'sea', ['house', 'shop', 'wash'], ['bird', 'car', 'dog', 'feed', 'food', 'toy'],
  ['sea/dog', 'dog/house', 'sea/bird', 'bird/house', 'dog/toy', 'toy/shop', 'dog/food', 'food/shop', 'bird/feed', 'feed/shop', 'toy/car', 'car/wash'],
  ['dog', 'toy', 'car'], [['dog', 'food'], ['bird', 'feed']]);

export const FIRE = fixture('T-FIRE', 'fire', ['room', 'shop', 'sandwich', 'party', 'fish'], ['book', 'cat', 'club', 'dinner', 'engine', 'house', 'repair', 'work'],
  ['fire/work', 'work/room', 'fire/engine', 'engine/room', 'work/book', 'book/shop', 'engine/repair', 'repair/shop', 'book/club', 'club/sandwich',
    'club/house', 'house/party', 'club/dinner', 'dinner/party', 'house/cat', 'cat/fish'],
  ['work', 'book', 'club', 'house', 'cat'], [['engine', 'repair'], ['work', 'book', 'club', 'dinner']]);

