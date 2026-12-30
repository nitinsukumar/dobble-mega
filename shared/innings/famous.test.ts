import assert from 'node:assert/strict';
import { test } from 'node:test';
import { complete, job, scene, takeOver, verdict, type Famous } from './famous.ts';
import { need, now, type Innings } from './match.ts';
import { playOut } from './simulate.ts';

const ids = (k: string) => Array.from({ length: 11 }, (_, n) => `${k}${n}`);
const innings = (side: 0 | 1, more: Partial<Innings>): Innings => ({ side, runs: 0, wickets: 0, balls: 0, extras: { wide: 0, 'no-ball': 0, bye: 0, 'leg bye': 0 }, bat: [], bowl: [], striker: null, partner: null, bowler: null, last: null, next: null, stand: { runs: 0, balls: 0 }, falls: [], overs: [], target: null, age: 0, over: [], free: false, why: null, ...more });
const bat = (id: string, runs: number, out = false) => ({ id, runs, balls: runs, fours: 0, sixes: 0, out: out ? 'b Someone' : null, how: out ? ('bowled' as const) : null });
const first = innings(1, { runs: 155, wickets: 9, balls: 120, why: 'overs' });
const chase = (more: Partial<Innings> = {}) => innings(0, { runs: 137, wickets: 6, balls: 114, target: 156, bat: [...ids('a').slice(0, 6).map((x) => bat(x, 10, true)), bat('a6', 10), bat('a7', 67)], falls: ids('a').slice(0, 6).map((id) => ({ runs: 1, balls: 1, id })), striker: 'a6', partner: 'a7', last: 'b9', bowl: [{ id: 'b9', balls: 24, runs: 30, wickets: 2, maidens: 0, extras: 0, over: 5 }], ...more });
const match = (more: Partial<Famous> = {}): Famous => ({
  id: '1', title: 'Last over', year: 2016, day: '2016-04-03', kind: 't20', overs: 20, event: '', stage: '', ground: 'Somewhere', pitch: 'true', sky: 'night', side: 0, me: 'a6', goal: 'win', real: '', did: '', left: 6,
  toss: { won: 0, chose: 'bowl' }, teams: [{ name: 'Reds', ids: ids('a') }, { name: 'Blues', ids: ids('b') }], innings: [first, chase()], ...more,
});
const start = (f: Famous) => takeOver({ match: f, squads: [complete('Reds', 'India', f.year, f.kind, f.teams[0].ids, []), complete('Blues', 'India', f.year, f.kind, f.teams[1].ids, [])] }, 0, 'auto', 7);

test('you walk in at the score it really was', () => {
  const f = match();
  const { match: m, seat } = start(f);
  assert.equal(job(f), 'Make 19 from 6 balls');
  assert.match(scene(f), /Reds are 137 for 6 after 19.0 overs, chasing 156/);
  assert.equal(now(m)!.runs, 137);
  assert.equal(now(m)!.striker, seat.me);
  assert.equal(need(m).what, 'bowler');
  assert.equal(verdict(m, seat, f.goal), null);
  playOut(m);
  assert.equal(verdict(m, seat, f.goal), m.done!.winner === 0);
  assert.equal(f.innings[1]!.runs, 137, 'the record isn’t touched');
});
test('with the last pair in, you play both ends', () => {
  assert.equal(start(match()).seat.way, 'part');
  assert.equal(start(match({ innings: [first, chase({ wickets: 9 })] })).seat.way, 'all');
});
test('bowling jobs are told from the bowler’s side', () => {
  const f = match({ side: 1, me: 'b9' });
  assert.equal(job(f), 'Stop them making 19 from 6 balls');
  assert.equal(start(f).seat.ask, true);
});
test('making a score is done the moment you get there, and over when you’re out', () => {
  const f = match({ goal: 'score:11', innings: [chase({ target: null })] });
  const { match: m, seat } = start(f);
  assert.equal(verdict(m, seat, f.goal), null);
  now(m)!.bat[6]!.runs = 11;
  assert.equal(verdict(m, seat, f.goal), true);
  Object.assign(now(m)!.bat[6]!, { runs: 10, out: 'b Someone' });
  assert.equal(verdict(m, seat, f.goal), false);
});
