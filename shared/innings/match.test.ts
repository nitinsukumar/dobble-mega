import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fill, pickEleven, type Candidate } from './eleven.ts';
import { ballName, BOWLERS, bowl, bowlAt } from './bowling.ts';
import { illegal, menAt, planField, beyondRing } from './field.ts';
import { PITCHES } from './flight.ts';
import { ballsLeft, canBowl, declare, draw, followOn, giveBall, man, need, newMatch, now, openInnings, oversOf, record, sendIn, takeToss, team, waiting, type Kind, type Match, type Outcome, type Setup } from './match.ts';
import { faceUp, menFor, outcomeOf, review, runIn, sendDown } from './middle.ts';
import { conditions, decide, playOut, ringLimit, simulate, step } from './simulate.ts';
import { rng } from '../rng.ts';

const side = (name: string, kind: Kind = 'odi') => pickEleven(name, fill(name, 'England', 2012, kind, []), kind);
const setup = (kind: Kind, more: Partial<Setup> = {}): Setup => ({ kind, overs: { test: 90, odi: 50, t20: 20 }[kind], days: kind === 'test' ? 5 : 1, year: 2012, teams: [side('Reds', kind), side('Blues', kind)], ground: 'Here', pitch: 'true', sky: 'sun', home: 0, seed: 7, ...more });
const ready = (kind: Kind, more: Partial<Setup> = {}): Match => {
  const m = newMatch(setup(kind, more));
  takeToss(m, 'bat');
  openInnings(m);
  sendIn(m, waiting(m)[0]!.id);
  sendIn(m, waiting(m)[0]!.id);
  giveBall(m, team(m, now(m)!.side ? 0 : 1).players.at(-1)!.id);
  return m;
};
const hit = (runs: number, more: Partial<Outcome> = {}): Outcome => ({ runs, ...more });

test('a side is eleven different people with a keeper and five who can bowl', () => {
  const squad = fill('Yorkshire', 'England', 2004, 'test', []);
  const e = pickEleven('Yorkshire', squad, 'test');
  assert.equal(new Set(e.players.map((p) => p.id)).size, 11);
  assert.equal(new Set(squad.map((p) => p.name)).size, squad.length);
  assert.ok(e.players.some((p) => p.id === e.keeper) && e.players.some((p) => p.id === e.captain));
  assert.ok(e.players.filter((p) => p.style).length >= 5);
  assert.deepEqual(fill('Yorkshire', 'England', 2005, 'test', []).map((p) => p.id), squad.map((p) => p.id), 'the invented players are there next year too');
});

test('odd runs and the end of an over change the strike; extras are kept apart', () => {
  const m = ready('odi');
  const i = now(m)!;
  const [a, b] = [i.striker, i.partner];
  record(m, hit(1));
  assert.equal(i.striker, b);
  record(m, hit(0, { extra: 'wide' }));
  assert.equal(i.balls, 1);
  assert.equal(i.runs, 2);
  assert.equal(i.striker, b);
  record(m, hit(4, { boundary: true, extra: 'no-ball' }));
  assert.equal(i.runs, 7);
  assert.equal(i.bat[1]!.runs, 4);
  assert.equal(i.free, true);
  record(m, hit(0, { out: 'bowled' }));
  assert.equal(i.wickets, 0, 'not out off a free hit');
  assert.equal(i.free, false);
  record(m, hit(0, { extra: 'leg bye', extras: 1 }));
  assert.equal(i.striker, a);
  assert.equal(i.bowl[0]!.runs, 7, 'the bowler isn’t charged for leg byes');
  for (let n = 0; n < 3; n++) record(m, hit(0));
  assert.equal(i.bowler, null);
  assert.equal(i.striker, b);
  assert.equal(oversOf(i.balls), '1.0');
});

