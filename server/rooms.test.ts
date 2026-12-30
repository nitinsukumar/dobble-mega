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

test('Google sign-in: host email links the host; anyone else picks a name and is in', async () => {
  const { db, admin } = circle();
  // Fake Google: the credential is the JSON of who signed in.
  const verify = async (c: string) => {
    try {
      return JSON.parse(c);
    } catch {
      return null;
    }
  };
  const app = buildServer(db, { google: { clientId: 'test', verify }, adminEmail: 'Host.Person@gmail.com' });
  const g = (who: object, extra: object = {}) =>
    app.inject({ method: 'POST', url: '/glint/api/auth/google', payload: { credential: JSON.stringify(who), ...extra } });
  const id = (sub: string, email: string, givenName = 'Asha') => ({ sub, email, name: `${givenName} K`, givenName });

  assert.equal((await app.inject({ method: 'GET', url: '/glint/api/config' })).json().googleClientId, 'test');
  assert.equal((await app.inject({ method: 'POST', url: '/glint/api/auth/google', payload: { credential: 'garbage' } })).statusCode, 401);

  // The host's Gmail, written differently, signs into the existing host account.
  const host = await g(id('h1', 'hostperson+glint@googlemail.com', 'Host'));
  assert.equal(host.statusCode, 200);
  assert.equal(host.json().user.id, admin.user.id);
  assert.equal((await g(id('h1', 'hostperson@gmail.com'))).json().user.id, admin.user.id, 'and again by Google id');

  // Someone nobody let in: no waiting, they pick a name and are in.
  const ask = await g(id('s1', 'stranger@gmail.com'));
  assert.equal(ask.statusCode, 200);
  assert.equal(ask.json().needName, true);
  assert.equal(ask.json().suggested, 'Asha');
  assert.equal((await g(id('s1', 'stranger@gmail.com'), { name: 'Host' })).statusCode, 409, 'name taken');
  const made = await g(id('s1', 'stranger@gmail.com'), { name: 'Asha' });
  assert.equal(made.statusCode, 200);
  assert.equal(made.json().user.isAdmin, false, 'new people are never the host');
  assert.equal((await g(id('s1', 'stranger@gmail.com'))).json().user.name, 'Asha', 'next time straight in');

  // Removed people can't get back in with Google.
  const auth = { authorization: `Bearer ${admin.token}` };
  await app.inject({ method: 'POST', url: `/glint/api/admin/members/${made.json().user.id}`, headers: auth, payload: { disabled: true } });
  assert.equal((await g(id('s1', 'stranger@gmail.com'))).statusCode, 403);
  await app.close();
});

