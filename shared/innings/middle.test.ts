import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOWLERS, type Aim, type Style } from './bowling.ts';
import { plansFor, targetOf } from './plans.ts';
import { giveBall, live, man, need, newMatch, now, record, type Cricketer, type Match, type Setup } from './match.ts';
import { outcomeOf, overturn, review, runIn, sendDown, shortsGone, theyReview, type Played } from './middle.ts';
import { tagOf } from './notebook.ts';
import { decide } from './simulate.ts';
import { say } from './words.ts';

const STYLES: Style[] = ['fast', 'swing', 'offspin', 'legspin', 'fast'];
const player = (t: string, i: number, style: Style | null): Cricketer => ({ id: `${t}${i}`, name: `${t} Player${i}`, bat: i < 7 ? 70 - i * 3 : 30, bowl: style ? 72 : 10, avg: 32, sr: 80, bavg: 30, econ: 5, hand: i % 3 === 1 ? -1 : 1, arm: 1, style, pace: 134, role: i === 6 ? 'keeper' : style ? 'bowler' : 'batter' });
const side = (t: string) => ({ name: t, captain: `${t}0`, keeper: `${t}6`, players: Array.from({ length: 11 }, (_, i) => player(t, i, i > 6 ? STYLES[i - 7]! : i === 5 ? 'legspin' : null)) });
const ready = (kind: Setup['kind'], bowler: number, more: Partial<Setup> = {}): Match => {
  const m = newMatch({ kind, overs: { test: 90, odi: 50, t20: 20 }[kind], days: kind === 'test' ? 5 : 1, year: 2021, teams: [side('A'), side('B')], ground: 'x', pitch: 'true', sky: 'sun', home: null, seed: 5, ...more });
  m.rain = null;
  while (need(m).what !== 'bowler') decide(m);
  giveBall(m, `${now(m)!.side ? 'A' : 'B'}${bowler}`);
  return m;
};
const good = (y: number, more: Partial<Aim> = {}): Aim => ({ x: 0.12, y, fingers: null, force: 0.8, error: 0, steady: 0, ...more });
/** Many balls to the same pair, none of them counted. */
const many = (m: Match, aim: Aim, n = 1500) => Array.from({ length: n }, () => runIn(m, aim, 1, [], 0));

