import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rng } from '../rng.ts';
import { FILMS, LANGS } from './films.ts';
import { FASTEST_STEP, LIVES, answer, ask, cleanLangs, deal, isOver, newRun, next, stepFor, worth } from './game.ts';

test('every film has three short clues that never use a word from its title', () => {
  assert.ok(FILMS.length >= 200);
  assert.equal(new Set(FILMS.map((f) => f.id)).size, FILMS.length);
  const small = new Set(['the', 'of', 'a', 'in', 'to', 'and', 'back', 'out', 'up', 'men', 'my', 'is', 'me', 'we']);
  for (const f of FILMS) {
    assert.equal(f.clues.length, 3, f.title);
    assert.ok(f.year > 1930 && f.year < 2027, f.title);
    const words = f.title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !small.has(w));
    for (const c of f.clues) {
      assert.ok(c.length >= 8 && c.length <= 90, `${f.title}: ${c.length} letters in "${c}"`);
      const used = c.toLowerCase().split(/[^a-z0-9]+/);
      for (const w of words) if (w.length > 1) assert.ok(!used.includes(w), `${f.title}: "${c}" says "${w}"`);
    }
  }
  for (const l of LANGS) assert.ok(FILMS.filter((f) => f.lang === l).length >= 30, l);
});

test('options are four different titles in the same language, one of them right', () => {
  const random = rng(5);
  for (const f of FILMS) {
    const q = ask(f, 4000, random);
    assert.equal(new Set(q.options).size, 4);
    assert.ok(q.options.includes(f.title));
    for (const o of q.options) assert.ok(FILMS.some((x) => x.title === o && x.lang === f.lang));
  }
});

test('waiting for a better clue costs a point, and the clock speeds up to a limit', () => {
  assert.deepEqual([0, 3999, 4000, 8000, 11_999, 12_000].map((t) => worth(t, 4000)), [3, 3, 2, 1, 1, 0]);
  assert.equal(stepFor(0), 4000);
  assert.ok(stepFor(10) < stepFor(5));
  assert.equal(stepFor(500), FASTEST_STEP);
});

test('three misses end a run', () => {
  const run = newRun(['hindi'], [], rng(1));
  assert.equal(answer(run, run.question.film.title, 100), 3);
  next(run);
  assert.equal(answer(run, run.question.film.title, run.question.step * 2 + 1), 1);
  assert.equal(run.score, 4);
  for (let i = 0; i < LIVES; i++) {
    assert.equal(isOver(run), false);
    next(run);
    assert.equal(answer(run, i ? run.question.options.find((o) => o !== run.question.film.title)! : null, 1), 0);
  }
  assert.ok(isOver(run));
  assert.equal(run.missed.length, LIVES);
});

test('a run ends when its films do', () => {
  const run = newRun(['tamil'], [], rng(1));
  let n = 1;
  for (; ; n++) {
    answer(run, run.question.film.title, 0);
    if (isOver(run)) break;
    next(run);
  }
  assert.equal(n, FILMS.filter((f) => f.lang === 'tamil').length);
});

test('films you haven’t seen come first, then the ones seen longest ago', () => {
  const tamil = FILMS.filter((f) => f.lang === 'tamil').map((f) => f.id);
  const seen = tamil.slice(0, 10);
  const deck = deal(['tamil'], seen, rng(3)).map((f) => f.id);
  assert.equal(deck.length, tamil.length);
  assert.ok(deck.slice(0, -10).every((id) => !seen.includes(id)));
  assert.deepEqual(deck.slice(-10), seen);
});

test('unknown languages are dropped', () => {
  assert.deepEqual(cleanLangs(['tamil', 'klingon', 'english']), ['english', 'tamil']);
  assert.deepEqual(cleanLangs('hindi'), []);
});
