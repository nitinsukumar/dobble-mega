import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edges, rough, windAt } from './factors.ts';
import { giveBall, newMatch, now, openInnings, record, sendIn, takeToss, type Cricketer, type Match } from './match.ts';

const man = (id: string, more: Partial<Cricketer> = {}): Cricketer => ({ id, name: `A ${id}`, bat: 60, bowl: 60, avg: 35, sr: 60, bavg: 30, econ: 3, hand: 1, arm: 1, style: 'offspin', pace: 85, role: 'allrounder', ...more });
const make = (bat: Partial<Cricketer> = {}, bowl: Partial<Cricketer> = {}, seed = 480): Match => {
  const side = (k: string, more: Partial<Cricketer>) => ({ name: k, players: Array.from({ length: 11 }, (_, n) => man(`${k}${n}`, more)), captain: `${k}0`, keeper: `${k}5` });
  const m = newMatch({ kind: 'test', overs: 90, days: 5, year: 2010, teams: [side('a', bat), side('b', bowl)], ground: 'x', pitch: 'true', sky: 'sun', home: null, seed });
  takeToss(m, 'bat');
  openInnings(m, 0);
  sendIn(m, 'a0'); sendIn(m, 'a1');
  giveBall(m, 'b9');
  return m;
};
test('batters are easier to bowl to with what they don’t like', () => {
  const [good, bad, none] = [edges(make({ spin: 0.8 })), edges(make({ spin: -0.8 })), edges(make())];
  assert.ok(good.ease > none.ease && none.ease > bad.ease);
  assert.ok(good.bat.includes('Good against spin') && bad.bowl.includes('Doesn’t like spin'));
  assert.ok(edges(make({ spin: 0.8 }, { style: 'fast' })).ease < 1, 'and the other way round against pace');
});
test('a landmark brings nerves, more so for a tailender', () => {
  const at = (bat: number, runs: number) => { const m = make({ bat }); Object.assign(now(m)!.bat[0]!, { runs, balls: 100 }); return edges(m); };
  assert.ok(at(40, 95).ease < at(90, 95).ease);
  assert.ok(at(90, 95).ease < at(90, 85).ease);
  assert.ok(at(60, 95).bat.includes('Nervous nineties') && !at(60, 105).bat.includes('Nervous nineties'));
});
test('a bowler hit for fours loses control, and one bowling dots finds it', () => {
  const m = make();
  record(m, { runs: 4, boundary: true }); record(m, { runs: 4, boundary: true });
  assert.ok(edges(m).loose > 1);
  const q = make();
  for (let n = 0; n < 3; n++) record(q, { runs: 0 });
  assert.ok(edges(q).loose < 1);
});
test('the wind changes with the end, and only helps the quicks', () => {
  let seen = 0;
  for (let seed = 32; seed < 400; seed += 32) {
    const m = make({}, { style: 'fast' }, seed);
    const w = windAt(m);
    now(m)!.balls = 6;
    assert.equal(windAt(m), w ? -w : 0);
    if (w) seen++;
    const s = make({}, { style: 'legspin' }, seed);
    assert.equal(edges(s).pace, 1);
    assert.equal(edges(s).swing, 1);
  }
  assert.ok(seen > 3);
});
test('the rough is outside a right-hander’s leg stump, late in a Test', () => {
  const m = make();
  assert.equal(rough(m, 0.1, -0.4), 1);
  assert.equal(rough(m, 0.8, 0.4), 1);
  assert.ok(rough(m, 0.8, -0.4) > 1.5);
});