test('a spinner gets people stumped, and a quick doesn’t', () => {
  const spin = many(ready('odi', 9), good(4, { x: 0.3, fingers: 'left' }));
  const st = spin.filter((b) => b.out === 'stumped');
  assert.ok(st.length > 3, `${st.length}`);
  const m = ready('odi', 9);
  const o = outcomeOf(m, st[0]!);
  assert.deepEqual([o.out, o.fielder, o.runs], ['stumped', 'B6', 0]);
  assert.match(say(m, o).text, /Stumped/);
  assert.equal(many(ready('odi', 7), good(6)).filter((b) => b.out === 'stumped').length, 0);
});
test('byes, leg byes and run-outs happen, and go in the book', () => {
  const m = ready('odi', 7);
  const all = many(m, good(6, { x: 0.2 }), 8000);
  const n = (f: (b: Played) => boolean) => all.filter(f).length / all.length;
  assert.ok(n((b) => b.bye === 'bye') > 0.0005 && n((b) => b.bye === 'bye') < 0.03);
  assert.ok(n((b) => b.bye === 'leg bye') > 0.001 && n((b) => b.bye === 'leg bye') < 0.03);
  assert.ok(n((b) => b.out === 'run out') > 0.0005 && n((b) => b.out === 'run out') < 0.012);
  const b = all.find((x) => x.bye === 'leg bye')!;
  record(m, outcomeOf(m, b));
  assert.equal(now(m)!.extras['leg bye'], b.more);
  assert.equal(now(m)!.bowl.at(-1)!.runs, 0, 'not the bowler’s fault');
});
test('one bouncer too many is a no-ball, and the next over starts again', () => {
  const m = ready('odi', 7, { year: 2008 });
  const bouncer = good(10, { fingers: 'up', force: 1 });
  const first = runIn(m, bouncer, 1, [], 0);
  assert.equal(first.delivery.ball, 'bouncer');
  assert.notEqual(first.extra, 'no-ball');
  record(m, { runs: 0, short: true });
  const second = runIn(m, bouncer, 1, [], 0);
  assert.deepEqual([second.extra, second.high], ['no-ball', true]);
  record(m, outcomeOf(m, { ...second, runs: 0, out: null }));
  assert.equal(now(m)!.free, false, 'a free hit was only for overstepping then');
  for (let n = 0; n < 5; n++) record(m, { runs: 0 });
  while (need(m).what !== 'ball') decide(m);
  assert.equal(now(m)!.short, 0);
});
test('a plan never asks for a bouncer there isn’t', () => {
  const m = ready('t20', 7);
  const p = plansFor(BOWLERS.fast, 1).find((x) => x.steps[0]!.move === 'short')!;
  assert.equal(targetOf(p, 0, BOWLERS.fast, 1, shortsGone(m)).ball, 'Bouncer');
  now(m)!.short = 9;
  const t = targetOf(p, 0, BOWLERS.fast, 1, shortsGone(m));
  const b = runIn(m, { ...t, force: 0.8, error: 0, steady: 0 }, 0, [], 0, undefined, t);
  assert.equal(b.extra, null);
  assert.ok(b.landed! > 0.5);
});
test('the computer never bowls more bouncers than it’s allowed', () => {
  const m = ready('t20', 7, { year: 2012 });
  now(m)!.short = 1;
  for (let n = 0; n < 200; n++) assert.notEqual(sendDown(m, 1).ball, 'bouncer');
});
test('a bowler who has noticed bowls you more of it', () => {
  const m = ready('test', 7);
  const share = () => { let n = 0; for (let k = 0; k < 400; k++) if (tagOf(sendDown(m, 1), man(m, now(m)!.striker)!.hand) === 'short') n++; return n / 400; };
  const before = share();
  m.eyes = { [now(m)!.striker!]: { outs: ['short', 'in', 'short'] } };
  const after = share();
  assert.ok(after > before + 0.2, `${before} then ${after}`);
  assert.ok(after < 0.7, 'but not every ball');
});
test('a catch behind can be reviewed: a real edge is out, a noise that wasn’t the bat isn’t', () => {
  const m = ready('odi', 7);
  const b = (touched: boolean, given: boolean) => ({ ...runIn(m, good(6), 1, [], 0), out: given ? 'caught behind' : null, pad: undefined, extra: null, edge: { touched, given } }) as Played;
  assert.deepEqual([review(b(true, false)).out, review(b(false, true)).out], [true, false]);
  const wrong = b(false, true);
  m.reviews = [2, 2];
  overturn(m, wrong, 0);
  assert.equal(wrong.out, null);
  assert.deepEqual(m.reviews, [2, 2], 'you keep it when you’re right');
  overturn(m, b(true, true), 0);
  assert.deepEqual(m.reviews, [1, 2]);
});
test('umpire’s call only costs a review before late 2017', () => {
  const p = { pad: { hits: 0.01, high: 0.2, pitched: 'line', given: true, close: true } } as unknown as Played;
  assert.equal(review(p, true).kept, true);
  assert.equal(review(p, false).kept, false);
});
test('the computer reviews bad decisions more than good ones, and only when it has some left', () => {
  const m = ready('odi', 7);
  const bat = now(m)!.side;
  const p = (touched: boolean) => ({ edge: { touched, given: true }, extra: null, out: 'caught behind' }) as unknown as Played;
  const n = (touched: boolean) => { let k = 0; for (let i = 0; i < 300; i++) if (theyReview(m, p(touched), bat)) k++; return k; };
  assert.ok(n(false) > n(true) * 4);
  assert.equal(theyReview(m, p(false), bat ? 0 : 1), false, 'the side that got the wicket doesn’t ask');
  m.reviews = [0, 0];
  assert.equal(n(false), 0);
});
test('a plan bowled at someone teaches you how they get out, and gets staler', () => {
  const m = ready('odi', 7);
  const bat = now(m)!.striker!;
  const plan = (id: string, way: 'nick' | 'gate' | 'skied') => ({ plan: id, x: 0.12, y: 6, fingers: null, ball: '', say: '', last: true, way });
  let learnt = 0;
  for (const [id, way] of [['nick', 'nick'], ['back', 'gate'], ['pace', 'skied']] as const) if (runIn(m, good(6), 0, [], 0, undefined, plan(id, way)).learnt) learnt++;
  assert.equal(learnt, 1, 'found out once');
  assert.equal(m.book![bat]!.used!.nick, 1);
});
test('a match from before all this has none of it', () => {
  const m = ready('odi', 9);
  delete m.laws; delete m.weather; delete m.rain;
  const all = many(m, good(4, { fingers: 'left' }), 800);
  assert.ok(all.every((b) => b.out !== 'stumped' && b.out !== 'run out' && !b.bye && !b.edge));
  assert.equal(m.book, undefined);
  assert.equal(live(m), m);
});
test('a keeper standing up to a spinner puts down plenty of edges, but not in matches begun on the old rules', () => {
  const held = (m: Match) => { const e = many(m, good(4.2, { x: 0.26, fingers: 'left' }), 5000).filter((b) => b.play?.chance && b.play.by?.name === 'Keeper'); return e.filter((b) => b.play!.caught).length / e.length; };
  const old = ready('odi', 9);
  delete old.laws;
  const [now, before] = [held(ready('odi', 9)), held(old)];
  assert.ok(now > 0.05 && now < before * 0.75, `${now}, against ${before}`);
});
