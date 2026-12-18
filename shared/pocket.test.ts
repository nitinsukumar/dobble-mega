import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  announce, dayOrdinal, difficultyOf, fitHash, fits, isoOfOrdinal, neighbors, normalizePack, openingCounts, rejectText,
  replay, sameLetters, seasonDay, shareText, shortest, startOf, step, utcToday, validatePack, won,
  type Lexicon, type Pack, type Puzzle, type State, type Tap,
} from './pocket.ts';

// Public example words only (the tutorial and animals demo boards). Nothing from the hidden pack.
const WORDS = ['FAKE', 'CAKE', 'LOAN', 'LOAF', 'BUGS', 'BUNS', 'HEAL', 'SEAL', 'CARE', 'HARE', 'FALL', 'CALL', 'CALF', 'FOAL'];
const lex: Lexicon = new Set(WORDS);
const BAKERY = new Set(['CAKE', 'LOAF', 'BUNS']);
const ANIMALS = new Set(['SEAL', 'HARE', 'CALF']);
const bakery = (w: string) => BAKERY.has(w);
const animals = (w: string) => ANIMALS.has(w);

const tutorial: State = ['FAKE', 'LOAN', 'BUGS', 'C'];
const demo: State = ['HEAL', 'CARE', 'FALL', 'S'];

test('bakery example steps to a win', () => {
  assert.deepEqual(startOf({ words: ['FAKE', 'LOAN', 'BUGS'], pocket: 'C' }), tutorial);
  const a = step(tutorial, 0, 0, lex);
  assert.ok(a.ok);
  assert.deepEqual(a.state, ['CAKE', 'LOAN', 'BUGS', 'F']);
  assert.deepEqual(a.move, { row: 0, col: 0, from: 'FAKE', to: 'CAKE', in: 'C', out: 'F' });
  const b = step(a.state, 1, 3, lex);
  assert.ok(b.ok);
  assert.deepEqual(b.state, ['CAKE', 'LOAF', 'BUGS', 'N']);
  const c = step(b.state, 2, 2, lex);
  assert.ok(c.ok);
  assert.deepEqual(c.state, ['CAKE', 'LOAF', 'BUNS', 'G']);
  assert.equal(won(c.state, bakery), true);
  assert.equal(won(b.state, bakery), false);
});

test('animals example: three swaps, then a spare tap on CALL', () => {
  const taps: Tap[] = [{ row: 0, col: 0 }, { row: 1, col: 0 }, { row: 2, col: 0 }];
  const r = replay(demo, taps, lex);
  assert.ok(r);
  assert.deepEqual(r.state, ['SEAL', 'HARE', 'CALL', 'F']);
  const good = step(r.state, 2, 3, lex);
  assert.ok(good.ok);
  assert.equal(good.state[2], 'CALF');
  const bad = step(r.state, 2, 2, lex);
  assert.deepEqual(bad, { ok: false, reason: 'not-a-word', candidate: 'CAFL' });
  assert.equal(won(good.state, animals), true);
});

test('shortest finds par on both examples and [] when already won', () => {
  assert.equal(shortest(tutorial, bakery, lex)?.length, 3);
  assert.equal(shortest(demo, animals, lex)?.length, 4);
  assert.deepEqual(shortest(['CAKE', 'LOAF', 'BUNS', 'G'], bakery, lex), []);
  assert.equal(shortest(['CAKE', 'LOAF', 'BUNS', 'G'], () => false, lex), null);
});

test('rejected taps leave the input untouched', () => {
  const before = [...demo] as unknown as State;
  assert.deepEqual(step(demo, 3, 0, lex), { ok: false, reason: 'outside' });
  assert.deepEqual(step(demo, 0, 4, lex), { ok: false, reason: 'outside' });
  assert.deepEqual(step(demo, -1, 0, lex), { ok: false, reason: 'outside' });
  assert.deepEqual(step(demo, 0.5, 0, lex), { ok: false, reason: 'outside' });
  const noWord = step(demo, 0, 1, lex);
  assert.deepEqual(noWord, { ok: false, reason: 'not-a-word', candidate: 'HSAL' });
  assert.deepEqual(demo, before);
});

test('a tap that would not change the word is unchanged (repeated letters)', () => {
  const s: State = ['CALL', 'FALL', 'HEAL', 'L'];
  assert.deepEqual(step(s, 0, 2, lex), { ok: false, reason: 'unchanged' });
  assert.deepEqual(step(s, 1, 3, lex), { ok: false, reason: 'unchanged' });
  assert.equal(rejectText({ reason: 'unchanged' }), "That wouldn't change the word");
  // L-pocket boards still conserve letters through every legal neighbour.
  for (const n of neighbors(s, lex)) assert.ok(sameLetters(s, n.state));
});

