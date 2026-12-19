import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, claim, tick, useFreeze, targetFor, standings, cardSymbols,
  COUNTDOWN_MS, REVEAL_MS, WRONG_LOCK_MS, WRONG_PENALTY_MS, FREEZE_MS, SPRINT_STREAK_BONUS_MS,
  type GameConfig, type PlayerInit,
} from './game.ts';
import { layoutCard } from './layout.ts';
import { deckCards, DECK_IDS } from './deck.ts';

const base: GameConfig = { mode: 'rush', deck: 'mega', modifiers: { mono: false, spin: false }, rounds: 5, sprintMs: 60000, seed: 42 };
const two = [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bo' }];

function started(config = base, players: PlayerInit[] = two) {
  const g = createGame(config, players, 0);
  tick(g, COUNTDOWN_MS);
  assert.equal(g.phase, 'playing');
  return g;
}

test('every player holds a different card and none is the centre', () => {
  const g = createGame(base, [...two, { id: 'c', name: 'Cy' }], 0);
  const held = g.players.map((p) => p.card);
  assert.equal(new Set([...held, g.center]).size, 4);
});

test('a correct tap wins the centre card, which becomes the new held card', () => {
  const g = started();
  const center = g.center;
  const res = claim(g, 'a', targetFor(g, 'a'), 1, COUNTDOWN_MS + 1200);
  assert.equal(res.kind, 'win');
  assert.equal(g.players[0].score, 1);
  assert.equal(g.players[0].card, center);
  assert.equal(g.phase, 'reveal');
  // a second tap in the same round is too late
  assert.equal(claim(g, 'b', targetFor(g, 'b'), 1, COUNTDOWN_MS + 1250).kind, 'ignored');
  tick(g, COUNTDOWN_MS + 1200 + REVEAL_MS);
  assert.equal(g.phase, 'playing');
  assert.equal(g.round, 2);
  assert.notEqual(g.center, center);
});

test('a wrong tap locks the player out, then they can play again', () => {
  const g = started();
  const target = targetFor(g, 'a');
  const wrong = cardSymbols(g, g.players[0].card).find((s) => s !== target)!;
  const t = COUNTDOWN_MS + 500;
  assert.equal(claim(g, 'a', wrong, 1, t).kind, 'wrong');
  assert.deepEqual(claim(g, 'a', target, 1, t + 100), { kind: 'ignored', reason: 'locked' });
  assert.equal(claim(g, 'a', target, 1, t + WRONG_LOCK_MS).kind, 'win');
});

test('three wins in a row earn a freeze, which stops opponents briefly', () => {
  const g = started();
  let t = COUNTDOWN_MS;
  for (let i = 1; i <= 3; i++) {
    t += 1000;
    assert.equal(claim(g, 'a', targetFor(g, 'a'), g.round, t).kind, 'win');
    t += REVEAL_MS;
    tick(g, t);
  }
  assert.equal(g.players[0].freezes, 1);
  assert.ok(useFreeze(g, 'a', t));
  assert.deepEqual(claim(g, 'b', targetFor(g, 'b'), g.round, t + 100), { kind: 'ignored', reason: 'frozen' });
  assert.equal(claim(g, 'b', targetFor(g, 'b'), g.round, t + FREEZE_MS).kind, 'win');
  assert.equal(g.players[0].streak, 0, 'opponent winning breaks the streak');
});

test('rush ends after the chosen number of rounds and ranks by score', () => {
  const g = started();
  let t = COUNTDOWN_MS;
  for (let r = 1; r <= 5; r++) {
    t += 800;
    const who = r === 3 ? 'b' : 'a';
    claim(g, who, targetFor(g, who), g.round, t);
    t += REVEAL_MS;
    tick(g, t);
  }
  assert.equal(g.phase, 'over');
  const s = standings(g);
  assert.equal(s[0].id, 'a');
  assert.equal(s[0].score, 4);
  assert.equal(s[1].score, 1);
});

test('sprint: streaks add time and the clock ends the game', () => {
  const g = started({ ...base, mode: 'sprint', sprintMs: 10000 }, [{ id: 'a', name: 'Ada' }]);
  const endsAt = g.endsAt;
  let t = COUNTDOWN_MS;
  for (let i = 0; i < 3; i++) {
    t += 500;
    claim(g, 'a', targetFor(g, 'a'), g.round, t);
    t += REVEAL_MS;
    tick(g, t);
  }
  assert.equal(g.endsAt, endsAt + SPRINT_STREAK_BONUS_MS);
  tick(g, g.endsAt);
  assert.equal(g.phase, 'over');
});

test('every card of every deck lays out without overlaps', () => {
  for (const id of DECK_IDS) {
    deckCards(id).forEach((card, i) => {
      const placed = layoutCard(card, i * 7919 + 1, id === 'insane' ? 1 : 0.6);
      assert.equal(placed.length, card.length);
      for (const p of placed) assert.ok(Math.hypot(p.x, p.y) + p.r <= 1.0001);
      for (let a = 0; a < placed.length; a++)
        for (let b = a + 1; b < placed.length; b++)
          assert.ok(Math.hypot(placed[a].x - placed[b].x, placed[a].y - placed[b].y) >= placed[a].r + placed[b].r);
    });
  }
});

// --- a wrong tap costs one second (Sprint, solo only) ---

const sprintCfg: GameConfig = { ...base, mode: 'sprint', sprintMs: 30_000 };
const wrongFor = (g: ReturnType<typeof started>, id: string) => {
  const p = g.players.find((x) => x.id === id)!;
  return cardSymbols(g, p.card).find((s) => s !== targetFor(g, id))!;
};

test('the wrong-tap penalty and every lock are one second', () => {
  assert.equal(WRONG_PENALTY_MS, 1000);
  assert.equal(WRONG_LOCK_MS, WRONG_PENALTY_MS);
});

test('solo Sprint: a wrong tap takes one second off the clock', () => {
  const g = started(sprintCfg, [{ id: 'a', name: 'Ada' }]);
  const now = COUNTDOWN_MS + 5000;
  g.endsAt = now + 30_000;
  const res = claim(g, 'a', wrongFor(g, 'a'), 1, now);
  assert.deepEqual(res, { kind: 'wrong', lockMs: 1000, penaltyMs: 1000 });
  assert.equal(g.endsAt, now + 29_000);
});

test('solo Sprint with bots still counts as solo', () => {
  const g = started(sprintCfg, [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bot', bot: 'normal' }]);
  const now = COUNTDOWN_MS + 5000;
  g.endsAt = now + 30_000;
  const res = claim(g, 'a', wrongFor(g, 'a'), 1, now);
  assert.equal(res.kind === 'wrong' && res.penaltyMs, 1000);
  assert.equal(g.endsAt, now + 29_000);
});

test('solo Sprint with under a second left: clock hits zero and the next tick ends the game', () => {
  const g = started(sprintCfg, [{ id: 'a', name: 'Ada' }]);
  const now = COUNTDOWN_MS + 5000;
  g.endsAt = now + 400;
  const res = claim(g, 'a', wrongFor(g, 'a'), 1, now);
  assert.deepEqual(res, { kind: 'wrong', lockMs: 1000, penaltyMs: 400 });
  assert.equal(g.endsAt, now);
  tick(g, now);
  assert.equal(g.phase, 'over');
});

test('multiplayer Sprint: the shared clock is never reduced', () => {
  const g = started(sprintCfg, two);
  const now = COUNTDOWN_MS + 5000;
  g.endsAt = now + 30_000;
  const res = claim(g, 'a', wrongFor(g, 'a'), 1, now);
  assert.deepEqual(res, { kind: 'wrong', lockMs: 1000, penaltyMs: 0 });
  assert.equal(g.endsAt, now + 30_000);
});

test('Rush and Training: a wrong tap locks for a second and takes no time', () => {
  for (const mode of ['rush', 'training'] as const) {
    const g = started({ ...base, mode }, [{ id: 'a', name: 'Ada' }]);
    const res = claim(g, 'a', wrongFor(g, 'a'), 1, COUNTDOWN_MS + 500);
    assert.deepEqual(res, { kind: 'wrong', lockMs: 1000, penaltyMs: 0 }, mode);
    assert.equal(g.endsAt, 0, mode);
  }
});

test('a wrong tap in the countdown or the reveal pause costs nothing', () => {
  const g = createGame(sprintCfg, [{ id: 'a', name: 'Ada' }], 0);
  const ends = g.endsAt;
  const w = wrongFor(g as ReturnType<typeof started>, 'a');
  assert.equal(claim(g, 'a', w, 1, 1000).kind, 'ignored');
  assert.equal(g.endsAt, ends);
  tick(g, COUNTDOWN_MS);
  const t = COUNTDOWN_MS + 1000;
  assert.equal(claim(g, 'a', targetFor(g, 'a'), 1, t).kind, 'win');
  const endsAfterWin = g.endsAt;
  assert.equal(g.phase, 'reveal');
  assert.equal(claim(g, 'a', w, 1, t + 100).kind, 'ignored');
  assert.equal(g.endsAt, endsAfterWin);
});
