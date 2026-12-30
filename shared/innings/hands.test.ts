import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../rng.ts';
import { BOWLERS, bowlAt, type Aim, type Style } from './bowling.ts';
import { chance, grab, shy, throwAt } from './catching.ts';
import { field, setField } from './field.ts';
import { PITCHES } from './flight.ts';
import { count, deliverTo, newSpell, type SpellSetup } from './spell.ts';
import { advance, along, call, newRunners, risk, sendBack } from './running.ts';

const STYLES = Object.keys(BOWLERS) as Style[];
const aim = (o: Partial<Aim> = {}): Aim => ({ x: 0.1, y: 6, fingers: null, force: 0.7, error: 0, ...o });

test('a well-timed ball lands on the mark; early goes full, late drags short', () => {
  for (const s of STYLES) {
    const y = (error: number) => { let n = 0; for (let i = 0; i < 40; i++) n += bowlAt(rng(i), BOWLERS[s], 1, PITCHES.true, aim({ error })).pitch.y / 40; return n; };
    for (let i = 0; i < 20; i++) {
      const p = bowlAt(rng(i), BOWLERS[s], 1, PITCHES.true, aim()).pitch;
      assert.ok(Math.hypot(p.x - 0.1, p.y - 6) < 0.35, `${s} ${JSON.stringify(p)}`);
    }
    assert.ok(y(-0.1) < 5.2 && y(0.1) > 6.8, s);
  }
});

test('a flick moves the ball the way the thumb went, as the bowler sees it', () => {
  const swing = (fingers: 'left' | 'right') => bowlAt(rng(3), BOWLERS.swing, 1, PITCHES.true, aim({ fingers })).swung;
  assert.ok(swing('left') > 0.07 && swing('right') < -0.07);
  const turn = (s: Style, fingers: 'left' | 'right') => bowlAt(rng(3), BOWLERS[s], 1, PITCHES.true, aim({ fingers })).turned;
  assert.ok(turn('legspin', 'left') > 0.03 && turn('legspin', 'right') < -0.03 && turn('offspin', 'right') < -0.03);
});

/** Bowls a long spell one way. */
function spell(o: Partial<SpellSetup>, plan: (i: number, r: () => number) => Aim, balls = 2500) {
  const s = newSpell({ style: 'fast', level: 1, pitch: 'true', field: 'balanced', side: 1, mood: 0.45, seed: 4, ...o });
  const r = rng(8);
  for (let i = 0; i < balls; i++) count(s, deliverTo(s, plan(i, r)));
  return { avg: s.runs / Math.max(1, s.wickets), over: (s.runs / s.balls) * 6, strike: s.balls / Math.max(1, s.wickets), ...s };
}
const jitter = (r: () => number, by: number) => (r() + r() - 1) * by;
/** Top of off, the odd surprise, let go cleanly. */
const GOOD: Record<Style, (i: number, r: () => number) => Aim> = {
  fast: (i, r) => aim({ x: 0.16, y: i % 6 === 4 ? 1.4 : i % 6 === 2 ? 10 : 6.6, fingers: i % 6 === 5 ? 'down' : i % 2 ? 'left' : null, error: jitter(r, 0.03) }),
  swing: (i, r) => aim({ x: i % 3 === 2 ? 0.32 : 0.1, y: 5.2, fingers: i % 3 === 2 ? 'right' : 'left', force: 0.9, error: jitter(r, 0.03) }),
  offspin: (i, r) => aim({ x: 0.3, y: 4.5, fingers: i % 5 === 3 ? 'left' : i % 5 === 4 ? 'up' : 'right', force: 0.9, error: jitter(r, 0.03) }),
  legspin: (i, r) => aim({ x: i % 5 === 3 ? 0.3 : 0, y: 4.5, fingers: i % 5 === 3 ? 'right' : i % 5 === 4 ? 'up' : 'left', force: 0.9, error: jitter(r, 0.03) }),
};
const poor = (_: number, r: () => number) => aim({ x: jitter(r, 0.9), y: 2 + r() * 9, error: jitter(r, 0.12) });

