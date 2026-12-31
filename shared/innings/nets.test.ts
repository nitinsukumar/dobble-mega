import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../rng.ts';
import { bestShot, choose, fitOf, idealStep, meet, past, shotOf, stepAt, type ShotId } from './batting.ts';
import { BALLS, BOWLERS, bowl, type Ball, type Delivery, type Style } from './bowling.ts';
import { PITCHES, strike, type V } from './flight.ts';
import { newNets, next, play, type Level, type Setup } from './nets.ts';

const setup = (o: Partial<Setup> = {}): Setup => ({ style: 'fast', level: 1, pitch: 'true', field: 'balanced', side: 1, seed: 1, ...o });
const STYLES = Object.keys(BOWLERS) as Style[];
const AIMS = [0, 12, 40, 60, 90, 135, -28, -55, -85, -140];
const best = (d: Delivery, side: 1 | -1) => AIMS.map((a) => ({ a, f: fitOf(choose(a, d), d, side) })).sort((x, y) => y.f - x.f)[0];

test('every ball pitches where it is aimed, at a believable pace', () => {
  for (const b of Object.keys(BALLS) as Ball[]) {
    const style = STYLES.find((s) => BOWLERS[s].mix.some((m) => b in m))!;
    for (let i = 0; i < 20; i++) {
      const d = bowl(rng(i), BOWLERS[style], 2, PITCHES.true, 1, b);
      assert.ok(d.path.bounces.length > 0 && d.pitch.y > -0.5 && d.pitch.y < 13, `${b} pitches at ${d.pitch.y}`);
      const p = d.path.at[stepAt(d, 1.5)];
      assert.ok(Number.isFinite(p.x) && Math.abs(p.x) < 1.6 && p.z < 2.6, `${b} ${JSON.stringify(p)}`);
      const t = stepAt(d, 1.5) / 240;
      assert.ok(BOWLERS[style].spin ? t > 0.6 && t < 1.3 : t > 0.42 && t < 0.85, `${b} takes ${t}`);
    }
  }
});

test('a bouncer rises, a yorker does not, and a leg break turns the other way from an off break', () => {
  const at = (s: Style, b: Ball) => {
    let z = 0;
    let turn = 0;
    for (let i = 0; i < 30; i++) {
      const d = bowl(rng(i), BOWLERS[s], 2, PITCHES.true, 1, b);
      z += d.path.at[stepAt(d, 1.2)].z / 30;
      turn += d.turned / 30;
    }
    return { z, turn };
  };
  assert.ok(at('fast', 'bouncer').z > 1.25 && at('fast', 'yorker').z < 0.3);
  // Metres across for each metre on: about 4 degrees.
  const [leg, off, googly] = [at('legspin', 'legbreak').turn, at('offspin', 'offbreak').turn, at('legspin', 'googly').turn];
  assert.ok(leg > 0.05 && off < -0.045 && googly < -0.045, JSON.stringify({ leg, off, googly }));
});

test('a clean loft clears the rope and a clean drive beats the infield along the ground', () => {
  const six = strike({ x: 0, y: 2, z: 0.6 }, { x: 0, y: 36 * Math.cos(0.55), z: 36 * Math.sin(0.55) });
  assert.ok(six.six && six.carry > 65 && six.carry < 125, String(six.carry));
  const four = strike({ x: 0, y: 2, z: 0.4 }, { x: 20, y: 25, z: -1 });
  assert.ok(four.rope !== null && !four.six);
});

/** Bats a while with a given spread of timing, choosing either the best shot or one at random. */
function bat(o: Partial<Setup>, spread: number, smart: boolean, balls = 600, loft = 0.12) {
  const n = newNets(setup(o));
  const r = rng(99);
  for (let i = 0; i < balls; i++) {
    const d = next(n);
    const b = best(d, n.setup.side);
    const aim = smart ? b.a : AIMS[Math.floor(r() * AIMS.length)];
    const noise = (r() + r() + r() + r() - 2) * 1.73 * spread * 240;
    if (smart && b.f < 0.3) play(n, d, { step: Math.round(idealStep(d, shotOf('defend')) + noise), aim: null, force: 0, loft: false });
    else play(n, d, { step: Math.round(idealStep(d, choose(aim, d)) + noise), aim: aim * n.setup.side, force: 0.8, loft: r() < loft });
  }
  return { rate: (n.runs / n.balls) * 100, avg: n.runs / Math.max(1, n.outs), outs: n.outs };
}

