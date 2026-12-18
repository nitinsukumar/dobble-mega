import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import WebSocket from 'ws';
import { Db } from './db.ts';
import { buildServer } from './index.ts';
import { PACK_DIR, loadPacks } from './pocket-content.ts';
import { viewFor, type Room } from './pocket-duel.ts';
import { neighbors, startOf, step, type Puzzle, type State } from '../shared/pocket.ts';
import type { ClientMsg, CreateRes, DuelView, JoinRes, ServerMsg } from '../shared/pocket-duel.ts';

// The pack holds every answer: boards are read from it at runtime and these tests skip without it.
const store = loadPacks();
const pack = store.current;
const skip = pack ? false : `no pack in ${PACK_DIR}`;

const BID_MS = 10_000;
const PROVE_MS = 20_000;
const BREAK_MS = 3_000;
const REVEAL_MS = 2_000;
const T0 = Date.parse('2026-12-18T12:00:00Z');

// ---- a clock and timers the tests drive by hand ----

function fakeClock(start = T0) {
  let t = start;
  const timers = new Set<{ at: number; fn: () => void }>();
  return {
    now: () => t,
    setTimer(fn: () => void, ms: number) {
      const e = { at: t + ms, fn };
      timers.add(e);
      return () => void timers.delete(e);
    },
    /** moves time on, running every timer that comes due on the way, in order */
    advance(ms: number) {
      const to = t + ms;
      for (;;) {
        const next = [...timers].filter((e) => e.at <= to).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers.delete(next);
        t = Math.max(t, next.at);
        next.fn();
      }
      t = to;
    },
    get pending() { return timers.size; },
  };
}
type Clock = ReturnType<typeof fakeClock>;

// ---- every view any client ever gets is scanned for things it must never hold ----

const FORBIDDEN_KEYS = new Set(['par', 'solution', 'accepted', 'legalOpenings', 'optimalOpenings', 'token', 'seatToken', 'seats', 'boards']);
const tokens = new Set<string>();
const violations: string[] = [];
function scan(v: unknown, path = 'view') {
  if (typeof v === 'string') {
    if (tokens.has(v)) violations.push(`${path} holds a seat token`);
  } else if (Array.isArray(v)) v.forEach((x, i) => scan(x, `${path}[${i}]`));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_KEYS.has(k)) violations.push(`${path}.${k} is forbidden`);
      scan(x, `${path}.${k}`);
    }
  }
}
after(() => assert.deepEqual(violations, [], 'a view held something it must not'));

// ---- a real WebSocket client ----

type Draft<T = ClientMsg> = T extends unknown ? Omit<T, 'actionId'> & { actionId?: string } : never;

function client(url: string) {
  const ws = new WebSocket(url);
  const inbox: ServerMsg[] = [];
  const waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  const watchers: { pred: (v: DuelView) => boolean; resolve: (v: DuelView) => void }[] = [];
  let ids = 0;
  const c = {
    last: null as DuelView | null,
    views: [] as DuelView[],
    closed: new Promise<void>((r) => ws.on('close', () => r())),
    ready: new Promise<void>((r) => ws.on('open', () => r())),
    send: (m: ClientMsg) => ws.send(JSON.stringify(m)),
    id: () => `a${++ids}`,
    close: () => ws.close(),
    /** the next non-view message matching pred */
    next<T extends ServerMsg>(pred: (m: ServerMsg) => boolean = () => true): Promise<T> {
      const i = inbox.findIndex(pred);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0] as T);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout waiting for a message')), 4000);
        waiters.push({ pred, resolve: (m) => (clearTimeout(timer), resolve(m as T)) });
      });
    },
    /** the newest view if it matches, else the next one that does */
    until(pred: (v: DuelView) => boolean): Promise<DuelView> {
      if (c.last && pred(c.last)) return Promise.resolve(c.last);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout waiting for a view (last: ${JSON.stringify(c.last)?.slice(0, 300)})`)), 4000);
        watchers.push({ pred, resolve: (v) => (clearTimeout(timer), resolve(v)) });
      });
    },
    /** sends an action and waits for its answer (ack, reject or error) */
    async act(m: Draft): Promise<ServerMsg> {
      const actionId = m.actionId ?? c.id();
      c.send({ ...m, actionId } as ClientMsg);
      return c.next((x) => 'actionId' in x && x.actionId === actionId);
    },
  };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString()) as ServerMsg;
    if (m.t === 'view') {
      scan(m.view);
      c.last = m.view;
      c.views.push(m.view);
      for (const w of watchers.splice(0)) {
        if (w.pred(m.view)) w.resolve(m.view);
        else watchers.push(w);
      }
      return;
    }
    const i = waiters.findIndex((w) => w.pred(m));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
    else inbox.push(m);
  });
  return c;
}
type Client = ReturnType<typeof client>;

// ---- a server and a table ----

async function boot(clock: Clock, db = new Db(':memory:')) {
  const app = buildServer(db, {
    google: null, episodes: [], handoff: { pack: null },
    pocket: { now: clock.now, seasonStart: '2026-12-18', packs: store },
    pocketDuel: { now: clock.now, setTimer: clock.setTimer, bidMs: BID_MS, proveMs: PROVE_MS, breakMs: BREAK_MS, revealMs: REVEAL_MS },
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as { port: number }).port;
  const post = async <T>(url: string, payload: object) => {
    const r = await app.inject({ method: 'POST', url: `/pocket/api/duel${url}`, payload });
    return { status: r.statusCode, body: r.json() as T & { error?: string } };
  };
  const connect = (code: string, token: string) => client(`ws://127.0.0.1:${port}/pocket/ws?code=${code}&token=${token}`);
  const create = async (name: string) => {
    const r = await post<CreateRes>('', { name });
    tokens.add(r.body.seatToken);
    return r;
  };
  const join = async (code: string, name: string, seatToken?: string) => {
    const r = await post<JoinRes>(`/${code}/join`, { name, seatToken });
    if (r.body.seatToken) tokens.add(r.body.seatToken);
    return r;
  };
  return { app, db, port, post, connect, create, join };
}
type Server = Awaited<ReturnType<typeof boot>>;

