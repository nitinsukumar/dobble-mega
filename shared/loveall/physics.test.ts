import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HALF_L, SURFACES, flight, launch, netHeight, solve, type SurfaceName } from './physics.ts';

const FROM = { x: 0, y: -12, z: 1 };
const UP = { x: 0, y: 1 };
const hit = (speed: number, climb: number, top = 0, side = 0, s: SurfaceName = 'hard') => {
  const f = flight(launch(FROM, speed, climb, UP, top, side), SURFACES[s]);
  const a = f.at[f.bounces[0]];
  const b = f.at[f.bounces[1]];
  const peak = Math.max(...f.at.slice(f.bounces[0], f.bounces[1]).map((p) => p.z));
  return { f, a, b, peak, time: f.bounces[1] - f.bounces[0], pace: (b.y - a.y) / (f.bounces[1] - f.bounces[0]) };
};

test('topspin dips, slice floats, and side spin bends', () => {
  const flat = hit(25, 0.12);
  assert.ok(hit(25, 0.12, 300).a.y < flat.a.y - 2);
  assert.ok(hit(25, 0.12, -200).a.y > flat.a.y + 1);
  assert.ok(hit(25, 0.12, 0, 200).a.x > 0.5);
  assert.ok(hit(25, 0.12, 0, -200).a.x < -0.5);
  assert.equal(flat.a.x, 0);
});

test('clay sits up and slows the ball, grass keeps it low and quick', () => {
  const on = (s: SurfaceName) => hit(27, 0.08, -120, 0, s);
  const [clay, hard, grass] = [on('clay'), on('hard'), on('grass')];
  assert.ok(clay.peak > hard.peak && hard.peak > grass.peak);
  assert.ok(clay.pace < hard.pace && hard.pace < grass.pace);
});

test('landing at the same spot, topspin kicks higher than slice', () => {
  const to = (top: number) => {
    const s = solve(FROM, { x: 0, y: 10 }, 24, top);
    const f = flight(launch(FROM, s.speed, s.climb, s.heading, top, 0), SURFACES.hard);
    return Math.max(...f.at.slice(f.bounces[0], f.bounces[1]).map((p) => p.z));
  };
  assert.ok(to(300) > to(-150) + 0.4);
});

test('the solver lands on the target when the pace allows it', () => {
  for (const [x, y, pace] of [[0, 10, 22], [3, 9, 24], [-3, 5, 15], [1, 3, 11], [0, 10.5, 9]]) {
    const s = solve(FROM, { x, y }, pace, 120);
    const f = flight(launch(FROM, s.speed, s.climb, s.heading, 120, 0), SURFACES.hard);
    const p = f.at[f.bounces[0]];
    assert.ok(Math.hypot(p.x - x, p.y - y) < 0.45, `${x},${y} at ${pace}: landed ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
    assert.equal(f.net, null);
  }
});

test('too hard and flat goes long; topspin brings the same pace in', () => {
  const land = (top: number) => {
    const s = solve({ x: 0, y: -12, z: 0.8 }, { x: 0, y: 10 }, 43, top);
    const f = flight(launch({ x: 0, y: -12, z: 0.8 }, s.speed, s.climb, s.heading, top, 0), SURFACES.hard);
    return f.at[f.bounces[0]].y;
  };
  assert.ok(land(0) > HALF_L, `flat landed ${land(0)}`);
  assert.ok(land(380) < HALF_L, `topspin landed ${land(380)}`);
});

test('the net stops a low ball, and a net cord trickles over', () => {
  const low = hit(25, -0.03);
  assert.equal(low.f.net?.over, false);
  assert.ok(low.a.y < 0);
  let cord = null;
  for (let c = -0.05; c < 0.14 && !cord; c += 0.0005) {
    const h = hit(25, c);
    if (h.f.net?.over) cord = h;
  }
  assert.ok(cord && cord.a.y > 0 && cord.a.y < 6);
  assert.ok(netHeight(0) < netHeight(4));
});
