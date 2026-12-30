import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flickOf, read, type Dot } from './gesture.ts';

/** a path through the points, sampled every 8 ms */
const path = (ms: number, ...pts: [number, number][]): Dot[] => {
  const n = Math.max(2, Math.round(ms / 8));
  return Array.from({ length: n + 1 }, (_, i) => {
    const f = (i / n) * (pts.length - 1);
    const k = Math.min(pts.length - 2, Math.floor(f));
    return { x: pts[k][0] + (pts[k + 1][0] - pts[k][0]) * (f - k), y: pts[k][1] + (pts[k + 1][1] - pts[k][1]) * (f - k), t: i * 8 };
  });
};

test('a tap is not a swing', () => {
  assert.equal(read([{ x: 0, y: 0, t: 0 }]), null);
  assert.equal(read(path(80, [200, 600], [203, 590])), null);
});

test('up drives, and its angle, length and speed are aim, depth and pace', () => {
  const s = read(path(120, [200, 600], [200, 450]))!;
  assert.ok(s.up && s.spin === 0 && s.bend === 0 && Math.abs(s.aim) < 1e-9);
  assert.ok(read(path(120, [200, 600], [260, 450]))!.aim > 0.3);
  assert.ok(read(path(120, [200, 600], [140, 450]))!.aim < -0.3);
  assert.ok(read(path(120, [200, 600], [200, 380]))!.depth > s.depth);
  assert.ok(read(path(300, [200, 600], [200, 450]))!.pace < s.pace);
});

test('pulling back first is topspin, more for a longer pull, and a pause does not soften it', () => {
  const small = read(path(200, [200, 600], [200, 630], [200, 460]))!;
  const big = read(path(200, [200, 600], [200, 680], [200, 460]))!;
  assert.ok(small.up && small.spin > 0 && big.spin > small.spin);
  const pull = path(100, [200, 600], [200, 660]);
  const rest = { x: 200, y: 660, t: 700 };
  const drive = path(100, [200, 660], [200, 500]).map((d) => ({ ...d, t: d.t + 708 }));
  const straight = read(path(100, [200, 660], [200, 500]))!;
  assert.ok(Math.abs(read([...pull, rest, ...drive])!.pace - straight.pace) < 0.05);
});

test('down is slice, aimed the way it goes, and a short chop is a drop shot', () => {
  const s = read(path(150, [200, 500], [260, 640]))!;
  assert.ok(!s.up && s.spin < 0 && s.aim > 0.3);
  assert.ok(read(path(150, [200, 500], [200, 545]))!.depth < 0.2);
});

test('only a clear curve bends the ball, towards where the path turns', () => {
  assert.equal(read(path(150, [200, 600], [208, 520], [200, 440]))!.bend, 0);
  // bows right, then comes back left
  assert.ok(read(path(150, [200, 600], [245, 520], [200, 440]))!.bend < 0);
  assert.ok(read(path(150, [200, 600], [155, 520], [200, 440]))!.bend > 0);
});

test('a bigger screen needs a bigger swing', () => {
  const small = read(path(120, [200, 600], [200, 450]))!;
  const large = read(path(120, [400, 1200], [400, 900]), 2)!;
  assert.ok(Math.abs(small.depth - large.depth) < 1e-9 && Math.abs(small.pace - large.pace) < 1e-9);
});

/** one path straight after another */
const then = (a: Dot[], b: Dot[]): Dot[] => [...a, ...b.map((d) => ({ ...d, t: d.t + a.at(-1)!.t + 8 }))];

test('letting go after a slow slide is a steady shot, however far it went', () => {
  assert.equal(flickOf(path(600, [200, 600], [290, 560])), null);
  assert.equal(flickOf(path(140, [200, 600], [330, 590])), null);
});

test('a flick at the end picks the shot, and leaves the target where the slide put it', () => {
  const slide = path(500, [200, 600], [260, 590]);
  const up = flickOf(then(slide, path(110, [260, 590], [262, 440])))!;
  assert.ok(up.shot === 'power' && !up.quick && Math.abs(up.from - slide.length) <= 2, JSON.stringify(up));
  const pull = flickOf(then(slide, path(220, [260, 590], [260, 660], [262, 480])))!;
  assert.ok(pull.shot === 'topspin' && Math.abs(pull.from - slide.length) <= 2, JSON.stringify(pull));
  const down = flickOf(then(slide, path(110, [260, 590], [262, 700])))!;
  assert.ok(down.shot === 'slice' && !down.quick, JSON.stringify(down));
});

test('one quick stroke with no aiming first says so, and carries its direction', () => {
  const s = flickOf(path(120, [200, 600], [260, 450]))!;
  assert.ok(s.quick && s.shot === 'power' && s.aim > 0.3);
});