interface Table { clock: Clock; code: string; a: Client; b: Client; ta: string; tb: string; puzzle: Puzzle; lex: ReadonlySet<string> }

/** Ada (seat 0) and Bo (seat 1) in a room, both connected, round 0 open for bids. */
async function table(s: Server, clock: Clock): Promise<Table> {
  const made = await s.create('Ada');
  const code = made.body.code;
  const joined = await s.join(code, 'Bo');
  const a = s.connect(code, made.body.seatToken);
  const b = s.connect(code, joined.body.seatToken);
  await Promise.all([a.ready, b.ready]);
  await Promise.all([a.until((v) => v.phase === 'bidding'), b.until((v) => v.phase === 'bidding')]);
  return { clock, code, a, b, ta: made.body.seatToken, tb: joined.body.seatToken, ...puzzleFor(a.last!) };
}

function puzzleFor(view: DuelView) {
  assert.ok(view.board, 'a board is sent from bidding on');
  const puzzle = store.find(pack!, view.board.id)!.puzzle;
  return { puzzle, lex: store.lexicon(pack!) };
}

const PAR = (t: Table) => t.puzzle.par;
const solution = (t: Table) => t.puzzle.solution.map((m) => ({ row: m.row, col: m.col }));

/** the first legal tap the engine offers; with par of 3 or more it cannot finish the board */
function legalTap(t: Table, from: State = startOf(t.puzzle)) {
  const n = [...neighbors(from, t.lex)][0];
  assert.ok(n, 'the opening board has a legal tap');
  return n.tap;
}
function illegalTap(t: Table) {
  for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
    const r = step(startOf(t.puzzle), row, col, t.lex);
    if (!r.ok) return { row, col, reason: r.reason };
  }
  throw new Error('every tap is legal here');
}

const bid = async (c: Client, n: number, round = 0) => assert.equal((await c.act({ t: 'bid', roundId: round, bid: n })).t, 'ack');
const tap = async (c: Client, row: number, col: number, round = 0) => c.act({ t: 'tap', roundId: round, row, col });
async function play(c: Client, taps: { row: number; col: number }[], round = 0) {
  for (const x of taps) assert.equal((await tap(c, x.row, x.col, round)).t, 'ack');
}
/** both bids are in: wait out the reveal, then both players are proving */
async function toProving(t: Table) {
  await settle(t, (v) => v.phase === 'reveal');
  t.clock.advance(REVEAL_MS);
  return settle(t, (v) => v.phase === 'proving');
}
const settle = (t: Table, pred: (v: DuelView) => boolean) => Promise.all([t.a.until(pred), t.b.until(pred)]);
const roundEnd = (t: Table, round = 0) => settle(t, (v) => v.phase === 'roundEnd' && v.round === round);

async function open() {
  const clock = fakeClock();
  const s = await boot(clock);
  return { clock, s };
}

test('creating and joining a room', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const bad = await s.post('', { name: '  ' });
    assert.equal(bad.status, 400);
    assert.equal((await s.post('', { name: 'x'.repeat(17) })).status, 400);
    assert.equal((await s.post('', { name: 'no<script>' })).status, 400);
    const made = await s.create(' Ada ');
    assert.equal(made.status, 200);
    assert.match(made.body.code, /^[abcdefghjkmnpqrstuvwxyz23456789]{5}$/);
    const code = made.body.code;
    assert.equal((await s.join('zzzzz', 'Bo')).status, 404);
    assert.equal((await s.join(code, '')).status, 400);
    // the creator's own token gives the same seat back
    const again = await s.join(code, 'Ada', made.body.seatToken);
    assert.deepEqual([again.status, again.body.seat, again.body.seatToken], [200, 0, made.body.seatToken]);
    const bo = await s.join(code.toUpperCase(), 'Bo');
    assert.deepEqual([bo.status, bo.body.seat], [200, 1]);
    const bo2 = await s.join(code, 'Bo', bo.body.seatToken);
    assert.deepEqual([bo2.status, bo2.body.seat], [200, 1]);
    const third = await s.join(code, 'Cy');
    assert.deepEqual([third.status, third.body.error], [409, 'full']);
  } finally {
    await s.app.close();
  }
});

