import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error The kit's reference engine is plain JavaScript, kept unchanged.
import * as ref from '../bellwether-kit/reference/physics.js';
import { newGame, startingState, step, PHYSICS_VERSION, type State } from './bellwether-physics.ts';
import {
  ATTEMPT_TICKS, DAILY_EPOCH, PACK_VERSION, advance, chooseSlideDirection, command, decoyBell, dailyOrder, dailyPuzzle, dayNumber, newAttempt, parsePack,
  playInputs, playRecipe, recipeInputs, ticksForMs, validInputs, variants, waitTick, windAt, type Puzzle,
} from './bellwether.ts';

import { STORM_TOWERS } from './bellwether-storm.ts';

const pack = parsePack(JSON.parse(readFileSync(new URL('../bellwether-kit/puzzles/towers.json', import.meta.url), 'utf8')));
const byId = (id: string) => pack.puzzles.find((p) => p.id === id)!;

test('versions are the ones the pack was built for', () => {
  assert.equal(PACK_VERSION, 1);
  assert.equal(PHYSICS_VERSION, 1);
  assert.equal(pack.puzzles.length, 600);
});

test('the production engine matches the reference physics bit for bit', () => {
  let seed = 7;
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0), seed / 4294967296);
  for (let run = 0; run < 40; run++) {
    const p = pack.puzzles[Math.floor(random() * pack.puzzles.length)];
    const ours: State = startingState(p);
    const theirs = ref.newGame();
    theirs.x = theirs.target = ours.x;
    p.anchors.forEach(([x, y], i) => Object.assign(theirs.bells[i], { x, y }));
    const a: number[] = [], b: number[] = [];
    let target = ours.x;
    for (let t = 0; t < 1500; t++) {
      if (t % 7 === 0) target = 86 + random() * 150;
      ours.target = theirs.target = target;
      step(ours, (i) => a.push(t * 10 + i));
      ref.step(theirs, (i: number) => b.push(t * 10 + i));
    }
    assert.deepEqual(ours, theirs);
    assert.deepEqual(a, b);
  }
  assert.deepEqual(newGame(), ref.newGame());
});

const traceOf = (p: Puzzle, a: ReturnType<typeof playRecipe>) => a.strikes.slice(0, p.goal.length).map(({ note, travel, tick }) => ({ note, travel, tick }));

test('every reference swipe wins with its exact trace, every variant wins, every supplied miss misses', () => {
  let wins = 0, misses = 0;
  for (const p of pack.puzzles) {
    const a = playRecipe(p, p.solution);
    assert.equal(a.status, 'won', `${p.id} nominal`);
    assert.deepEqual(traceOf(p, a), p.solution.trace, `${p.id} trace`);
    assert.equal(a.solveTick, p.solution.trace.at(-1)!.tick, `${p.id} solve tick`);
    wins++;
    for (const [r, s] of variants(p)) {
      assert.equal(playRecipe(p, r, s).status, 'won', `${p.id} ${JSON.stringify([r, s])}`);
      wins++;
    }
    assert.notEqual(playRecipe(p, p.exampleMiss).status, 'won', `${p.id} miss`);
    misses++;
  }
  assert.equal(wins, 6000);
  assert.equal(misses, 600);
});

test('the two tutorial towers share geometry and reverse the notes', () => {
  const [e, m] = [byId('E001'), byId('M001')];
  assert.deepEqual(e.anchors, [[44, 181], [183, 160], [320, 169]]);
  assert.deepEqual(m.anchors, e.anchors);
  assert.equal(e.startPct, 0);
  assert.equal(m.startPct, 0);
  // A full rightward slide in about half a second rings E then G ...
  const quick = playRecipe(e, { endPct: 100, ms: 500 });
  assert.deepEqual(quick.strikes.map((s) => s.note), ['E', 'G']);
  assert.equal(quick.status, 'won');
  // ... and the same slide over 1.1 seconds rings G on the way out and E coming back.
  const slow = playRecipe(m, { endPct: 100, ms: 1100 });
  assert.deepEqual(slow.strikes.slice(0, 2).map((s) => [s.note, s.travel]), [['G', 'out'], ['E', 'back']]);
  assert.equal(slow.status, 'won');
  // Each tower's slide misses the other's phrase.
  assert.equal(playRecipe(m, { endPct: 100, ms: 500 }).status, 'missed');
  assert.equal(playRecipe(e, { endPct: 100, ms: 1100 }).status, 'missed');
});

test('a reversal ends the slide and misses; an attempt times out after six seconds', () => {
  const p = byId('E001');
  const rev = playInputs(p, [[0, 86], [10, 150], [20, 140]]);
  assert.equal(rev.status, 'missed');
  assert.equal(rev.reason, 'reversed');
  // A little jitter back is fine.
  const jitter = newAttempt(p);
  command(jitter, 150);
  command(jitter, 147);
  assert.equal(jitter.status, 'live');
  // A nudge that rings nothing runs out of time.
  const idle = playInputs(p, [[0, 86], [1, 90]]);
  assert.equal(idle.status, 'missed');
  assert.equal(idle.reason, 'time');
  assert.equal(idle.tick, ATTEMPT_TICKS);
});

test('a wrong first note misses at once and later contacts cannot undo a win', () => {
  const e = byId('E001');
  const wrong = playRecipe({ ...e, goal: [{ note: 'G', travel: 'either' }, { note: 'E', travel: 'either' }] }, { endPct: 100, ms: 500 });
  assert.equal(wrong.status, 'missed');
  assert.equal(wrong.reason, 'wrong-note');
  const a = newAttempt(e);
  for (const [t, x] of recipeInputs(e, e.solution)) {
    while (a.tick < t) advance(a);
    command(a, x);
  }
  while (a.tick < ATTEMPT_TICKS) advance(a);
  assert.equal(a.status, 'won');
  assert.equal(a.solveTick, 238);
});