test('good bowling beats careless bowling for every kind of bowler', () => {
  for (const style of STYLES) {
    const [good, bad] = [spell({ style }, GOOD[style]), spell({ style }, poor)];
    // A quick bowler's reward is wickets; a spinner's is wickets for far fewer runs.
    const spin = BOWLERS[style].spin;
    assert.ok(good.avg < bad.avg * (spin ? 1.1 : 0.85), `${style} ${good.avg} ${bad.avg}`);
    assert.ok(good.over < bad.over * 0.8, `${style} an over ${good.over} ${bad.over}`);
    assert.ok(good.strike > 8 && good.strike < 70, `${style} strikes every ${good.strike}`);
  }
});

test('batters are harder to get out at each level', () => {
  const [a, b, c] = ([0, 1, 2] as const).map((level) => spell({ level }, GOOD.fast, 2500).avg);
  assert.ok(a < b && b < c, JSON.stringify([a, b, c]));
});

test('overstepping is a no-ball that costs one, and nobody is bowled off it', () => {
  const s = newSpell({ style: 'fast', level: 0, pitch: 'true', field: 'balanced', side: 1, mood: 0.4, seed: 2 });
  for (let i = 0; i < 80; i++) {
    const b = count(s, deliverTo(s, aim({ error: 0.2 })));
    assert.equal(b.extra, 'no-ball');
    assert.equal(b.out, null);
  }
  assert.equal(s.balls, 0);
  assert.equal(s.extras, 80);
});

test('running: a tap runs one, a second tap runs two, and a slow single is run out', () => {
  const r = newRunners();
  call(r, 0.2);
  call(r, 1);
  assert.equal(advance(r, 3.2, 8), false);
  assert.equal(r.runs, 1);
  assert.ok(r.leg && along(r, 3.2) > 0);
  assert.equal(advance(r, 9, 8), true);
  assert.deepEqual([r.runs, r.out], [2, false]);
  const late = newRunners();
  call(late, 1.5);
  assert.equal(advance(late, 3.5, 3.4), true);
  assert.deepEqual([late.runs, late.out], [0, true]);
  assert.equal(risk(newRunners(), 0.2, 4), 'safe');
  assert.equal(risk(newRunners(), 1.5, 3.4), 'no');
});

test('they can be sent back early in a run but not late', () => {
  const r = newRunners();
  call(r, 0);
  assert.equal(sendBack(r, 0.8), true);
  advance(r, 3, 4);
  assert.deepEqual([r.runs, r.leg], [0, null]);
  call(r, 3);
  assert.equal(sendBack(r, 5.2), false);
});

test('a catch arrives where it says, and needs the right place and the right moment', () => {
  for (const task of ['slip', 'high'] as const) for (let i = 0; i < 40; i++) {
    const c = chance(rng(i), task, 2);
    const p = c.hit.at[c.step];
    const u = (p.x - c.man.x) * c.way.y - (p.y - c.man.y) * c.way.x;
    assert.ok(Math.abs(u - c.u) < 0.06 && Math.abs(p.z - c.z) < 0.06, `${task} ${u} ${c.u} ${p.z} ${c.z}`);
    if (c.hit.bounces.length) assert.ok(c.hit.bounces[0] > c.step);
    assert.equal(grab(c, c, 0.02, 2), 'held');
    assert.equal(grab(c, c, 0.2, 2), 'dropped');
    assert.equal(grab(c, c, null, 0), 'dropped');
    assert.equal(grab(c, { u: c.u + 1, z: c.z }, 0, 0), 'missed');
  }
});

test('a throw must be straight and in time', () => {
  for (let i = 0; i < 30; i++) {
    const s = shy(rng(i), 2);
    assert.equal(throwAt(s, { u: 0, z: 0.4 }, 0.6).how, 'out');
    assert.equal(throwAt(s, { u: 0.4, z: 0.4 }, 0.6).how, 'wide');
    assert.equal(throwAt(s, { u: 0, z: 0.4 }, 2.6).how, 'late');
  }
});

test('a ball that stops short of everyone is fetched, not called a boundary', () => {
  for (const x of [0.3, -1, 1.5]) {
    const p = field(rng(1), { x: 0.1, y: 1.9, z: 0.4 }, { x, y: 5, z: -0.8 }, setField('balanced', 1, false));
    assert.ok(p.by, 'someone picks it up');
    assert.ok(p.runs < 4 && p.back > p.step && p.hit.at[p.step]);
  }
});
