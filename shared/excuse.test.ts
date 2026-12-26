import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rng } from './rng.ts';
import { BOT, CHARACTERS, H, HZ, LIVES, STARTERS, TOP, aim, newRun, pack, step, unpack, validWalk, type Run } from './excuse.ts';

/** Heads for the gate; a careful bot steers around people it is about to meet. */
function play(run: Run, careful: boolean, maxSteps = HZ * 240) {
  for (let i = 0; i < maxSteps && !run.over; i++) {
    const gy = run.up ? 60 : H - 60;
    if (!careful) aim(run, run.gateX, gy);
    else {
      let best = Infinity;
      let to: [number, number] = [run.x, run.y];
      for (let k = 0; k < 16; k++)
        for (const v of [0, 40]) {
          const a = (k * Math.PI) / 8;
          const x = run.x + Math.cos(a) * v;
          const y = run.y + Math.sin(a) * v;
          let cost = Math.hypot(x - run.gateX, y - gy) + (x < 12 || x > 348 ? 500 : 0);
          for (const w of run.crowd)
            for (const t of [0.3, 0.6, 1]) {
              const gap = Math.hypot(w.x + Math.cos(w.angle) * 25 * t - (run.x + (x - run.x) * t), w.y + Math.sin(w.angle) * 25 * t - (run.y + (y - run.y) * t));
              if (y > TOP - 10 && y < BOT + 10 && gap < 34) cost += (34 - gap) * 30;
            }
          if (cost < best) (best = cost), (to = [x, y]);
        }
      aim(run, ...to);
    }
    step(run);
  }
  return run;
}

/** An empty station, for checking one rule at a time. */
function empty(two = false) {
  const run = newRun({ two, random: rng(5) });
  run.crowd = [];
  return run;
}
const cross = (run: Run) => {
  const n = run.score;
  for (let i = 0; i < 600 && run.score === n && !run.over; i++) {
    aim(run, run.gateX, run.up ? 60 : H - 60);
    step(run);
  }
};

test('finishing a crossing records your walk, which then paces back and forth', () => {
  const run = empty();
  cross(run);
  assert.equal(run.score, 1);
  assert.equal(run.up, false, 'now you cross back');
  assert.equal(run.crowd.length, 1);
  const w = run.crowd[0];
  assert.deepEqual([w.kind, w.crossing], ['you', 1]);
  const n = w.path.length - 1;
  let jump = 0;
  for (let i = 0; i < n * 3; i++) {
    const [x, y] = [w.x, w.y];
    step(run);
    jump = Math.max(jump, Math.hypot(w.x - x, w.y - y));
  }
  assert.ok(jump < 5, 'never teleports');
});

test('there is no clock: you can wait as long as you like', () => {
  const run = empty();
  aim(run, run.x, 300);
  for (let i = 0; i < HZ * 120; i++) step(run);
  assert.equal(run.over, null);
  assert.deepEqual(run.lives, [LIVES, LIVES]);
  cross(run);
  assert.equal(run.score, 1);
  assert.ok(run.crowd[0].path.length < HZ * 5, 'the waiting is left out of your walk');
});

test('the far platform is shut away from the gate', () => {
  const run = empty();
  const wrong = run.gateX > 180 ? 40 : 320;
  for (let i = 0; i < HZ * 5; i++) {
    aim(run, wrong, 40);
    step(run);
  }
  assert.equal(run.score, 0);
  assert.ok(run.y > TOP);
});

test('a bump costs a life and sends you back; the third ends the run and names who it was', () => {
  const run = newRun({ random: rng(5) });
  run.score = 4;
  const w = run.crowd[2];
  const bumps: string[] = [];
  for (let i = 0; i < HZ * 60 && !run.over; i++) {
    run.crowd = [w];
    aim(run, w.x, w.y);
    for (const e of step(run))
      if (e.type === 'bump') {
        bumps.push(e.by);
        assert.equal(run.lives[0], LIVES - bumps.length);
        assert.deepEqual([run.y, run.score, run.up, run.rec.length], [H - 42, 4, true, 0]);
      }
  }
  assert.deepEqual(bumps, [w.name, w.name]);
  assert.equal(run.over?.by.name, w.name);
});

test('two players take turns after every crossing', () => {
  const run = empty(true);
  cross(run);
  assert.equal(run.seat, 1);
  assert.equal(run.crowd[0].name, 'Player 1');
  // Lives are each player's own: Player 2 bumps into Player 1's walk.
  for (let i = 0; i < HZ * 60 && run.lives[1] === LIVES; i++) {
    aim(run, run.crowd[0].x, run.crowd[0].y);
    step(run);
  }
  assert.deepEqual([run.lives, run.seat], [[LIVES, LIVES - 1], 1]);
});

test('friends take the characters’ places, so every run starts equally crowded', () => {
  const run = empty();
  cross(run);
  const path = pack(run.lastWalk!);
  const next = newRun({ friends: [{ userId: 7, name: 'Bo', path }], random: rng(1) });
  assert.equal(next.crowd.length, STARTERS);
  assert.deepEqual(next.crowd.map((w) => w.kind), ['friend', 'character', 'character', 'character']);
});

test('every regular walks the whole hall at a believable pace, and all of them turn up', () => {
  for (const c of CHARACTERS)
    for (let s = 1; s <= 40; s++) {
      const p = c.walk(rng(s));
      assert.ok(Math.abs(p[0][1] - BOT) < 1 && Math.abs(p[p.length - 1][1] - TOP) < 1, `${c.name} goes edge to edge`);
      p.forEach(([x, y], i) => {
        assert.ok(x >= 10 && x <= 350 && y >= TOP && y <= BOT, `${c.name} stays in the hall`);
        if (i) assert.ok(Math.hypot(x - p[i - 1][0], y - p[i - 1][1]) < 7, `${c.name} never jumps`);
      });
    }
  const met = new Set<string>();
  for (let s = 1; s <= 60; s++) {
    const names = newRun({ random: rng(s) }).crowd.map((w) => w.name);
    assert.equal(new Set(names).size, STARTERS, 'four different people');
    names.forEach((n) => met.add(n));
  }
  assert.equal(met.size, CHARACTERS.length);
});

test('a real walk survives saving; made-up ones are refused', () => {
  const run = empty();
  for (let n = 0; n < 6; n++) {
    run.crowd = [];
    cross(run);
    const flat = pack(run.lastWalk!);
    assert.ok(validWalk(flat));
    const back = unpack(flat);
    assert.ok(Math.abs(back.length - run.lastWalk!.length) <= 3, 'same pace');
  }
  const good = pack(run.lastWalk!);
  assert.equal(validWalk(good.slice(0, 60)), false, 'stops halfway');
  assert.equal(validWalk([...good.slice(0, 20), 5000, 300, ...good.slice(22)]), false, 'outside the hall');
  assert.equal(validWalk(good.map((n, i) => (i === 20 ? (n + 180) % 340 : n))), false, 'teleports');
  assert.equal(validWalk('nope'), false);
});

test('care pays: dodging beats walking straight at the gate', () => {
  const avg = (careful: boolean) => {
    let sum = 0;
    for (let s = 1; s <= 30; s++) sum += play(newRun({ random: rng(s) }), careful).score;
    return sum / 30;
  };
  const straight = avg(false);
  const dodge = avg(true);
  console.log(`# straight ${straight.toFixed(1)}, dodging ${dodge.toFixed(1)}`);
  assert.ok(dodge > straight * 3 && dodge > 8, `straight ${straight}, dodging ${dodge}`);
});
