import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import WebSocket from 'ws';
import { BEAT_MS, GRACE_MS, MATCH_MS, parsePack, type Pack } from '../shared/lastcall.ts';
import { normalizeCode, RULES_VERSION, type ClientMsg, type RoomView, type ServerMsg } from '../shared/lastcall-proto.ts';
import { registerLastCall } from './lastcall.ts';

const kit = (p: string) => readFileSync(new URL(`../lastcall-kit/${p}`, import.meta.url), 'utf8');
const real = parsePack(JSON.parse(kit('content/sequences.json')), kit('content/words.txt'), kit('content/familiar.txt'));
// Two easy runs that open the same way (beat 0 HSTAR, beat 1 STARE), so whichever the room draws
// the words below are legal, and a rematch must switch to the other.
const pack: Pack = {
  ...real,
  runs: [{ id: 'T-1', tier: 'easy', stream: 'HSTARE' + 'XXXXXXXXXXXXX' }, { id: 'T-2', tier: 'easy', stream: 'HSTARE' + 'YYYYYYYYYYYYY' }],
};
pack.byId = new Map(pack.runs.map((r) => [r.id, r]));

let clock = 0;
let timers: { at: number; fn: () => void }[] = [];
let app: FastifyInstance;
let port = 0;
const IDLE = 30 * 60_000;
const flush = () => new Promise((r) => setTimeout(r, 15));

async function advance(to: number) {
  for (;;) {
    timers.sort((a, b) => a.at - b.at);
    const t = timers[0];
    if (!t || t.at > to) break;
    timers.shift();
    clock = Math.max(clock, t.at);
    t.fn();
    await flush();
  }
  clock = to;
  await flush();
}