test('a ping is answered with a ping, so a client can tell a dead socket', { skip }, async () => {
  const { s } = await open();
  try {
    const made = await s.create('Ada');
    const a = s.connect(made.body.code, made.body.seatToken);
    await a.until(() => true);
    a.send({ t: 'ping' } as unknown as ClientMsg);
    assert.deepEqual(await a.next((m) => m.t === 'ping'), { t: 'ping' });
    a.close();
  } finally {
    await s.app.close();
  }
});

test('the lobby holds until both seats are in, then round 0 opens for bids', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const made = await s.create('Ada');
    const a = s.connect(made.body.code, made.body.seatToken);
    const lobby = await a.until(() => true);
    assert.equal(lobby.phase, 'lobby');
    assert.equal(lobby.board, null, 'no board before bidding');
    assert.equal(lobby.deadline, null);
    assert.equal(lobby.phaseMs, null);
    assert.equal(clock.pending, 0, 'a lobby has no deadline timer');
    const bo = await s.join(made.body.code, 'Bo');
    const wait = await a.until((x) => x.names[1] === null || x.phase === 'lobby');
    assert.equal(wait.phase, 'lobby');
    clock.advance(BID_MS * 3);
    assert.equal(a.last!.phase, 'lobby', 'joining by REST alone starts nothing');
    assert.equal(clock.pending, 0);
    const b = s.connect(made.body.code, bo.body.seatToken);
    const v = await a.until((x) => x.phase === 'bidding');
    assert.equal(v.deadline, T0 + BID_MS * 3 + BID_MS);
    assert.equal(v.phaseMs, BID_MS, 'the view says how long the phase runs, for the ring');
    assert.equal(v.serverNow, T0 + BID_MS * 3);
    assert.deepEqual(v.names, ['Ada', 'Bo']);
    assert.ok(v.board);
    a.close();
    b.close();
  } finally {
    await s.app.close();
  }
});

test('unequal bids: the lower bidder proves, the watcher sees each move land, a success scores 1', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, PAR(t) + 1);
    const hidden = await t.b.until((v) => v.opponentBid === 'submitted');
    assert.equal(hidden.yourBid, null);
    assert.equal(t.a.last!.opponentBid, 'hidden');
    await bid(t.b, PAR(t) + 3);
    const [va, vb] = await toProving(t);
    assert.deepEqual([va.opponentBid, vb.opponentBid], [PAR(t) + 3, PAR(t) + 1], 'bids are revealed once both are in');
    assert.deepEqual([va.prove?.role, vb.prove?.role], ['prover', 'watcher']);
    assert.equal(va.prove?.limit, PAR(t) + 1);
    assert.equal(va.deadline, T0 + REVEAL_MS + PROVE_MS);
    const taps = solution(t);
    for (let i = 0; i < taps.length; i++) {
      assert.equal((await tap(t.a, taps[i].row, taps[i].col)).t, 'ack');
      const seen = await t.b.until((v) => v.phase !== 'proving' || v.prove!.play.swaps === i + 1);
      if (i < taps.length - 1) assert.equal(seen.prove!.play.moves.length, i + 1);
    }
    const [ea, eb] = await roundEnd(t);
    assert.deepEqual(ea.scores, [1, 0]);
    assert.deepEqual(eb.scores, [1, 0]);
    assert.equal(ea.results[0].reason, 'solved');
    assert.equal(ea.results[0].plays[0]?.status, 'solved');
    assert.equal(ea.deadline, clock.now() + BREAK_MS);
  } finally {
    await s.app.close();
  }
});

test('a solve on the last allowed swap counts', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, PAR(t));
    await bid(t.b, 12);
    await toProving(t);
    await play(t.a, solution(t));
    const [v] = await roundEnd(t);
    assert.equal(v.results[0].plays[0]?.swaps, PAR(t));
    assert.equal(v.results[0].plays[0]?.status, 'solved');
    assert.deepEqual(v.scores, [1, 0]);
  } finally {
    await s.app.close();
  }
});

test('running out of swaps hands the point to the opponent', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, 1);
    await bid(t.b, 4);
    await toProving(t);
    const first = legalTap(t);
    assert.equal((await tap(t.a, first.row, first.col)).t, 'ack');
    const [v] = await roundEnd(t);
    assert.equal(v.results[0].reason, 'exhausted');
    assert.deepEqual(v.scores, [0, 1]);
  } finally {
    await s.app.close();
  }
});

test('a prove timeout scores for the opponent, and the deadline is never reset by a tap', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, 3);
    await bid(t.b, 5);
    const start = (await toProving(t))[0];
    clock.advance(4000);
    const first = legalTap(t);
    assert.equal((await tap(t.a, first.row, first.col)).t, 'ack');
    const mid = await t.a.until((v) => v.prove?.play.swaps === 1);
    assert.equal(mid.deadline, start.deadline, 'a legal tap does not move the deadline');
    clock.advance(PROVE_MS - 4000);
    const [v] = await roundEnd(t);
    assert.equal(v.results[0].reason, 'timeout');
    assert.equal(v.results[0].plays[0]?.status, 'timeout');
    assert.deepEqual(v.scores, [0, 1]);
  } finally {
    await s.app.close();
  }
});

