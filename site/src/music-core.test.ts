import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOX_SETS, beatsDue, gapFor, loadToggle, makeImpulse, makeMotif, makePhrase, motifPhrase, varyMotif, mulberry32, runScheduler, saveToggle } from './music-core.ts';

test('the seeded generator repeats for a seed and differs between seeds', () => {
  const a = mulberry32(7), b = mulberry32(7), c = mulberry32(8);
  const xs = Array.from({ length: 5 }, () => a());
  assert.deepEqual(xs, Array.from({ length: 5 }, () => b()));
  assert.notDeepEqual(xs, Array.from({ length: 5 }, () => c()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
});

test('phrases have 2 to 5 notes, rising in time, staying in the set and in range', () => {
  const rng = mulberry32(42);
  const seenLens = new Set<number>();
  for (let i = 0; i < 300; i++) {
    const set = i % 2 ? BOX_SETS.minor : BOX_SETS.wholeTone;
    const p = makePhrase(rng, set);
    seenLens.add(p.length);
    assert.ok(p.length >= 2 && p.length <= 5);
    assert.equal(p[0]!.at, 0);
    for (let k = 1; k < p.length; k++) assert.ok(p[k]!.at > p[k - 1]!.at + 0.4);
    for (const n of p) {
      assert.ok(n.vel > 0 && n.vel <= 1);
      const semis = Math.round(12 * Math.log2(n.freq / 880));
      assert.ok(set.some((s) => s === semis || s - 12 === semis), `${semis} not in set`);
      assert.ok(n.freq >= 440 && n.freq <= 1800);
    }
  }
  assert.deepEqual([...seenLens].sort(), [2, 3, 4, 5]);
});

test('gaps shrink with intensity but stay positive', () => {
  const lo = gapFor(mulberry32(1), 4, 12, 0), hi = gapFor(mulberry32(1), 4, 12, 1);
  assert.ok(lo >= 4 && lo <= 12);
  assert.ok(hi < lo && hi >= 2);
});

test('the scheduler fires everything due inside the window, once, and never stalls', () => {
  const fired: number[] = [];
  const next = runScheduler(10, 13, (t) => {
    fired.push(t);
    return t + 1;
  });
  assert.deepEqual(fired, [10, 11, 12]);
  assert.equal(next, 13);
  // an event that forgets to advance cannot loop forever
  const n2 = runScheduler(0, 1, () => 0);
  assert.ok(n2 >= 1);
  assert.equal(runScheduler(20, 13, () => assert.fail('nothing is due')), 20);
});

test('beats keep their grid across windows, with no drift or double beat', () => {
  let idx = 0;
  const times: number[] = [];
  for (let now = 100; now < 130; now += 0.2) {
    const r = beatsDue(100.3, 1, idx, now + 1.2);
    idx = r.nextIndex;
    times.push(...r.beats.map((b) => b.time));
  }
  assert.equal(new Set(times).size, times.length);
  times.forEach((t, i) => assert.ok(Math.abs(t - (100.3 + i)) < 1e-9));
  assert.ok(times.length >= 30);
});

test('the reverb impulse is stereo, decays, and is bounded', () => {
  const [l, r] = makeImpulse(8000, 3.5, mulberry32(3));
  assert.equal(l.length, 28000);
  assert.equal(r.length, 28000);
  const rms = (a: Float32Array, from: number, to: number) => Math.sqrt(a.slice(from, to).reduce((s, x) => s + x * x, 0) / (to - from));
  assert.ok(rms(l, 1000, 5000) > 4 * rms(l, 22000, 26000));
  assert.ok(l.every((x) => Math.abs(x) <= 1));
  assert.notDeepEqual(Array.from(l.slice(0, 50)), Array.from(r.slice(0, 50)));
});

test('the toggle defaults on, saves, and survives a broken store', () => {
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  assert.equal(loadToggle(store, 'case.music'), true);
  saveToggle(store, 'case.music', false);
  assert.equal(mem.get('case.music'), '0');
  assert.equal(loadToggle(store, 'case.music'), false);
  saveToggle(store, 'case.music', true);
  assert.equal(loadToggle(store, 'case.music'), true);
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  assert.equal(loadToggle(broken, 'x'), true);
  assert.doesNotThrow(() => saveToggle(broken, 'x', false));
  assert.equal(loadToggle(null, 'x'), true);
});

test('after a stall, past-due beats and events are skipped, not replayed', () => {
  // the tab slept from t=100 to t=130: beats on the 1 s grid before 129.95 are dropped, and the index lands on the grid
  const r = beatsDue(100, 1, 1, 131.4, 130);
  assert.deepEqual(r.beats.map((b) => b.index), [130 - 100, 131 - 100, 132 - 100, 133 - 100].filter((i) => 100 + i < 131.4 && 100 + i >= 129.95));
  assert.ok(r.beats.every((b) => b.time >= 129.95));
  assert.equal(r.nextIndex, 32);
  const fired: number[] = [];
  runScheduler(100, 131.4, (t) => (fired.push(t), t + 5), 130);
  assert.ok(fired.every((t) => t >= 129.95) && fired.length <= 4);
});

test('the motif is three notes, comes back changed a little, and plays in order', () => {
  const rng = mulberry32(5);
  for (let i = 0; i < 100; i++) {
    const m = makeMotif(rng);
    assert.equal(m.length, 3);
    const v = varyMotif(rng, m);
    assert.equal(v.length, 3);
    assert.notDeepEqual(v, m);
    const p = motifPhrase(v);
    assert.ok(p[0]!.at < p[1]!.at && p[1]!.at < p[2]!.at);
    assert.ok(p.every((n) => n.freq > 300 && n.freq < 3000));
  }
});