test('input validation', () => {
  assert.ok(validInputs([[0, 86], [3, 90.5]]));
  assert.ok(!validInputs([]));
  assert.ok(!validInputs([[1, 86]]));
  assert.ok(!validInputs([[0, 86], [0, 90]]));
  assert.ok(!validInputs([[0, 86], [5, 300]]));
  assert.ok(!validInputs([[0, 86], [ATTEMPT_TICKS, 90]]));
  assert.ok(!validInputs([[0, Number.NaN]]));
  assert.ok(!validInputs('x'));
});

test('the daily calendar is frozen', () => {
  assert.equal(DAILY_EPOCH, '2026-12-19');
  assert.equal(dayNumber('2026-12-19'), 0);
  assert.equal(dayNumber('2027-01-01'), 13);
  const ids = dailyOrder(pack);
  assert.equal(ids.length, 598);
  assert.equal(new Set(ids).size, 598);
  assert.ok(!ids.includes('E001') && !ids.includes('M001'));
  // Pinned: changing the seed, the pack order or the shuffle breaks this on purpose.
  assert.deepEqual(ids.slice(0, 8), PINNED);
  assert.equal(dailyPuzzle(pack, '2026-12-19').puzzle.id, PINNED[0]);
  assert.equal(dailyPuzzle(pack, '2026-12-20').puzzle.id, PINNED[1]);
  assert.equal(dailyPuzzle(pack, '2028-08-08').puzzle.id, ids[dayNumber('2028-08-08') % 598]);
});
const PINNED = ['E160', 'E112', 'E163', 'M061', 'E233', 'M189', 'H058', 'E147'];

test('storm solutions ring all four bells and tolerate pointer timing variation', () => {
  for (const p of STORM_TOWERS.filter((tower) => !decoyBell(tower))) {
    const a = playRecipe(p, p.solution);
    assert.equal(a.status, 'won', p.id);
    assert.deepEqual(traceOf(p, a), p.solution.trace, p.id);
    assert.equal(new Set(a.strikes.map((strike) => strike.note)).size, 4, p.id);

    for (const [r, sample] of variants(p)) {
      assert.equal(playRecipe(p, { ...r, waitMs: p.solution.waitMs }, sample).status, 'won', p.id);
    }
    for (const holdOffset of [-70, 70]) {
      assert.equal(playRecipe(p, { ...p.solution, waitMs: p.solution.waitMs + holdOffset }).status, 'won', p.id);
    }
    assert.equal(playRecipe(p, p.exampleMiss).status, 'missed', `${p.id} immediate release`);
    for (const ms of [220, 450, 700, 1050, 1450]) {
      const endPct = p.startPct === 0 ? 100 : 0;
      assert.equal(playRecipe(p, { endPct, ms, waitMs: p.solution.waitMs }).status, 'missed', `${p.id} full slide in ${ms} ms`);
    }
    if (p.conditions.breeze || p.conditions.gust) {
      const still = { ...p, conditions: { ...p.conditions, breeze: 0, gust: 0 } };
      assert.equal(playRecipe(still, p.solution).status, 'missed', `${p.id} without wind`);
    }
  }
});

test('holding the handle advances storm physics without scoring or spending attempt ticks', () => {
  const p = STORM_TOWERS[4];
  const a = newAttempt(p);
  const initial = a.sim.angle;
  for (let i = 0; i < ticksForMs(2300); i++) waitTick(a);
  assert.equal(a.status, 'ready');
  assert.equal(a.tick, 0);
  assert.deepEqual(a.strikes, []);
  assert.notEqual(a.sim.angle, initial);
  assert.ok(windAt(p.conditions, 0.5) > 0 && windAt(p.conditions, 1.5) < 0);

  const classic = newAttempt(byId('E001'));
  waitTick(classic);
  assert.equal(classic.sim.time, 0);
  assert.equal(classic.waitTicks, 0);
});

test('five-bell challenges require four strikes and reject a decoy before the phrase ends', () => {
  const challenges = STORM_TOWERS.filter((tower) => decoyBell(tower));
  const directions = new Set<number>();
  assert.ok(challenges.length > 0);
  for (const p of challenges) {
    const a = playRecipe(p, p.solution);
    assert.equal(a.status, 'won', p.id);
    assert.deepEqual(traceOf(p, a), p.solution.trace, p.id);
    assert.equal(a.sim.bells.length, 5, p.id);
    assert.equal(a.strikes.length, 4, p.id);

    const miss = playRecipe(p, p.exampleMiss);
    assert.equal(miss.status, 'missed', p.id);
    assert.equal(miss.reason, 'wrong-note', p.id);
    assert.equal(miss.strikes.at(-1)?.note, decoyBell(p), p.id);
    for (const [r, sampling] of variants(p)) {
      assert.equal(playRecipe(p, { ...r, waitMs: p.solution.waitMs }, sampling).status, 'won', p.id);
    }
    if (chooseSlideDirection(p)) {
      directions.add(a.dir);
      const opposite = { ...p.solution, endPct: 100 - p.solution.endPct };
      assert.equal(playRecipe(p, opposite).status, 'missed', `${p.id} wrong side`);
    }
  }
  assert.deepEqual(directions, new Set([-1, 1]));
});
