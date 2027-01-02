import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../rng.ts';
import { BOWLERS, bowlAt } from './bowling.ts';
import { comesToYou } from './chances.ts';
import { LEVEL } from './confidence.ts';
import { checkDare, dareSays, offerDare } from './dares.ts';
import { fill, pickEleven } from './eleven.ts';
import { PITCHES } from './flight.ts';
import { man, need, newMatch, now, record, takeToss, type Kind, type Match } from './match.ts';
import { faceUp, runIn, sendDown } from './middle.ts';
import { deliverTo, newSpell } from './spell.ts';
import { helped, moveOn, newWork, offer, plansFor, squeeze, strain, targetOf } from './plans.ts';
import { SEAT, type Seat } from './seat.ts';
import { simulate, decide } from './simulate.ts';
import { skipAhead, type Far, type Mood } from './skip.ts';

const side = (name: string, kind: Kind) => pickEleven(name, fill(name, 'England', 2012, kind, []), kind);
const start = (kind: Kind, seed: number, first: 'bat' | 'bowl' = 'bat'): { m: Match; seat: Seat } => {
  const teams: [ReturnType<typeof side>, ReturnType<typeof side>] = [side('Reds', kind), side('Blues', kind)];
  const me = teams[0].players[first === 'bat' ? 0 : 10]!.id;
  const m = newMatch({ kind, overs: { test: 90, odi: 50, t20: 20 }[kind], days: kind === 'test' ? 5 : 1, year: 2012, teams, ground: 'Here', pitch: 'true', sky: 'sun', home: 0, seed, star: me });
  takeToss(m, 'bat');
  m.toss = { won: 0, chose: first };
  while (need(m).what !== 'ball') decide(m);
  return { m, seat: { ...SEAT, side: 0, me } };
};

test('extra pace is quicker and pace off is slower, for every kind of bowler', () => {
  for (const b of Object.values(BOWLERS)) {
    const kmh = (pace: -1 | 0 | 1) => bowlAt(rng(3), b, 1, PITCHES.true, { x: 0, y: 5, fingers: null, force: 0, error: 0, pace }).kmh;
    assert.ok(kmh(-1) < kmh(0) * 0.92 && kmh(1) > kmh(0) * 1.03, b.id);
  }
});
test('extra pace tires you more, and there’s more of it when you’re confident', () => {
  const go = (pace: 0 | 1, sure: number) => { const { m } = start('odi', 5, 'bowl'); const i = now(m)!; m.sure = { [i.bowler!]: { bat: LEVEL, bowl: sure } }; const was = m.tired[i.bowler!]!; const b = runIn(m, { x: 0, y: 6, fingers: null, force: 0, error: 0, pace }, 0, [], 0); return { kmh: b.delivery.kmh, tired: m.tired[i.bowler!]! - was }; };
  assert.equal(go(0, 0.4).tired, 0);
  assert.ok(go(1, 0.4).tired > 0);
  assert.ok(go(1, 1).kmh > go(1, 0.1).kmh * 1.03);
});
test('good balls build pressure, runs let it go, and it makes the wicket ball stronger', () => {
  let p = 0;
  for (let k = 0; k < 4; k++) p = squeeze(p, { runs: 0, landed: 1 });
  assert.ok(p > 0.5);
  assert.ok(strain(p) > 1.1 && strain(1) > strain(p));
  assert.ok(squeeze(p, { runs: 4 }) < p - 0.3);
  assert.equal(squeeze(p, { runs: 0, out: 'bowled' }), 0);
  for (let k = 0; k < 30; k++) p = squeeze(p, { runs: 0, landed: 1, contact: { how: 'miss' } });
  assert.equal(p, 1);
});
test('the pace a plan asks for helps it, and the wrong one doesn’t', () => {
  const t = targetOf(plansFor(BOWLERS.fast, 1).find((p) => p.id === 'hook')!, 2, BOWLERS.fast, 1);
  assert.equal(t.pace, 1);
  assert.ok(helped(t, 1) > 1);
  assert.equal(helped(t, 0), 1);
});
test('four plans are offered at a time, with every way of getting out, and the one you’re on', () => {
  for (const b of Object.values(BOWLERS)) for (const on of [null, ...plansFor(b, 1).map((p) => p.id)]) for (const seen of [0, 1, 2, 3]) {
    const list = offer(plansFor(b, 1), on, (id) => (id.length % 4 < seen ? 2 : 0));
    assert.equal(list.length, 4);
    assert.equal(new Set(list.map((p) => p.way)).size, 3);
    if (on) assert.ok(list.some((p) => p.id === on));
  }
});
test('after a four the bowler often tries something else', () => {
  let [n, odd] = [0, 0];
  for (let seed = 1; seed < 120; seed++) {
    const { m } = start('odi', seed);
    record(m, { runs: 4, boundary: true });
    n++;
    if (!['stock', 'outswing', 'offbreak', 'legbreak'].includes(sendDown(m, 0).ball)) odd++;
  }
  assert.ok(odd > n * 0.35 && odd < n * 0.8, `${odd} of ${n}`);
});
test('in the air, an unsure batter has less room than a sure one', () => {
  const good = (sure: number) => { let n = 0; for (let seed = 1; seed < 160; seed++) { const { m } = start('odi', seed); const id = now(m)!.striker!; m.sure = { [id]: { bat: sure, bowl: LEVEL } }; const d = sendDown(m, 0); const b = faceUp(m, d, { step: Math.round((d.path.bounces[0] ?? 60) + 14), aim: 5, force: 0.9, loft: true }, 0); if (b.contact?.how === 'middle' || b.contact?.how === 'good') n++; } return n; };
  assert.ok(good(0.95) > good(0.05), `${good(0.95)} ${good(0.05)}`);
});