test('conceding scores for the opponent', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, 4);
    await bid(t.b, 2);
    await toProving(t);
    assert.deepEqual([t.a.last!.prove?.role, t.b.last!.prove?.role], ['watcher', 'prover']);
    assert.equal((await t.a.act({ t: 'concede', roundId: 0 })).t, 'error', 'the watcher cannot concede');
    assert.equal((await t.b.act({ t: 'concede', roundId: 0 })).t, 'ack');
    const [v] = await roundEnd(t);
    assert.equal(v.results[0].reason, 'conceded');
    assert.deepEqual(v.scores, [1, 0]);
  } finally {
    await s.app.close();
  }
});

test('equal bids: both solve, each on their own copy', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, PAR(t) + 1);
    await bid(t.b, PAR(t) + 1);
    const [va, vb] = await toProving(t);
    assert.deepEqual([va.prove?.mode, va.prove?.role, vb.prove?.role], ['equal', 'solo', 'solo']);
    assert.equal(va.prove?.opponentDone, false);
    const taps = solution(t);
    await play(t.a, taps.slice(0, 1));
    const bView = await t.b.until((v) => v.prove?.opponentDone === false);
    assert.equal(bView.prove!.play.moves.length, 0, 'the other copy stays hidden');
    assert.deepEqual(bView.prove!.play.state, startOf(t.puzzle));
    assert.equal(JSON.stringify(bView).includes(JSON.stringify(t.a.last!.prove!.play.moves[0])), false);
    await play(t.a, taps.slice(1));
    const done = await t.b.until((v) => v.prove?.opponentDone === true);
    assert.equal(done.prove!.play.moves.length, 0);
    assert.equal(done.phase, 'proving', 'the round waits for the second player');
    await play(t.b, taps);
    const [ea, eb] = await roundEnd(t);
    assert.deepEqual(ea.scores, [1, 1]);
    assert.deepEqual(eb.results[0].plays.map((p) => p?.status), ['solved', 'solved']);
    assert.equal(eb.results[0].plays[0]?.moves.length, taps.length, 'both routes show at roundEnd');
  } finally {
    await s.app.close();
  }
});

test('equal bids: one solves, one concedes', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, PAR(t));
    await bid(t.b, PAR(t));
    await toProving(t);
    assert.equal((await t.b.act({ t: 'concede', roundId: 0 })).t, 'ack');
    await play(t.a, solution(t));
    const [v] = await roundEnd(t);
    assert.deepEqual(v.scores, [1, 0]);
    assert.deepEqual(v.results[0].plays.map((p) => p?.status), ['solved', 'conceded']);
  } finally {
    await s.app.close();
  }
});

test('equal bids: neither solves, the deadline ends the round and nobody scores', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, 2);
    await bid(t.b, 2);
    await toProving(t);
    const first = legalTap(t);
    await play(t.a, [first]);
    clock.advance(PROVE_MS);
    const [v] = await roundEnd(t);
    assert.deepEqual(v.scores, [0, 0]);
    assert.deepEqual(v.results[0].plays.map((p) => p?.status), ['timeout', 'timeout']);
  } finally {
    await s.app.close();
  }
});

test('bid timeouts: the sole bidder scores, no bids score nothing', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.b, 5);
    await t.a.until((v) => v.opponentBid === 'submitted');
    clock.advance(BID_MS);
    const [v] = await roundEnd(t);
    assert.deepEqual(v.scores, [0, 1]);
    assert.equal(v.results[0].reason, 'bid-timeout');
    assert.deepEqual(v.results[0].bids, [null, 5]);
    assert.equal(v.opponentBid, 5, 'a bid is revealed once the round is over');
    clock.advance(BREAK_MS);
    await settle(t, (x) => x.phase === 'bidding' && x.round === 1);
    clock.advance(BID_MS);
    const [w] = await roundEnd(t, 1);
    assert.deepEqual(w.scores, [0, 1]);
    assert.equal(w.results[1].reason, 'no-bids');
  } finally {
    await s.app.close();
  }
});

test('a repeated actionId is acknowledged once and changes nothing', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    t.a.send({ t: 'bid', roundId: 0, actionId: 'dup', bid: 4 });
    assert.deepEqual(await t.a.next((m) => m.t === 'ack'), { t: 'ack', actionId: 'dup' });
    t.a.send({ t: 'bid', roundId: 0, actionId: 'dup', bid: 9 });
    assert.deepEqual(await t.a.next((m) => m.t === 'ack'), { t: 'ack', actionId: 'dup', duplicate: true });
    await bid(t.b, 7);
    await toProving(t);
    assert.equal(t.a.last!.yourBid, 4);
    // the same goes for a tap, even after the phase has moved on
    const first = legalTap(t);
    t.a.send({ t: 'tap', roundId: 0, actionId: 'tap1', ...first });
    await t.a.next((m) => m.t === 'ack');
    t.a.send({ t: 'tap', roundId: 0, actionId: 'tap1', ...first });
    assert.equal((await t.a.next<Extract<ServerMsg, { t: 'ack' }>>((m) => m.t === 'ack')).duplicate, true);
    assert.equal(t.a.last!.prove!.play.swaps, 1);
    // each action id belongs to one seat
    t.b.send({ t: 'concede', roundId: 0, actionId: 'dup' });
    assert.equal((await t.b.next((m) => m.t === 'error' || m.t === 'ack')).t, 'error', 'b has not used "dup"');
  } finally {
    await s.app.close();
  }
});

