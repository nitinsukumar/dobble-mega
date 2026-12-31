import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bestShot, idealStep } from './batting.ts';
import { menAt } from './field.ts';
import { tagOf } from './notebook.ts';
import type { Level } from './nets.ts';
import { GAMES, MARKS, mark, medalFor, newBat, newBowl, newPuzzle, nextBall, playBall, scoreBat, scoreBowl, send, tally } from './training.ts';

const TIERS: Level[] = [0, 1, 2];
test('medals go up in order at every standard', () => {
  for (const [skill, tiers] of Object.entries(MARKS)) for (const t of tiers) assert.ok(t[0]! < t[1]! && t[1]! < t[2]!, skill);
  assert.equal(medalFor('gaps', 0, 7), 0);
  assert.equal(medalFor('gaps', 0, 8), 1);
  assert.equal(medalFor('gaps', 0, 99), 3);
});
/** Plays batting sessions with a timing error, seconds. */
const bat = (skill: 'gaps' | 'spin' | 'short', tier: Level, late: number) => {
  let all = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const g = newBat(skill, tier, seed % 3 ? 1 : -1, seed);
    while (g.go < GAMES[skill].goes) {
      const d = nextBall(g);
      const b = bestShot(d, g.side);
      const aim = g.gate ? (Math.atan2(g.gate.x, g.gate.y) * 180) / Math.PI : b.aim;
      scoreBat(g, playBall(g, d, { step: Math.round(idealStep(d, b.shot) + (g.go % 2 ? late : -late) * 240), aim, force: 0.85, loft: false }));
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
        const ring = g.marks[0]!;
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
