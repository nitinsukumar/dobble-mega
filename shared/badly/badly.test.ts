import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rng } from '../rng.ts';
import { FILMS, LANGS } from './films.ts';
import { answer, ask, cleanLangs, deal, newRun, next } from './game.ts';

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
    const q = ask(f, random);
    assert.equal(new Set(q.options).size, 4);
    assert.ok(q.options.includes(f.title));
    for (const o of q.options) assert.ok(FILMS.some((x) => x.title === o && x.lang === f.lang));
  }
});

test('a run never shows a title twice while fresh ones are left, and neither does the next run', () => {
  for (const lang of LANGS) {
    for (let seed = 1; seed <= 20; seed++) {
      const run = newRun([lang], [], rng(seed));
      for (let i = 1; i < 10; i++) next(run);
      const again = newRun([lang], run.deck.slice(0, 10).map((f) => f.id), rng(seed + 100), run.shown);
      for (let i = 1; i < 5; i++) next(again);
      const wrong = again.shown.filter((t) => !again.deck.slice(0, 15).some((f) => f.title === t));
      assert.equal(new Set(run.shown).size, 40, `${lang} ${seed}`);
      assert.equal(new Set(wrong).size, wrong.length, `${lang} ${seed}`);
    }
  }
});

test('a run counts films guessed right, remembers the misses, and never runs dry', () => {
  const run = newRun(['tamil'], [], rng(1));
  const first = run.question.film;
  assert.equal(answer(run, first.title), true);
  next(run);
  assert.equal(answer(run, run.question.options.find((o) => o !== run.question.film.title)!), false);
  assert.equal(run.score, 1);
  assert.deepEqual(run.missed, [run.question.film]);
  while (run.asked <= run.deck.length) next(run);
  assert.equal(run.question.film, first);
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
