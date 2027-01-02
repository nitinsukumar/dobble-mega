import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bestShot, choose, EVERY, idealStep, type Power } from './batting.ts';
import { menAt } from './field.ts';
import { tagOf } from './notebook.ts';
import type { Level } from './nets.ts';
import { GAMES, MARKS, mark, medalFor, newBat, ROUNDS, roundOf, newBowl, newPuzzle, nextBall, playBall, scoreBat, scoreBowl, send, tally } from './training.ts';

const TIERS: Level[] = [0, 1, 2];
test('medals go up in order at every standard', () => {
  for (const [skill, tiers] of Object.entries(MARKS)) for (const t of tiers) assert.ok(t[0]! < t[1]! && t[1]! < t[2]!, skill);
  assert.equal(medalFor('gaps', 0, 9), 0);
  assert.equal(medalFor('gaps', 0, 10), 1);
  assert.equal(medalFor('gaps', 0, 99), 3);
});
/** Plays batting sessions with a timing error, seconds. */
const bat = (skill: 'gaps' | 'spin' | 'short', tier: Level, late: number, blunt = false) => {
  let all = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const g = newBat(skill, tier, seed % 3 ? 1 : -1, seed);
    while (g.go < GAMES[skill].goes) {
      const d = nextBall(g);
      const aim = g.gate ? (Math.atan2(g.gate.x, g.gate.y) * 180) / Math.PI : bestShot(d, g.side, EVERY).aim;
      const shot = choose(((aim * g.side + 540) % 360) - 180, d, { side: g.side, loft: false, can: EVERY });
      const power: Power = blunt ? 0 : g.want === 'near' ? -1 : g.want === 'far' ? 1 : 0;
      scoreBat(g, playBall(g, d, { step: Math.round(idealStep(d, shot) + (g.go % 2 ? late : -late) * 240), aim, force: 0.85, loft: false, power }));
    }
    all += g.points;
  }
  return all / 30;
};
test('good timing earns gold where poor timing doesn’t', () => {
  for (const s of ['gaps', 'spin'] as const) for (const t of TIERS) assert.ok(bat(s, t, 0.005) > bat(s, t, 0.12) + 1.2, `${s} ${t}`);
  assert.ok(medalFor('gaps', 1, bat('gaps', 1, 0.005)) >= 2);
  assert.ok(medalFor('gaps', 1, bat('gaps', 1, 0.14)) <= 1);
});
test('the ring to hit it through never has a fielder in it', () => {
  let clear = 0;
  for (let seed = 1; seed <= 40; seed++) { const g = newBat('gaps', 1, 1, seed); nextBall(g); if (g.men.every((m) => Math.hypot(m.x - g.gate!.x, m.y - g.gate!.y) > g.gate!.r)) clear++; }
  assert.ok(clear >= 37, `${clear} of 40`);
});
test('the cone can be passed on both sides, by either arm, with every kind of bowling', () => {
  for (const style of ['fast', 'swing', 'offspin', 'legspin'] as const) for (const arm of [1, -1] as const) {
    let [n, all] = [0, 0];
    for (let seed = 1; seed <= 12; seed++) {
      const g = newBowl('swing', 0, style, arm, 1, seed);
      while (g.go < GAMES.swing.goes) { scoreBowl(g, send(g, { ...g.target, fingers: g.way === 1 ? 'left' : 'right', force: 1, error: 0, steady: 0 })); all++; if (g.log.at(-1)!.runs) n++; }
    }
    assert.ok(n / all > 0.75, `${style} ${arm}: ${n} of ${all}`);
  }
});
test('at club level half a second is enough in every bowling drill, and it lands inside the ring that’s drawn', () => {
  for (const skill of ['length', 'swing', 'yorker'] as const) for (const style of ['fast', 'swing', 'offspin', 'legspin'] as const) for (const error of [-0.24, 0.24]) {
    let [n, all] = [0, 0];
    for (let seed = 1; seed <= 10; seed++) {
      const g = newBowl(skill, 0, style, 1, 1, seed);
      while (g.go < 6) {
        // Later rounds hide the ring for a yorker, but the same place still counts.
        const ring = g.marks[0] ?? { ...g.target, r: 0.16, long: 0.68 };
        const b = send(g, { ...g.target, fingers: skill === 'swing' ? (g.way === 1 ? 'left' : 'right') : null, force: 1, error, steady: 0 });
        assert.equal(b.extra, null, `${skill} no-ball`);
        if (Math.hypot((b.delivery.pitch.x - ring.x) / ring.r, (b.delivery.pitch.y - ring.y) / ring.long!) <= 1) n++;
        all++;
        scoreBowl(g, b);
      }
    }
    assert.ok(n / all > 0.95, `${skill} ${style} ${error}: ${n} of ${all}`);
  }
});
test('practising against what gets you out brings plenty of it', () => {
  for (const [skill, tag] of [['gaps', 'away'], ['gaps', 'in'], ['spin', 'googly'], ['finish', 'yorker'], ['finish', 'slower']] as const) for (const side of [1, -1] as const) {
    let n = 0;
    for (let seed = 1; seed <= 15; seed++) { const g = newBat(skill, 1, side, seed, tag); for (let k = 0; k < 6; k++) { if (tagOf(nextBall(g), side) === tag) n++; g.go++; } }
    assert.ok(n > 40, `${skill} ${tag} ${side}: ${n} of 90`);
  }
});
test('a puzzle can be solved, and the usual field scores nothing', () => {
  for (const t of TIERS) {
    const p = newPuzzle(t, 11 + t);
    assert.ok(p.best > p.usual + 10);
    assert.equal(mark(p, { score: p.usual, runs: 0, caught: 0, dots: 0, lines: [] }), 0);
    const men = menAt(['Slip', 'Point', 'Cover', 'Mid-off', 'Mid-on', 'Midwicket', 'Square leg', 'Fine leg', 'Third man'], 1, false);
    assert.deepEqual(tally(p, men), tally(p, men), 'the same field gets the same answer');
  }
});
test('every game is three rounds, and the last round of the gaps needs the right power', () => {
  for (const [skill, g] of Object.entries(GAMES)) { assert.equal(g.goes % 3, 0, skill); assert.equal(ROUNDS[g.skill].length, 3); assert.equal(roundOf(g.skill, g.goes - 1), 2); }
  for (const t of TIERS) assert.ok(bat('gaps', t, 0.005) > bat('gaps', t, 0.005, true) + 1, `${t}`);
});
test('from the third good one in a row, each is worth one more, and a bad one ends it', () => {
  const g = newBat('spin', 0, 1, 5);
  const good = (d = nextBall(g)) => ({ delivery: d, contact: { how: 'middle', shot: { id: 'cover' } }, play: null, runs: 1, out: null, step: 0 }) as unknown as Parameters<typeof scoreBat>[1];
  const got = [1, 2, 3, 4].map(() => { const was = g.points; scoreBat(g, good()); return g.points - was; });
  assert.deepEqual(got, [2, 2, 3, 3]);
  scoreBat(g, { ...good(), contact: null });
  assert.equal(g.streak, 0);
});
test('a chase that’s won pays a bonus, and the next round starts a new one', () => {
  const g = newBat('finish', 0, 1, 5);
  const hit = (runs: number) => { const d = nextBall(g); scoreBat(g, { delivery: d, contact: null, play: null, runs, out: null, step: 0 }); };
  hit(6); hit(1);
  assert.equal(g.points, 6 + 1 + 4);
  hit(0); nextBall(g);
  assert.equal(g.need, 9);
});

