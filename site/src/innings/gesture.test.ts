import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flickOf, isTap, type Dot, fingersOf } from './gesture.ts';

const path = (dx: number, dy: number, ms: number, wait = 0): Dot[] => {
  const dots: Dot[] = [{ x: 100, y: 500, t: 0 }];
  for (let i = 0; i <= 6; i++) dots.push({ x: 100 + (dx * i) / 6, y: 500 + (dy * i) / 6, t: wait + (ms * i) / 6 });
  return dots;
};
test('a flick points where the thumb went', () => {
  assert.ok(Math.abs(flickOf(path(0, -60, 80), 1)!.aim) < 1);
  assert.ok(Math.abs(flickOf(path(60, 0, 80), 1)!.aim - 90) < 1);
  assert.ok(Math.abs(flickOf(path(-50, -50, 80), 1)!.aim + 45) < 1);
  assert.ok(Math.abs(flickOf(path(0, 60, 80), 1)!.aim) > 179);
});
test('holding first puts it in the air, a quick flick keeps it down', () => {
  assert.equal(flickOf(path(0, -60, 80), 1)!.loft, false);
  assert.equal(flickOf(path(0, -60, 80, 400), 1)!.loft, true);
});
test('a tap, a small wobble and a slow drift are not flicks', () => {
  assert.equal(flickOf(path(6, -6, 80), 1), null);
  assert.equal(isTap(path(6, -6, 80), 1), true);
  assert.equal(flickOf(path(0, -60, 900), 1), null);
  assert.equal(isTap(path(0, -60, 900), 1), false);
});
test('the same thumb movement counts on a bigger screen', () => {
  assert.equal(flickOf(path(0, -50, 80), 2), null);
  assert.ok(flickOf(path(0, -100, 80), 2));
});

test('a flick as the ball is let go is told apart from sliding to aim', () => {
  const slide = Array.from({ length: 20 }, (_, i) => ({ x: 100 + i * 2, y: 300, t: i * 16 }));
  assert.equal(fingersOf(slide, 1), null);
  const flick = [...slide, { x: 120, y: 300, t: 330 }, { x: 95, y: 302, t: 346 }, { x: 60, y: 303, t: 362 }];
  assert.equal(fingersOf(flick, 1)?.way, 'left');
  assert.equal(fingersOf([{ x: 0, y: 0, t: 0 }, { x: 0, y: 0, t: 500 }, { x: 2, y: 50, t: 540 }], 1)?.way, 'down');
});

test('a flick from a resting thumb counts even when the phone reports it all at once', () => {
  assert.equal(fingersOf([{ x: 50, y: 50, t: 0 }, { x: 100, y: 50, t: 900 }, { x: 100, y: 50, t: 900 }], 1)?.way, 'right');
});
