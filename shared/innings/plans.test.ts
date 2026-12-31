import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../rng.ts';
import { past } from './batting.ts';
import { BOWLERS, bowlAt, gripOf, type Style } from './bowling.ts';
import { beyondRing } from './field.ts';
import { afterBatting, afterBowling, HIGH, LEVEL } from './confidence.ts';
import { PITCHES } from './flight.ts';
import { amiss, landed, moveOn, fieldFor, patch, settle, trapOf, newWork, planNow, plansFor, targetOf, weakness, type Target } from './plans.ts';
import { count, deliverTo, facingId, newSpell } from './spell.ts';

const STYLES = Object.keys(BOWLERS) as Style[];
const NEW = { yorker: 0.04, swing: 0.04, length: 0.04, fool: 0.04 };
const aimAt = (t: Target, r: () => number, off = 0.25) => ({ x: t.x + (r() + r() - 1) * off, y: t.y + (r() + r() - 1) * off * 4, fingers: t.fingers, force: 0.8, error: (r() + r() - 1) * 0.08 });
const wild = (r: () => number) => ({ x: (r() - 0.5) * 1.2, y: 3 + r() * 7, fingers: ([null, 'left', 'right', 'up', 'down'] as const)[Math.floor(r() * 5)]!, force: 0.8, error: (r() + r() - 1) * 0.08 });

