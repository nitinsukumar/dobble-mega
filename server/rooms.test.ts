import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { buildServer } from './index.ts';
import { Db } from './db.ts';
import { deckCards, sharedSymbol } from '../shared/deck.ts';
import type { ServerMsg, ClientMsg, GameView } from '../shared/protocol.ts';

function client(url: string) {
  const ws = new WebSocket(url);
  const inbox: ServerMsg[] = [];
  const waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString()) as ServerMsg;
    const i = waiters.findIndex((w) => w.pred(m));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
    else inbox.push(m);
  });
  return {
    ready: new Promise<void>((r) => ws.on('open', () => r())),
    send: (m: ClientMsg) => ws.send(JSON.stringify(m)),
    next<T extends ServerMsg>(pred: (m: ServerMsg) => boolean): Promise<T> {
      const i = inbox.findIndex(pred);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0] as T);
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout')), 8000);
        waiters.push({ pred, resolve: (m) => (clearTimeout(t), resolve(m as T)) });
      });
    },
    close: () => ws.close(),
  };
}

test('two players create, join, play a round and the result is saved', async () => {
  const db = new Db(':memory:');
  const app = buildServer(db);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}/glint/api`;
  try {
    const mk = async (name: string) =>
      (await (await fetch(`${base}/users`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })).json()) as { token: string };
    const ada = await mk('Ada');
    const bo = await mk('Bo');
    const a = client(`ws://127.0.0.1:${port}/glint/api/ws?token=${ada.token}`);
    const b = client(`ws://127.0.0.1:${port}/glint/api/ws?token=${bo.token}`);
    await Promise.all([a.ready, b.ready]);

    a.send({ t: 'create', settings: { deck: 'classic', modifiers: { mono: false, spin: false }, rounds: 15 } });
    const room = await a.next<Extract<ServerMsg, { t: 'room' }>>((m) => m.t === 'room');
    b.send({ t: 'join', code: room.room.code.toLowerCase() });
    const joined = await b.next<Extract<ServerMsg, { t: 'room' }>>((m) => m.t === 'room' && m.room.players.length === 2);
    assert.equal(joined.room.hostId, 'u1');

    // Only the host can start.
    b.send({ t: 'start' });
    a.send({ t: 'start' });
    const playing = await a.next<Extract<ServerMsg, { t: 'game' }>>((m) => m.t === 'game' && m.ev?.t === 'phase' && m.game.phase === 'playing');
    const g: GameView = playing.game;
    const cards = deckCards('classic');
    const me = g.players.find((p) => p.id === 'u1')!;
    a.send({ t: 'claim', symbol: sharedSymbol(cards[me.card], cards[g.center]), round: g.round });
    const won = await b.next<Extract<ServerMsg, { t: 'game' }>>((m) => m.t === 'game' && m.ev?.t === 'win');
    assert.equal(won.ev && won.ev.t === 'win' && won.ev.playerId, 'u1');
    assert.equal(won.game.players.find((p) => p.id === 'u1')!.score, 1);
    assert.equal('pile' in won.game, false, 'the draw pile is never sent');

    a.close();
    b.close();
  } finally {
    await app.close();
  }
});

test('solo results save and show on the profile', async () => {
  const db = new Db(':memory:');
  const app = buildServer(db);
  const u = db.createUser('Solo')!;
  const res = await app.inject({
    method: 'POST',
    url: '/glint/api/games',
    headers: { authorization: `Bearer ${u.token}` },
    payload: {
      mode: 'sprint', deck: 'mega', modifiers: { mono: true }, rounds: 0, startedAt: Date.now() - 60000,
      standings: [{ id: 'you', name: 'x', rank: 1, score: 23, bestStreak: 7, avgReactionMs: 2100, fastestMs: 900, wrong: 2 }],
    },
  });
  assert.equal(res.statusCode, 200);
  const me = await app.inject({ method: 'GET', url: '/glint/api/me', headers: { authorization: `Bearer ${u.token}` } });
  const body = me.json();
  assert.equal(body.stats.sprintBest.mega, 23);
  assert.equal(body.stats.bestStreak, 7);
  const signIn = await app.inject({ method: 'POST', url: '/glint/api/session', payload: { name: 'solo', recoveryCode: u.recoveryCode.toLowerCase() } });
  assert.equal(signIn.statusCode, 200);
  await app.close();
});

test('a blank recovery code never signs anyone in or seeds a user', () => {
  const db = new Db(':memory:');
  assert.throws(() => db.seedUser('Seeded', ''));
  db.seedUser('Seeded', 'ABCD-EFGH-JKLM');
  assert.equal(db.signIn('Seeded', ''), null);
  assert.equal(db.signIn('seeded', 'wrong-code-here'), null);
  assert.ok(db.signIn('seeded', 'abcd efgh jklm'));
});