test('a dare is offered at the start of an over, pays when it’s met, and costs nothing when it isn’t', () => {
  let [met, missed] = [0, 0];
  for (let seed = 1; seed < 60; seed++) for (const runs of [0, 2]) {
    const { m } = start('odi', seed);
    const id = now(m)!.striker!;
    const said = offerDare(m, id, 'bat');
    if (!said) { assert.equal(m.dare ?? null, null); continue; }
    assert.equal(said, dareSays(m.dare!));
    assert.equal(offerDare(m, id, 'bat'), '', 'one at a time');
    let told = '';
    for (let k = 0; k < 6; k++) { record(m, { runs }); told ||= checkDare(m, { runs }); }
    assert.equal(m.dare, null);
    const c = m.sure?.[id]?.bat ?? LEVEL;
    if (runs) { met++; assert.match(told, /confidence is up/); assert.ok(c > LEVEL + 0.1); } else { missed++; assert.equal(told, ''); assert.equal(c, LEVEL); }
  }
  assert.ok(met > 5 && missed > 5);
});
test('a tight over is judged when the over ends', () => {
  const { m } = start('odi', 3, 'bowl');
  const i = now(m)!;
  m.dare = { who: i.bowler!, kind: 'tight', n: 3, inns: 1, over: 0, from: 0, dots: 0 };
  const said = [1, 0, 1, 0, 1, 0].map((runs) => { record(m, { runs }); return checkDare(m, { runs }); });
  assert.deepEqual(said.slice(0, 5), ['', '', '', '', '']);
  assert.match(said[5]!, /captain/);
});

test('skipping lets go by exactly what was asked for, and the figures add up', () => {
  for (const kind of ['test', 'odi', 't20'] as const) for (const first of ['bat', 'bowl'] as const) for (let seed = 1; seed < 7; seed++) for (const far of ['over', 'five', 'wicket', 'innings'] as Far[]) for (const mood of [-1, 0, 1] as Mood[]) {
    const { m, seat } = start(kind, seed, first);
    const i = now(m)!;
    for (let k = 0; k < 3; k++) { while (need(m).what !== 'ball') decide(m); record(m, { runs: 1 }); }
    const was = { runs: i.runs, balls: i.balls, wickets: i.wickets };
    const got = skipAhead(m, seat, far, mood);
    const why = `${kind} ${first} ${seed} ${far}`;
    assert.deepEqual([got.runs, got.balls, got.wickets], [i.runs - was.runs, i.balls - was.balls, i.wickets - was.wickets], why);
    assert.equal(now(m), i, `${why}: never into the next innings`);
    if (i.why) { assert.ok(got.over); continue; }
    if (far === 'over') assert.equal(i.overs.length, 1, why);
    if (far === 'five') assert.equal(i.overs.length, 5, why);
    if (far === 'wicket') assert.equal(got.wickets, 1, why);
    assert.notEqual(far, 'innings', why);
  }
});
test('how you ask your side to play changes what happens', () => {
  const sum = (first: 'bat' | 'bowl', mood: Mood) => { let [runs, balls, wickets] = [0, 0, 0]; for (let seed = 1; seed < 70; seed++) { const { m, seat } = start('odi', seed, first); const g = skipAhead(m, seat, 'five', mood); runs += g.runs; balls += g.balls; wickets += g.wickets; } return { rate: runs / balls, wickets }; };
  for (const first of ['bat', 'bowl'] as const) {
    const [careful, hard] = [sum(first, -1), sum(first, 1)];
    assert.ok(hard.rate > careful.rate * 1.15, `${first} ${hard.rate} ${careful.rate}`);
    assert.ok(hard.wickets > careful.wickets, first);
  }
});
test('your skills and your confidence count when you skip', () => {
  const runs = (skills: number, sure: number) => { let n = 0; let b = 0; for (let seed = 1; seed < 500; seed++) { const { m, seat } = start('odi', seed); const p = man(m, seat.me)!; p.skills = Object.fromEntries(['gaps', 'short', 'spin', 'power', 'finish', 'running'].map((k) => [k, skills])); m.sure = { [seat.me]: { bat: sure, bowl: LEVEL } }; const i = now(m)!; if (i.striker !== seat.me) [i.striker, i.partner] = [i.partner, i.striker]; const o = simulate(m); n += o.runs; b += o.out ? 1 : 0; } return { n, b }; };
  const [low, high] = [runs(0, 0.1), runs(1, 1)];
  assert.ok(high.n > low.n && high.b <= low.b, JSON.stringify([low, high]));
});

