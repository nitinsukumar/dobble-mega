import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../rng.ts';
import { EARNED, EVERY, bestShot, choose, idealStep, meet, type Power, type ShotId } from './batting.ts';
import { BOWLERS, bowl, type Ball, type Style } from './bowling.ts';
import { PITCHES, strike } from './flight.ts';
import { canPlay } from './middle.ts';

const r = rng(9);
const ball = (style: Style, only?: Ball) => bowl(r, BOWLERS[style], 1, PITCHES.true, 1, only);
test('every extra shot comes up, from the ball it’s meant for', () => {
  const seen: Record<string, number> = {};
  for (const style of ['fast', 'swing', 'offspin', 'legspin'] as const) for (const only of [undefined, ...(BOWLERS[style].spin ? [] : ['yorker', 'bouncer'] as Ball[])]) for (let k = 0; k < 400; k++) {
    const d = ball(style, only);
    for (const loft of [true, false]) for (let az = -160; az <= 160; az += 20) { const s = choose(az, d, { side: 1, loft, can: EVERY }); seen[s.id] = (seen[s.id] ?? 0) + 1; }
  }
  for (const id of ['punch', 'hook', 'upper', 'slog', 'reverse', 'paddle', 'helicopter', 'inside'] as ShotId[]) assert.ok((seen[id] ?? 0) > 60, `${id}: ${seen[id]}`);
});
test('the computer’s batters play as they always did', () => { for (let k = 0; k < 500; k++) { const d = ball('fast'); for (let az = -160; az <= 160; az += 32) assert.ok(!['punch', 'hook', 'upper', 'slog', 'reverse', 'paddle', 'helicopter', 'inside'].includes(choose(az, d).id)); } });
test('in a career some have to be learnt first, and a one-off match has them all', () => {
  assert.ok(canPlay({})('reverse'));
  assert.ok(!canPlay({ skills: {} })('reverse') && canPlay({ skills: {} })('punch'));
  assert.ok(canPlay({ skills: { spin: EARNED.reverse!.at } })('reverse'));
});
test('soft falls short, hard goes further, and hard wants better timing', () => {
  const go = (power: Power, late: number) => { const q = rng(4); let far = 0, n = 0, clean = 0; for (let k = 0; k < 600; k++) { const d = bowl(q, BOWLERS.swing, 1, PITCHES.true, 1); const b = bestShot(d, 1, EVERY); if (b.fit < 0.8 || b.shot.id === 'defend') continue; const c = meet(q, d, { step: idealStep(d, b.shot) + Math.round(late * 240), aim: b.aim, force: 0.8, loft: false, power }, { side: 1, settled: 0.5, ease: 1, read: 0.9, can: EVERY }); n++; if (!c.v || c.how === 'edge') continue; if (c.how !== 'mistimed') clean++; const h = strike(c.at, c.v); const e = h.at.at(-1)!; far += Math.hypot(e.x, e.y); } return { far: far / n, clean: clean / n }; };
  const [s, n, h] = [go(-1, 0.01), go(0, 0.01), go(1, 0.01)];
  assert.ok(s.far < n.far * 0.6 && h.far > n.far * 1.03, `${s.far} ${n.far} ${h.far}`);
  assert.ok(go(1, 0.045).clean < go(-1, 0.045).clean - 0.2);
});
test('the ring shows the right moment whether you hit it along the ground or in the air', () => {
  let [same, all] = [0, 0];
  for (const style of ['fast', 'swing', 'offspin', 'legspin'] as const) for (let k = 0; k < 400; k++) {
    const d = ball(style);
    const b = bestShot(d, 1, EVERY);
    if (b.shot.id === 'defend') continue;
    all++;
    if (Math.abs(idealStep(d, choose(b.aim, d, { side: 1, loft: true, can: EVERY })) - idealStep(d, b.shot)) <= 4) same++;
  }
  assert.ok(same / all > 0.97, `${same} of ${all}`);
});