test('stale rounds, out-of-turn taps and invalid taps', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    assert.deepEqual(await t.a.act({ t: 'bid', roundId: 7, bid: 3, actionId: 's1' }), { t: 'error', code: 'stale', actionId: 's1' });
    assert.deepEqual(await t.a.act({ t: 'tap', roundId: 0, row: 0, col: 0, actionId: 's2' }), { t: 'error', code: 'stale', actionId: 's2' }, 'no taps while bidding');
    assert.equal((await t.a.act({ t: 'bid', roundId: 0, bid: 0 })).t, 'error');
    assert.equal((await t.a.act({ t: 'bid', roundId: 0, bid: 13 })).t, 'error');
    assert.equal((await t.a.act({ t: 'bid', roundId: 0, bid: 2.5 })).t, 'error');
    await bid(t.a, 3);
    assert.equal((await t.a.act({ t: 'bid', roundId: 0, bid: 4 })).t, 'error', 'a bid is final');
    await bid(t.b, 6);
    await toProving(t);
    const first = legalTap(t);
    assert.deepEqual(await t.b.act({ t: 'tap', roundId: 0, ...first, actionId: 'w1' }), { t: 'error', code: 'not-your-turn', actionId: 'w1' });
    assert.equal(t.a.last!.prove!.play.swaps, 0);
    const before = t.a.last!.deadline;
    const bad = illegalTap(t);
    const rej = await tap(t.a, bad.row, bad.col);
    assert.equal(rej.t, 'reject');
    assert.equal((rej as Extract<ServerMsg, { t: 'reject' }>).reason, bad.reason);
    assert.equal((await tap(t.a, 9, 9)).t, 'reject', 'outside the grid');
    assert.equal((await t.a.act({ t: 'tap', roundId: 1, ...first })).t, 'error', 'a later round does not exist yet');
    assert.equal((await tap(t.a, first.row, first.col)).t, 'ack');
    const v = await t.a.until((x) => x.prove?.play.swaps === 1);
    assert.equal(v.prove!.play.swaps, 1, 'a rejected tap counted no swap');
    assert.equal(v.deadline, before, 'and the clock kept running');
  } finally {
    await s.app.close();
  }
});

test('reconnecting mid-prove returns the same deadline and the moves so far', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, 4);
    await bid(t.b, 5);
    const start = (await toProving(t))[0];
    const first = legalTap(t);
    await play(t.a, [first]);
    clock.advance(7000);
    t.a.close();
    await t.a.closed;
    const back = s.connect(t.code, t.ta);
    const v = await back.until(() => true);
    assert.equal(v.phase, 'proving');
    assert.equal(v.deadline, start.deadline);
    assert.equal(v.serverNow, T0 + REVEAL_MS + 7000);
    assert.equal(v.prove!.play.moves.length, 1);
    assert.equal(v.yourBid, 4);
    back.close();
  } finally {
    await s.app.close();
  }
});

test('a second tab takes the seat; the first is told and closed', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    const tab2 = s.connect(t.code, t.ta);
    await tab2.until((v) => v.phase === 'bidding');
    await t.a.next((m) => m.t === 'taken');
    await t.a.closed;
    await bid(tab2, 5);
    await t.b.until((v) => v.opponentBid === 'submitted');
    // a bad token gets nothing
    const stranger = s.connect(t.code, 'nope');
    assert.equal((await stranger.next((m) => m.t === 'error')).t, 'error');
    await stranger.closed;
    const gone = s.connect('zzzzz', t.ta);
    await gone.next((m) => m.t === 'expired');
  } finally {
    await s.app.close();
  }
});

test('a restart mid-round keeps the room, resolves an overdue deadline and carries on', { skip }, async () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'pl-duel-'));
  const file = resolve(dir, 'duel.db');
  const clock = fakeClock();
  let s = await boot(clock, new Db(file));
  let code = '';
  let ta = '';
  try {
    const t = await table(s, clock);
    code = t.code;
    ta = t.ta;
    await bid(t.a, 3);
    await bid(t.b, 5);
    await toProving(t);
    const first = legalTap(t);
    await play(t.a, [first]);
  } finally {
    await s.app.close();
    s.db.sql.close();
  }
  assert.equal(clock.pending, 0, 'closing the server cancels its timers');
  clock.advance(PROVE_MS + 1000); // the prove deadline passes while the server is down

  s = await boot(clock, new Db(file));
  try {
    assert.equal(clock.pending, 1, 'the new break deadline is armed');
    const a = s.connect(code, ta);
    const v = await a.until(() => true);
    assert.equal(v.phase, 'roundEnd');
    assert.deepEqual(v.scores, [0, 1]);
    assert.equal(v.results[0].reason, 'timeout');
    assert.equal(v.results[0].plays[0]?.moves.length, 1, 'the move made before the restart is still there');
    clock.advance(BREAK_MS);
    const next = await a.until((x) => x.phase === 'bidding');
    assert.equal(next.round, 1);
    assert.equal(next.deadline, clock.now() + BID_MS);
    a.close();

    // a deadline still in the future is re-armed and fires on time after a second restart
    await s.app.close();
    s.db.sql.close();
    s = await boot(clock, new Db(file));
    assert.equal(clock.pending, 1);
    const b = s.connect(code, ta);
    await b.until((x) => x.phase === 'bidding');
    clock.advance(BID_MS);
    await b.until((x) => x.phase === 'roundEnd' && x.round === 1);
    b.close();
  } finally {
    await s.app.close();
  }
});