test('chances in the field come to you only when you’re out there, not bowling, and never by the hundred', () => {
  for (const [kind, lo, hi] of [['test', 1, 9], ['odi', 1, 8], ['t20', 1, 6]] as const) {
    let n = 0;
    const tasks = new Set<string>();
    const games = 20;
    for (let seed = 1; seed <= games; seed++) {
      const { m, seat } = start(kind, seed, 'bowl');
      const i = now(m)!;
      while (now(m) === i && !i.why) {
        if (need(m).what !== 'ball') { decide(m); continue; }
        const o = simulate(m);
        const c = comesToYou(m, seat, o);
        if (c) {
          n++;
          tasks.add(c.task);
          assert.notEqual(i.bowler, seat.me);
          assert.equal(c.good.fielder, seat.me);
          assert.ok(c.good.out && !c.bad.out);
          record(m, n % 2 ? c.good : c.bad);
        } else record(m, o);
      }
      const other = structuredClone(m);
      while (!other.done && need(other).what !== 'ball') decide(other);
      if (!other.done && now(other)!.side === 0) assert.equal(comesToYou(other, seat, { runs: 0, out: 'caught', fielder: seat.me }), null, 'not while your side bats');
    }
    assert.ok(n / games >= lo && n / games <= hi, `${kind}: ${n / games} an innings`);
    assert.deepEqual([...tasks].sort(), ['high', 'slip', 'throw']);
  }
});

test('getting out clears the pressure and your confidence, whoever was bowling', () => {
  const { m } = start('test', 4);
  const id = now(m)!.striker!;
  m.squeeze = { [id]: 1 };
  m.sure = { [id]: { bat: 0.95, bowl: 0.8 } };
  record(m, { runs: 0, out: 'bowled' });
  assert.equal(m.squeeze[id], undefined);
  assert.deepEqual(m.sure[id], { bat: LEVEL, bowl: 0.8 });
});
test('in the nets every plan comes round once the others have been tried', () => {
  for (const b of Object.values(BOWLERS)) {
    const w = newWork();
    const shown = new Set<string>();
    const all = plansFor(b, 1);
    for (let k = 0; k < 12; k++) {
      const list = offer(all, w.id, (id) => w.tried?.[id] ?? 0);
      for (const p of list) shown.add(p.id);
      const next = [...list].sort((x, y) => (w.tried?.[x.id] ?? 0) - (w.tried?.[y.id] ?? 0))[0]!;
      w.id = next.id;
      w.step = 2;
      moveOn(w, targetOf(next, 2, b, 1), 1);
    }
    assert.equal(shown.size, all.length, b.id);
  }
});
test('a left-armer bowls left-arm to a batter in the nets', () => {
  const x = (arm: 1 | -1) => deliverTo(newSpell({ style: 'fast', arm, level: 0, pitch: 'true', field: 'balanced', side: 1, mood: 0.4, seed: 2 }), { x: 0, y: 6, fingers: null, force: 0, error: 0 }).delivery.path.at[0]!.x;
  assert.ok(x(1) * x(-1) < 0);
});