beforeEach(async () => {
  clock = 1_000_000;
  timers = [];
  app = Fastify();
  await app.register(websocket);
  registerLastCall(app, {
    pack,
    now: () => clock,
    idleMs: IDLE,
    setTimer: (fn, ms) => {
      const t = { at: clock + ms, fn };
      timers.push(t);
      return () => { timers = timers.filter((x) => x !== t); };
    },
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  port = (app.server.address() as { port: number }).port;
});
afterEach(async () => { await app.close(); });

interface Client { ws: WebSocket; log: ServerMsg[]; send(m: ClientMsg | string): void; wait<T extends ServerMsg['t']>(t: T, pred?: (m: Extract<ServerMsg, { t: T }>) => boolean): Promise<Extract<ServerMsg, { t: T }>>; view(): RoomView; closed: Promise<void> }

async function client(): Promise<Client> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/lastcall/ws`);
  const log: ServerMsg[] = [];
  let cursor = 0;
  const listeners = new Set<() => void>();
  ws.on('message', (d) => { log.push(JSON.parse(String(d))); listeners.forEach((f) => f()); });
  const closed = new Promise<void>((r) => ws.on('close', () => r()));
  await new Promise((r) => ws.on('open', r));
  const c: Client = {
    ws, log, closed,
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify({ rulesVersion: RULES_VERSION, ...m })),
    wait: (t, pred) => new Promise((resolve, reject) => {
      const look = () => {
        for (let i = cursor; i < log.length; i++) {
          const m = log[i];
          if (m.t === t && (!pred || pred(m as never))) { cursor = i + 1; listeners.delete(look); clearTimeout(to); resolve(m as never); return true; }
        }
        return false;
      };
      const to = setTimeout(() => { listeners.delete(look); reject(new Error(`timeout waiting for ${t}: ${JSON.stringify(log.slice(cursor))}`)); }, 2000);
      if (!look()) listeners.add(look);
    }),
    view: () => { const s = [...log].reverse().find((m) => m.t === 'snap'); if (!s || s.t !== 'snap') throw new Error('no snap'); return s.view; },
  };
  return c;
}

async function pair() {
  const a = await client();
  a.send({ t: 'create', name: 'Ann', tier: 'easy' });
  const sa = await a.wait('seated');
  const b = await client();
  b.send({ t: 'join', code: ` ${sa.code.toLowerCase().slice(0, 2)} ${sa.code.toLowerCase().slice(2)} `, name: 'Bo' });
  const sb = await b.wait('seated');
  await a.wait('snap', (m) => m.view.seats[1] !== null);
  return { a, b, code: sa.code, ta: sa.token, tb: sb.token };
}

async function start(a: Client, b: Client) {
  a.send({ t: 'ready', ready: true });
  b.send({ t: 'ready', ready: true });
  const s = await a.wait('snap', (m) => m.view.phase === 'countdown');
  await b.wait('snap', (m) => m.view.phase === 'countdown');
  return s.view.match!.startAt;
}

test('normalizeCode', () => {
  assert.equal(normalizeCode(' ab cde '), 'ABCDE');
  assert.equal(normalizeCode('https://nitinsugu.io/lastcall/r/xyzab?x=1'), 'XYZAB');
  assert.equal(normalizeCode('ABCD'), null);
  assert.equal(normalizeCode('ABCDO'), null);
});

test('create and join by a lowercased, spaced code', async () => {
  const { a, b, code } = await pair();
  assert.match(code, /^[A-Z]{5}$/);
  const va = a.view(), vb = b.view();
  assert.equal(va.you, 0);
  assert.equal(vb.you, 1);
  assert.equal(va.phase, 'lobby');
  assert.deepEqual(vb.seats.map((s) => s?.name), ['Ann', 'Bo']);
  assert.ok(vb.seats.every((s) => s?.connected));
});

test('invalid, full and expired rooms are told apart', async () => {
  const c = await client();
  c.send({ t: 'join', code: 'ZZZZZ', name: 'X' });
  assert.equal((await c.wait('error')).code, 'invalid');
  const { code } = await pair();
  const d = await client();
  d.send({ t: 'join', code, name: 'Cy' });
  assert.equal((await d.wait('error')).code, 'full');
  await advance(clock + IDLE + 120_000);
  const e = await client();
  e.send({ t: 'join', code, name: 'Di' });
  assert.equal((await e.wait('error')).code, 'expired');
  await advance(clock + 7 * 3_600_000);
  const f = await client();
  f.send({ t: 'join', code, name: 'Ed' });
  assert.equal((await f.wait('error')).code, 'invalid');
});

test('only the host picks the tier; ready needs both seats', async () => {
  const a = await client();
  a.send({ t: 'create', name: 'Ann', tier: 'easy' });
  await a.wait('seated');
  a.send({ t: 'ready', ready: true });
  await flush();
  assert.equal(a.view().seats[0]!.ready, false);
  const { b } = await (async () => { const b = await client(); b.send({ t: 'join', code: a.view().code, name: 'Bo' }); await b.wait('seated'); return { b }; })();
  b.send({ t: 'tier', tier: 'hard' });
  await flush();
  assert.equal(a.view().tier, 'easy');
  a.send({ t: 'tier', tier: 'medium' });
  await b.wait('snap', (m) => m.view.tier === 'medium');
});

test('a disconnected player must ready up again before the match starts', async () => {
  const { a, b, code, tb } = await pair();
  b.send({ t: 'ready', ready: true });
  await a.wait('snap', (m) => m.view.seats[1]?.ready === true);
  b.ws.close();
  const offline = await a.wait('snap', (m) => m.view.seats[1]?.connected === false);
  assert.equal(offline.view.seats[1]?.ready, false);

  a.send({ t: 'ready', ready: true });
  const waiting = await a.wait('snap', (m) => m.view.seats[0]?.ready === true);
  assert.equal(waiting.view.phase, 'lobby');

  const resumed = await client();
  resumed.send({ t: 'resume', code, token: tb });
  await resumed.wait('seated');
  resumed.send({ t: 'ready', ready: true });
  await a.wait('snap', (m) => m.view.phase === 'countdown');
});

test('both ready → same start instant and rail; the opponent sees that a word scored but not the word until settlement', async () => {
  const { a, b } = await pair();
  const startAt = await start(a, b);
  assert.equal(startAt, clock + 3000);
  assert.equal(a.view().match!.stream, b.view().match!.stream);
  assert.equal(b.view().match!.startAt, startAt);
  await advance(startAt);
  await a.wait('snap', (m) => m.view.phase === 'playing');
  const id = a.view().match!.id;
  clock = startAt + 1500;
  a.send({ t: 'submit', matchId: id, beat: 0, attemptId: 'x1', text: 'rash' });
  const ack = await a.wait('ack');
  assert.deepEqual(ack.ack, { attemptId: 'x1', beat: 0, ok: true, word: 'RASH', points: 6 });
  const seen = await b.wait('snap', (m) => m.view.match!.beats[0].scored[0]);
  assert.deepEqual(seen.view.match!.beats[0].words[0], []);
  assert.equal(seen.view.match!.beats[0].points[0], 0);
  assert.deepEqual(a.view().match!.beats[0].words[0], ['RASH']);
  await advance(startAt + BEAT_MS + GRACE_MS);
  const settled = await b.wait('snap', (m) => m.view.match!.beats[0].settled);
  assert.deepEqual(settled.view.match!.beats[0].words, [['RASH'], []]);
  assert.deepEqual(settled.view.match!.totals, [7, 0]);
});

test('reconnect restores words, accepts another, and a retry cannot score twice', async () => {
  const { a, b, code, ta } = await pair();
  const startAt = await start(a, b);
  await advance(startAt);
  const id = a.view().match!.id;
  clock = startAt + 1000;
  a.send({ t: 'submit', matchId: id, beat: 0, attemptId: 'r1', text: 'RASH' });
  await a.wait('ack');
  clock = startAt + 2000;
  const a2 = await client();
  a2.send({ t: 'resume', code, token: ta });
  const snap = await a2.wait('snap');
  assert.equal(snap.view.you, 0);
  assert.equal(snap.view.match!.beats[0].scored[0], true);
  assert.deepEqual(snap.view.match!.beats[0].words[0], ['RASH']);
  assert.equal((await a.wait('error')).code, 'taken');
  await a.closed;
  a2.send({ t: 'submit', matchId: id, beat: 0, attemptId: 'r1', text: 'RASH' });
  assert.equal((await a2.wait('ack')).ack.ok, true);
  a2.send({ t: 'submit', matchId: id, beat: 0, attemptId: 'r2', text: 'TRASH' });
  const another = (await a2.wait('ack')).ack;
  assert.equal(another.ok, true);
  const scored = await a2.wait('snap', (m) => m.view.match!.beats[0].words[0].length === 2);
  assert.deepEqual(scored.view.match!.beats[0].words[0], ['RASH', 'TRASH']);
  await advance(startAt + BEAT_MS + GRACE_MS);
  await b.wait('snap', (m) => m.view.match!.beats[0].settled);
  assert.deepEqual(b.view().match!.totals, [14, 0]);
});

test('resume during the countdown keeps the start; resume during grace drops the unconfirmed draft', async () => {
  const { a, b, code, ta } = await pair();
  const startAt = await start(a, b);
  const a2 = await client();
  a2.send({ t: 'resume', code, token: ta });
  const s = await a2.wait('snap');
  assert.equal(s.view.phase, 'countdown');
  assert.equal(s.view.match!.startAt, startAt);
  await advance(startAt);
  const id = s.view.match!.id;
  clock = startAt + BEAT_MS - 50;
  a2.send({ t: 'draft', matchId: id, beat: 0, text: 'RA' });
  await flush();
  clock = startAt + BEAT_MS + 10;
  const a3 = await client();
  a3.send({ t: 'resume', code, token: ta });
  await a3.wait('snap');
  a3.send({ t: 'submit', matchId: id, beat: 0, attemptId: 'g1', text: 'RASH' });
  const ack = (await a3.wait('ack')).ack;
  assert.equal(!ack.ok && ack.error, 'late');
});

test('a draft sent before the bell lets the word finish in grace over the socket', async () => {
  const { a, b } = await pair();
  const startAt = await start(a, b);
  await advance(startAt);
  const id = a.view().match!.id;
  clock = startAt + BEAT_MS - 50;
  a.send({ t: 'draft', matchId: id, beat: 0, text: 'ra' });
  await flush();
  clock = startAt + BEAT_MS + 100;
  a.send({ t: 'draft', matchId: id, beat: 0, text: 'ras' });
  a.send({ t: 'submit', matchId: id, beat: 0, attemptId: 'g2', text: 'RASH' });
  assert.equal((await a.wait('ack')).ack.ok, true);
});

test('the match ends on time with one final result, and a rematch resets everything with a new run', async () => {
  const { a, b } = await pair();
  const startAt = await start(a, b);
  await advance(startAt);
  const first = a.view().match!;
  clock = startAt + 1000;
  a.send({ t: 'submit', matchId: first.id, beat: 0, attemptId: 'm1', text: 'STAR' });
  await a.wait('ack');
  clock = startAt + 1300;
  b.send({ t: 'submit', matchId: first.id, beat: 0, attemptId: 'm2', text: 'RASH' });
  await b.wait('ack');
  b.ws.close(); // a dropped player: the match still completes
  await advance(startAt + MATCH_MS + GRACE_MS - 1);
  assert.equal(a.view().phase, 'playing');
  await advance(startAt + MATCH_MS + GRACE_MS);
  const fin = await a.wait('snap', (m) => m.view.phase === 'finished');
  assert.deepEqual(fin.view.match!.totals, [5, 6]);
  assert.equal(fin.view.match!.winner, 1);
  assert.equal(fin.view.seats[1]!.connected, false);
  await advance(startAt + MATCH_MS + GRACE_MS + 1000);
  assert.equal(a.log.filter((m) => m.t === 'snap' && m.view.phase === 'finished' && m.view.match!.beats.every((x) => x.settled)).length >= 1, true);
  const finals = new Set(a.log.filter((m) => m.t === 'snap' && m.view.phase === 'finished').map((m) => (m as { rev: number }).rev));
  assert.equal(finals.size, 1, 'one final result');
});

test('rematch needs both, picks a different run, resets words; a stale match id changes nothing', async () => {
  const { a, b } = await pair();
  const startAt = await start(a, b);
  await advance(startAt);
  const old = a.view().match!;
  clock = startAt + 1000;
  a.send({ t: 'submit', matchId: old.id, beat: 0, attemptId: 's1', text: 'STAR' });
  await a.wait('ack');
  await advance(startAt + MATCH_MS + GRACE_MS);
  await a.wait('snap', (m) => m.view.phase === 'finished');
  a.send({ t: 'rematch' });
  await b.wait('snap', (m) => m.view.seats[0]!.rematch);
  assert.equal(b.view().phase, 'finished');
  b.send({ t: 'rematch' });
  const s = await a.wait('snap', (m) => m.view.phase === 'countdown');
  const next = s.view.match!;
  assert.notEqual(next.id, old.id);
  assert.notEqual(next.runId, old.runId);
  assert.deepEqual(next.totals, [0, 0]);
  await advance(next.startAt);
  clock = next.startAt + 500;
  a.send({ t: 'submit', matchId: old.id, beat: 0, attemptId: 's2', text: 'STAR' });
  const stale = (await a.wait('ack')).ack;
  assert.equal(!stale.ok && stale.error, 'stale');
  // STAR was used in the old match only: the new match accepts it
  a.send({ t: 'submit', matchId: next.id, beat: 0, attemptId: 's3', text: 'STAR' });
  assert.equal((await a.wait('ack')).ack.ok, true);
  await advance(next.startAt + BEAT_MS + GRACE_MS);
  await b.wait('snap', (m) => m.view.match!.beats[0].settled);
  assert.deepEqual(b.view().match!.totals, [5, 0]);
});

test('leave frees the seat and tells the opponent; bad messages keep the socket open', async () => {
  const { a, b, code, tb } = await pair();
  b.send({ t: 'leave' });
  const s = await a.wait('snap', (m) => m.view.seats[1] === null);
  assert.equal(s.view.left, true);
  const b2 = await client();
  b2.send({ t: 'resume', code, token: tb });
  assert.equal((await b2.wait('error')).code, 'invalid');
  a.send('not json');
  assert.equal((await a.wait('error')).code, 'bad');
  a.send({ t: 'ping', c: 5 });
  const p = await a.wait('pong');
  assert.equal(p.c, 5);
  assert.equal(p.s, clock);
});

test('health', async () => {
  const r = await app.inject('/lastcall/api/health');
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().ok, true);
});

test('a cached client on old rules gets a reload message before taking a seat', async () => {
  const c = await client();
  c.send(JSON.stringify({ t: 'create', name: 'Old tab', tier: 'easy' }));
  const err = await c.wait('error');
  assert.equal(err.code, 'version');
  assert.match(err.message, /Reload/);
  assert.equal(c.log.some((message) => message.t === 'seated'), false);
});