test('letters are conserved and every step is reversible', () => {
  for (const [start, isFit] of [[tutorial, bakery], [demo, animals]] as const) {
    const path = shortest(start, isFit, lex);
    assert.ok(path);
    let state = start;
    for (const tap of path) {
      const next = step(state, tap.row, tap.col, lex);
      assert.ok(next.ok);
      assert.ok(sameLetters(start, next.state));
      const back = step(next.state, tap.row, tap.col, lex);
      assert.ok(back.ok);
      assert.deepEqual(back.state, state);
      state = next.state;
    }
    assert.equal(won(state, isFit), true);
  }
});

test('a themed word leaving its theme clears that row\'s fit', () => {
  const s = step(tutorial, 0, 0, lex);
  assert.ok(s.ok);
  assert.deepEqual(fits(s.state, bakery), [true, false, false]);
  const back = step(s.state, 0, 0, lex);
  assert.ok(back.ok);
  assert.deepEqual(fits(back.state, bakery), [false, false, false]);
});

test('neighbours come in row then column order', () => {
  const taps = [...neighbors(demo, lex)].map((n) => `${n.tap.row}${n.tap.col}`);
  assert.deepEqual(taps, [...taps].sort());
  for (const n of neighbors(demo, lex)) {
    assert.deepEqual(step(demo, n.tap.row, n.tap.col, lex), { ok: true, state: n.state, move: n.move });
  }
});

test('replay returns null on any illegal tap', () => {
  assert.equal(replay(demo, [{ row: 0, col: 1 }], lex), null);
  const ok = replay(tutorial, [], lex);
  assert.deepEqual(ok, { state: tutorial, moves: [] });
});

test('difficulty bands', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9].map(difficultyOf), ['easy', 'easy', 'medium', 'medium', 'hard', 'hard', 'hard']);
  assert.throws(() => difficultyOf(2));
  assert.throws(() => difficultyOf(10));
});

test('copy: announce, rejects and a spoiler-free share', () => {
  const before: State = ['CAKE', 'LOAN', 'BUGS', 'F'];
  const a = step(before, 1, 3, lex);
  assert.ok(a.ok);
  assert.equal(announce(before, a.move), 'LOAN became LOAF. F went in. N is in your pocket.');
  assert.equal(rejectText({ reason: 'not-a-word', candidate: 'LOAC' }), "LOAC isn't in the play dictionary");
  assert.equal(
    shareText({ id: 'PL-012', swaps: 5, par: 4, assisted: false }),
    'Pocket Letter PL-012\nSolved in 5 · Best possible 4\n🟧🟧🟧🟧🟧\nnitinsugu.io/pocket',
  );
  assert.match(shareText({ id: 'PL-012', swaps: 5, par: 4, assisted: true }), /Solved in 5 · Best possible 4 · with help/);
  assert.match(shareText({ id: 'PL-012', swaps: 5, par: 4, assisted: false, url: 'x.test/p' }), /x\.test\/p$/);
});

test('UTC season days', () => {
  const start = '2027-01-01';
  assert.equal(seasonDay(start, Date.UTC(2027, 0, 1, 0, 0)), 1);
  assert.equal(seasonDay(start, Date.UTC(2027, 0, 1, 23, 59, 59, 999)), 1);
  assert.equal(seasonDay(start, Date.UTC(2027, 0, 2, 0, 0, 0, 0)), 2);
  assert.equal(seasonDay(start, Date.UTC(2026, 11, 31, 23, 59, 59, 999)), 0);
  assert.equal(seasonDay(start, Date.UTC(2026, 11, 30, 12)), -1);
  assert.equal(utcToday(Date.UTC(2027, 1, 28, 23, 59)), '2027-02-28');
  assert.equal(isoOfOrdinal(dayOrdinal('2028-02-29')), '2028-02-29');
  assert.equal(dayOrdinal('1970-01-02'), 1);
  assert.throws(() => dayOrdinal('2027-02-30'));
  assert.throws(() => dayOrdinal('tomorrow'));
});

test('fitHash is deterministic, 16 hex chars and salt-sensitive', () => {
  const h = fitHash('salt-a', 'CAKE');
  assert.match(h, /^[0-9a-f]{16}$/);
  assert.equal(fitHash('salt-a', 'CAKE'), h);
  assert.notEqual(fitHash('salt-b', 'CAKE'), h);
  assert.notEqual(fitHash('salt-a', 'CAKS'), h);
  assert.notEqual(h.slice(0, 8), h.slice(8));
});

// ---- Whole pack, read at runtime from the gitignored data folder ----

