import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fill, pickEleven } from './eleven.ts';
import { live, need, newMatch, now, record, settleExtra, team, type Match } from './match.ts';
import { SEAT, settleFor, turn } from './seat.ts';
import { simulate, step } from './simulate.ts';
import { state } from './words.ts';

/** A T20 that has just finished level. */
export const tied = (year = 2021, seed = 4): Match => {
  const side = (n: string) => pickEleven(n, fill(n, 'India', year, 't20', []), 't20');
  const m = newMatch({ kind: 't20', overs: 20, days: 1, year, teams: [side('Reds'), side('Blues')], ground: 'City Ground', pitch: 'true', sky: 'sun', home: null, seed });
  m.rain = null;
  m.setup.star = team(m, 0).players[2]!.id;
  while (m.innings.length < 2 || need(m).what !== 'ball') step(m);
  const i = now(m)!;
  Object.assign(i, { balls: 119, runs: i.target! - 1, wickets: 3 });
  record(m, { runs: 0 });
  return m;
};
test('a tie goes to a super over, and your side of it is yours to play', () => {
  const m = tied();
  assert.ok(!m.done);
  const x = live(m);
  assert.notEqual(x, m);
  assert.match(state(m), /super over/);
  const seat = { ...SEAT, side: 0 as const, me: m.setup.star!, way: 'part' as const };
  let mine = 0;
  let breaks = 0;
  for (let n = 0; n < 400 && !m.done; n++) {
    const t = turn(m, seat);
    assert.notEqual(t, 'end');
    if (t === 'break') breaks++;
    const g = live(m);
    if (need(g).what === 'ball') { if (t === 'bat') mine++; record(g, simulate(g)); settleExtra(m); } else settleFor(m, seat);
  }
  assert.ok(m.done);
  assert.equal(turn(m, seat), 'end');
  assert.match((m as Match).done!.text, /super over|boundaries/);
  assert.ok(mine > 0, 'you were sent in');
  assert.ok(breaks >= 2);
  assert.equal(m.innings.length, 2, 'the match itself is as it was');
});
