import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HALF_L, HALF_W, SERVICE } from './physics.ts';
import { LAG, aimAt, arm, circle, landing, preview, MISSES, TO_WIN, TOSS_TOP, WINDOW, mulberry, newMatch, serveBox, stand, step, swing, toss, windowOf, yours, type Event, type Match, type Shot, type Swing } from './match.ts';
import { HEROES, PEOPLE, opponent, roster } from './people.ts';
import { POWERS, type PowerId } from './powers.ts';
import { sceneOf } from './story.ts';

const PLAIN: Swing = { aim: 0, depth: 0.75, pace: 0.4, spin: 0.2, bend: 0 };
const events = (m: Match, until: (e: Event) => boolean, limit = 120 * 60): Event => {
  for (let k = 0; k < limit; k++) for (const e of step(m)) if (until(e)) return e;
  throw new Error('nothing happened');
};
/** Serve at the top of the toss. */
const serve = (m: Match, s: Partial<Swing> = {}, off = 0) => {
  while (!toss(m)) step(m);
  while (m.t < TOSS_TOP - LAG + off) step(m);
  swing(m, { ...PLAIN, depth: 0.75, ...s });
};
/** A steady robot. `sd` is how many steps its timing wanders. */
function play(m: Match, sd: number, seed: number, points = 1e9) {
  const r = mulberry(seed);
  const g = () => (r() + r() + r() + r() - 2) * 1.73;
  let plan = m.plan;
  let when = 0;
  const seen: Event[] = [];
  for (let k = 0; k < 120 * 900 && m.phase !== 'over' && points > 0; k++) {
    if (m.server === 0 && toss(m)) when = TOSS_TOP - LAG + Math.round(g() * sd);
    if (m.phase === 'toss' && m.server === 0 && m.t >= when) swing(m, PLAIN);
    if (m.phase === 'rally' && m.hitter === 1 && m.plan) {
      if (plan !== m.plan) {
        plan = m.plan;
        when = plan.i - LAG + Math.round(g() * sd);
      }
      if (m.i === Math.max(1, when)) swing(m, { ...PLAIN, aim: ((m.players[1].x > 0 ? -2.4 : 2.4) - plan!.ball.x * 0.5) / 5.2 + g() * 0.12, pace: 0.5 });
    }
    for (const e of step(m)) {
      seen.push(e);
      if (e.type === 'point') points--;
    }
  }
  return seen;
}

test('a straight, well-timed serve lands in the right box from both sides', () => {
  for (const score of [[0, 0], [1, 0]] as [number, number][]) {
    const m = newMatch({ seed: 3 });
    m.score = score;
    while (m.t < 120) step(m);
    serve(m);
    const e = events(m, (x) => x.type === 'bounce');
    assert.ok(e.type === 'bounce');
    assert.ok(Math.sign(e.at.x) === Math.sign(serveBox(m).x) && e.at.y > 0 && e.at.y < SERVICE, JSON.stringify(e.at));
  }
});

test('two bad serves lose the point, and one does not', () => {
  const m = newMatch({ seed: 3 });
  serve(m, { depth: 1.5, pace: 0.2 });
  events(m, (e) => e.type === 'fault');
  assert.ok(m.second && m.phase === 'ready');
  serve(m, { depth: 1.5, pace: 0.2 });
  const e = events(m, (x) => x.type === 'point');
  assert.ok(e.type === 'point' && e.winner === 1 && e.why === 'double');
  assert.deepEqual(m.score, [0, 1]);
});

test('a toss left alone can be thrown again', () => {
  const m = newMatch({ seed: 1 });
  while (!toss(m)) step(m);
  for (let i = 0; i < TOSS_TOP * 2; i++) step(m);
  assert.equal(m.phase, 'ready');
  assert.deepEqual(m.score, [0, 0]);
});

/** Runs a rally until a ball is on its way to you. */
const incoming = (seed = 5): Match => {
  const m = newMatch({ mode: 'rally', seed });
  while (!(m.phase === 'rally' && m.hitter === 1)) step(m);
  return m;
};

test('a swipe far too soon still meets the ball, early; far too late misses', () => {
  const early = incoming();
  assert.ok(swing(early, PLAIN));
  const e = events(early, (x) => x.type === 'hit');
  assert.ok(e.type === 'hit' && e.seat === 0 && e.timing === 'early');
  const late = incoming();
  const plan = late.plan!;
  while (late.i <= plan.i - LAG + windowOf(late) + 4) step(late);
  assert.equal(swing(late, PLAIN), false);
  const p = events(late, (x) => x.type === 'point');
  assert.ok(p.type === 'point' && p.why === 'missed');
  assert.equal(late.missed, 1);
});

