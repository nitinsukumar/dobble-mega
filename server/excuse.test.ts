import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildServer } from './index.ts';
import { Db } from './db.ts';
import { validWalk, type Station } from '../shared/excuse.ts';

const walk = Array.from({ length: 48 }, (_, i) => [100 + i, 556 - i * 10]).flat();

test('friends meet each other’s latest walk, and get credit for stopping people', async () => {
  assert.ok(validWalk(walk));
  const db = new Db(':memory:');
  db.seedAdmin('Host', 'HOST-CODE-1234');
  const host = db.signIn('Host', 'HOST-CODE-1234')!;
  const join = (name: string) => {
    const r = db.createUser(name, db.createInvite(host.user.id, name).code);
    if ('error' in r) throw new Error(r.error);
    return r;
  };
  const ada = join('Ada');
  const bo = join('Bo');
  const app = buildServer(db);
  const as = (t?: string) => (t ? { authorization: `Bearer ${t}` } : {});
  const run = (payload: object, t?: string) => app.inject({ method: 'POST', url: '/excuse/api/run', headers: as(t), payload });
  const station = async (t?: string) => (await app.inject({ url: '/excuse/api/station', headers: as(t) })).json() as Station;

  assert.equal((await run({ walk })).statusCode, 401);
  assert.equal((await run({ walk: [1, 2, 3, 4] }, ada.token)).statusCode, 400);
  assert.equal((await run({ walk }, ada.token)).statusCode, 200);
  const newer = walk.map((n, i) => (i % 2 ? n : n + 5));
  assert.equal((await run({ walk: newer }, ada.token)).statusCode, 200);

  assert.deepEqual((await station(bo.token)).friends, [{ userId: ada.user.id, name: 'Ada', path: newer }], 'only the latest');
  assert.deepEqual((await station(ada.token)).friends, [], 'not your own');
  assert.deepEqual(await station(), { friends: [], best: [], stopped: 0 }, 'names stay private without a session');

  await run({ stoppedBy: ada.user.id }, bo.token);
  await run({ stoppedBy: ada.user.id }, ada.token);
  assert.equal((await station(ada.token)).stopped, 1, 'stopping yourself doesn’t count');

  // Scores come from the plays every phone game reports.
  const report = (score: number, mode: string, t: string) =>
    app.inject({ method: 'POST', url: '/glint/api/activity', headers: as(t), payload: { game: 'excuse', mode, score } });
  assert.equal((await report(9, 'solo', ada.token)).statusCode, 200);
  await report(14, 'solo', ada.token);
  await report(12, 'solo', bo.token);
  await report(40, 'together', bo.token);
  assert.deepEqual((await station(bo.token)).best.map((b) => [b.name, b.score]), [['Ada', 14], ['Bo', 12]]);

  db.setDisabled(ada.user.id, true);
  const after = await station(bo.token);
  assert.deepEqual([after.friends.length, after.best.length], [0, 1], 'removed players leave the station');
  await app.close();
});