test('plays from every game reach the host: counts, last active and a recent list', async () => {
  const { db, admin, join } = circle();
  const ada = join('Ada');
  const app = buildServer(db);
  const as = (token: string) => ({ authorization: `Bearer ${token}` });
  const report = (payload: object, token = ada.token) => app.inject({ method: 'POST', url: '/glint/api/activity', headers: as(token), payload });

  // Games that keep progress on the phone report finished plays.
  assert.equal((await report({ game: 'lastcall', mode: 'daily', label: 'Daily 12', score: 54 })).statusCode, 200);
  assert.equal((await report({ game: 'bellwether', mode: 'versus', label: 'vs Bo', result: 'won' })).statusCode, 200);
  assert.equal((await report({ game: 'pocket', mode: 'path', label: 'Puzzle 4', score: 9 })).statusCode, 200);
  const held = Date.now() - 3600_000;
  assert.equal((await report({ game: 'lastcall', mode: 'practice', label: 'Played offline', score: 30, at: held })).statusCode, 200);
  assert.equal((await report({ game: 'tetris', mode: 'daily' })).statusCode, 400, 'unknown game');
  assert.equal((await report({ game: 'lastcall', mode: 'nope' })).statusCode, 400, 'unknown mode');
  assert.equal((await report({ game: 'lastcall', mode: 'daily', result: 'cheated' })).statusCode, 400, 'unknown result');
  assert.equal((await app.inject({ method: 'POST', url: '/glint/api/activity', payload: { game: 'lastcall', mode: 'daily' } })).statusCode, 401);

  // Games the server already keeps: Glint, Word Handoff, Case Closed.
  const st = { id: 'you', name: 'Ada', userId: ada.user.id, rank: 1, score: 21, bestStreak: 3, avgReactionMs: 900, fastestMs: 500, wrong: 0 };
  db.saveGame({ mode: 'sprint', deck: 'mega', modifiers: { mono: false, spin: false }, rounds: 0, roomCode: null, startedAt: 1, endedAt: 2, seed: 1, standings: [st] });
  db.sql
    .prepare("INSERT INTO wh_runs (owner, user_id, puzzle_id, puzzle_version, difficulty, kind, status, started_at, finished_at, updated_at) VALUES (?, ?, 'p1', 1, 'easy', 'daily', 'done', 3, 4, 4)")
    .run(`u${ada.user.id}`, ada.user.id);
  db.saveCaseProgress(ada.user.id, 'ep1', { done: 2, stars: [] });

  const circleView = await app.inject({ method: 'GET', url: '/glint/api/admin/circle', headers: as(admin.token) });
  assert.equal(circleView.statusCode, 200);
  const view = circleView.json();
  const row = view.members.find((m: { name: string }) => m.name === 'Ada');
  assert.deepEqual(row.counts, { glint: 1, handoff: 1, case: 1, pocket: 1, bellwether: 1, lastcall: 2, excuse: 0, badly: 0, loveall: 0, stack: 0 });
  assert.equal(row.plays, 7);
  assert.ok(row.lastActive >= Date.now() - 60_000, 'reporting a play counts as being active');
  assert.equal(view.summary.games.lastcall.week, 2);
  assert.equal(view.summary.games.glint.total, 1);
  assert.ok(view.summary.activeWeek >= 1);
  assert.equal('requests' in view, false, 'nobody waits to be let in any more');

  const list = await app.inject({ method: 'GET', url: `/glint/api/admin/members/${ada.user.id}/activity`, headers: as(admin.token) });
  assert.equal(list.statusCode, 200);
  const events = list.json().events as { game: string; mode: string; detail: string | null; score: number | null; result: string | null; at: number }[];
  assert.equal(events.length, 7);
  assert.equal(events.find((e) => e.detail === 'Played offline')!.at, held, 'a play held offline keeps its time');
  assert.deepEqual(events.map((e) => e.at), [...events.map((e) => e.at)].sort((a, b) => b - a), 'newest first');
  assert.deepEqual(
    events.find((e) => e.detail === 'Daily 12'),
    { ...events.find((e) => e.detail === 'Daily 12')!, mode: 'daily', detail: 'Daily 12', score: 54 },
  );
  assert.equal(events.find((e) => e.game === 'bellwether')!.result, 'won');
  assert.equal(events.find((e) => e.game === 'handoff')!.result, 'done');
  assert.equal(events.find((e) => e.game === 'case')!.score, 2, 'chapters done');
  assert.equal(events.find((e) => e.game === 'glint')!.mode, 'sprint');

  assert.equal((await app.inject({ method: 'GET', url: `/glint/api/admin/members/${ada.user.id}/activity`, headers: as(ada.token) })).statusCode, 403);

  // Everyone's recent plays in one feed, with who played.
  const feed = await app.inject({ method: 'GET', url: '/glint/api/admin/activity', headers: as(admin.token) });
  assert.equal(feed.statusCode, 200);
  const all = feed.json().events as { name: string; userId: number; at: number }[];
  assert.equal(all.length, 7);
  assert.ok(all.every((e) => e.name === 'Ada' && e.userId === ada.user.id));
  assert.equal((await app.inject({ method: 'GET', url: '/glint/api/admin/activity', headers: as(ada.token) })).statusCode, 403);
  await app.close();
});

