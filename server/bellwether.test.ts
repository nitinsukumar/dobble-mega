import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, { type FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import WebSocket from 'ws';
import { HZ, recipeInputs, type Input, type Puzzle } from '../shared/bellwether.ts';
import { COUNTDOWN_MS, FORFEIT_MS, JUDGE_MS, ROUND_MS, type ClientMsg, type RoomView, type ServerMsg } from '../shared/bellwether-proto.ts';
import { loadBellwetherPack, registerBellwether } from './bellwether.ts';

const pack = loadBellwetherPack();
const E001 = pack.puzzles.find((p) => p.id === 'E001')!;
const E002 = pack.puzzles.find((p) => p.id === 'E002')!;
const WIN = recipeInputs(E001, E001.solution); // E then G; solves at attempt tick 238
const MISS = recipeInputs(E001, E001.exampleMiss);
const SOLVE = 238;

let clock = 0;
let timers: { at: number; fn: () => void }[] = [];
let picks: Puzzle[] = [];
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
  picks = [E001, E002, E001];
  app = Fastify();
  await app.register(websocket);
  registerBellwether(app, {
    pack,
    now: () => clock,
    idleMs: IDLE,
    pick: (pool) => {
      const p = picks.shift() ?? pool[0];
      assert.ok(pool.includes(p));
      return p;
    },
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

interface Client {
  ws: WebSocket;
  log: ServerMsg[];
  send(m: ClientMsg | string): void;
  wait<T extends ServerMsg['t']>(t: T, pred?: (m: Extract<ServerMsg, { t: T }>) => boolean): Promise<Extract<ServerMsg, { t: T }>>;
  view(): RoomView;
}

async function client(): Promise<Client> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/bellwether/ws`);
  const log: ServerMsg[] = [];
  let cursor = 0;
  const listeners = new Set<() => void>();
  ws.on('message', (d) => { log.push(JSON.parse(String(d))); listeners.forEach((f) => f()); });
  await new Promise((r) => ws.on('open', r));
  return {
    ws, log,
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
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
    view: () => { const s = [...log].reverse().find((m) => m.t === 'room'); if (!s || s.t !== 'room') throw new Error('no room'); return s.view; },
  };
}

async function pair() {
  const a = await client();
  a.send({ t: 'create', name: 'Ann' });
  const sa = await a.wait('seated');
  const b = await client();
  b.send({ t: 'join', code: sa.code.toLowerCase(), name: 'Bo' });
  const sb = await b.wait('seated');
  await a.wait('room', (m) => m.view.players[1] !== null);
  return { a, b, code: sa.code, ta: sa.token, tb: sb.token };
}

/** Both ready, through the countdown; returns the server time of round tick 0. */
async function play(a: Client, b: Client) {
  a.send({ t: 'ready' });
  b.send({ t: 'ready' });
  const cd = await a.wait('room', (m) => m.view.phase === 'countdown');
  await advance(clock + COUNTDOWN_MS);
  await a.wait('room', (m) => m.view.phase === 'playing');
  return cd.view.startAt!;
}
const atTick = (startAt: number, tick: number) => startAt + Math.ceil((tick * 1000) / HZ);

/** Plays one attempt starting at round tick `at`, sending inputs in a few batches. */
async function attempt(c: Client, round: number, n: number, at: number, inputs: Input[]) {
  c.send({ t: 'attempt', round, n, at });
  for (let i = 0; i < inputs.length; i += 20) c.send({ t: 'in', round, n, k: inputs.slice(i, i + 20) });
  await flush();
}

test('a room deals the same puzzle, versions and countdown to both phones', async () => {
  const { a, b, code } = await pair();
  assert.match(code, /^[A-Z]{5}$/);
  assert.equal(a.view().puzzleId, null);
  await play(a, b);
  const [va, vb] = [a.view(), b.view()];
  assert.equal(va.puzzleId, 'E001');
  assert.equal(vb.puzzleId, 'E001');
  assert.equal(va.startAt, vb.startAt);
  assert.equal(va.physicsVersion, 1);
  assert.equal(va.packVersion, 1);
  assert.deepEqual([va.you, vb.you], [0, 1]);
});

test('the first correct phrase wins after the judging window; inputs reach the opponent', async () => {
  const { a, b } = await pair();
  const t0 = await play(a, b);
  await advance(atTick(t0, 30));
  await attempt(a, 1, 1, 10, WIN);
  const relayed = await b.wait('opp', (m) => m.at === 10);
  assert.equal(relayed.n, 1);
  await b.wait('opp', (m) => !!m.k);
  // A claim from the future is refused.
  a.send({ t: 'claim', round: 1, n: 1, tick: SOLVE });
  assert.equal((await a.wait('claimed')).ok, false);
  await advance(atTick(t0, 10 + SOLVE));
  a.send({ t: 'claim', round: 1, n: 1, tick: SOLVE });
  const ok = await a.wait('claimed');
  assert.ok(ok.ok);
  assert.equal(ok.at, 10 + SOLVE);
  await b.wait('room', (m) => m.view.phase === 'judging');
  await advance(clock + JUDGE_MS);
  const over = await b.wait('room', (m) => m.view.phase === 'over');
  assert.deepEqual(over.view.result, { winner: 0, reason: 'solved' });
  assert.equal(over.view.players[0]!.solvedAt, 248);
});

test('a wrong attempt can retry; a false claim is refused', async () => {
  const { a, b } = await pair();
  const t0 = await play(a, b);
  await advance(atTick(t0, 5));
  await attempt(a, 1, 1, 0, MISS);
  await advance(atTick(t0, 1100));
  a.send({ t: 'claim', round: 1, n: 1, tick: 300 });
  assert.equal((await a.wait('claimed')).ok, false);
  await attempt(a, 1, 2, 1100, WIN);
  await advance(atTick(t0, 1100 + SOLVE));
  a.send({ t: 'claim', round: 1, n: 2, tick: SOLVE });
  assert.ok((await a.wait('claimed')).ok);
  // Out-of-order or backdated attempts are refused.
  b.send({ t: 'attempt', round: 1, n: 1, at: 0 });
  assert.equal((await b.wait('error')).code, 'bad');
});

test('an earlier solve that arrives later still wins; equal solve ticks tie', async () => {
  {
    const { a, b } = await pair();
    const t0 = await play(a, b);
    await advance(atTick(t0, 20));
    await attempt(a, 1, 1, 20, WIN);
    await attempt(b, 1, 1, 12, WIN);
    await advance(atTick(t0, 20 + SOLVE));
    a.send({ t: 'claim', round: 1, n: 1, tick: SOLVE });
    await a.wait('claimed');
    b.send({ t: 'claim', round: 1, n: 1, tick: SOLVE });
    const over = await a.wait('room', (m) => m.view.phase === 'over');
    assert.deepEqual(over.view.result, { winner: 1, reason: 'solved' });
  }
  {
    picks = [E001];
    const { a, b } = await pair();
    const t0 = await play(a, b);
    await advance(atTick(t0, 20));
    await attempt(a, 1, 1, 15, WIN);
    await attempt(b, 1, 1, 15, WIN);
    await advance(atTick(t0, 15 + SOLVE));
    a.send({ t: 'claim', round: 1, n: 1, tick: SOLVE });
    b.send({ t: 'claim', round: 1, n: 1, tick: SOLVE });
    const over = await a.wait('room', (m) => m.view.phase === 'over');
    assert.deepEqual(over.view.result, { winner: null, reason: 'tie' });
  }
});

test('a player gone for 30 seconds forfeits; coming back in time cancels it', async () => {
  const { a, b, code, tb } = await pair();
  const t0 = await play(a, b);
  await advance(t0 + 1000);
  b.ws.close();
  await a.wait('room', (m) => m.view.players[1]?.connected === false);
  await advance(clock + FORFEIT_MS - 1000);
  const b2 = await client();
  b2.send({ t: 'resume', code, token: tb });
  await b2.wait('seated');
  await advance(clock + FORFEIT_MS);
  assert.equal(a.view().phase, 'playing');
  b2.ws.close();
  await a.wait('room', (m) => m.view.players[1]?.connected === false);
  await advance(clock + FORFEIT_MS + 10);
  const over = await a.wait('room', (m) => m.view.phase === 'over');
  assert.deepEqual(over.view.result, { winner: 0, reason: 'forfeit' });
});

test('a returning phone gets the opponent’s current attempt again', async () => {
  const { a, b, code, tb } = await pair();
  const t0 = await play(a, b);
  await advance(atTick(t0, 40));
  await attempt(a, 1, 1, 30, WIN.slice(0, 10));
  b.ws.close();
  await flush();
  const b2 = await client();
  b2.send({ t: 'resume', code, token: tb });
  await b2.wait('seated');
  assert.equal((await b2.wait('opp', (m) => m.at !== undefined)).at, 30);
  assert.equal((await b2.wait('opp', (m) => !!m.k)).k!.length, 10);
});

test('nobody solving times out as a draw; rematch deals a new puzzle', async () => {
  const { a, b } = await pair();
  await play(a, b);
  await advance(clock + ROUND_MS);
  const over = await a.wait('room', (m) => m.view.phase === 'over');
  assert.deepEqual(over.view.result, { winner: null, reason: 'timeout' });
  a.send({ t: 'rematch' });
  await b.wait('room', (m) => m.view.players[0]!.rematch);
  b.send({ t: 'rematch' });
  const next = await a.wait('room', (m) => m.view.phase === 'countdown');
  assert.equal(next.view.round, 2);
  assert.equal(next.view.puzzleId, 'E002');
});

test('leaving mid-round forfeits; unknown, full and expired rooms are told apart', async () => {
  const { a, b, code } = await pair();
  const c = await client();
  c.send({ t: 'join', code, name: 'Cy' });
  assert.equal((await c.wait('error')).code, 'full');
  await play(a, b);
  b.send({ t: 'leave' });
  const over = await a.wait('room', (m) => m.view.phase === 'over');
  assert.deepEqual(over.view.result, { winner: 0, reason: 'forfeit' });
  const d = await client();
  d.send({ t: 'join', code: 'ZZZZZ', name: 'Di' });
  assert.equal((await d.wait('error')).code, 'invalid');
  await advance(clock + IDLE + 6 * 60_000);
  const e = await client();
  e.send({ t: 'join', code, name: 'Ed' });
  assert.equal((await e.wait('error')).code, 'expired');
});

test('the host picks the tier in the lobby', async () => {
  const { a, b } = await pair();
  b.send({ t: 'tier', tier: 'Hard' });
  assert.equal((await b.wait('error')).code, 'bad');
  picks = [pack.puzzles.find((p) => p.id === 'H001')!];
  a.send({ t: 'tier', tier: 'Hard' });
  await b.wait('room', (m) => m.view.tier === 'Hard');
  await play(a, b);
  assert.equal(a.view().puzzleId, 'H001');
});