test('choosing the right shot matters more than hitting everything', () => {
  for (const style of STYLES) {
    const good = bat({ style }, 0.03, true);
    const wild = bat({ style }, 0.03, false);
    assert.ok(good.avg > wild.avg * 1.8, `${style} ${JSON.stringify({ good, wild })}`);
  }
});

test('better timing scores more, and each level is harder', () => {
  const sharp = bat({}, 0.018, true);
  const slow = bat({}, 0.06, true);
  assert.ok(sharp.avg > slow.avg * 1.5, JSON.stringify({ sharp, slow }));
  const [club, , top] = ([0, 1, 2] as Level[]).map((level) => bat({ level, style: 'legspin' }, 0.045, true, 1500));
  assert.ok(club.avg > top.avg, JSON.stringify({ club, top }));
});

test('a well-timed shot is usually worth something, more so at the lower levels', () => {
  const scored = (style: Style, level: Level) => {
    const n = newNets(setup({ style, level }));
    const r = rng(9);
    let [clean, paid] = [0, 0];
    for (let i = 0; i < 800; i++) {
      const d = next(n);
      // Roughly the right direction, not knowing where the gaps are.
      const aim = bestShot(d, 1).aim + (r() - 0.5) * 36;
      const res = play(n, d, { step: Math.round(idealStep(d, choose(aim, d)) + (r() + r() + r() - 1.5) * 12), aim, force: 0.7, loft: false });
      if (!res.contact || !['middle', 'good'].includes(res.contact.how) || res.contact.shot.id === 'defend') continue;
      clean++;
      if (res.runs) paid++;
    }
    return paid / clean;
  };
  for (const style of STYLES) {
    const [club, top] = [scored(style, 0), scored(style, 2)];
    assert.ok(club > 0.55 && top > 0.25 && club > top, `${style} ${JSON.stringify({ club, top })}`);
  }
});

test('leaving a straight one is out, and a wide one is safe', () => {
  let bowled = 0;
  for (let i = 0; i < 200; i++) {
    const d = bowl(rng(i), BOWLERS.fast, 1, PITCHES.true, 1);
    const p = d.path.at[stepAt(d, 0)];
    const { out } = past(d, 1, false);
    if (Math.abs(p.x) > 0.3 || p.z > 0.9) assert.equal(out, null);
    if (out) bowled++;
  }
  assert.ok(bowled > 10 && bowled < 120, String(bowled));
});

test('the same ball in a mirror is the same shot for a left-hander', () => {
  const flip = (p: V): V => ({ ...p, x: -p.x });
  for (let i = 0; i < 120; i++) {
    const d = bowl(rng(i), BOWLERS[STYLES[i % 4]], 1, PITCHES.true, 1);
    const m: Delivery = { ...d, path: { ...d.path, at: d.path.at.map(flip), v: d.path.v.map(flip) }, pitch: { ...d.pitch, x: -d.pitch.x }, turned: -d.turned, swung: -d.swung };
    const aim = AIMS[i % AIMS.length];
    const step = idealStep(d, choose(aim, d)) + (i % 9) - 4;
    const who = { settled: 0, ease: 1, read: 0.8 };
    const a = meet(rng(i), d, { step, aim, force: 0.8, loft: false }, { side: 1, ...who });
    const b = meet(rng(i), m, { step, aim: -aim, force: 0.8, loft: false }, { side: -1, ...who });
    assert.equal(a.how, b.how);
    if (a.v) assert.ok(Math.abs(a.v.x + b.v!.x) < 1e-6 && Math.abs(a.v.y - b.v!.y) < 1e-6);
  }
});

test('bowlers adjust to a left-hander instead of feeding them', () => {
  for (const style of ['offspin', 'swing'] as const) {
    // Timing poor enough that both get out often: an average off one wicket says nothing.
    const r = bat({ style }, 0.065, true, 3000);
    const l = bat({ style, side: -1 }, 0.065, true, 3000);
    assert.ok(l.avg < r.avg * 2.2 && l.avg > r.avg / 2.2, `${style} ${JSON.stringify({ r, l })}`);
  }
});

test('the same seed bowls the same over', () => {
  const [a, b] = [newNets(setup()), newNets(setup())];
  for (let i = 0; i < 6; i++) assert.deepEqual(next(a).pitch, next(b).pitch);
});
