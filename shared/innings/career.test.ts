import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Candidate } from './eleven.ts';
import type { Format, Role } from './library.ts';
import { answer, auction, buildMatch, candidate, finish, freeDays, hire, joinLeague, justThis, newCareer, nextFixture, openYear, pass, pick, player, ranking, rating, skip, standardOpen, standing, sum, train, treat, turnYear, unlocks, type Career, type Me, type Want } from './career.ts';
import { playOut } from './simulate.ts';
import type { SeasonPack, Side } from './world.ts';

const ROLES: Role[] = ['batter', 'batter', 'batter', 'batter', 'keeper', 'allrounder', 'bowler', 'bowler', 'bowler', 'bowler', 'bowler', 'batter', 'bowler', 'allrounder'];
const squad = (team: string, r: number): Candidate[] => ROLES.map((role, i) => {
  const [bat, bowl] = role === 'bowler' ? [r - 40, r] : role === 'allrounder' ? [r - 6, r - 6] : [r, 12];
  return { id: `${team}${i}`, name: `${team} ${i}`, country: 'India', role, hand: 'R', arm: 'R', bowls: role === 'bowler' || role === 'allrounder' ? (i % 2 ? 'fast' : 'offspin') : null, bat, bowl, avg: bat * 0.55, sr: 60, bavg: 60 - bowl * 0.4, econ: 4, load: bowl > 30 ? 120 : 0, matches: 10, place: i + 1 };
});
const side = (name: string, p: number): Side => ({ name, power: { test: p, odi: p, t20: p }, ground: `${name} Ground`, pitch: 'true' });
const pack = (year: number): SeasonPack => ({
  year, country: 'India', clubs: ['Mumbai', 'Delhi', 'Tamil Nadu', 'Karnataka', 'Punjab', 'Bengal', 'Kerala', 'Baroda'].map((n) => side(n, 60)), nations: ['India', 'Australia', 'England', 'Pakistan', 'Sri Lanka', 'New Zealand', 'South Africa', 'West Indies'].map((n) => side(n, 75)),
  leagues: year < 2008 ? [] : [{ name: 'Indian Premier League', country: 'India', teams: ['Reds', 'Blues', 'Golds', 'Greens', 'Pinks', 'Purples'].map((n) => side(n, 70)) }], tours: [], grounds: [{ name: 'Eden Gardens', city: 'Kolkata', home: 'India', matches: 90, spin: 0.5, runs: 300, pitch: 'turning' }],
});
const me = (more: Partial<Me> = {}): Me => ({ id: 'me', name: 'Asha Rao', country: 'India', born: 1989, hand: 'R', arm: 'R', bowls: null, role: 'batter', face: 'arjun', number: '7', nat: { bat: 46, bowl: 10 }, ...more });
const make = (more: Partial<Want> = {}): Career => newCareer({ start: 'new', me: me(), year: 2008, club: 'Mumbai', difficulty: 0, way: 'part', calls: 'me', seed: 5, ...more });
/** Plays the next match without looking. */
function play(c: Career, theirs = 55) {
  const f = nextFixture(c)!;
  pass(c, freeDays(c), 0.8);
  const p = pick(c, f, squad(f.us, 55));
  if (!p.in) return null;
  const { match, seat } = buildMatch(c, f, p.squad, squad(f.them, theirs));
  playOut(match);
  return { f, match, seat, report: finish(c, f, match) };
}

