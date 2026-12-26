import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REACH, Stick } from './stick.ts';

test('a small push walks slowly, a full push at full speed, resting does nothing', () => {
  const s = new Stick();
  s.press(1, 100, 700);
  s.move(102, 701);
  assert.deepEqual([s.vx, s.vy], [0, 0]);
  s.move(100, 680);
  assert.ok(s.vy < -0.3 && s.vy > -0.7);
  s.move(100, 700 - REACH);
  assert.ok(Math.abs(s.vy + 1) < 1e-9);
});

test('after a long slide, turning back works within a thumb’s width', () => {
  const s = new Stick();
  s.press(1, 100, 700);
  s.move(100, 500);
  assert.ok(Math.abs(Math.hypot(s.vx, s.vy) - 1) < 1e-9, 'never faster than full speed');
  s.move(100, 500 + REACH * 2);
  assert.ok(s.vy > 0.9, 'already walking the other way');
  s.release();
  assert.deepEqual([s.id, s.vx, s.vy], [null, 0, 0]);
});