test('leaving: the wide ones are worth leaving, the straight ones aren’t, and there are plenty of both', () => {
  const n = { left: 0, hit: 0 };
  for (const tier of TIERS) for (const side of [1, -1] as const) for (let seed = 1; seed <= 15; seed++) {
    const g = newBat('leave', tier, side, seed);
    while (g.go < GAMES.leave.goes) {
      const d = nextBall(g);
      const was = g.points;
      const r = playBall(g, d, null);
      scoreBat(g, r);
      if (r.out) { n.hit++; assert.ok(g.points <= was); } else { n.left++; assert.ok(g.points >= was + 2, g.said); }
    }
  }
  assert.ok(n.hit > 250 && n.left > 250, JSON.stringify(n));
});
test('a change of pace only counts at the pace that was asked for', () => {
  const g = newBowl('change', 0, 'fast', 1, 1, 9);
  scoreBowl(g, send(g, { ...g.target, fingers: null, force: 1, error: 0, steady: 0, pace: g.pace! }));
  assert.ok(g.points >= 2);
  const was = g.points;
  scoreBowl(g, send(g, { ...g.target, fingers: null, force: 1, error: 0, steady: 0, pace: g.pace === 1 ? -1 : 1 }));
  assert.equal(g.points, was);
  assert.match(g.said, /meant to be/);
});
test('the long chase is one chase over nine balls, and the bonus comes once', () => {
  const g = newBat('long', 0, 1, 5);
  for (let k = 0; k < 9; k++) { const d = nextBall(g); scoreBat(g, { delivery: d, contact: null, play: null, runs: 6, out: null, step: 0 }); }
  assert.equal(g.need, 22 - 54);
  assert.ok(g.points >= 54 + 6 && g.points <= 54 + 6 + 7);
});
test('every ring in a bowling drill can be landed in, by every kind of bowler', () => {
  for (const skill of ['same', 'ladder', 'wide', 'change'] as const) for (const style of ['fast', 'swing', 'offspin', 'legspin'] as const) for (const arm of [1, -1] as const) for (const side of [1, -1] as const) {
    const g = newBowl(skill, 1, style, arm, side, 3);
    let n = 0;
    while (g.go < 9) { const was = g.points; scoreBowl(g, send(g, { ...g.target, fingers: null, force: 0.8, error: 0, steady: 1, pace: g.pace ?? 0 })); if (g.points > was) n++; }
    assert.ok(n >= 8, `${skill} ${style} ${arm} ${side}: ${n}`);
  }
});
