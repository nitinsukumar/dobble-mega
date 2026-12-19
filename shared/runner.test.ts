import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { GameRunner, type GameEvent } from './runner.ts';
import { createGame, targetFor, cardSymbols, COUNTDOWN_MS, type GameConfig, type PlayerInit } from './game.ts';

const cfg: GameConfig = { mode: 'sprint', deck: 'mega', modifiers: { mono: false, spin: false }, rounds: 5, sprintMs: 30_000, seed: 42 };

function setup(players: PlayerInit[]) {
  mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  const events: GameEvent[] = [];
  const runner = new GameRunner(createGame(cfg, players, 0), { now: () => now, onEvent: (e) => events.push(e) });
  const advance = (ms: number) => {
    now += ms;
    mock.timers.tick(ms);
  };
  runner.start();
  advance(COUNTDOWN_MS);
  return { runner, events, advance, at: () => now };
}

const wrongSymbol = (r: GameRunner, id: string) => {
  const g = r.state;
  return cardSymbols(g, g.players.find((p) => p.id === id)!.card).find((s) => s !== targetFor(g, id))!;
};

test('solo Sprint: a wrong tap moves the real deadline, and later taps do not score', () => {
  const { runner, events, advance, at } = setup([{ id: 'a', name: 'Ada' }]);
  assert.equal(runner.state.phase, 'playing');
  const start = at();
  advance(1000);
  const res = runner.claim('a', wrongSymbol(runner, 'a'), 1);
  assert.equal(res.kind === 'wrong' && res.penaltyMs, 1000);
  const wrongEvent = events.find((e) => e.t === 'wrong');
  assert.ok(wrongEvent && wrongEvent.t === 'wrong' && wrongEvent.penaltyMs === 1000 && wrongEvent.lockMs === 1000);
  assert.equal(runner.state.endsAt, start + 29_000);
  advance(27_999); // t = start + 28_999, just before the new deadline
  assert.equal(runner.state.phase, 'playing');
  advance(1); // new deadline: the timer fires there, not at the old one
  assert.equal(runner.state.phase, 'over');
  const score = runner.state.players[0].score;
  assert.equal(runner.claim('a', targetFor(runner.state, 'a'), runner.state.round).kind, 'ignored');
  assert.equal(runner.state.players[0].score, score);
  runner.stop();
  mock.timers.reset();
});

test('a claim arriving after the deadline finds the game over even before the timer fires', () => {
  const { runner, advance } = setup([{ id: 'a', name: 'Ada' }]);
  // move the clock past endsAt without letting timers run
  runner.state.endsAt = runner.state.roundStartedAt + 500;
  advance(0);
  const res = (() => {
    // simulate a late tap: clock jumps, the timer has not run yet
    (runner as unknown as { now: () => number }).now = () => runner.state.endsAt + 5;
    return runner.claim('a', targetFor(runner.state, 'a'), runner.state.round);
  })();
  assert.equal(res.kind, 'ignored');
  assert.equal(runner.state.phase, 'over');
  assert.equal(runner.state.players[0].score, 0);
  runner.stop();
  mock.timers.reset();
});

test('a human with bots is solo: the penalty moves the deadline for the runner too', () => {
  const { runner, advance, at } = setup([{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bot', bot: 'easy' }]);
  const start = at();
  advance(500);
  runner.claim('a', wrongSymbol(runner, 'a'), runner.state.round);
  assert.equal(runner.state.endsAt, start + 29_000);
  runner.stop();
  mock.timers.reset();
});
