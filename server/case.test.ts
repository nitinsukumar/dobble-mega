import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Db } from './db.ts';
import { buildServer } from './index.ts';
import type { Episode } from '../shared/case.ts';

const ch = (n: number) => ({ n, title: `Ch ${n}`, cards: {}, steps: [{ kind: 'title' as const, id: 't', title: 'T', subtitle: 's', action: 'Go' }] });
const fake: Episode = {
  id: 'test',
  title: 'Test case',
  blurb: 'A test.',
  chapters: [ch(1), ch(2), ch(3)],
  judge: (a) =>
    a.suspect === 'X' && a.opportunity === 'o1' && a.proof === 'p1'
      ? { correct: true, feedback: 'Yes.', motiveBonus: a.motive === 'm1', verdicts: ['X charged.'] }
      : { correct: false, feedback: a.suspect === 'X' ? 'Right person, wrong reasons.' : 'Not them.' },
};

async function setup() {
  const db = new Db(':memory:');
  db.seedAdmin('Host', 'host-code-1234');
  const app = buildServer(db, { google: null, episodes: [fake] });
  await app.ready();
  const s = await app.inject({ method: 'POST', url: '/glint/api/session', payload: { name: 'Host', recoveryCode: 'host-code-1234' } });
  const token = s.json().token as string;
  const auth = { authorization: `Bearer ${token}` };
  return { app, auth };
}

test('case API needs a signed-in player', async () => {
  const { app } = await setup();
  const r = await app.inject({ method: 'GET', url: '/case/api/episodes' });
  assert.equal(r.statusCode, 401);
  await app.close();
});

test('chapters unlock one at a time, and the last one only by solving', async () => {
  const { app, auth } = await setup();
  const list = (await app.inject({ method: 'GET', url: '/case/api/episodes', headers: auth })).json();
  assert.equal(list[0].id, 'test');
  assert.equal(list[0].progress.done, 0);

  assert.equal((await app.inject({ method: 'GET', url: '/case/api/episodes/test/chapters/1', headers: auth })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/case/api/episodes/test/chapters/2', headers: auth })).statusCode, 403);

  // can't skip ahead
  let p = (await app.inject({ method: 'PUT', url: '/case/api/episodes/test/progress', headers: auth, payload: { done: 3, stars: [3, 3, 3] } })).json();
  assert.equal(p.done, 1);
  assert.equal((await app.inject({ method: 'GET', url: '/case/api/episodes/test/chapters/2', headers: auth })).statusCode, 200);

  // too early to accuse
  assert.equal((await app.inject({ method: 'POST', url: '/case/api/episodes/test/accuse', headers: auth, payload: { suspect: 'X' } })).statusCode, 403);

  p = (await app.inject({ method: 'PUT', url: '/case/api/episodes/test/progress', headers: auth, payload: { done: 2, stars: [3, 2] } })).json();
  assert.equal(p.done, 2);
  // the last chapter can't be marked done without solving
  p = (await app.inject({ method: 'PUT', url: '/case/api/episodes/test/progress', headers: auth, payload: { done: 3, stars: [3, 2, 3] } })).json();
  assert.equal(p.done, 2);

  // a resume point is kept
  p = (await app.inject({
    method: 'PUT', url: '/case/api/episodes/test/progress', headers: auth,
    payload: { done: 2, stars: [3, 2], current: { chapter: 3, step: 4, state: { findings: ['a'], cards: ['c1'], penalty: 1, seen: { s1: ['x'] } } } },
  })).json();
  assert.deepEqual(p.current, { chapter: 3, step: 4, state: { findings: ['a'], cards: ['c1'], penalty: 1, seen: { s1: ['x'] } } });

  const wrong = (await app.inject({ method: 'POST', url: '/case/api/episodes/test/accuse', headers: auth, payload: { suspect: 'X', opportunity: 'o2', proof: 'p1' } })).json();
  assert.equal(wrong.correct, false);
  assert.equal(wrong.feedback, 'Right person, wrong reasons.');
  assert.equal(wrong.tries, 1);

  const right = (await app.inject({ method: 'POST', url: '/case/api/episodes/test/accuse', headers: auth, payload: { suspect: 'X', opportunity: 'o1', proof: 'p1', motive: 'm1' } })).json();
  assert.equal(right.correct, true);
  assert.equal(right.motiveBonus, true);
  assert.equal(right.tries, 2);

  const after = (await app.inject({ method: 'GET', url: '/case/api/episodes', headers: auth })).json()[0].progress;
  assert.equal(after.done, 3);
  assert.equal(after.solved, true);
  assert.deepEqual(after.stars, [3, 2, 2]); // 2 tries -> 2 stars for the last chapter

  const board = (await app.inject({ method: 'GET', url: '/case/api/episodes/test/board', headers: auth })).json();
  assert.deepEqual(board, [{ name: 'Host', done: 3, solved: true, tries: 2, stars: 7 }]);
  await app.close();
});

test('an episode can go live before its later chapters are written', async () => {
  const db = new Db(':memory:');
  db.seedAdmin('Host', 'host-code-1234');
  const early: Episode = { ...fake, id: 'early', chapters: [ch(1)], planned: 3 };
  const app = buildServer(db, { google: null, episodes: [early] });
  await app.ready();
  const token = (await app.inject({ method: 'POST', url: '/glint/api/session', payload: { name: 'Host', recoveryCode: 'host-code-1234' } })).json().token;
  const auth = { authorization: `Bearer ${token}` };

  const list = (await app.inject({ method: 'GET', url: '/case/api/episodes', headers: auth })).json();
  assert.deepEqual(list[0].chapters.map((c: { soon?: boolean }) => !!c.soon), [false, true, true]);

  // the written chapter can be finished, but not more
  const p = (await app.inject({ method: 'PUT', url: '/case/api/episodes/early/progress', headers: auth, payload: { done: 2, stars: [3, 3] } })).json();
  assert.equal(p.done, 1);
  assert.equal((await app.inject({ method: 'GET', url: '/case/api/episodes/early/chapters/2', headers: auth })).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url: '/case/api/episodes/early/accuse', headers: auth, payload: { suspect: 'X', opportunity: 'o1', proof: 'p1' } })).statusCode, 403);
  await app.close();
});

test('finished chapters keep their rating', async () => {
  const { app, auth } = await setup();
  const put = (payload: object) => app.inject({ method: 'PUT', url: '/case/api/episodes/test/progress', headers: auth, payload }).then((r) => r.json());
  await put({ done: 1, stars: [2] });
  let p = await put({ done: 1, stars: [3] });
  assert.deepEqual(p.stars, [2]);
  p = await put({ done: 0, current: { chapter: 2, step: 1, state: { findings: [], cards: [], penalty: 0, seen: {} } } });
  assert.deepEqual(p.stars, [2]);
  assert.equal(p.done, 1);
  await app.close();
});