const PACK_PATH = new URL('../server/pocket-data/pocket_letter_puzzles.json', import.meta.url);
const havePack = existsSync(PACK_PATH);
const skip = havePack ? false : 'server/pocket-data/pocket_letter_puzzles.json is absent; whole-pack checks skipped';
const pack: Pack | null = havePack ? normalizePack(JSON.parse(readFileSync(PACK_PATH, 'utf8'))) : null;
const packLex = (): Lexicon => new Set(pack!.dictionary);
const acceptedOf = (p: Puzzle) => new Set(pack!.themes.find((t) => t.id === p.theme)!.accepted);
const all = () => [...pack!.examples, ...pack!.daily, ...pack!.duels];

test('pack: validatePack is clean', { skip }, () => {
  assert.deepEqual(validatePack(pack!), []);
});

test('pack: every board has BFS par and a solution that replays to a win', { skip }, () => {
  const lx = packLex();
  assert.equal(all().length, 614);
  for (const p of all()) {
    const acc = acceptedOf(p);
    const isFit = (w: string) => acc.has(w);
    assert.equal(shortest(startOf(p), isFit, lx)?.length, p.par, `${p.id} par`);
    const r = replay(startOf(p), p.solution, lx);
    assert.ok(r, `${p.id} replays`);
    assert.equal(won(r.state, isFit), true, `${p.id} wins`);
    assert.deepEqual(r.moves, p.solution, `${p.id} trace`);
  }
});

test('pack: opening counts match the stored ones for all 600 dailies', { skip }, () => {
  const lx = packLex();
  for (const p of pack!.daily) {
    const counts = openingCounts(startOf(p), [...acceptedOf(p)], lx, p.par);
    assert.deepEqual(counts, { legal: p.legalOpenings, optimal: p.optimalOpenings }, p.id);
  }
});

test('pack: quotas and par spread', { skip }, () => {
  const tally = (d: string) => {
    const out: Record<number, number> = {};
    let n = 0;
    for (const p of pack!.daily.filter((x) => x.difficulty === d)) { out[p.par] = (out[p.par] ?? 0) + 1; n++; }
    return { n, out };
  };
  assert.deepEqual(tally('easy'), { n: 250, out: { 3: 145, 4: 105 } });
  assert.deepEqual(tally('medium'), { n: 250, out: { 5: 135, 6: 115 } });
  assert.deepEqual(tally('hard'), { n: 100, out: { 7: 40, 8: 35, 9: 25 } });
});

test('pack: validatePack reports a wrong par and a broken trace', { skip }, () => {
  const wrongPar = structuredClone(pack!);
  wrongPar.daily[0].par += 1;
  assert.ok(validatePack(wrongPar).some((m) => m.includes(wrongPar.daily[0].id)));
  const broken = structuredClone(pack!);
  broken.daily[1].solution[0].to = 'ZZZZ';
  assert.ok(validatePack(broken).some((m) => m.includes(broken.daily[1].id)));
  const shortQuota = structuredClone(pack!);
  shortQuota.daily.pop();
  assert.ok(validatePack(shortQuota).length > 0);
});

test('pack: PL-038 can finish on a different board than its stored route', { skip }, () => {
  const lx = packLex();
  const p = pack!.daily.find((d) => d.id === 'PL-038')!;
  const acc = acceptedOf(p);
  const isFit = (w: string) => acc.has(w);
  const start = startOf(p);
  const stored = replay(start, p.solution, lx);
  assert.ok(stored);
  const key = (s: State) => [...s.slice(0, 3)].sort().join('|');
  const storedKey = key(stored.state);

  // BFS layers out to depth par, remembering one path to every state.
  const paths = new Map<string, { state: State; taps: Tap[] }>([[start.join('|'), { state: start, taps: [] }]]);
  let layer = [start];
  for (let depth = 0; depth < p.par; depth++) {
    const next: State[] = [];
    for (const s of layer) {
      const from = paths.get(s.join('|'))!;
      for (const n of neighbors(s, lx)) {
        const k = n.state.join('|');
        if (paths.has(k)) continue;
        paths.set(k, { state: n.state, taps: [...from.taps, n.tap] });
        next.push(n.state);
      }
    }
    layer = next;
  }
  const wonAtPar = layer.filter((s) => won(s, isFit));
  const other = wonAtPar.find((s) => key(s) !== storedKey);
  assert.ok(other, 'a won state with different words exists at par');
  const path = paths.get(other.join('|'))!.taps;
  assert.equal(path.length, p.par);
  const r = replay(start, path, lx);
  assert.ok(r);
  assert.equal(won(r.state, isFit), true);
  assert.notEqual(key(r.state), storedKey);
});