test('nobody bowls two overs running, or more than a fifth of a limited innings', () => {
  const m = ready('t20');
  const i = now(m)!;
  const [x, y] = team(m, i.side ? 0 : 1).players.filter((p) => p.style).map((p) => p.id) as [string, string];
  i.bowler = x;
  for (let o = 0; o < 8; o++) {
    for (let n = 0; n < 6; n++) record(m, hit(0));
    assert.equal(canBowl(m, o % 2 ? y : x), false);
    if (o < 7) giveBall(m, o % 2 ? x : y);
  }
  assert.equal(canBowl(m, x), false, 'four overs is all');
  assert.equal(i.bowl.find((b) => b.id === x)!.maidens, 4);
});

test('ten wickets end an innings and the target is one more', () => {
  const m = ready('odi');
  record(m, hit(6, { boundary: true }));
  for (let n = 0; n < 10; n++) {
    while (need(m).what !== 'ball') decide(m);
    record(m, hit(0, { out: 'bowled' }));
  }
  assert.equal(m.innings[0]!.why, 'all out');
  decide(m);
  assert.equal(now(m)!.target, 7);
  while (need(m).what !== 'ball') decide(m);
  record(m, hit(6, { boundary: true }));
  assert.equal(m.done, null);
  record(m, hit(1));
  assert.match(m.done!.text, /won by 10 wickets with 298 balls left/);
});

test('a big first-innings lead lets a captain make them bat again', () => {
  const m = ready('test');
  now(m)!.runs = 500;
  declare(m);
  openInnings(m);
  now(m)!.runs = 200;
  now(m)!.why = 'all out';
  assert.equal(need(m).what, 'follow-on');
  const second = now(m)!.side;
  followOn(m, true);
  assert.equal(now(m)!.side, second);
  for (let n = 0; n < 10; n++) {
    while (need(m).what !== 'ball') decide(m);
    record(m, hit(0, { out: 'bowled' }));
  }
  assert.match(m.done!.text, /won by an innings and 300 runs/);
});

test('a Test runs out of time and is drawn', () => {
  const m = ready('test', { days: 1, overs: 10 });
  while (!m.done) {
    while (need(m).what !== 'ball') decide(m);
    record(m, hit(0));
  }
  assert.equal(m.done.text, 'Match drawn');
  assert.equal(ballsLeft(m), 0);
});

test('every match finishes, adds up, and comes out the same from the same seed', () => {
  for (const kind of ['test', 'odi', 't20'] as const) for (let seed = 1; seed < 9; seed++) {
    const m = playOut(newMatch(setup(kind, { seed, sky: seed % 2 ? 'cloud' : 'night' })));
    assert.ok(m.done, kind);
    for (const i of m.innings) {
      const extras = Object.values(i.extras).reduce((a, b) => a + b, 0);
      assert.equal(i.runs, i.bat.reduce((s, b) => s + b.runs, 0) + extras);
      assert.equal(i.balls, i.bowl.reduce((s, b) => s + b.balls, 0));
      assert.equal(i.wickets, i.bat.filter((b) => b.how).length);
      assert.equal(new Set(i.bat.map((b) => b.id)).size, i.bat.length);
      if (kind !== 'test') assert.ok(i.bowl.every((b) => b.balls <= (kind === 'odi' ? 60 : 24)));
    }
    assert.deepEqual(playOut(newMatch(setup(kind, { seed, sky: seed % 2 ? 'cloud' : 'night' }))), m);
  }
});

test('a match can be put away after any ball and carried on just the same', () => {
  const m = newMatch(setup('t20', { seed: 5 }));
  for (let n = 0; n < 97; n++) step(m);
  const copy = JSON.parse(JSON.stringify(m)) as Match;
  assert.deepEqual(playOut(copy), playOut(m));
});

