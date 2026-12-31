import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beyondRing, guard, illegal, planField, spotOf, toRope, type Spot } from './field.ts';
import { heardOf, movedTo, rethink, sawHit, type Eye } from './notebook.ts';
import { newMatch, now, team, type Match } from './match.ts';
import { fill, pickEleven } from './eleven.ts';
import { menFor, whoMoved } from './middle.ts';
import { computerField, step } from './simulate.ts';
import { need } from './match.ts';

const at = (s: string | Spot) => (typeof s === 'string' ? spotOf(s) : s);
const angle = (s: Spot) => (Math.atan2(s.x, s.y) * 180) / Math.PI;
const likes = (to: { x: number; y: number }, runs = 4, side: 1 | -1 = 1): Eye => { const m: Pick<Match, 'eyes'> = {}; for (let k = 0; k < 6; k++) sawHit(m, 'me', to, side, runs, runs >= 4); return m.eyes!.me!; };

test('the captain puts someone where you keep scoring, and says so once', () => {
  const e = likes({ x: 50, y: 30 });
  rethink(e, 1);
  assert.deepEqual(e.men, [{ a: 60, deep: true }]);
  assert.match(movedTo(e.fresh!), /goes back to cover/);
  delete e.fresh;
  rethink(e, 1);
  assert.equal(e.fresh, undefined);
});
test('a left-hander’s off side is the other way', () => { const e = likes({ x: -50, y: 30 }, 4, -1); rethink(e, 1); assert.equal(e.men![0]!.a, 60); });
test('one good shot isn’t a habit, and going somewhere else moves them again', () => {
  const m: Pick<Match, 'eyes'> = {};
  sawHit(m, 'me', { x: 50, y: 30 }, 1, 4, true);
  rethink(m.eyes!.me!, 2);
  assert.deepEqual(m.eyes!.me!.men, []);
  const e = likes({ x: 50, y: 30 });
  rethink(e, 1);
  for (let k = 0; k < 9; k++) sawHit({ eyes: { me: e } }, 'me', { x: -50, y: 30 }, 1, 4, true);
  rethink(e, 1);
  assert.equal(e.men![0]!.a, -60);
});
test('the field stays legal and stays at nine, whatever you like and however few may go out', () => {
  let moved = 0;
  for (const spin of [true, false]) for (const attack of [-1, -0.6, 0, 0.5, 1]) for (const limit of [2, 4, 5, 9]) for (const limited of [true, false]) for (let k = -5; k <= 6; k++) for (const deep of [true, false]) {
    const usual = planField(attack, limit, spin);
    const where = Array(12).fill(0); where[(k + 12) % 12] = 20;
    const men = guard(usual, [{ a: k * 30, deep }], where, limit, limited);
    assert.equal(men.length, 9);
    if (!illegal(usual.map(at), limit, limited)) assert.equal(illegal(men.map(at), limit, limited), null);
    if (men.some((s) => Math.abs(((angle(at(s)) - k * 30 + 540) % 360) - 180) < 16 && (!deep || beyondRing(at(s)) > 0.5))) moved++;
  }
  assert.ok(moved > 1700, `${moved} of 1920`);
});
test('the rope is where it is', () => { assert.ok(Math.abs(toRope(0) - toRope(180) - 20.12) < 0.1); assert.ok(toRope(90) > 60 && toRope(90) < 72); });
test('a new captain has only heard about you', () => { const e = likes({ x: 50, y: 30 }); rethink(e, 2); const h = heardOf(e); assert.equal(h.men, undefined); assert.ok(h.where![2]! < e.where![2]!); });
test('it happens in a real match, and to nobody but the one who’s been watched', () => {
  const side = (n: string) => pickEleven(n, fill(n, 'India', 2021, 'odi', []), 'odi');
  const m = newMatch({ kind: 'odi', overs: 50, days: 1, year: 2021, teams: [side('Reds'), side('Blues')], ground: 'City Ground', pitch: 'true', sky: 'sun', home: null, seed: 4 });
  m.rain = null;
  while (!now(m) || now(m)!.balls < 90 || need(m).what !== 'ball') step(m);
  const i = now(m)!;
  const hand = team(m, i.side).players.find((p) => p.id === i.striker)!.hand;
  const near = () => menFor(m).filter((f) => f.name !== 'Keeper' && Math.abs((Math.atan2(f.x * hand, f.y) * 180) / Math.PI - 120) < 16 && Math.hypot(f.x, f.y) > 45).length;
  computerField(m, 1);
  assert.equal(near(), 0);
  m.eyes = { [i.striker!]: { outs: [], where: Array(12).fill(0).map((_, k) => (k === 4 ? 30 : 0)), far: Array(12).fill(0).map((_, k) => (k === 4 ? 30 : 0)) } };
  computerField(m, 1);
  assert.equal(near(), 1);
  assert.equal(menFor(m).length, 11);
  assert.match(whoMoved(m), /backward point/);
  assert.equal(whoMoved(m), '');
  // Whatever you score before the over's out, they stay where they were put.
  const before = JSON.stringify(menFor(m));
  for (let k = 0; k < 6; k++) sawHit(m, i.striker!, { x: -30 * hand, y: 50 }, hand, 4, true);
  assert.equal(JSON.stringify(menFor(m)), before);
  // Someone already there: nothing moves, and nothing is said.
  const spot = menFor(m).find((f) => f.name !== 'Keeper' && f.name !== 'Bowler' && Math.hypot(f.x, f.y) > 45)!;
  const k = ((Math.round((Math.atan2(spot.x * hand, spot.y) * 6) / Math.PI) % 12) + 12) % 12;
  const only = Array(12).fill(0).map((_, j) => (j === k ? 30 : 0));
  m.eyes = { [i.striker!]: { outs: [], where: only, far: only } };
  computerField(m, 1);
  const said = whoMoved(m);
  const plain = { ...m, eyes: {} };
  assert.equal(!!said, JSON.stringify(menFor(m)) !== JSON.stringify(menFor(plain)));
});
