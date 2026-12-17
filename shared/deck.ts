/**
 * Deck construction from finite projective planes.
 *
 * A projective plane of order q has q² + q + 1 points and the same number of
 * lines; every line holds q + 1 points and any two lines meet in exactly one
 * point. Lines become cards and points become symbols, so any two cards share
 * exactly one symbol.
 *
 * Planes are built over the finite field GF(q). For prime q the field is plain
 * arithmetic mod q. For q = 9 (= 3²) it is GF(3)[i]/(i² + 1): elements a + b·i
 * encoded as a + 3b. i² + 1 has no root in GF(3), so the quotient is a field.
 */

export type DeckId = 'easy' | 'classic' | 'mega' | 'insane';

export interface DeckSpec {
  id: DeckId;
  name: string;
  order: number;
  cards: number;
  symbolsPerCard: number;
}

export const DECKS: Record<DeckId, DeckSpec> = {
  easy: { id: 'easy', name: 'Easy', order: 5, cards: 31, symbolsPerCard: 6 },
  classic: { id: 'classic', name: 'Classic', order: 7, cards: 57, symbolsPerCard: 8 },
  mega: { id: 'mega', name: 'Mega', order: 9, cards: 91, symbolsPerCard: 10 },
  insane: { id: 'insane', name: 'Insane', order: 11, cards: 133, symbolsPerCard: 12 },
};

export const DECK_IDS: DeckId[] = ['easy', 'classic', 'mega', 'insane'];

interface Field {
  q: number;
  add(a: number, b: number): number;
  mul(a: number, b: number): number;
}

function primeField(p: number): Field {
  return { q: p, add: (a, b) => (a + b) % p, mul: (a, b) => (a * b) % p };
}

function gf9(): Field {
  const split = (x: number) => [x % 3, Math.floor(x / 3)] as const;
  const join = (a: number, b: number) => (((a % 3) + 3) % 3) + 3 * (((b % 3) + 3) % 3);
  return {
    q: 9,
    add(x, y) {
      const [a, b] = split(x);
      const [c, d] = split(y);
      return join(a + c, b + d);
    },
    mul(x, y) {
      const [a, b] = split(x);
      const [c, d] = split(y);
      // (a + bi)(c + di) = (ac - bd) + (ad + bc)i, using i² = -1
      return join(a * c - b * d, a * d + b * c);
    },
  };
}

function isPrime(n: number): boolean {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}

function fieldOfOrder(q: number): Field {
  if (isPrime(q)) return primeField(q);
  if (q === 9) return gf9();
  throw new Error(`No field implemented for order ${q}`);
}

/**
 * Returns the cards of the projective plane of order q. Each card is an array
 * of q + 1 symbol indices in [0, q² + q + 1).
 *
 * Point numbering: affine point (x, y) -> x·q + y; slope point m -> q² + m;
 * the vertical direction -> q² + q.
 */
export function buildPlane(q: number): number[][] {
  const F = fieldOfOrder(q);
  const affine = (x: number, y: number) => x * q + y;
  const slope = (m: number) => q * q + m;
  const vertical = q * q + q;
  const cards: number[][] = [];

  // y = m·x + b
  for (let m = 0; m < q; m++) {
    for (let b = 0; b < q; b++) {
      const card: number[] = [];
      for (let x = 0; x < q; x++) card.push(affine(x, F.add(F.mul(m, x), b)));
      card.push(slope(m));
      cards.push(card);
    }
  }
  // x = c
  for (let c = 0; c < q; c++) {
    const card: number[] = [];
    for (let y = 0; y < q; y++) card.push(affine(c, y));
    card.push(vertical);
    cards.push(card);
  }
  // the line at infinity
  const infinity: number[] = [];
  for (let m = 0; m < q; m++) infinity.push(slope(m));
  infinity.push(vertical);
  cards.push(infinity);

  return cards;
}

const cache = new Map<DeckId, number[][]>();

export function deckCards(id: DeckId): number[][] {
  let cards = cache.get(id);
  if (!cards) {
    cards = buildPlane(DECKS[id].order);
    cache.set(id, cards);
  }
  return cards;
}

/** The one symbol two cards share. */
export function sharedSymbol(a: readonly number[], b: readonly number[]): number {
  for (const s of a) if (b.includes(s)) return s;
  throw new Error('Cards share no symbol');
}

const byCardCache = new Map<DeckId, number[][]>();

/** For each symbol, the indices of the cards it appears on (q + 1 of them). */
export function cardsWithSymbol(id: DeckId): number[][] {
  let out = byCardCache.get(id);
  if (!out) {
    const cards = deckCards(id);
    out = Array.from({ length: cards.length }, () => [] as number[]);
    cards.forEach((card, i) => card.forEach((s) => out![s].push(i)));
    byCardCache.set(id, out);
  }
  return out;
}