test('fielding limits hold, and every standard field is legal', () => {
  const m = ready('odi');
  assert.equal(ringLimit(m), 2);
  now(m)!.balls = 120;
  assert.equal(ringLimit(m), 4);
  for (const spin of [true, false]) for (let a = -1; a <= 1; a += 0.25) for (const limit of [2, 4, 5, 9]) {
    const names = planField(a, limit, spin);
    assert.equal(new Set(names).size, 9, names.join());
    const men = menAt(names, 1, spin).filter((f) => f.name !== 'Keeper' && f.name !== 'Bowler');
    assert.equal(illegal(men, limit, true), null, `${a} ${limit} ${spin} ${names.join()}`);
  }
  assert.match(illegal(Array.from({ length: 9 }, (_, i) => ({ x: 60, y: i })), 5, true)!, /Only 5/);
  assert.ok(beyondRing({ x: 0, y: 50 }) > 2 && beyondRing({ x: 20, y: 10 }) < 0);
});

test('a left-armer’s ball is a right-armer’s in a mirror', () => {
  const left = { ...BOWLERS.offspin, arm: -1 as const };
  const a = bowl(rng(3), BOWLERS.offspin, 1, PITCHES.turning, -1, 'offbreak');
  const b = bowl(rng(3), left, 1, PITCHES.turning, 1, 'offbreak');
  assert.ok(Math.abs(a.pitch.x + b.pitch.x) < 1e-9 && Math.abs(a.turned + b.turned) < 1e-9);
  assert.ok(b.turned > 0, 'turns away from a right-hander');
  assert.equal(ballName('offbreak', left, 1), 'Left-arm spinner');
  // A flick goes the way it goes on the screen.
  const flick = bowlAt(rng(1), { ...BOWLERS.swing, arm: -1 }, 1, { ...PITCHES.true, swing: 1 }, { x: 0, y: 5, fingers: 'left', force: 1, error: 0 });
  assert.ok(flick.swung > 0.1);
});

test('played by hand, both sides of a match keep to the rules', () => {
  const m = newMatch(setup('t20', { seed: 11 }));
  const r = rng(4);
  for (let n = 0; n < 900 && !m.done; n++) {
    if (need(m).what !== 'ball') { decide(m); continue; }
    const men = menFor(m);
    assert.equal(men.length, 11);
    const p = n % 2 ? runIn(m, { x: 0.1, y: 6, fingers: null, force: 0, error: (r() - 0.5) * 0.2 }, 1, [], 0, men) : faceUp(m, sendDown(m, 1), null, 1, men);
    const o = outcomeOf(m, p, men);
    if (o.out === 'caught') assert.ok(team(m, now(m)!.side ? 0 : 1).players.some((x) => x.id === o.fielder));
    record(m, o);
  }
  assert.ok(m.done);
});

test('a review overturns a clear mistake and leaves a close one with the umpire', () => {
  const pad = { hits: 0.09, high: 0.3, pitched: 'line' as const, close: false, given: false };
  const played = { pad } as Parameters<typeof review>[0];
  assert.deepEqual([review(played).out, review(played).kept], [true, true]);
  assert.deepEqual([review({ ...played, pad: { ...pad, hits: -0.2, given: false } }).out, review({ ...played, pad: { ...pad, hits: -0.2, given: false } }).kept], [false, false]);
  assert.deepEqual([review({ ...played, pad: { ...pad, hits: 0.01, close: true, given: true } }).out, review({ ...played, pad: { ...pad, hits: 0.01, close: true, given: true } }).kept], [true, true]);
  assert.equal(review({ ...played, pad: { ...pad, pitched: 'leg', given: true } }).out, false);
});

test('the new ball swings, an old pitch turns, and dew helps the side batting second', () => {
  const m = ready('test');
  const fresh = conditions(m);
  now(m)!.age = 300;
  now(m)!.balls = 2400;
  const old = conditions(m);
  assert.ok(old.swing < fresh.swing && old.turn > fresh.turn && old.reverse > 0);
  assert.ok(draw(m) >= 0 && simulate(m));
  const night = newMatch(setup('t20', { sky: 'night' }));
  while (night.innings.length < 2 || now(night)!.balls < 100) { step(night); if (night.done) break; }
  assert.ok(night.done || conditions(night).dew > 0.5);
  assert.ok(man(night, night.setup.teams[0].captain));
});
