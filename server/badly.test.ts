import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { buildServer } from './index.ts';
import { Db } from './db.ts';
import { FILMS } from '../shared/badly/films.ts';
import { ROUNDS, type ClientMsg, type RoomView, type ServerMsg } from '../shared/badly/proto.ts';

async function setup(step = 60) {
  const app = buildServer(new Db(':memory:'), { badly: { step, reveal: 25 } });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/badly/ws`;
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
    const p = {
      ws,
      send: (m: ClientMsg) => ws.send(JSON.stringify(m)),
      views: () => got.flatMap((m) => (m.t === 'room' ? [m.view] : [])),
      last: () => p.views().at(-1)!,
      find: <T>(pick: (g: ServerMsg[]) => T | undefined | false) =>
        new Promise<T>((ok, no) => {
          const check = () => {
            const v = pick(got);
            if (v) (clearTimeout(t), wake.delete(check), ok(v));
          };
          const t = setTimeout(() => (wake.delete(check), no(new Error(`timed out; last: ${JSON.stringify(got.at(-1))}`))), 5000);
          wake.add(check);
          check();
        }),
      until: (ok: (v: RoomView) => boolean) => p.find(() => (p.views().length && ok(p.last()) ? p.last() : undefined)),
    };
    return p;
  };
  const seat = (p: Awaited<ReturnType<typeof open>>) => p.find((g) => g.find((m) => m.t === 'seated') as Extract<ServerMsg, { t: 'seated' }>);
  return { app, open, seat };
}
const right = (v: RoomView) => FILMS.find((f) => f.clues[0] === v.round!.clues[0])!.title;
const wrong = (v: RoomView) => v.round!.options.find((o) => o !== right(v))!;

test('friends race to guess: one guess each, first right one scores, and the answer stays hidden until then', async () => {
  const { app, open, seat } = await setup(400);
  const a = await open({ t: 'create', name: 'Ada', langs: ['hindi'] });
  const { code } = await seat(a);
  a.send({ t: 'start' });
  const b = await open({ t: 'join', code: code.toLowerCase(), name: 'Bo' });
  await b.until((v) => v.players.length === 2);
  assert.equal(b.last().phase, 'lobby', 'one player can’t start alone');
  b.send({ t: 'start' });
  b.send({ t: 'langs', langs: ['tamil'] });
  a.send({ t: 'start' });

  const v = await b.until((x) => x.round?.n === 1);
  assert.deepEqual(v.langs, ['hindi'], 'only the host picks languages');
  assert.equal(v.round!.clues.length, 1);
  assert.equal(v.round!.answer, null);
  b.send({ t: 'guess', n: 1, title: wrong(v) });
  await a.until((x) => x.players[1].guessed);
  assert.equal(a.last().round!.yourGuess, null);
  b.send({ t: 'guess', n: 1, title: right(v) });
  a.send({ t: 'guess', n: 1, title: right(v) });
  const done = await b.until((x) => !!x.round?.answer);
  assert.deepEqual(done.round!.answer, { title: right(v), year: FILMS.find((f) => f.title === right(v))!.year, winner: 0, points: 3 });
  assert.deepEqual(done.players.map((p) => p.score), [3, 0], 'a second guess doesn’t count');

  const two = await a.until((x) => x.round?.n === 2 && x.round.clues.length === 2);
  a.send({ t: 'guess', n: 1, title: right(two) });
  b.send({ t: 'guess', n: 2, title: right(two) });
  assert.equal((await a.until((x) => x.round?.n === 2 && !!x.round.answer)).round!.answer!.points, 2);
  a.ws.close();
  b.ws.close();
  await app.close();
});

test('a game is ten different films, then the host can start another', async () => {
  const { app, open, seat } = await setup(5);
  const a = await open({ t: 'create', name: 'Ada', langs: ['malayalam'] });
  const { code } = await seat(a);
  const b = await open({ t: 'join', code, name: 'Bo' });
  await a.until((v) => v.players.length === 2);
  a.send({ t: 'start' });
  for (let n = 1; n <= ROUNDS; n++) {
    const v = await b.until((x) => x.round?.n === n && !x.round.answer);
    if (n === 1) {
      a.send({ t: 'skip', n });
      await b.until((x) => x.round?.clues.length === 3);
      await new Promise((ok) => setTimeout(ok, 80));
      assert.equal(b.last().round!.answer, null, 'with every clue up, the film still waits');
      b.send({ t: 'skip', n });
      await new Promise((ok) => setTimeout(ok, 30));
      assert.equal(b.last().round!.answer, null, 'only the host can move on');
      a.send({ t: 'skip', n });
    } else for (const p of [a, b]) p.send({ t: 'guess', n, title: wrong(v) });
    await a.until((x) => x.round?.n === n && !!x.round.answer);
  }
  await a.until((v) => v.phase === 'finished');
  const played = new Set(a.views().flatMap((v) => (v.round?.answer ? [v.round.answer.title] : [])));
  assert.equal(played.size, ROUNDS);
  assert.ok(a.views().some((v) => v.round?.clues.length === 3 && !v.round.answer));
  a.send({ t: 'start' });
  await b.until((v) => v.gameId === 2 && v.round?.clues.length === 3);
  a.send({ t: 'skip', n: 1 });
  const again = await b.until((v) => v.gameId === 2 && !!v.round?.answer);
  assert.ok(!played.has(again.round!.answer!.title), 'a rematch brings new films');
  a.ws.close();
  b.ws.close();
  await app.close();
});

test('you can come back to your seat, and the room carries on when someone goes', async () => {
  const { app, open, seat } = await setup(3000);
  const a = await open({ t: 'create', name: 'Ada', langs: [] });
  const { code, token } = await seat(a);
  const b = await open({ t: 'join', code, name: 'Bo' });
  await a.until((v) => v.players.length === 2);
  a.send({ t: 'start' });
  await b.until((v) => v.round?.n === 1);
  a.ws.close();
  await b.until((v) => !v.players[0].connected && v.host === 1);
  const back = await open({ t: 'resume', code, token });
  assert.equal((await back.until((v) => v.players[0].connected)).you, 0);

  // Everyone has guessed wrong: the answer comes up without waiting for the clock.
  b.send({ t: 'guess', n: 1, title: wrong(b.last()) });
  back.send({ t: 'guess', n: 1, title: wrong(b.last()) });
  assert.equal((await b.until((v) => !!v.round?.answer)).round!.answer!.winner, null);

  b.send({ t: 'leave' });
  assert.equal((await back.until((v) => v.players.length === 1)).host, 0);
  const error = async (m: ClientMsg) => (await (await open(m)).find((g) => g.find((x) => x.t === 'error') as Extract<ServerMsg, { t: 'error' }>)).message;
  assert.match(await error({ t: 'join', code: 'ZZZZZ', name: 'Cy' }), /no room/);
  assert.match(await error({ t: 'join', code: '12', name: 'Cy' }), /five letters/);
  assert.match(await error({ t: 'resume', code, token: 'nope' }), /seat/);
  back.ws.close();
  await app.close();
});
