/**
 * Coaching maths: turns a player's recorded rounds into what they're slow at.
 *
 * Speed is compared as log(time) minus the player's mean log(time) on that
 * deck (bigger cards are slower for everyone). Per-symbol scores are shrunk
 * toward zero, sum / (n + PRIOR), so one slow round doesn't brand a symbol weak.
 * Only Sprint and Training rounds the player won count toward speed: in Rush you
 * only learn your time when you win, which would make hard symbols look easy.
 */
import { deckCards, type DeckId } from './deck.ts';
import { SYMBOL_SET } from './symbols.ts';
import { layoutCard, CHAOS, cardSeed } from './layout.ts';

export const PRIOR = 5;
export const MIN_SAMPLES = 3;
/** current-set speed rounds a deck needs before symbol and layout advice covers it */
export const MIN_DECK_ROUNDS = 20;
/** rounds needed before the coach has much to say */
export const COACH_READY_ROUNDS = 60;

export interface RoundRow {
  gameId: number;
  deck: DeckId;
  mode: string;
  target: number;
  won: boolean;
  ms: number;
  wrong: number[];
  /** target's size relative to the other symbols on its cards (1 = typical), smaller of the two cards */
  sizeRel: number;
  /** target's distance from the card centre (0 centre, 1 rim), larger of the two cards */
  edge: number;
  /** which symbol set the round was played with; older sets' symbols and layouts don't carry over */
  symset: number;
}

/** Where the target sat on the two cards, recomputed from the game seed. */
export function roundFeatures(deck: DeckId, seed: number, held: number, center: number, target: number) {
  const cards = deckCards(deck);
  const one = (card: number) => {
    const placed = layoutCard(cards[card], cardSeed(seed, card), CHAOS[deck]);
    const mean = placed.reduce((s, p) => s + p.r, 0) / placed.length;
    const t = placed.find((p) => p.symbol === target)!;
    return { size: t.r / mean, edge: Math.hypot(t.x, t.y) / (1 - t.r) };
  };
  const a = one(held);
  const b = one(center);
  return { sizeRel: Math.min(a.size, b.size), edge: Math.min(1, Math.max(a.edge, b.edge)) };
}

export interface SymbolScore {
  symbol: number;
  /** smoothed, as a fraction: 0.2 = about 20% slower than your usual */
  slower: number;
  n: number;
  avgMs: number;
}

export interface Bucket {
  key: string;
  label: string;
  slower: number;
  n: number;
}