test('three rounds score exactly once each, from distinct duel boards, then the room finishes', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    const seen: string[] = [t.a.last!.board!.id];
    // round 0: Ada proves and solves
    await bid(t.a, PAR(t));
    await bid(t.b, 12);
    await toProving(t);
    await play(t.a, solution(t));
    await roundEnd(t, 0);
    clock.advance(BREAK_MS);
    // round 1: Ada concedes
    await settle(t, (v) => v.phase === 'bidding' && v.round === 1);
    seen.push(t.a.last!.board!.id);
    await bid(t.a, 2, 1);
    await bid(t.b, 3, 1);
    await toProving(t);
    assert.equal((await t.a.act({ t: 'concede', roundId: 1 })).t, 'ack');
    await roundEnd(t, 1);
    assert.deepEqual(t.a.last!.scores, [1, 1]);
    clock.advance(BREAK_MS);
    // round 2: only Bo bids
    await settle(t, (v) => v.phase === 'bidding' && v.round === 2);
    seen.push(t.a.last!.board!.id);
    await bid(t.b, 4, 2);
    clock.advance(BID_MS);
    await roundEnd(t, 2);
    assert.deepEqual(t.a.last!.scores, [1, 2]);
    clock.advance(BREAK_MS);
    const [fa, fb] = await settle(t, (v) => v.phase === 'finished');
    assert.deepEqual([fa.scores, fa.winner, fb.winner], [[1, 2], 1, 1]);
    assert.equal(fa.board, null);
    assert.equal(fa.deadline, null);
    assert.equal(fa.results.length, 3);
    assert.equal(clock.pending, 0, 'a finished room has no timer');
    clock.advance(10 * BID_MS);
    assert.deepEqual(t.a.last!.scores, [1, 2], 'time passing scores nothing more');
    assert.equal((await t.a.act({ t: 'bid', roundId: 2, bid: 3 })).t, 'error');

    assert.equal(new Set(seen).size, 3, 'three distinct boards');
    const duelIds = new Set(pack!.duels.map((p) => p.id));
    for (const id of seen) assert.ok(duelIds.has(id), `${id.slice(0, 2)}… is a duel board`);
    assert.ok(!seen.some((id) => pack!.daily.some((p) => p.id === id) || pack!.examples.some((p) => p.id === id)));
  } finally {
    await s.app.close();
  }
});

test('a drawn game, then a rematch moves the asker to a fresh room', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    for (let r = 0; r < 3; r++) {
      clock.advance(BID_MS);
      await roundEnd(t, r);
      clock.advance(BREAK_MS);
      if (r < 2) await settle(t, (v) => v.phase === 'bidding' && v.round === r + 1);
    }
    const [fa] = await settle(t, (v) => v.phase === 'finished');
    assert.deepEqual([fa.scores, fa.winner], [[0, 0], 'draw']);
    assert.equal(fa.rematch, null);
    assert.equal((await t.a.act({ t: 'rematch' })).t, 'ack');
    const msg = await t.a.next<Extract<ServerMsg, { t: 'rematch' }>>((m) => m.t === 'rematch');
    assert.match(msg.code, /^[a-z0-9]{5}$/);
    assert.notEqual(msg.code, t.code);
    const seen = await t.b.until((v) => v.rematch !== null);
    assert.equal(seen.rematch, msg.code);
    assert.equal(seen.rematchBy, 'Ada');
    // asking twice makes no second room
    assert.equal((await t.a.act({ t: 'rematch' })).t, 'ack');
    assert.equal((await t.a.next<Extract<ServerMsg, { t: 'rematch' }>>((m) => m.t === 'rematch')).code, msg.code);
    // Ada's seat token already works there; Bo joins and the fresh game starts
    const a2 = s.connect(msg.code, t.ta);
    const lobby = await a2.until(() => true);
    assert.deepEqual([lobby.phase, lobby.you, lobby.names], ['lobby', 0, ['Ada', null]]);
    const bo = await s.join(msg.code, 'Bo');
    assert.equal(bo.body.seat, 1);
    const b2 = s.connect(msg.code, bo.body.seatToken);
    const fresh = await a2.until((v) => v.phase === 'bidding');
    assert.deepEqual([fresh.scores, fresh.round], [[0, 0], 0]);
    a2.close();
    b2.close();
  } finally {
    await s.app.close();
  }
});

test('an expired room says so, over REST and the socket', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const made = await s.create('Ada');
    const a = s.connect(made.body.code, made.body.seatToken);
    await a.until(() => true);
    clock.advance(2 * 3_600_000 + 1);
    a.send({ t: 'bid', roundId: 0, actionId: 'late', bid: 3 });
    await a.next((m) => m.t === 'expired');
    a.close();
    const late = await s.join(made.body.code, 'Bo');
    assert.deepEqual([late.status, late.body.error], [410, 'expired']);
    const b = s.connect(made.body.code, made.body.seatToken);
    await b.next((m) => m.t === 'expired');
  } finally {
    await s.app.close();
  }
});