/** Balls for each wicket over a long spell. */
function strike(style: Style, planned: boolean, balls = 1500) {
  const s = newSpell({ style, level: 0, pitch: 'true', field: 'balanced', side: 1, mood: 0.35, seed: 4 });
  const [r, w] = [rng(8), newWork()];
  for (let i = 0; i < balls; i++) {
    const p = planNow(w, plansFor(BOWLERS[style], 1, weakness(facingId(s), BOWLERS[style].spin)), facingId(s))!;
    const t = targetOf(p, w.step, BOWLERS[style], 1);
    const b = deliverTo(s, planned ? aimAt(t, r) : wild(r), planned ? t : null);
    if (planned) moveOn(w, t, b.landed!);
    count(s, b);
  }
  return balls / Math.max(1, s.wickets);
}
test('bowling to a plan takes wickets sooner than bowling anything', () => {
  for (const style of STYLES) {
    const [plan, any] = [strike(style, true), strike(style, false)];
    assert.ok(plan < any * (BOWLERS[style].spin ? 0.9 : 0.65), `${style}: every ${plan.toFixed(1)}, against ${any.toFixed(1)}`);
    assert.ok(plan > 5, `${style} every ${plan}`);
  }
});
test('a new bowler has at least two plans, to either hand, with either arm', () => {
  for (const style of STYLES) for (const side of [1, -1] as const) for (const arm of [1, -1] as const) {
    const b = { ...BOWLERS[style], arm };
    const list = plansFor(b, side, null, NEW);
    assert.ok(list.length >= 2, `${style} ${side} ${arm}`);
    for (const p of list) p.steps.forEach((_, k) => {
      const t = targetOf(p, k, b, side);
      let good = 0;
      for (let i = 0; i < 20; i++) { const a = { ...t, force: 0.8, error: 0 }; if (landed(t, a, bowlAt(rng(i), b, 1, PITCHES.true, a), b, 2)) good++; }
      assert.ok(good >= 18, `${style} ${side} ${arm} ${p.id} ${k}: ${good}`);
    });
  }
});
test('a plan to hit the stumps does, to either hand and from either arm', () => {
  for (const style of STYLES) for (const side of [1, -1] as const) for (const arm of [1, -1] as const) {
    const b = { ...BOWLERS[style], arm };
    for (const p of plansFor(b, side)) {
      if (p.way !== 'gate') continue;
      const t = targetOf(p, 2, b, side);
      let hit = 0;
      for (let i = 0; i < 40; i++) if (past(bowlAt(rng(i), b, 1, PITCHES.true, { ...t, force: 0.8, error: 0 }), side, true).out) hit++;
      assert.ok(hit >= 30, `${style} ${side} ${arm} ${p.id}: ${hit} of 40`);
    }
  }
});
test('the ball that moves away moves away from a left-hander too', () => {
  for (const side of [1, -1] as const) {
    const p = plansFor(BOWLERS.swing, side).find((x) => x.id === 'nick')!;
    const t = targetOf(p, 2, BOWLERS.swing, side);
    assert.ok(bowlAt(rng(1), BOWLERS.swing, 1, PITCHES.true, { ...t, force: 1, error: 0 }).swung * side > 0.07);
  }
});
test('the plan that suits a batter comes first, and they always have the same weakness', () => {
  for (let i = 0; i < 300; i++) {
    const id = `${i * 7919}-${i % 7}`;
    const way = weakness(id, i % 2 > 0);
    assert.ok(['nick', 'gate', 'skied'].includes(way), `${id} ${way}`);
  }
  for (const id of ['a', 'b', 'kohli', 'smith', 'root']) {
    const way = weakness(id, false);
    assert.equal(weakness(id, false), way);
    assert.equal(plansFor(BOWLERS.fast, 1, way)[0]!.way, way);
  }
});
test('a plan moves on when a ball lands, waits when it doesn’t, and starts again for someone new', () => {
  const w = newWork();
  const list = plansFor(BOWLERS.fast, 1);
  const t = () => targetOf(planNow(w, list, 'a')!, w.step, BOWLERS.fast, 1);
  moveOn(w, t(), 0);
  assert.equal(w.step, 0);
  moveOn(w, t(), 0.8);
  moveOn(w, t(), 0.8);
  assert.equal(t().last, true);
  planNow(w, list, 'b');
  assert.equal(w.step, 0);
  // A single that swaps the batters doesn't undo the work.
  planNow(w, list, 'a');
  assert.equal(w.step, 2);
});
test('at club level, letting go nearly on time lands inside the ring that’s drawn', () => {
  for (const style of STYLES) for (const side of [1, -1] as const) for (const arm of [1, -1] as const) {
    const b = { ...BOWLERS[style], arm };
    for (const p of plansFor(b, side)) p.steps.forEach((_, k) => {
      const t = targetOf(p, k, b, side);
      for (const error of [-0.25, -0.1, 0, 0.1, 0.25]) for (let i = 0; i < 5; i++) {
        const a = { ...t, force: 0.8, error, steady: 0 as const };
        const d = bowlAt(rng(i), b, 1, PITCHES.true, a);
        const size = patch(0);
        assert.ok(Math.hypot((d.pitch.x - t.x) / size.x, (d.pitch.y - t.y) / size.y) < 0.6, `${style} ${p.id} ${k} at ${error}`);
        assert.ok(landed(t, a, d, b, 0) > 0);
      }
    });
  }
});
test('a wandering thumb stays on the target, a real move leaves it, and a miss says why', () => {
  const b = BOWLERS.fast;
  const t = targetOf(plansFor(b, 1)[0]!, 0, b, 1);
  assert.deepEqual(settle(t, { x: t.x + 0.1, y: t.y - 0.5 }, 0), { x: t.x, y: t.y });
  assert.deepEqual(settle(t, { x: t.x + 0.6, y: t.y }, 0), { x: t.x + 0.6, y: t.y });
  const say = (error: number) => { const a = { ...t, force: 0.8, error, steady: 1 as const }; return amiss(t, a, bowlAt(() => 0.5, b, 1, PITCHES.true, a), b, 1); };
  assert.match(say(-0.24), /Too full. Let go a touch later/);
  assert.match(say(0.24), /Too short. Let go a touch sooner/);
});
test('the wrong flick isn’t the ball that was asked for', () => {
  const b = BOWLERS.swing;
  const p = plansFor(b, 1).find((x) => x.steps.some((s) => s.move === 'away'))!;
  const t = targetOf(p, p.steps.findIndex((s) => s.move === 'away'), b, 1);
  const a = { ...t, fingers: null, force: 0, error: 0 };
  assert.notEqual(gripOf(b, null), gripOf(b, t.fingers));
  assert.equal(landed(t, a, bowlAt(rng(1), b, 1, PITCHES.true, a), b, 0), 0);
});
test('two early wickets bring high confidence, and it fades if you stop earning it', () => {
  const c = { bat: LEVEL, bowl: LEVEL };
  for (const b of [{ runs: 0, landed: 1 }, { runs: 0, out: 'bowled' }, { runs: 0, landed: 1 }, { runs: 0, out: 'caught' }]) afterBowling(c, b);
  assert.ok(c.bowl > HIGH);
  for (let i = 0; i < 30; i++) afterBowling(c, { runs: 1 });
  assert.ok(c.bowl < LEVEL);
  for (let i = 0; i < 20; i++) afterBatting(c, { runs: i % 3 ? 0 : 4, contact: { how: 'middle', shot: { id: 'cover' } } });
  assert.ok(c.bat > HIGH);
  afterBatting(c, { runs: 0, out: 'bowled' });
  assert.equal(c.bat, LEVEL);
});
test('the plans don’t give a weakness away until you know it', () => {
  const order = plansFor(BOWLERS.fast, 1).map((p) => p.id);
  assert.deepEqual(order, plansFor(BOWLERS.fast, 1, null).map((p) => p.id));
  assert.equal(new Set(plansFor(BOWLERS.fast, 1).map((p) => p.way)).size, 3, 'every way of getting out can be tried');
});
test('a plan is as strong as ever the first time, and weaker after that', () => {
  const t = targetOf(plansFor(BOWLERS.fast, 1)[0]!, 2, BOWLERS.fast, 1);
  const k = (fresh?: number) => trapOf(t, 1, 'nick', false, 0, 1, 0.4, 1, fresh)!.k;
  assert.equal(k(), k(1));
  assert.ok(k(0.5) < k() * 0.51);
});
test('each plan has nine fielders for it, never more outside the circle than the rules allow', () => {
  for (const way of ['nick', 'gate', 'skied'] as const) for (const spin of [false, true]) for (const limit of [2, 3, 4, 5, 9]) {
    const f = fieldFor(way, limit, spin);
    assert.equal(f.length, 9, `${way} ${spin} ${limit}`);
    assert.ok(f.filter((s) => beyondRing(s) > 0.5).length <= limit);
  }
  assert.ok(fieldFor('skied', 5, false).filter((s) => beyondRing(s) > 0.5).length >= 4);
});