test('a year has a diary in date order, with nothing on top of anything else for one side', () => {
  const c = make();
  openYear(c, pack(2008));
  const club = c.diary.filter((f) => f.level === 'club');
  assert.ok(club.length >= 15 && club.length <= 20, `${club.length} state matches`);
  for (let i = 1; i < c.diary.length; i++) assert.ok(c.diary[i]!.day >= c.diary[i - 1]!.day);
  for (let i = 1; i < club.length; i++) assert.ok(club[i]!.day >= club[i - 1]!.day + club[i - 1]!.length, `${club[i]!.day} after ${club[i - 1]!.day}`);
  assert.ok(c.diary.every((f) => f.day >= 1 && f.day <= 365));
  assert.ok(c.diary.some((f) => f.level === 'country'), 'your country plays whether or not you’re picked');
});
test('the same start and the same choices give the same career', () => {
  const run = () => { const c = make(); openYear(c, pack(2008)); for (let i = 0; i < 6; i++) play(c); return JSON.stringify(c); };
  assert.equal(run(), run());
});
test('a career survives being saved in the middle', () => {
  const c = make();
  openYear(c, pack(2008));
  play(c);
  const d = JSON.parse(JSON.stringify(c)) as Career;
  for (const x of [c, d]) { play(x); play(x); }
  assert.deepEqual(d, JSON.parse(JSON.stringify(c)));
});
test('you’re in the eleven when they pick you, and what you did goes in the book', () => {
  const c = make();
  openYear(c, pack(2008));
  const got = play(c)!;
  assert.ok(got, 'a state side gives a youngster a game');
  assert.ok(got.match.setup.teams[0].players.some((p) => p.id === 'me'));
  assert.equal(got.seat.me, 'me');
  const runs = got.match.innings.flatMap((i) => i.bat.filter((b) => b.id === 'me')).reduce((n, b) => n + b.runs, 0);
  assert.equal(sum(c).runs, runs);
  assert.equal(sum(c).m, 1);
  assert.equal(got.f.state, 'played');
});
test('nobody walks into the country’s side', () => {
  const c = make();
  openYear(c, pack(2008));
  assert.notEqual(nextFixture(c)!.level, 'country', 'nobody has heard of you yet');
  c.done.push('a-tour');
  for (let i = 0; i < 15; i++) c.notes.test.bat.push({ v: 0.8, out: 1, lift: 50 });
  const f = c.diary.find((x) => x.level === 'country')!;
  const p = pick(c, f, squad('India', 80));
  assert.equal(p.in, false);
  assert.match(p.text, /went with/);
  assert.ok(c.diary.filter((x) => x.comp === f.comp).every((x) => x.state === 'missed'), 'left out of a series is left out of all of it');
});
test('runs move you up the queue and ducks move you down it', () => {
  const [good, bad] = [make(), make()];
  for (let i = 0; i < 10; i++) { good.notes.test.bat.push({ v: 2.2, out: 1, lift: 50 }); bad.notes.test.bat.push({ v: 0.1, out: 1, lift: 50 }); }
  assert.ok(standing(good, 'test').bat > rating(good).bat + 8);
  assert.ok(standing(bad, 'test').bat < standing(good, 'test').bat - 25);
  assert.equal(candidate(good, 'test').bat, standing(good, 'test').bat);
});
test('training is worth more with a better medal, and runs out at each standard', () => {
  const gain = (medal: number) => { const c = make(); return train(c, 'gaps', 0, medal); };
  assert.ok(gain(3) > gain(2) && gain(2) > gain(1) && gain(1) > gain(0) && gain(0) > 0);
  const c = make();
  for (let i = 0; i < 80; i++) { c.body.tired = 0; train(c, 'gaps', 0, 3); }
  assert.ok(c.skills.gaps.at <= 0.401, `${c.skills.gaps.at}`);
  assert.equal(standardOpen(c, 'gaps', 1), false, 'the next standard needs better nets');
  c.base.nets = 1;
  assert.equal(standardOpen(c, 'gaps', 1), true);
  assert.ok(rating(c).bat > rating(make()).bat);
});
test('skills left alone go rusty', () => {
  const c = make();
  train(c, 'gaps', 0, 3);
  const at = c.skills.gaps.at;
  for (let i = 0; i < 20; i++) pass(c, 10);
  assert.ok(c.skills.gaps.at < at);
});
test('a bowler has balls to learn, and learns them', () => {
  const c = make({ me: me({ role: 'bowler', bowls: 'legspin', nat: { bat: 12, bowl: 46 } }) });
  const googly = () => unlocks(c).find((u) => u.what === 'Googly');
  assert.equal(googly()?.got, false);
  c.skills.fool.at = 0.5;
  assert.equal(googly()?.got, true);
  assert.equal(player(c, 'test').skills!.fool, 0.5);
});
test('being hurt is a choice, and treatment costs a day and money', () => {
  const c = make();
  openYear(c, pack(2008));
  c.body.sore = { what: 'a stiff back', days: 12, bad: 1, playing: false };
  c.cash = 5000;
  const day = c.day;
  assert.equal(treat(c), true);
  assert.equal(c.day, day + 1);
  assert.equal(c.cash, 3800);
  assert.ok(c.body.sore === null || c.body.sore.days < 9);
});
test('nobody can buy what they can’t afford', () => {
  const c = make();
  c.cash = 100;
  assert.equal(hire(c, 'coach', 1), false);
  assert.equal(c.staff.coach, 0);
  assert.equal(c.cash, 100);
});
test('the auction only wants people who are good, and pays them for three years', () => {
  const c = make();
  const l = pack(2008).leagues[0]!;
  assert.equal(auction(c, l).length, 0);
  for (let i = 0; i < 12; i++) c.notes.t20.bat.push({ v: 2, out: 1, lift: 50 });
  const bids = auction(c, l);
  assert.ok(bids.length > 0);
  for (let i = 1; i < bids.length; i++) assert.ok(bids[i]!.at > bids[i - 1]!.at);
  openYear(c, pack(2008));
  joinLeague(c, pack(2008), l.name, bids.at(-1)!.team, bids.at(-1)!.at);
  assert.ok(c.diary.some((f) => f.level === 'league'));
  assert.ok(c.cash > bids.at(-1)!.at * 0.9);
  assert.equal(c.offers.length, 0);
  while (nextFixture(c)) skip(c, nextFixture(c)!, 'rested');
  turnYear(c);
  openYear(c, pack(2009));
  assert.equal(c.league?.team, bids.at(-1)!.team, 'still under contract');
  assert.ok(c.diary.some((f) => f.level === 'league'));
});
test('a whole year can be played, and the next one starts clean', () => {
  const c = make();
  openYear(c, pack(2008));
  let n = 0;
  while (nextFixture(c) && n++ < 80) { for (const a of [...c.asks]) answer(c, a.id, true); if (c.body.sore) { skip(c, nextFixture(c)!, 'injured'); c.body.sore = null; } else play(c); }
  assert.equal(nextFixture(c), null);
  turnYear(c);
  assert.ok(c.comps.filter((x) => x.level === 'club').every((x) => x.over), 'every competition has a winner');
  assert.equal(c.year, 2009);
  assert.equal(c.seasons.length, 1);
  assert.equal(c.seasons[0]!.m, sum(c).m);
  openYear(c, pack(2009));
  assert.ok(c.diary.every((f) => f.state === 'open'));
});
test('a tour is one series, and ends when it does', () => {
  const c = make({ start: 'tour', leads: { country: true } });
  openYear(c, pack(2008));
  justThis(c, c.comps.find((x) => x.level === 'country')!.id);
  let n = 0;
  while (!c.over && n++ < 20) { const f = nextFixture(c)!; const { match } = buildMatch(c, f, [candidate(c, f.format), ...squad('India', 60)], squad(f.them, 60)); playOut(match); finish(c, f, match); }
  assert.equal(c.over, 'tour');
  assert.ok(c.comps[0]!.over);
});

test('world rankings: nobody until capped, then placed among the real best, and never listed twice', () => {
  const c = make();
  const top = (at: number, id = `p${at}`) => ({ id, name: id, country: 'Australia', at });
  const none = { bat: [], bowl: [] };
  c.best = { test: none, odi: { bat: [top(90), top(70), top(10), top(5, 'me')], bowl: [top(80)] }, t20: none };
  assert.equal(ranking(c, 'odi', 'bat'), null, 'not played for the country yet');
  c.caps.odi = 1;
  assert.equal(ranking(c, 'test', 'bat'), null);
  assert.equal(ranking(c, 'odi', 'bowl'), null, 'a batter isn’t ranked as a bowler');
  const mine = standing(c, 'odi').bat;
  const r = ranking(c, 'odi', 'bat')!;
  assert.ok(mine < 70 && mine > 10);
  assert.equal(r.at, 3);
  assert.deepEqual(r.table.map((x) => x.at), [90, 70, mine, 10]);
  c.best.odi.bat = [top(90), top(80)];
  assert.equal(ranking(c, 'odi', 'bat')!.at, null, 'outside the list');
});