test('actions keep a room alive for two hours; a finished room for a day', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    const row = () => s.db.sql.prepare('SELECT expires_at, version FROM pl_rooms WHERE code = ?').get(t.code) as { expires_at: number; version: number };
    assert.equal(row().expires_at, T0 + 2 * 3_600_000);
    clock.advance(5000);
    await bid(t.a, 3);
    assert.equal(row().expires_at, T0 + 5000 + 2 * 3_600_000, 'an action pushes the expiry out');
    assert.ok(row().version > 1);
    clock.advance(BID_MS);
    for (let r = 0; r < 3; r++) {
      await roundEnd(t, r);
      clock.advance(BREAK_MS);
      if (r < 2) { await settle(t, (v) => v.phase === 'bidding' && v.round === r + 1); clock.advance(BID_MS); }
    }
    await settle(t, (v) => v.phase === 'finished');
    const state = JSON.parse((s.db.sql.prepare('SELECT state FROM pl_rooms WHERE code = ?').get(t.code) as { state: string }).state) as Room;
    assert.ok(state.finishedAt);
    assert.equal(row().expires_at, state.finishedAt + 24 * 3_600_000);
  } finally {
    await s.app.close();
  }
});

test('viewFor never reveals the other seat, other copy, or later boards', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    const load = () => JSON.parse((s.db.sql.prepare('SELECT state FROM pl_rooms WHERE code = ?').get(t.code) as { state: string }).state) as Room;
    const boardOf = (r: Room, round: number) => store.view(pack!, r.boards[round]) ?? null;
    const both = (r: Room) => ([0, 1] as const).map((seat) => viewFor(r, seat, clock.now(), boardOf));
    const checkAll = (r: Room) => {
      const later = r.boards.slice(r.round + 1);
      for (const v of both(r)) {
        scan(v);
        if (v.board && v.phase !== 'proving' && v.phase !== 'roundEnd') {
          assert.deepEqual(v.board.fit.hashes, [], `fit hashes leaked in ${v.phase}`);
        }
        const text = JSON.stringify(v);
        for (const id of later) assert.equal(text.includes(id), false, 'a later board leaked');
        for (const seat of r.seats) assert.equal(text.includes(seat!.token), false, 'a token leaked');
      }
    };

    let r = load();
    checkAll(r);
    assert.equal(both(r)[0].board?.id, r.boards[0]);
    // the same view whatever the other player has bid
    await bid(t.a, 3);
    r = load();
    const lo = structuredClone(r);
    const hi = structuredClone(r);
    lo.rounds[0].bids[0] = 3;
    hi.rounds[0].bids[0] = 11;
    assert.equal(JSON.stringify(viewFor(lo, 1, clock.now(), boardOf)), JSON.stringify(viewFor(hi, 1, clock.now(), boardOf)));
    assert.equal(viewFor(r, 1, clock.now(), boardOf).opponentBid, 'submitted');
    checkAll(r);

    // equal bids: Bo's view does not depend on Ada's copy
    await bid(t.b, 3);
    await toProving(t);
    await play(t.a, [legalTap(t)]);
    r = load();
    const mine = structuredClone(r);
    mine.rounds[0].plays[0]!.moves = [];
    mine.rounds[0].plays[0]!.state = startOf(t.puzzle);
    assert.equal(JSON.stringify(viewFor(r, 1, clock.now(), boardOf)), JSON.stringify(viewFor(mine, 1, clock.now(), boardOf)));
    checkAll(r);
    // and what the socket sent is exactly what viewFor builds
    assert.deepEqual(t.b.last, JSON.parse(JSON.stringify(viewFor(r, 1, t.b.last!.serverNow, boardOf))));

    clock.advance(PROVE_MS);
    await roundEnd(t);
    r = load();
    checkAll(r);
    const end = viewFor(r, 1, clock.now(), boardOf);
    assert.equal(end.results[0].plays[0]!.moves.length, 1, 'the copies are shown once the round is over');
  } finally {
    await s.app.close();
  }
});

test('after both bids there is a reveal; taps wait for startsAt and the prove clock runs from it', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, 3);
    await bid(t.b, 6);
    const [va, vb] = await settle(t, (v) => v.phase === 'reveal');
    assert.deepEqual([va.reveal?.mode, va.reveal?.prover, va.reveal?.limit], ['single', 0, 3]);
    assert.equal(va.reveal?.startsAt, T0 + REVEAL_MS);
    assert.equal(va.deadline, va.reveal?.startsAt);
    assert.deepEqual([va.opponentBid, vb.opponentBid], [6, 3], 'both bids show during the reveal');
    assert.equal(va.prove, null);
    const first = legalTap(t);
    assert.equal((await tap(t.a, first.row, first.col)).t, 'error');
    const early = await t.a.act({ t: 'tap', roundId: 0, ...first, actionId: 'early' });
    assert.deepEqual(early, { t: 'error', code: 'not-yet', actionId: 'early' });
    assert.deepEqual(await t.a.act({ t: 'concede', roundId: 0, actionId: 'early2' }), { t: 'error', code: 'not-yet', actionId: 'early2' });
    clock.advance(REVEAL_MS);
    const [pa] = await settle(t, (v) => v.phase === 'proving');
    assert.equal(pa.deadline, va.reveal!.startsAt + PROVE_MS);
    assert.equal(pa.reveal, null);
    assert.equal((await t.a.act({ t: 'tap', roundId: 0, ...first, actionId: 'early' })).t, 'ack', 'a refused action id can be used again');
  } finally {
    await s.app.close();
  }
});

