import { rng, shuffle } from './rng.ts';

export interface Placed {
  symbol: number;
  /** centre, in a unit card of radius 1 centred on the origin */
  x: number;
  y: number;
  /** radius of the symbol's bounding circle */
  r: number;
  /** degrees */
  rot: number;
}

/** How far symbol sizes are allowed to vary: 0 = all alike, 1 = wild. */
export type Chaos = number;

/**
 * Scatters a card's symbols inside the unit disc with no overlaps, varying size
 * and rotation. Deterministic for a given (card, seed), so a card looks the same
 * every time it is drawn in one game.
 */
export function layoutCard(symbols: readonly number[], seed: number, chaos: Chaos): Placed[] {
  const random = rng(seed);
  const n = symbols.length;
  const order = shuffle(symbols.slice(), random);
  // Target area coverage of the disc: denser for fewer symbols.
  const coverage = n <= 8 ? 0.6 : n <= 10 ? 0.57 : 0.54;
  const pad = 0.02;
  const edge = 0.04;

  for (let scale = 1; scale > 0.3; scale *= 0.95) {
    // Relative sizes, then normalise so the summed area hits the coverage target.
    const weights = order.map(() => 1 - chaos * 0.55 * random());
    const areaSum = weights.reduce((s, w) => s + w * w, 0);
    const k = Math.sqrt(coverage / areaSum) * scale;
    const radii = weights.map((w) => w * k);
    const idx = radii.map((_, i) => i).sort((a, b) => radii[b] - radii[a]);

    const placed: Placed[] = [];
    let ok = true;
    for (const i of idx) {
      const r = radii[i];
      const maxDist = 1 - edge - r;
      let done = false;
      for (let attempt = 0; attempt < 400 && !done; attempt++) {
        const ang = random() * Math.PI * 2;
        const dist = Math.sqrt(random()) * maxDist;
        const x = Math.cos(ang) * dist;
        const y = Math.sin(ang) * dist;
        if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + pad)) {
          placed.push({ symbol: order[i], x, y, r, rot: Math.round(random() * 360) });
          done = true;
        }
      }
      if (!done) {
        ok = false;
        break;
      }
    }
    if (ok) return placed;
  }
  throw new Error('Could not lay out card');
}

/** How much symbol sizes vary on each deck: bigger decks are messier. */
export const CHAOS = { easy: 0.3, classic: 0.5, mega: 0.75, insane: 1 } as const;

/** The layout seed for one card in one game, so every player sees the same card the same way. */
export const cardSeed = (gameSeed: number, card: number) => (gameSeed ^ Math.imul(card + 1, 2654435761)) >>> 0;