test('a slightly early swipe is as good as a perfect one, and the racket waits for the ball', () => {
  const m = incoming();
  const plan = m.plan!;
  while (m.i < plan.i - LAG - 12) step(m);
  swing(m, PLAIN);
  const e = events(m, (x) => x.type === 'hit');
  assert.ok(e.type === 'hit' && e.timing === 'perfect', JSON.stringify(e));
});

test('timing steers a right-hander: early goes left on the forehand, late goes right', () => {
  const lands = (off: number) => {
    const m = incoming();
    const plan = m.plan!;
    while (m.i < plan.i - LAG + off) step(m);
    const side = plan.side;
    swing(m, PLAIN);
    events(m, (e) => e.type === 'hit');
    return { x: m.flight!.at[m.flight!.bounces[0]].x, side };
  };
  const w = Math.round(WINDOW * 0.7);
  const [early, clean, late] = [lands(-w * 1.8), lands(0), lands(w)];
  assert.ok((early.x - clean.x) * clean.side < -0.3, `${early.x} ${clean.x}`);
  assert.ok((late.x - clean.x) * clean.side > 0.3, `${late.x} ${clean.x}`);
});

test('a drag moves you only within your side, and back to the middle after a shot', () => {
  const m = newMatch({ mode: 'rally', seed: 2 });
  assert.equal(yours(m), false);
  stand(m, 99, 99);
  assert.ok(m.players[0].homeX < 6 && m.players[0].homeY < -2);
  const k = incoming();
  k.players[0].homeX = 4;
  swing(k, PLAIN);
  events(k, (e) => e.type === 'hit');
  assert.equal(k.players[0].homeX, 0);
});

test('rally mode counts shots landed and ends after three misses', () => {
  const m = newMatch({ mode: 'rally', seed: 9 });
  const seen = play(m, 9, 4);
  assert.equal(m.phase, 'over');
  assert.equal(m.missed, MISSES);
  assert.ok(m.shots > 3);
  assert.equal(seen.at(-1)?.type, 'over');
});

test('a match is first to seven by two, and serve swaps after one point, then every two', () => {
  const m = newMatch({ seed: 11 });
  const servers: number[] = [m.server];
  const r = play(m, 7, 2, 5);
  assert.ok(r.length);
  const t = newMatch({ seed: 11 });
  for (let k = 0; k < 6; k++) {
    if (k) servers.push(t.server);
    // hand out the points without playing them
    t.phase = 'pause';
    t.score[k % 2]++;
    t.t = 1e6;
    step(t);
  }
  assert.deepEqual(servers, [0, 1, 1, 0, 0, 1]);
  t.score = [7, 6];
  t.phase = 'pause';
  t.t = 1e6;
  step(t);
  assert.equal(t.phase, 'ready');
  t.score = [8, 6];
  t.phase = 'pause';
  t.t = 1e6;
  assert.deepEqual(step(t), [{ type: 'over', winner: 0 }]);
  assert.equal(TO_WIN, 7);
});

test('the same seed and swings replay the same match', () => {
  const go = () => {
    const m = newMatch({ rung: 3, seed: 77 });
    play(m, 8, 5, 4);
    return JSON.stringify([m.score, m.ball, m.players]);
  };
  assert.equal(go(), go());
});

test('the ladder gets harder: a steady player beats the first and not the last', () => {
  const wins = (rung: number) => {
    let n = 0;
    for (let s = 0; s < 8; s++) {
      const m = newMatch({ rung, seed: s });
      play(m, 8, s + 50);
      if (m.score[0] > m.score[1]) n++;
    }
    return n;
  };
  assert.ok(wins(0) >= 6);
  assert.ok(wins(PEOPLE.length - 1) <= 3);
  assert.ok(opponent(PEOPLE.length).stray < opponent(0).stray);
});

test('nothing a thumb can do breaks the ball', () => {
  const r = mulberry(8);
  for (let n = 0; n < 150; n++) {
    const m = incoming(n % 6);
    const at = m.plan!.i - LAG + Math.round((r() * 2 - 1) * windowOf(m));
    while (m.i < at) step(m);
    swing(m, { aim: (r() * 2 - 1) * 3, depth: r() * 1.6, pace: r(), spin: r() * 2 - 1, bend: r() * 2 - 1 });
    events(m, (e) => e.type === 'hit' || e.type === 'point');
    for (const p of m.flight!.at) assert.ok(Number.isFinite(p.x + p.y + p.z) && Math.abs(p.x) < 60 && Math.abs(p.y) < 90 && p.z < 30);
    assert.ok(m.flight!.bounces.length > 0);
    assert.ok(m.speed < 50, `left the racket at ${m.speed} m/s`);
  }
  assert.ok(HALF_L > SERVICE && HALF_W > 4);
});

