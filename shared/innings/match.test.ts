import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fill, pickEleven, type Candidate } from './eleven.ts';
import { ballName, BOWLERS, bowl, bowlAt } from './bowling.ts';
import { illegal, menAt, planField, beyondRing } from './field.ts';
import { PITCHES } from './flight.ts';
import { ballsLeft, canBowl, capOf, live, settleExtra, skyNow, declare, draw, followOn, giveBall, man, need, newMatch, now, openInnings, oversOf, record, sendIn, takeToss, team, waiting, type Kind, type Match, type Outcome, type Setup } from './match.ts';
import { faceUp, menFor, outcomeOf, review, runIn, sendDown } from './middle.ts';
import { lawsFor } from './laws.ts';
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
  now(m)!.balls = 180;
  assert.equal(ringLimit(m), 5, 'five may go out in 2012');
  delete m.laws;
  now(m)!.balls = 120;
  assert.equal(ringLimit(m), 4, 'a match from before the rules went by year carries on as it was');
  for (const spin of [true, false]) for (let a = -1; a <= 1; a += 0.25) for (const limit of [2, 3, 4, 5, 9]) {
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

/** Bats and bowls until something happens. */
const until = (m: Match, stop: () => boolean, o: Outcome = hit(0)) => { for (let n = 0; n < 6000 && !stop(); n++) { while (!stop() && need(m).what !== 'ball') decide(m); if (!stop()) record(m, o); } };

test('reviews come back every innings', () => {
  const m = ready('test', { year: 2021 });
  assert.deepEqual(m.reviews, [3, 3]);
  m.reviews = [0, 1];
  declare(m);
  openInnings(m);
  assert.deepEqual(m.reviews, [3, 3]);
  const old = ready('test', { year: 2021 });
  delete old.laws;
  old.reviews = [0, 1];
  declare(old);
  openInnings(old);
  assert.deepEqual(old.reviews, [0, 1], 'not in a match that began under the old rules');
});
test('a no-ball brings a free hit only when that year’s rules said so', () => {
  const free = (year: number, more: Partial<Outcome> = {}) => { const m = ready('odi', { year }); record(m, hit(0, { extra: 'no-ball', ...more })); return now(m)!.free; };
  assert.deepEqual([free(2005), free(2010), free(2010, { high: true }), free(2018, { high: true })], [false, true, false, true]);
});
test('a drawn match says who led on first innings', () => {
  const m = ready('test');
  now(m)!.runs = 300;
  now(m)!.why = 'all out';
  openInnings(m);
  now(m)!.runs = 250;
  until(m, () => !!m.done);
  assert.equal(m.done!.text, 'Match drawn');
  assert.equal(m.done!.lead, null, 'the second side never finished');
  const n = ready('test');
  now(n)!.runs = 300;
  now(n)!.why = 'all out';
  openInnings(n);
  now(n)!.runs = 301;
  until(n, () => !!n.done);
  assert.equal(n.done!.lead, n.innings[1]!.side);
});
test('rain in the second innings shortens it and moves the target', () => {
  const m = ready('odi', { sky: 'cloud', seed: 9 });
  m.rain = null;
  now(m)!.runs = 250;
  now(m)!.balls = 299;
  record(m, hit(0));
  m.rain = { innings: 1, over: 20, lost: 10 };
  decide(m);
  assert.equal(now(m)!.target, 251);
  until(m, () => now(m)!.balls === 120);
  assert.equal(capOf(m), 40);
  assert.ok(now(m)!.target! < 251 && now(m)!.target! > 180, `${now(m)!.target}`);
  assert.match(m.news.at(-1)!, /now need \d+ in 40 overs/);
  const t = now(m)!.target!;
  until(m, () => !!m.done);
  assert.ok(m.done!.text.endsWith(`won by ${t - 1} runs, by the rain rule`), m.done!.text);
  assert.equal(now(m)!.balls, 240);
});
test('rain in the first innings shortens both, and the side cut short is owed runs', () => {
  const m = ready('odi', { sky: 'cloud', seed: 9 });
  m.rain = { innings: 0, over: 30, lost: 10 };
  until(m, () => now(m)!.balls === 180);
  assert.equal(capOf(m), 45);
  now(m)!.runs = 200;
  until(m, () => !!now(m)!.why);
  decide(m);
  assert.equal(capOf(m), 45);
  assert.ok(now(m)!.target! > 201, `${now(m)!.target}`);
});
test('a Test has sessions of its own weather, and the clouds bring rain', () => {
  let [lost, all, cloudy] = [0, 0, 0];
  for (let seed = 1; seed < 120; seed++) {
    const m = newMatch(setup('test', { sky: 'cloud', seed }));
    assert.equal(m.weather!.length, 5);
    m.weather!.forEach((d, k) => { assert.equal(d.length, 3); assert.equal(m.allowed[k], d.reduce((n, s) => n + s.balls, 0)); for (const s of d) { lost += s.lost; all += 30; if (s.sky === 'cloud') cloudy++; else assert.equal(s.lost, 0); } });
  }
  assert.ok(lost / all > 0.07 && lost / all < 0.17, `${lost / all}`);
  assert.ok(cloudy > 119 * 15 * 0.5);
  const m = ready('test', { sky: 'cloud', seed: 3 });
  m.weather![0] = [{ sky: 'sun', balls: 60, lost: 0 }, { sky: 'cloud', balls: 60, lost: 20 }, { sky: 'sun', balls: 180, lost: 0 }];
  assert.equal(skyNow(m), 'sun');
  const dry = conditions(m).swing;
  until(m, () => m.today === 60);
  assert.equal(skyNow(m), 'cloud');
  assert.match(m.news.at(-1)!, /Rain after lunch: 20 overs lost/);
  now(m)!.age = 0;
  assert.ok(conditions(m).swing > dry);
});
/** A T20 with the scores level. */
const levels = (year = 2015, more: Partial<Setup> = {}) => {
  const m = ready('t20', { year, seed: 21, ...more });
  m.rain = null;
  until(m, () => !!m.innings[0]!.why);
  decide(m);
  until(m, () => !!now(m)!.why || !!m.extra || !!m.done);
  return m;
};
test('level scores go to a super over: six balls and two wickets each', () => {
  const m = levels();
  assert.equal(m.done, null);
  const x = live(m);
  assert.notEqual(x, m);
  while (need(x).what !== 'ball') decide(x);
  assert.equal(now(x)!.side, m.innings[1]!.side, 'whoever batted second goes first');
  record(x, hit(4, { boundary: true }));
  record(x, hit(0, { out: 'bowled' }));
  while (need(x).what !== 'ball') decide(x);
  record(x, hit(0, { out: 'bowled' }));
  assert.equal(now(x)!.why, 'all out');
  while (need(x).what !== 'ball') decide(x);
  assert.equal(now(x)!.target, 5);
  for (let n = 0; n < 6; n++) record(x, hit(0));
  settleExtra(m);
  assert.match(m.done!.text, /Match tied. .* won the super over/);
  assert.equal(m.done!.winner, m.innings[1]!.side);
  assert.equal(live(m), m);
  assert.equal(m.innings.length, 2, 'nothing in it counts for the averages');
});
test('a tied super over goes to boundaries, or to another one from late 2019', () => {
  const play = (m: Match) => { const x = live(m); until(x, () => !!x.done, hit(0)); settleExtra(m); };
  const old = levels(2015);
  now(old)!.bat[0]!.fours = 3;
  play(old);
  assert.match(old.done!.text, /more boundaries/);
  const late = levels(2021);
  play(late);
  assert.equal(late.done, null);
  assert.equal(late.extra!.length, 2);
  assert.match(levels(2007).done!.text, /bowl-out/);
  const m = levels(2021);
  playOut(m);
  assert.ok(m.done, 'the computer can see one out');
});
test('a tied one-dayer stays tied, unless someone has to go through', () => {
  for (const [knockout, extra] of [[false, false], [true, true]] as const) {
    const m = ready('odi', { year: 2019, knockout });
    m.rain = null;
    until(m, () => !!m.done || !!m.extra);
    assert.equal(!!m.extra, extra);
    if (!extra) assert.equal(m.done!.text, 'Match tied');
  }
});
test('you’re the one who bats in a super over if you can', () => {
  const s = setup('t20', { year: 2015 });
  const me = s.teams[0].players[6]!;
  me.bat = 60;
  const m = levels(2015, { teams: s.teams, star: me.id });
  const x = live(m);
  assert.equal(x.setup.teams[0].players[0]!.id, me.id);
});
test('an impact player comes on at the break, never for you, and stays in the book', () => {
  const s = setup('t20', { year: 2024, level: 'league', comp: 'Indian Premier League' });
  s.teams = s.teams.map((t, k) => ({ ...t, bench: [{ ...t.players[0]!, id: `bat${k}`, name: 'Sub Bat', bat: 80, bowl: 5, style: null }, { ...t.players[0]!, id: `bowl${k}`, name: 'Sub Bowl', bat: 5, bowl: 85, style: 'fast' as const }] })) as unknown as Setup['teams'];
  s.star = s.teams[0].players[10]!.id;
  const m = playOut(newMatch(s));
  const on = m.setup.teams.map((t) => t.players.filter((p) => /^(bat|bowl)\d/.test(p.id)).length);
  assert.deepEqual(on, [1, 1]);
  assert.ok(m.setup.teams[0].players.some((p) => p.id === s.star));
  for (const t of m.setup.teams) assert.equal(t.players.length, 11);
  for (const i of m.innings) for (const b of [...i.bat, ...i.bowl]) assert.ok(man(m, b.id));
});
test('a match saved before the rules changed plays out to the same end', () => {
  const m = newMatch(setup('odi', { seed: 31 }));
  delete m.laws; delete m.weather; delete m.rain;
  const copy = JSON.parse(JSON.stringify(m)) as Match;
  playOut(m);
  assert.ok(m.done && !m.extra && m.innings.every((i) => i.cap === undefined && i.short === undefined));
  assert.deepEqual(playOut(copy), m);
  assert.ok(lawsFor({ kind: 'odi', year: 2012 }).v);
});