test('room games between people move ratings; the Daily Glint is one go per day', async () => {
  const { db, join } = circle();
  const a = join('Ada');
  const b = join('Bo');
  const st = (id: string, userId: number, rank: number) => ({ id, name: id, userId, rank, score: 3 - rank, bestStreak: 1, avgReactionMs: 900, fastestMs: 500, wrong: 0 });
  const { ratings } = db.saveGame({
    mode: 'rush', deck: 'classic', modifiers: { mono: false, spin: false }, rounds: 15, roomCode: 'ABCD', startedAt: 1, endedAt: 2, seed: 1,
    standings: [st('u1', a.user.id, 1), st('u2', b.user.id, 2), { ...st('b1', 0, 3), userId: undefined, bot: 'easy' }],
  });
  assert.equal(Math.round(ratings.get(a.user.id)!.delta), 16);
  assert.equal(Math.round(ratings.get(b.user.id)!.delta), -16);
  assert.equal(db.profile(a.user.id).rating, 1216);
  // Solo games and games with one person don't count.
  const solo = db.saveGame({ mode: 'rush', deck: 'classic', modifiers: { mono: false, spin: false }, rounds: 15, roomCode: 'ABCD', startedAt: 1, endedAt: 2, seed: 1, standings: [st('u1', a.user.id, 1)] });
  assert.equal(solo.ratings.size, 0);

  const app = buildServer(db);
  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url: `/glint/api${url}`, headers: { authorization: `Bearer ${a.token}` }, payload });
  const start = await call('POST', '/daily/start');
  assert.equal(start.statusCode, 200);
  assert.equal((await call('POST', '/daily/start')).statusCode, 409, 'one go a day');
  const { day, seed } = start.json();
  const game = {
    mode: 'daily', deck: 'mega', modifiers: { mono: true }, rounds: 0, startedAt: Date.now(), seed, day,
    standings: [{ id: 'you', name: 'x', rank: 1, score: 17, bestStreak: 4, avgReactionMs: 1400, fastestMs: 700, wrong: 1 }],
  };
  assert.equal((await call('POST', '/games', { ...game, seed: seed + 1 })).statusCode, 409, 'must be the day’s deck');
  assert.equal((await call('POST', '/games', game)).statusCode, 200);
  assert.equal((await call('POST', '/games', game)).statusCode, 409, 'recorded once');
  const d = (await call('GET', '/daily')).json();
  assert.equal(d.played, true);
  assert.equal(d.score, 17);
  assert.equal(d.streak, 1);
  assert.deepEqual(d.board.map((r: { name: string }) => r.name), ['Ada']);

  // Hat-trick games save and show on the leaderboard; they don't feed sprint records.
  const hat = { mode: 'hattrick', deck: 'mega', modifiers: {}, rounds: 4, startedAt: Date.now(), seed: 5, standings: [{ ...game.standings[0], score: 13 }] };
  assert.equal((await call('POST', '/games', hat)).statusCode, 200);
  const lb = (await call('GET', '/leaderboard?deck=mega')).json();
  assert.deepEqual(lb.hattrick, [{ name: 'Ada', score: 13 }]);
  assert.equal(lb.sprint.length, 0, 'daily and hat-trick are not sprints');
  assert.equal((await call('GET', '/me')).json().stats.hattrickBest, 13);

  // Odd one out and Shrink: same treatment, each with its own board.
  for (const [mode, score] of [['oddone', 21], ['shrink', 9]] as const) {
    assert.equal((await call('POST', '/games', { ...hat, mode, standings: [{ ...game.standings[0], score }] })).statusCode, 200);
  }
  const lb2 = (await call('GET', '/leaderboard?deck=mega')).json();
  assert.deepEqual(lb2.oddone, [{ name: 'Ada', score: 21 }]);
  assert.deepEqual(lb2.shrink, [{ name: 'Ada', score: 9 }]);
  assert.equal(lb2.sprint.length, 0);
  const me = (await call('GET', '/me')).json().stats;
  assert.equal(me.oddoneBest, 21);
  assert.equal(me.shrinkBest, 9);
  await app.close();
});

test('rounds are tagged with the symbol set; a pre-symset database upgrades its rows to set 1', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { join: pjoin } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { SYMBOL_SET } = await import('../shared/symbols.ts');
  const file = pjoin(mkdtempSync(pjoin(tmpdir(), 'glint-')), 'symset.db');
  const cards = deckCards('mega');
  const entry = { round: 1, playerId: 'you', held: 0, center: 20, target: sharedSymbol(cards[0], cards[20]), won: true, ms: 1500, wrong: [] as number[] };

  let db = new Db(file);
  db.seedAdmin('Host', 'HOST-CODE-1234');
  const u = db.signIn('Host', 'HOST-CODE-1234')!.user;
  const game = {
    mode: 'sprint', deck: 'mega', modifiers: {}, rounds: 0, roomCode: null, startedAt: 1, endedAt: 2, seed: 7,
    standings: [{ id: 'you', userId: u.id, name: 'Host', rank: 1, score: 1, bestStreak: 1, avgReactionMs: 1500, fastestMs: 1500, wrong: 0 }],
    log: [entry],
  } as never;
  db.saveGame({ ...(game as object), log: [] } as never); // game 1, no rounds yet
  // Rewind to the previous schema, then write a row the way the old code did (no symset).
  const version = (db.sql.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  // (the activity table Excuse Me's walks and phone bests came after symset, so they go too)
  // (and so do The Long Innings' saves, stars and who's been let in)
  db.sql.exec('DROP TABLE innings_stars');
  db.sql.exec('DROP TABLE innings_saves');
  db.sql.exec('ALTER TABLE users DROP COLUMN innings');
  db.sql.exec('DROP TABLE phone_bests');
  db.sql.exec('DROP TABLE excuse_walks');
  db.sql.exec('DROP TABLE activity');
  db.sql.exec('ALTER TABLE rounds DROP COLUMN symset');
  db.sql.exec(`PRAGMA user_version = ${version - 7}`);
  db.sql.prepare('INSERT INTO rounds (game_id, user_id, mode, deck, round, target, held, center, won, ms, wrong, size_rel, edge) VALUES (1, ?, ?, ?, 1, 5, 0, 20, 1, 1700, ?, 1, 0.5)').run(u.id, 'sprint', 'mega', '[]');
  db.sql.close();

  db = new Db(file);
  assert.equal((db.sql.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, version, 'migrated forward');
  assert.deepEqual(db.coachRows(u.id).map((r) => r.symset), [1], 'the old row is set 1');

  assert.equal(SYMBOL_SET, 2);
  db.saveGame(game);
  assert.deepEqual(db.coachRows(u.id).map((r) => r.symset), [1, SYMBOL_SET], 'a new game is recorded at the current set');
  db.sql.close();
});
