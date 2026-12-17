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

/** A database with a host, and a helper to invite people in. */
function circle() {
  const db = new Db(':memory:');
  db.seedAdmin('Host', 'HOST-CODE-1234');
  const admin = db.signIn('Host', 'HOST-CODE-1234')!;
  const join = (name: string) => {
    const { code } = db.createInvite(admin.user.id, `for ${name}`);
    const res = db.createUser(name, code);
    if ('error' in res) throw new Error(res.error);
    return res;
  };
  return { db, admin, join };
}

test('two players create, join, play a round; notices and the round log are handled', async () => {
  const { db, join } = circle();
  const app = buildServer(db);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as { port: number }).port;
  try {
    const ada = join('Ada');
    const bo = join('Bo');
    const a = client(`ws://127.0.0.1:${port}/glint/api/ws?token=${ada.token}`);
    const b = client(`ws://127.0.0.1:${port}/glint/api/ws?token=${bo.token}`);
    await Promise.all([a.ready, b.ready]);

    a.send({ t: 'create', settings: { deck: 'classic', modifiers: { mono: false, spin: false }, rounds: 15 } });
    const room = await a.next<Extract<ServerMsg, { t: 'room' }>>((m) => m.t === 'room');
    b.send({ t: 'join', code: room.room.code.toLowerCase() });
    const notice = await a.next<Extract<ServerMsg, { t: 'notice' }>>((m) => m.t === 'notice');
    assert.deepEqual([notice.notice.kind, notice.notice.name], ['joined', 'Bo']);
    await b.next((m) => m.t === 'room' && m.room.players.length === 2);

    a.send({ t: 'start' });
    const playing = await a.next<Extract<ServerMsg, { t: 'game' }>>((m) => m.t === 'game' && m.ev?.t === 'phase' && m.game.phase === 'playing');
    const g: GameView = playing.game;
    const cards = deckCards('classic');
    const me = g.players.find((p) => p.id === `u${ada.user.id}`)!;
    a.send({ t: 'claim', symbol: sharedSymbol(cards[me.card], cards[g.center]), round: g.round, rt: 777 });
    const won = await b.next<Extract<ServerMsg, { t: 'game' }>>((m) => m.t === 'game' && m.ev?.t === 'win');
    assert.equal(won.ev && won.ev.t === 'win' && won.ev.playerId, me.id);
    assert.equal('pile' in won.game || 'log' in won.game, false, 'the draw pile and round log are never sent');

    a.close();
    b.close();
  } finally {
    await app.close();
  }
});

test('the site is private: no invite, no account, no data', async () => {
  const { db, admin } = circle();
  const app = buildServer(db);
  const res = (method: 'GET' | 'POST', url: string, payload?: object, token?: string) =>
    app.inject({ method, url: `/glint/api${url}`, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });

  assert.equal((await res('GET', '/leaderboard')).statusCode, 401);
  assert.equal((await res('POST', '/users', { name: 'Stranger' })).statusCode, 403);
  assert.equal((await res('POST', '/users', { name: 'Stranger', invite: 'NOPE1234' })).statusCode, 403);
  assert.equal((await res('GET', '/health')).statusCode, 200);

  // The host makes a one-use invite.
  assert.equal((await res('POST', '/admin/invites', { note: 'for Priya' })).statusCode, 401);
  const inv = (await res('POST', '/admin/invites', { note: 'for Priya' }, admin.token)).json();
  assert.equal((await res('GET', `/invites/${inv.code}`)).json().invitedBy, 'Host');
  const priya = await res('POST', '/users', { name: 'Priya', invite: inv.code.toLowerCase() });
  assert.equal(priya.statusCode, 200);
  assert.equal((await res('POST', '/users', { name: 'Priya2', invite: inv.code })).statusCode, 403, 'one use only');
  const token = priya.json().token;
  assert.equal((await res('GET', '/leaderboard', undefined, token)).statusCode, 200);
  assert.equal((await res('GET', '/admin/circle', undefined, token)).statusCode, 403, 'only the host manages the circle');

  // Signing in elsewhere keeps the first device signed in.
  const other = await res('POST', '/session', { name: 'priya', recoveryCode: priya.json().recoveryCode });
  assert.equal(other.statusCode, 200);
  assert.equal((await res('GET', '/me', undefined, token)).statusCode, 200);

  // Removing someone signs them out everywhere.
  const circleView = (await res('GET', '/admin/circle', undefined, admin.token)).json();
  const id = circleView.members.find((m: { name: string }) => m.name === 'Priya').id;
  await res('POST', `/admin/members/${id}`, { disabled: true }, admin.token);
  assert.equal((await res('GET', '/me', undefined, token)).statusCode, 401);
  assert.equal((await res('GET', '/me', undefined, other.json().token)).statusCode, 401);
  await app.close();
});

