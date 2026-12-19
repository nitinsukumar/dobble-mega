import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, claim, tick, targetFor, cardSymbols, COUNTDOWN_MS, REVEAL_MS, type GameConfig } from './game.ts';
import { planBotMove } from './bots.ts';
import { SYMBOL_SET } from './symbols.ts';
import { buildCoach, roundFeatures, type RoundRow } from './coach.ts';
import { rng } from './rng.ts';
import { deckCards } from './deck.ts';

const cfg = (over: Partial<GameConfig> = {}): GameConfig => ({
  mode: 'rush', deck: 'mega', modifiers: { mono: false, spin: false }, rounds: 10, sprintMs: 60000, seed: 7, ...over,
});

test('each finished round is logged for every player, with wrong taps', () => {
  const g = createGame(cfg(), [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], 0);
  tick(g, COUNTDOWN_MS);
  const bTarget = targetFor(g, 'b');
  const bWrong = cardSymbols(g, g.players[1].card).find((s) => s !== bTarget)!;
  claim(g, 'b', bWrong, 1, COUNTDOWN_MS + 300);
  const aTarget = targetFor(g, 'a');
  claim(g, 'a', aTarget, 1, COUNTDOWN_MS + 900, 850);
  assert.equal(g.log.length, 2);
  const a = g.log.find((e) => e.playerId === 'a')!;
  const b = g.log.find((e) => e.playerId === 'b')!;
  assert.deepEqual([a.won, a.target, a.ms], [true, aTarget, 850], 'client-measured time is used');
  assert.deepEqual([b.won, b.target, b.wrong], [false, bTarget, [bWrong]]);
  assert.deepEqual(g.players[1].roundWrong, [], 'wrong taps reset for the next round');
});

test('training steers matches toward focus symbols and stops after its rounds', () => {
  const focus = [3, 17, 42, 60, 88];
  const g = createGame(cfg({ mode: 'training', rounds: 40, focus }), [{ id: 'you', name: 'You' }], 0);
  let t = COUNTDOWN_MS;
  tick(g, t);
  let hits = 0;
  for (let i = 0; i < 40; i++) {
    const target = targetFor(g, 'you');
    if (focus.includes(target)) hits++;
    t += 500;
    assert.equal(claim(g, 'you', target, g.round, t).kind, 'win');
    t += REVEAL_MS;
    tick(g, t);
  }
  assert.equal(g.phase, 'over');
  const targets = g.log.map((e) => e.target);
  for (let i = 1; i < targets.length; i++) assert.notEqual(targets[i], targets[i - 1], 'never the same symbol twice running');
  const most = Math.max(...focus.map((f) => targets.filter((t) => t === f).length));
  assert.ok(most <= 14, `one symbol took ${most} of 40 rounds`);
  // A random pair hits one of 5 symbols out of 91 about 5% of the time.
  assert.ok(hits >= 20, `only ${hits} of 40 matches were focus symbols`);
});

for (const seed of [1, 2, 3]) {
  test(`adaptive bots settle near a fair share against a steady player (seed ${seed})`, () => {
    const g = createGame(cfg({ rounds: 0, adaptiveBaseMs: 3000, seed }), [
      { id: 'you', name: 'You' },
      { id: 'b1', name: 'B1', bot: 'adaptive' },
      { id: 'b2', name: 'B2', bot: 'adaptive' },
    ], 0);
    const random = rng(seed * 99);
    let t = COUNTDOWN_MS;
    tick(g, t);
    const results: boolean[] = [];
    while (g.phase !== 'over') {
      // the human finds it in ~2 s (log-normal)
      const gauss = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
      const human = { id: 'you', at: t + 2000 * Math.exp(0.25 * gauss), symbol: targetFor(g, 'you') };
      const bots = ['b1', 'b2'].map((id) => ({ id, ...planBotMove(g, id, t, random) }));
      const first = [human, ...bots].filter((m) => m.symbol === targetFor(g, m.id)).sort((a, b) => a.at - b.at)[0];
      if (!first) break;
      claim(g, first.id, first.symbol, g.round, first.at);
      results.push(first.id === 'you');
      t = first.at + REVEAL_MS;
      tick(g, t);
    }
    const late = results.slice(20);
    const share = late.filter(Boolean).length / late.length;
    // target is 1.2 / 3 = 0.4
    assert.ok(share > 0.2 && share < 0.62, `human won ${(share * 100).toFixed(0)}% after settling`);
    assert.ok(g.botMult < 0.9, "bots sped up from a slow start");
  });
}