test('the ball goes where the target was put, on the path that was shown', () => {
  for (const to of [{ x: -3.5, y: 10.5 }, { x: 0, y: 8.6 }, { x: 3.6, y: 6.5 }, { x: 2, y: 3 }]) {
    const m = incoming();
    const shown = preview(m, to).at(-1)!;
    assert.ok(Math.hypot(shown.x - to.x, shown.y - to.y) < 0.8, `shown ${shown.x.toFixed(1)},${shown.y.toFixed(1)} for ${to.x},${to.y}`);
    while (m.i < m.plan!.i - LAG) step(m);
    swing(m, { ...PLAIN, pace: to.x > 0 ? 1 : 0, to });
    events(m, (e) => e.type === 'hit');
    const land = landing(m)!;
    assert.ok(!land.out && Math.hypot(land.at.x - to.x, land.at.y - to.y) < 0.9, `landed ${land.at.x.toFixed(1)},${land.at.y.toFixed(1)} for ${to.x},${to.y}`);
  }
});

test('a serve lands in the box at its target, first and second', () => {
  for (const second of [false, true]) {
    const m = newMatch({ rung: 0, seed: 5 });
    while (!toss(m)) step(m);
    m.second = second;
    const to = aimAt(m, serveBox(m).x, 5.6);
    while (m.t < TOSS_TOP - LAG) step(m);
    swing(m, { ...PLAIN, to });
    events(m, (e) => e.type === 'hit');
    const land = landing(m)!;
    assert.ok(!land.out && Math.hypot(land.at.x - to.x, land.at.y - to.y) < 0.9);
  }
});

test('the target stays inside the lines, and a shot going out says so', () => {
  const m = incoming();
  const far = aimAt(m, 99, 99);
  assert.ok(far.x < 4.115 && far.y < 11.885);
  while (m.i < m.plan!.i - LAG) step(m);
  swing(m, { ...PLAIN, pace: 1, spin: 0, depth: 1.05 });
  events(m, (e) => e.type === 'hit');
  const land = landing(m)!;
  assert.equal(land.out, land.at.y > 11.885 + 0.04 || Math.abs(land.at.x) > 4.115 + 0.04);
});

/** Hits at `to` this far off the best moment, as a share of the window, and says where it came down. */
const placedAt = (shot: Shot, to: { x: number; y: number }, off: number, seed = 5) => {
  const m = incoming(seed);
  const plan = m.plan!;
  while (m.i < plan.i - LAG + Math.round(off * windowOf(m))) step(m);
  const r = circle(m, to, { shot, ready: 1 });
  assert.ok(swing(m, { ...PLAIN, to, shot, ready: 1 }));
  events(m, (e) => e.type === 'hit');
  const at = m.flight!.at[m.flight!.bounces[0]];
  return { r, from: Math.hypot(at.x - to.x, at.y - to.y), kmh: m.speed * 3.6 };
};

test('every shot lands inside the circle it showed, and a clean one near the middle', () => {
  for (const shot of ['topspin', 'power', 'slice'] as const)
    for (const to of [{ x: -3.7, y: 11 }, { x: 0, y: 8.6 }, { x: 2.5, y: 6 }])
      for (let seed = 1; seed < 5; seed++) {
        assert.ok(placedAt(shot, to, 0, seed).from < 0.45);
        for (const off of [-1.8, -0.9, 0.5, 1]) {
          const s = placedAt(shot, to, off, seed);
          assert.ok(s.from < s.r + 0.4, `${shot} at ${off}: ${s.from.toFixed(2)} m off in a ${s.r.toFixed(2)} m circle`);
        }
      }
});

test('power is faster and riskier than steady, topspin strays least, and slice is slowest', () => {
  const to = { x: 0, y: 9 };
  const [top, power, slice] = (['topspin', 'power', 'slice'] as const).map((k) => placedAt(k, to, 0.9));
  const steady = placedAt('steady', to, 0.9);
  assert.ok(top.r < steady.r && steady.r < power.r && slice.kmh < steady.kmh);
  assert.ok(power.kmh > top.kmh + 10 && top.kmh > slice.kmh + 8, `${power.kmh} ${top.kmh} ${slice.kmh}`);
  assert.ok(power.r > top.r * 1.4 && power.from > top.from);
});