test('solo games save with their round log, feed the coach, and bad logs are refused', async () => {
  const { db, join } = circle();
  const app = buildServer(db);
  const u = join('Solo');
  const cards = deckCards('mega');
  const log = Array.from({ length: 12 }, (_, i) => {
    const held = i;
    const center = i + 20;
    return { round: i + 1, held, center, target: sharedSymbol(cards[held], cards[center]), won: true, ms: 1500 + i * 10, wrong: [] as number[] };
  });
  const post = (payload: object) =>
    app.inject({ method: 'POST', url: '/glint/api/games', headers: { authorization: `Bearer ${u.token}` }, payload });
  const game = {
    mode: 'sprint', deck: 'mega', modifiers: { mono: true }, rounds: 0, startedAt: Date.now() - 60000, seed: 99,
    standings: [{ id: 'you', name: 'x', rank: 1, score: 12, bestStreak: 7, avgReactionMs: 1555, fastestMs: 1500, wrong: 0 }],
  };
  assert.equal((await post({ ...game, log })).statusCode, 200);
  assert.equal((await post({ ...game, log: [{ ...log[0], target: (log[0].target + 1) % 91 }] })).statusCode, 400, 'wrong target');
  const notOnCards = [...Array(91).keys()].find((s) => !cards[0].includes(s) && !cards[20].includes(s))!;
  assert.equal((await post({ ...game, log: [{ ...log[0], wrong: [notOnCards] }] })).statusCode, 400, 'wrong tap not on either card');

  const me = (await app.inject({ method: 'GET', url: '/glint/api/me', headers: { authorization: `Bearer ${u.token}` } })).json();
  assert.equal(me.stats.sprintBest.mega, 12);
  const coach = (await app.inject({ method: 'GET', url: '/glint/api/me/coach', headers: { authorization: `Bearer ${u.token}` } })).json();
  assert.equal(coach.speedRounds, 12);
  assert.ok(coach.pace.mega > 1400 && coach.pace.mega < 1700);
  await app.close();
});

test('a blank recovery code never signs anyone in or seeds a user', () => {
  const db = new Db(':memory:');
  assert.throws(() => db.seedAdmin('Seeded', ''));
  db.seedAdmin('Seeded', 'ABCD-EFGH-JKLM');
  assert.equal(db.signIn('Seeded', ''), null);
  assert.equal(db.signIn('seeded', 'wrong-code-here'), null);
  assert.ok(db.signIn('seeded', 'abcd efgh jklm'));
});

test('upgrading a first-release database keeps users, history and their sign-in', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { createHash } = await import('node:crypto');
  const { mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const file = join(mkdtempSync(join(tmpdir(), 'glint-')), 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, token_hash TEXT, recovery_hash TEXT NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER);
    CREATE TABLE games (id INTEGER PRIMARY KEY, mode TEXT NOT NULL, deck TEXT NOT NULL, modifiers TEXT NOT NULL, rounds INTEGER NOT NULL, room_code TEXT, player_count INTEGER NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL);
    CREATE TABLE game_players (game_id INTEGER NOT NULL, user_id INTEGER, name TEXT NOT NULL, bot TEXT, rank INTEGER NOT NULL, score INTEGER NOT NULL, best_streak INTEGER NOT NULL, avg_reaction_ms INTEGER NOT NULL, fastest_ms INTEGER NOT NULL, wrong INTEGER NOT NULL);`);
  const tokenHash = createHash('sha256').update('old-token').digest('hex');
  old.prepare('INSERT INTO users (name, token_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?)').run('Nitin Sugu', tokenHash, 'x', 1);
  old.prepare("INSERT INTO games (mode, deck, modifiers, rounds, player_count, started_at, ended_at) VALUES ('sprint','mega','{}',0,1,1,2)").run();
  old.prepare("INSERT INTO game_players VALUES (1, 1, 'Nitin Sugu', NULL, 1, 21, 4, 1900, 800, 1)").run();
  old.close();

  const db = new Db(file);
  db.seedAdmin('Nitin Sugu', 'ABCD-EFGH-JKLM');
  const me = db.userByToken('old-token');
  assert.ok(me && me.isAdmin, 'still signed in, now the host');
  assert.equal(db.profile(me.id).sprintBest.mega, 21);
});
