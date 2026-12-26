import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeEvent, dayHeading } from './describe.ts';
import type { ActivityEvent } from '../../../shared/activity.ts';

const ev = (e: Partial<ActivityEvent>): ActivityEvent => ({ game: 'glint', mode: 'sprint', detail: null, score: null, rank: null, players: null, result: null, at: 0, ...e });

test('each game reads in plain words', () => {
  assert.deepEqual(describeEvent(ev({ game: 'glint', mode: 'sprint', detail: 'mega', score: 21, players: 1 })), {
    game: 'Glint', what: 'Sprint · Mega deck', outcome: '21 points',
  });
  assert.deepEqual(describeEvent(ev({ game: 'glint', mode: 'rush', detail: 'classic', score: 9, rank: 1, players: 3 })), {
    game: 'Glint', what: 'Rush · Classic deck', outcome: 'Won, 1st of 3, 9 points',
  });
  assert.equal(describeEvent(ev({ game: 'glint', mode: 'rush', detail: 'classic', score: 4, rank: 2, players: 3 })).outcome, '2nd of 3, 4 points');
  assert.equal(describeEvent(ev({ game: 'glint', mode: 'hattrick', detail: 'mega', score: 13 })).what, 'Hat-trick · Mega deck');
  assert.deepEqual(describeEvent(ev({ game: 'handoff', mode: 'daily', detail: 'medium', result: 'done' })), {
    game: 'Word Handoff', what: 'Daily · Medium', outcome: 'Finished',
  });
  assert.equal(describeEvent(ev({ game: 'handoff', mode: 'duel', detail: 'hard', result: 'abandoned' })).outcome, 'Gave up');
  assert.equal(describeEvent(ev({ game: 'handoff', mode: 'practice', detail: 'easy', result: 'playing' })).outcome, 'In progress');
  assert.deepEqual(describeEvent(ev({ game: 'case', mode: 'episode', detail: 'ep1', score: 2, result: 'playing' })), {
    game: 'Case Closed?', what: 'Episode ep1', outcome: '2 chapters done',
  });
  assert.equal(describeEvent(ev({ game: 'case', mode: 'episode', detail: 'ep1', score: 5, result: 'solved' })).outcome, 'Solved the case');
  assert.equal(describeEvent(ev({ game: 'case', mode: 'episode', detail: 'ep1', score: 1, result: 'playing' })).outcome, '1 chapter done');
  assert.deepEqual(describeEvent(ev({ game: 'pocket', mode: 'path', detail: 'Puzzle 12', score: 9, result: 'solved' })), {
    game: 'Pocket Letter', what: 'Puzzle path · Puzzle 12', outcome: 'Solved, 9 swaps',
  });
  assert.deepEqual(describeEvent(ev({ game: 'lastcall', mode: 'versus', detail: 'vs Bo', score: 40, result: 'lost' })), {
    game: 'Last Call', what: 'Versus · vs Bo', outcome: 'Lost, 40 points',
  });
  assert.deepEqual(describeEvent(ev({ game: 'bellwether', mode: 'storm', detail: null, result: 'solved' })), {
    game: 'Bellwether', what: 'Storm Towers', outcome: 'Solved',
  });
  assert.equal(describeEvent(ev({ game: 'excuse', mode: 'solo', score: 1 })).outcome, '1 crossing');
  assert.equal(describeEvent(ev({ game: 'lastcall', mode: 'daily', detail: 'Daily 12', score: 54 })).outcome, '54 points');
  assert.equal(describeEvent(ev({ game: 'bellwether', mode: 'daily', detail: 'Daily 2026-12-20', score: 3, result: 'solved' })).outcome, 'Solved, 3 tries');
  assert.equal(describeEvent(ev({ game: 'bellwether', mode: 'path', score: 1, result: 'solved' })).outcome, 'Solved, 1 try');
  assert.equal(describeEvent(ev({ game: 'bellwether', mode: 'versus', detail: 'vs Bo', score: 42, result: 'won' })).outcome, 'Won, solved in 42s');
});

test('day headings: today, yesterday, then the date', () => {
  const now = new Date(2026, 11, 20, 15, 0).getTime();
  assert.equal(dayHeading(new Date(2026, 11, 20, 0, 5).getTime(), now), 'Today');
  assert.equal(dayHeading(new Date(2026, 11, 19, 23, 50).getTime(), now), 'Yesterday');
  assert.match(dayHeading(new Date(2026, 11, 16, 12, 0).getTime(), now), /16/);
});
