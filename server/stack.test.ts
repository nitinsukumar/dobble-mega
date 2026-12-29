import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { buildServer } from './index.ts';
import { Db } from './db.ts';
import { LEVEL, isSorted, move, solve, type Move } from '../shared/stack/game.ts';
import type { ClientMsg, RoomView, ServerMsg } from '../shared/stack/proto.ts';

async function setup(countdown = 0) {
  const app = buildServer(new Db(':memory:'), { stack: { countdown } });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/stack/ws`;
  const open = async (hello: ClientMsg) => {
    const ws = new WebSocket(url);
    const got: ServerMsg[] = [];
    const wake = new Set<() => void>();
    ws.onmessage = (e) => {
      got.push(JSON.parse(String(e.data)));
      for (const f of wake) f();
    };
    await new Promise((ok) => (ws.onopen = ok));
    ws.send(JSON.stringify(hello));
    const find = <T>(pick: () => T | undefined | false) =>
      new Promise<T>((ok, no) => {
        const check = () => {
          const v = pick();
          if (v) (clearTimeout(t), wake.delete(check), ok(v));
        };
        const t = setTimeout(() => (wake.delete(check), no(new Error(`timed out; last: ${JSON.stringify(got.at(-1))}`))), 5000);
        wake.add(check);
        check();
      });
    const last = () => got.flatMap((m) => (m.t === 'room' ? [m.view] : [])).at(-1)!;
    return {
      ws, last,
      send: (m: ClientMsg) => ws.send(JSON.stringify(m)),
      until: (ok: (v: RoomView) => boolean) => find(() => last() && ok(last()) && last()),
      seated: () => find(() => got.find((m) => m.t === 'seated') as Extract<ServerMsg, { t: 'seated' }> | undefined),
      error: () => find(() => (got.find((m) => m.t === 'error') as Extract<ServerMsg, { t: 'error' }> | undefined)?.message),
    };
  };
  const pair = async (level: 'easy' | 'medium' | 'hard' = 'easy') => {
    const a = await open({ t: 'create', name: 'Ada', level });
    const { code } = await a.seated();
    const b = await open({ t: 'join', code: code.toLowerCase(), name: 'Bo' });
    await a.until((v) => v.players.length === 2);
    return { a, b, code };
  };
  return { app, open, pair };
}

test('two players get the same board, and the first to sort it wins', async () => {
  const { app, open, pair } = await setup();
  const { a, b, code } = await pair();
  const third = await open({ t: 'join', code, name: 'Cy' });
  assert.match(await third.error(), /two players/);
  a.send({ t: 'level', level: 'hard' });
  await b.until((x) => x.level === 'hard');
  b.send({ t: 'level', level: 'medium' });
  b.send({ t: 'start' });
  const v = await b.until((x) => x.phase === 'playing');
  await a.until((x) => x.phase === 'playing');
  assert.equal(v.level, 'medium', 'either player can pick and start');
  a.send({ t: 'start' });
  a.send({ t: 'level', level: 'easy' });
  assert.deepEqual(v.start, a.last().start);

  a.send({ t: 'move', g: 1, k: 0, from: 5, to: 0 });
  a.send({ t: 'move', g: 1, k: 0, from: '__proto__' as never, to: 0 });
  const way = solve(v.start, LEVEL.medium.colours)!;
  a.send({ t: 'move', g: 1, k: 0, from: way[0][0], to: way[0][1] });
  a.send({ t: 'move', g: 1, k: 0, from: way[1][0], to: way[1][1] });
  await b.until((x) => x.players[0].moves === 1);
  way.forEach(([from, to], k) => b.send({ t: 'move', g: 1, k, from, to }));
  const end = await a.until((x) => x.phase === 'finished');
  assert.equal(end.winner, 1);
  assert.equal(end.level, 'medium', 'the level stays put during a race');
  assert.equal(end.players[1].wins, 1);
  assert.equal(end.players[1].moves, way.length);
  assert.ok(isSorted(end.players[1].cols));
  assert.equal(end.players[0].moves, 1, 'illegal and repeated moves are ignored');

  a.send({ t: 'move', g: 1, k: 1, from: way[1][0], to: way[1][1] });
  a.send({ t: 'start' });
  const again = await b.until((x) => x.gameId === 2);
  assert.notDeepEqual(again.start, v.start);
  assert.equal(again.players[1].wins, 1, 'wins add up over the room');
  assert.deepEqual(again.players.map((p) => p.moves), [0, 0]);
  await app.close();
});

test('moves wait for the countdown, can be undone, and survive a dropped connection', async () => {
  const { app, open, pair } = await setup(150);
  const { a, b, code } = await pair();
  a.send({ t: 'start' });
  const v = await a.until((x) => x.phase === 'playing');
  assert.ok(v.startsIn > 0 && v.startsIn <= 150);
  const way = solve(v.start, LEVEL.easy.colours)!;
  const go = (k: number, m: Move) => a.send({ t: 'move', g: 1, k, from: m[0], to: m[1] });
  go(0, way[0]);
  await new Promise((ok) => setTimeout(ok, 200));
  assert.equal(a.last().players[0].moves, 0);
  go(0, way[0]);
  go(1, way[1]);
  await a.until((x) => x.log.length === 2);
  a.send({ t: 'undo', g: 1, k: 2 });
  a.send({ t: 'undo', g: 1, k: 2 });
  const back = await a.until((x) => x.log.length === 1);
  assert.deepEqual(back.players[0].cols, move(v.start, ...way[0]));

  const { token } = await a.seated();
  a.ws.close();
  await b.until((x) => !x.players[0].connected);
  const again = await open({ t: 'resume', code, token });
  const seen = await again.until((x) => x.phase === 'playing');
  assert.deepEqual(seen.log, [way[0]]);
  b.send({ t: 'leave' });
  const alone = await again.until((x) => x.players.length === 1);
  assert.equal(alone.phase, 'lobby');
  again.send({ t: 'start' });
  again.send({ t: 'level', level: 'hard' });
  assert.equal((await again.until((x) => x.level === 'hard')).phase, 'lobby', 'nobody races alone');
  await app.close();
});
