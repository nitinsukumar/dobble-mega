import { rng, shuffle } from './rng.ts';
import { SYMBOL_RADII } from './symbols.ts';

export interface Placed {
  symbol: number;
  /** centre, in a unit card of radius 1 centred on the origin */
  x: number;
  y: number;
  /** collision radius: the radius of the glyph's visible content (`half` x its measured content radius) */
  r: number;
  /** half-side of the glyph's square drawing box, in the same unit-card space */
  half: number;
  /** degrees */
  rot: number;
}

/** How far symbol sizes are allowed to vary: 0 = all alike, 1 = wild. */
export type Chaos = number;

/** The previous random-scatter layout, kept as a last resort. Its circle radius is the content radius. */
function layoutScatter(symbols: readonly number[], seed: number, chaos: Chaos): Placed[] {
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
          placed.push({ symbol: order[i], x, y, r, half: r / SYMBOL_RADII[order[i]], rot: Math.round(random() * 360) });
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

const RINGS: Record<number, readonly [number, number]> = { 6: [1, 5], 8: [1, 7], 10: [3, 7], 12: [3, 9] };
const GAP = 0.06;
const EDGE = 0.05;

/**
 * Spreads a card's symbols evenly: an inner and an outer ring, jittered, then relaxed apart.
 * The largest glyph scale `k` that still keeps every pair clear is found by binary search, so
 * cards fill the disc without overlaps. Deterministic for a given (card, seed).
 */
export function layoutCard(symbols: readonly number[], seed: number, chaos: Chaos): Placed[] {
  const random = rng(seed ^ 0x9e3779b9);
  const n = symbols.length;
  const order = shuffle(symbols.slice(), random);
  const inner = RINGS[n]?.[0] ?? Math.max(1, Math.round(n / 4));
  const outer = n - inner;
  const a0 = random() * Math.PI * 2;
  const b0 = random() * Math.PI * 2;
  const base: [number, number][] = [];
  for (let i = 0; i < inner; i++) {
    const a = a0 + (i / inner) * Math.PI * 2;
    const rr = inner === 1 ? 0 : 0.27;
    base.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  for (let i = 0; i < outer; i++) {
    const b = b0 + (i / outer) * Math.PI * 2;
    base.push([Math.cos(b) * 0.64, Math.sin(b) * 0.64]);
  }
  const start = base.map(([x, y]): [number, number] => [x + (random() - 0.5) * 0.06, y + (random() - 0.5) * 0.06]);
  const w = order.map(() => 1 - chaos * 0.32 * random());
  const c = order.map((s) => SYMBOL_RADII[s]);
  const rot = order.map(() => Math.round(random() * 360));

  const relax = (k: number) => {
    const p = start.map((q): [number, number] => [q[0], q[1]]);
    const R = w.map((x, i) => x * k * c[i]);
    for (let it = 0; it < 90; it++) {
      let worst = 0;
      for (let a = 0; a < n; a++)
        for (let b = a + 1; b < n; b++) {
          let dx = p[b][0] - p[a][0];
          let dy = p[b][1] - p[a][1];
          const d = Math.hypot(dx, dy) || 1e-6;
          const need = R[a] + R[b] + GAP;
          if (d < need) {
            const m = (need - d) / 2;
            dx /= d;
            dy /= d;
            p[a][0] -= dx * m;
            p[a][1] -= dy * m;
            p[b][0] += dx * m;
            p[b][1] += dy * m;
            worst = Math.max(worst, need - d);
          }
        }
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(p[i][0], p[i][1]);
        const mx = 1 - EDGE - R[i];
        if (mx < 0) return null;
        if (d > mx) {
          p[i][0] *= mx / d;
          p[i][1] *= mx / d;
        }
      }
      if (worst < 1e-4 && it > 10) break;
    }
    // The edge clamp can push symbols back together, so check once more.
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        if (Math.hypot(p[b][0] - p[a][0], p[b][1] - p[a][1]) < R[a] + R[b] + GAP * 0.92) return null;
    return { p, R };
  };

  let lo = 0.05;
  let hi = 0.6;
  let best = relax(lo);
  for (let s = 0; s < 14; s++) {
    const mid = (lo + hi) / 2;
    const r = relax(mid);
    if (r) {
      best = r;
      lo = mid;
    } else hi = mid;
  }
  if (!best) return layoutScatter(symbols, seed, chaos);
  const done = best;
  return order.map((symbol, i) => ({
    symbol,
    x: done.p[i][0],
    y: done.p[i][1],
    r: done.R[i],
    half: done.R[i] / c[i],
    rot: rot[i],
  }));
}

/** How much symbol sizes vary on each deck: bigger decks are messier. */
export const CHAOS = { easy: 0.3, classic: 0.5, mega: 0.75, insane: 1 } as const;

/** The layout seed for one card in one game, so every player sees the same card the same way. */
export const cardSeed = (gameSeed: number, card: number) => (gameSeed ^ Math.imul(card + 1, 2654435761)) >>> 0;
