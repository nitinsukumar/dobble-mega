import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../rng.ts';
import { past } from './batting.ts';
import { BOWLERS, bowlAt, gripOf, type Style } from './bowling.ts';
import { afterBatting, afterBowling, HIGH, LEVEL } from './confidence.ts';
import { PITCHES } from './flight.ts';
import { landed, moveOn, newWork, planNow, plansFor, targetOf, weakness, type Target } from './plans.ts';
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
    const p = planNow(w, plansFor(BOWLERS[style], 1, facingId(s)), facingId(s))!;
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
    const list = plansFor(b, side, 'x', NEW);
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
    for (const id of ['a', 'b', 'c', 'd', 'e']) for (const p of plansFor(b, side, id)) {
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
    const p = plansFor(BOWLERS.swing, side, 'x').find((x) => x.id === 'nick') ?? plansFor(BOWLERS.swing, side, 'y').find((x) => x.id === 'nick')!;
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
    assert.equal(plansFor(BOWLERS.fast, 1, id)[0]!.way, way);
  }
});
test('a plan moves on when a ball lands, waits when it doesn’t, and starts again for someone new', () => {
  const w = newWork();
  const list = plansFor(BOWLERS.fast, 1, 'a');
  const t = () => targetOf(planNow(w, list, 'a')!, w.step, BOWLERS.fast, 1);
  moveOn(w, t(), 0);
  assert.equal(w.step, 0);
  moveOn(w, t(), 0.8);
  moveOn(w, t(), 0.8);
  assert.equal(t().last, true);
  planNow(w, list, 'b');
  assert.equal(w.step, 0);
});
test('the wrong flick isn’t the ball that was asked for', () => {
  const b = BOWLERS.swing;
  const p = plansFor(b, 1, 'a').find((x) => x.steps.some((s) => s.move === 'away'))!;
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