export interface Coach {
  rounds: number;
  speedRounds: number;
  /** speed rounds on the current symbol set: what the symbol and layout advice is built from */
  currentSpeedRounds: number;
  ready: boolean;
  /** median ms to find a match, per deck, from rounds you won */
  pace: Partial<Record<DeckId, number>>;
  weakest: SymbolScore[];
  strongest: SymbolScore[];
  size: Bucket[];
  position: Bucket[];
  confusions: { target: number; tapped: number; count: number }[];
  /** per recent game, oldest first: how far off your usual speed (negative is faster) */
  trend: { gameId: number; slower: number }[];
  /** symbols to drill, weakest first */
  focus: number[];
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const shrink = (sum: number, n: number) => sum / (n + PRIOR);
const asFraction = (logDiff: number) => Math.exp(logDiff) - 1;

export function buildCoach(rows: RoundRow[]): Coach {
  const speed = rows.filter((r) => r.won && r.ms >= 150 && r.ms <= 30_000 && (r.mode === 'sprint' || r.mode === 'training' || r.mode === 'daily'));

  // Per-deck baselines.
  const byDeck = new Map<DeckId, number[]>();
  for (const r of rows) {
    if (!r.won || r.ms < 150 || r.ms > 30_000) continue;
    const list = byDeck.get(r.deck) ?? [];
    list.push(r.ms);
    byDeck.set(r.deck, list);
  }
  const pace: Coach['pace'] = {};
  for (const [deck, list] of byDeck) if (list.length >= 5) pace[deck] = Math.round(median(list.slice(-200)));

  const baseOf = (list: RoundRow[]) => {
    const m = new Map<DeckId, number>();
    for (const deck of new Set(list.map((r) => r.deck))) {
      // Mean of log times, so faster and slower balance around "usual" even when
      // a handful of very slow rounds skew the distribution.
      const logs = list.filter((r) => r.deck === deck).map((r) => Math.log(r.ms));
      m.set(deck, logs.reduce((a, b) => a + b, 0) / logs.length);
    }
    return m;
  };
  const logBase = baseOf(speed);
  const resid = (r: RoundRow) => Math.log(r.ms) - logBase.get(r.deck)!;

  // Symbol- and layout-specific advice only trusts rounds from the current set, measured
  // against a baseline from those rounds alone (a new layout shifts everyone's speed).
  // A deck with too few current-set rounds gets no advice yet.
  const currentAll = speed.filter((r) => r.symset === SYMBOL_SET);
  const deckCount = new Map<DeckId, number>();
  for (const r of currentAll) deckCount.set(r.deck, (deckCount.get(r.deck) ?? 0) + 1);
  const current = currentAll.filter((r) => deckCount.get(r.deck)! >= MIN_DECK_ROUNDS);
  const curBase = baseOf(current);
  const curResid = (r: RoundRow) => Math.log(r.ms) - curBase.get(r.deck)!;

  // Per symbol.
  const sym = new Map<number, { sum: number; n: number; ms: number }>();
  for (const r of current) {
    const s = sym.get(r.target) ?? { sum: 0, n: 0, ms: 0 };
    s.sum += curResid(r);
    s.n++;
    s.ms += r.ms;
    sym.set(r.target, s);
  }
  const scored: SymbolScore[] = [...sym.entries()]
    .filter(([, s]) => s.n >= MIN_SAMPLES)
    .map(([symbol, s]) => ({ symbol, slower: asFraction(shrink(s.sum, s.n)), n: s.n, avgMs: Math.round(s.ms / s.n) }));
  const weakest = scored.filter((s) => s.slower > 0.05).sort((a, b) => b.slower - a.slower).slice(0, 8);
  const strongest = scored.filter((s) => s.slower < -0.05).sort((a, b) => a.slower - b.slower).slice(0, 8);

  const bucketize = (defs: { key: string; label: string; test: (r: RoundRow) => boolean }[]): Bucket[] =>
    defs.map((d) => {
      const rs = current.filter(d.test);
      const sum = rs.reduce((a, r) => a + curResid(r), 0);
      return { key: d.key, label: d.label, n: rs.length, slower: rs.length ? asFraction(shrink(sum, rs.length)) : 0 };
    });
  const size = bucketize([
    { key: 'small', label: 'Small symbols', test: (r) => r.sizeRel < 0.85 },
    { key: 'medium', label: 'Medium', test: (r) => r.sizeRel >= 0.85 && r.sizeRel <= 1.1 },
    { key: 'large', label: 'Large symbols', test: (r) => r.sizeRel > 1.1 },
  ]);
  const position = bucketize([
    { key: 'centre', label: 'Near the centre', test: (r) => r.edge < 0.45 },
    { key: 'middle', label: 'Middle ring', test: (r) => r.edge >= 0.45 && r.edge <= 0.8 },
    { key: 'rim', label: 'Near the rim', test: (r) => r.edge > 0.8 },
  ]);

  // Confusions come from every mode: a wrong tap is informative wherever it happens.
  const conf = new Map<string, { target: number; tapped: number; count: number }>();
  for (const r of rows.filter((x) => x.symset === SYMBOL_SET)) {
    for (const w of r.wrong) {
      const k = `${r.target}:${w}`;
      const c = conf.get(k) ?? { target: r.target, tapped: w, count: 0 };
      c.count++;
      conf.set(k, c);
    }
  }
  const confusions = [...conf.values()].filter((c) => c.count >= 2).sort((a, b) => b.count - a.count).slice(0, 5);

  // Trend: mean residual per game, last 20 games.
  const games = new Map<number, number[]>();
  for (const r of speed) {
    const g = games.get(r.gameId) ?? [];
    g.push(resid(r));
    games.set(r.gameId, g);
  }
  const trend = [...games.entries()]
    .filter(([, rs]) => rs.length >= 5)
    .sort((a, b) => a[0] - b[0])
    .slice(-20)
    .map(([gameId, rs]) => ({ gameId, slower: asFraction(rs.reduce((a, b) => a + b, 0) / rs.length) }));

  // Drill list: the weak symbols, then symbols you often mistake something for.
  const focus = [...weakest.map((w) => w.symbol)];
  for (const c of confusions) if (!focus.includes(c.target)) focus.push(c.target);

  return {
    rounds: rows.length,
    speedRounds: speed.length,
    currentSpeedRounds: currentAll.length,
    ready: currentAll.length >= COACH_READY_ROUNDS,
    pace,
    weakest,
    strongest,
    size,
    position,
    confusions,
    trend,
    focus: focus.slice(0, 12),
  };
}