function rows(spec: { target: number; ms: number; n: number }[], deck: 'mega' = 'mega'): RoundRow[] {
  let gameId = 1;
  return spec.flatMap((s) =>
    Array.from({ length: s.n }, (_, i) => ({
      gameId: gameId + Math.floor(i / 10), deck, mode: 'sprint', target: s.target, won: true, ms: s.ms, wrong: [], sizeRel: 1, edge: 0.5, symset: SYMBOL_SET,
    })),
  );
}

test('one slow round does not make a symbol weak; a consistent pattern does', () => {
  const base = rows([{ target: 1, ms: 2000, n: 30 }, { target: 2, ms: 2000, n: 30 }, { target: 3, ms: 2000, n: 30 }]);
  const once = buildCoach([...base, ...rows([{ target: 9, ms: 9000, n: 1 }])]);
  assert.equal(once.weakest.find((w) => w.symbol === 9), undefined);
  const often = buildCoach([...base, ...rows([{ target: 9, ms: 3500, n: 8 }])]);
  const w = often.weakest.find((x) => x.symbol === 9);
  assert.ok(w && w.slower > 0.2, 'a symbol slow 8 times running shows up');
  assert.equal(often.focus[0], 9);
  assert.equal(often.pace.mega, 2000);
});

test('rush rounds count for pace and confusions, but not for speed scores', () => {
  const r = rows([{ target: 1, ms: 2000, n: 20 }]).map((x) => ({ ...x, mode: 'rush', wrong: [5] }));
  const c = buildCoach(r);
  assert.equal(c.speedRounds, 0);
  assert.equal(c.pace.mega, 2000);
  assert.deepEqual(c.confusions[0], { target: 1, tapped: 5, count: 20 });
});

test('round features place the target on both cards', () => {
  const cards = deckCards('mega');
  const f = roundFeatures('mega', 123, 0, 1, cards[0].find((s) => cards[1].includes(s))!);
  assert.ok(f.sizeRel > 0.3 && f.sizeRel < 2);
  assert.ok(f.edge >= 0 && f.edge <= 1);
});

test('buckets and trend balance around usual, even with a few very slow rounds', () => {
  const r = [...rows([{ target: 1, ms: 300, n: 40 }]), ...rows([{ target: 2, ms: 1500, n: 10 }])].map((x, i) => ({ ...x, gameId: 1 + (i % 4), sizeRel: i % 2 ? 0.7 : 1.3 }));
  const c = buildCoach(r);
  const signs = c.size.filter((b) => b.n).map((b) => Math.sign(b.slower));
  assert.ok(signs.includes(-1) || signs.every((x) => x === 0), 'not every bucket can be slower than usual');
  const t = c.trend.map((p) => p.slower);
  assert.ok(Math.min(...t) < 0.2 && Math.max(...t) > -0.2);
});

test('old-set rounds feed pace, trend and counts but not symbol or layout advice', () => {
  const OLD = 1;
  const mk = (symset: number, target: number, ms: number, n: number) =>
    rows([{ target, ms, n }]).map((r) => ({ ...r, symset, wrong: [5] }));
  // Symbol 9 looks very slow, but only in the old set; symbol 1 is steady in the current set.
  const hist = [...mk(OLD, 9, 6000, 30), ...mk(OLD, 1, 2000, 30), ...mk(SYMBOL_SET, 1, 2000, 30), ...mk(SYMBOL_SET, 2, 2000, 30)];
  const c = buildCoach(hist);
  assert.equal(c.rounds, 120);
  assert.equal(c.speedRounds, 120);
  assert.ok(c.pace.mega, 'pace uses every row');
  assert.ok(c.trend.length > 0, 'trend uses every row');
  assert.equal(c.weakest.find((w) => w.symbol === 9), undefined);
  assert.equal(c.strongest.find((w) => w.symbol === 9), undefined);
  assert.ok(!c.focus.includes(9));
  assert.ok(c.confusions.every((x) => x.target !== 9), 'old-set confusions dropped');
  assert.equal(c.size.reduce((a, b) => a + b.n, 0), 60, 'buckets count current-set rows only');
  assert.equal(c.position.reduce((a, b) => a + b.n, 0), 60);
});

test('an all-old-set history gives empty symbol lists and empty buckets', () => {
  const old = rows([{ target: 1, ms: 2000, n: 40 }, { target: 2, ms: 3000, n: 40 }]).map((r) => ({ ...r, symset: 1, wrong: [4] }));
  const c = buildCoach(old);
  assert.deepEqual(c.weakest, []);
  assert.deepEqual(c.strongest, []);
  assert.deepEqual(c.confusions, []);
  assert.deepEqual(c.focus, []);
  assert.ok(c.size.every((b) => b.n === 0) && c.position.every((b) => b.n === 0));
  assert.equal(c.rounds, 80);
  assert.equal(c.speedRounds, 80);
});