test('a restart during the reveal resumes it', { skip }, async () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'pl-duel-'));
  const file = resolve(dir, 'duel.db');
  const clock = fakeClock();
  let s = await boot(clock, new Db(file));
  let code = '';
  let ta = '';
  try {
    const t = await table(s, clock);
    code = t.code;
    ta = t.ta;
    await bid(t.a, 4);
    await bid(t.b, 4);
    await settle(t, (v) => v.phase === 'reveal');
  } finally {
    await s.app.close();
    s.db.sql.close();
  }
  clock.advance(500);
  s = await boot(clock, new Db(file));
  try {
    assert.equal(clock.pending, 1, 'the reveal deadline is armed again');
    const a = s.connect(code, ta);
    const v = await a.until(() => true);
    assert.deepEqual([v.phase, v.reveal?.mode, v.reveal?.startsAt], ['reveal', 'equal', T0 + REVEAL_MS]);
    clock.advance(REVEAL_MS - 500);
    const p = await a.until((x) => x.phase === 'proving');
    assert.equal(p.deadline, T0 + REVEAL_MS + PROVE_MS);
    a.close();
  } finally {
    await s.app.close();
  }
});

test('equal bids: a swap that is not final is not sent to the opponent', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    await bid(t.a, PAR(t));
    await bid(t.b, PAR(t));
    await toProving(t);
    const before = t.b.views.length;
    const taps = solution(t);
    await play(t.a, taps.slice(0, 2));
    const mine = legalTap(t);
    assert.equal((await tap(t.b, mine.row, mine.col)).t, 'ack'); // B's own answer would arrive after any broadcast
    await t.b.until((v) => v.prove?.play.swaps === 1);
    assert.equal(t.b.views.length, before + 1, 'only B\'s own view arrived');
    assert.equal(t.a.last!.prove!.play.swaps, 2, 'A still hears of its own swaps');
    // finishing does tell the other side
    await play(t.a, taps.slice(2));
    await t.b.until((v) => v.prove?.opponentDone === true);
  } finally {
    await s.app.close();
  }
});

test('the second player can press Rematch and use their old token in the new room', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    for (let r = 0; r < 3; r++) {
      clock.advance(BID_MS);
      await roundEnd(t, r);
      clock.advance(BREAK_MS);
      if (r < 2) await settle(t, (v) => v.phase === 'bidding' && v.round === r + 1);
    }
    await settle(t, (v) => v.phase === 'finished');
    assert.equal((await t.a.act({ t: 'rematch' })).t, 'ack');
    const { code } = await t.a.next<Extract<ServerMsg, { t: 'rematch' }>>((m) => m.t === 'rematch');
    assert.equal((await t.b.act({ t: 'rematch' })).t, 'ack');
    assert.equal((await t.b.next<Extract<ServerMsg, { t: 'rematch' }>>((m) => m.t === 'rematch')).code, code);
    const b2 = s.connect(code, t.tb);
    const lobby = await b2.until(() => true);
    assert.deepEqual([lobby.phase, lobby.you, lobby.names], ['lobby', 1, ['Ada', 'Bo']]);
    const a2 = s.connect(code, t.ta);
    await Promise.all([a2.until((v) => v.phase === 'bidding'), b2.until((v) => v.phase === 'bidding')]);
    a2.close();
    b2.close();
  } finally {
    await s.app.close();
  }
});

test('a replaced tab cannot act any more', { skip }, async () => {
  const { s, clock } = await open();
  try {
    const t = await table(s, clock);
    const tab2 = s.connect(t.code, t.ta);
    await tab2.until((v) => v.phase === 'bidding');
    await t.a.next((m) => m.t === 'taken');
    t.a.send({ t: 'bid', roundId: 0, actionId: 'ghost', bid: 5 });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(t.b.last!.opponentBid, 'hidden', 'the old tab changed nothing');
    tab2.close();
  } finally {
    await s.app.close();
  }
});

test('a database failure answers with an error and changes nothing; a corrupt row is skipped at boot', { skip }, async () => {
  const clock = fakeClock();
  const db = new Db(':memory:');
  let s = await boot(clock, db);
  try {
    const t = await table(s, clock);
    db.sql.exec('ALTER TABLE pl_actions RENAME TO pl_actions_away');
    assert.deepEqual(await t.a.act({ t: 'bid', roundId: 0, bid: 4, actionId: 'x1' }), { t: 'error', code: 'server', actionId: 'x1' });
    assert.equal(t.b.last!.opponentBid, 'hidden', 'nothing was applied');
    db.sql.exec('ALTER TABLE pl_actions_away RENAME TO pl_actions');
    assert.equal((await t.a.act({ t: 'bid', roundId: 0, bid: 4, actionId: 'x1' })).t, 'ack', 'the same action goes through once the database is back');
    t.a.close();
    t.b.close();
  } finally {
    await s.app.close();
  }
  db.sql.prepare("INSERT INTO pl_rooms (code, state, version, updated_at, expires_at) VALUES ('junk1', '{nope', 1, 0, ?)").run(clock.now() + 1e9);
  s = await boot(clock, db);
  await s.app.close();
});