test('being ready early narrows the circle, and being out of position widens it', () => {
  const m = incoming();
  const to = { x: 0, y: 9 };
  assert.ok(circle(m, to, { ready: 1 }) < circle(m, to, { ready: 0 }));
  const near = circle(m, to, { ready: 1 });
  m.players[0].x = m.plan!.x + 9;
  assert.ok(circle(m, to, { ready: 1 }) > near * 1.3);
});

test('hitting down the middle beats the first opponent but not the last', () => {
  const wins = (rung: number) => {
    let n = 0;
    for (let s = 0; s < 5; s++) {
      const m = newMatch({ rung, seed: s });
      for (let k = 0; k < 120 * 900 && m.phase !== 'over'; k++) {
        toss(m);
        const due = m.phase === 'toss' ? m.t - TOSS_TOP + LAG : m.plan && m.hitter === 1 ? m.i - m.plan.i + LAG : -1;
        if (due >= 0 && yours(m) && m.contact === null) swing(m, { ...PLAIN, to: m.phase === 'toss' ? aimAt(m, serveBox(m).x, 5.2) : { x: 0, y: 8.6 } });
        step(m);
      }
      if (m.score[0] > m.score[1]) n++;
    }
    return n;
  };
  assert.ok(wins(0) >= 4);
  assert.ok(wins(PEOPLE.length - 1) <= 1);
});

/** A ball coming to you in a match, with your star called up. */
const charged = (power: PowerId, seed: number): Match | null => {
  const m = newMatch({ rung: seed % 9, seed, you: { ...HEROES[0], power } });
  m.server = 1;
  for (let k = 0; k < 2000 && m.phase !== 'rally'; k++) step(m);
  assert.equal(arm(m), false);
  m.star[0] = 1;
  assert.ok(arm(m));
  while (m.phase === 'rally' && m.plan && m.i < m.plan.i - LAG) step(m);
  return m.phase === 'rally' && m.hitter === 1 ? m : null;
};

test('every power shot lands in, near its target, and empties the star', () => {
  for (const id of Object.keys(POWERS) as PowerId[]) {
    let n = 0;
    for (let seed = 0; seed < 12; seed++) {
      const m = charged(id, seed);
      if (!m) continue;
      const to = { x: ((seed % 3) - 1) * 3, y: 9.5 };
      swing(m, { ...PLAIN, to });
      let hit = false;
      while (m.phase === 'rally' && !hit) hit = step(m).some((e) => e.type === 'power' && e.seat === 0);
      if (!hit) continue;
      n++;
      const f = m.flight!;
      const at = f.at[f.bounces[0]];
      assert.ok(!f.net && Math.hypot(at.x - to.x, at.y - to.y) < 0.6, `${id}: ${at.x.toFixed(1)},${at.y.toFixed(1)}`);
      assert.ok(m.star[0] === 0 && !m.armed[0]);
      for (const p of f.at) assert.ok(Number.isFinite(p.x + p.y + p.z));
    }
    assert.ok(n > 5, `${id} was hit ${n} times`);
  }
});

test('good timing fills the star faster, and a long rally has no stars', () => {
  const fill = (off: number) => {
    const m = newMatch({ seed: 4 });
    m.server = 1;
    for (let k = 0; k < 2000 && m.phase !== 'rally'; k++) step(m);
    while (m.i < m.plan!.i - LAG + off) step(m);
    swing(m, { ...PLAIN, to: { x: 0, y: 8 } });
    events(m, (e) => e.type === 'hit');
    return m.star[0];
  };
  assert.ok(fill(0) > fill(12));
  const m = incoming();
  m.star[0] = 1;
  assert.equal(arm(m), false);
});

test('rivals join as you beat them, and everyone has something to say', () => {
  assert.equal(roster(0).length, 2);
  assert.equal(roster(3).at(-1)!.name, PEOPLE[2].name);
  assert.equal(new Set(roster(9).map((c) => c.power)).size, 11);
  const names = new Set<string | null>([null, 'you', ...PEOPLE.map((p) => p.name)]);
  for (let r = 0; r < 20; r++) for (const w of ['before', 'after'] as const) {
    assert.ok(sceneOf(r, w).length > 0);
    for (const l of sceneOf(r, w)) assert.ok(names.has(l.who) && l.text.length < 150);
  }
});
