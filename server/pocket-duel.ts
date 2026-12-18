import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import type { Db } from './db.ts';
import { CODE_ALPHABET } from './handoff.ts';
import type { PackStore } from './pocket-content.ts';
import { startOf, step, won, type Move, type Puzzle, type State } from '../shared/pocket.ts';
import type { BoardView } from '../shared/pocket-api.ts';
import { rng, shuffle } from '../shared/rng.ts';
import {
  MAX_BID, MIN_BID, NAME_RE, ROUNDS,
  type ClientMsg, type ClientPing, type CreateRes, type DuelPhase, type DuelView, type JoinRes, type PlayStatus, type PlayView, type RoundResultView, type Seat, type ServerMsg,
} from '../shared/pocket-duel.ts';

/**
 * Pocket Letter duels (Bid & Prove): REST under /pocket/api/duel, one WebSocket at /pocket/ws.
 * The server is the only authority. Every room is one row in pl_rooms; each accepted action
 * is written together with its action id, so a retry can never count twice. Deadlines are
 * absolute times and survive a restart.
 */

export interface PocketDuelOptions {
  now?: () => number;
  bidMs?: number;
  proveMs?: number;
  breakMs?: number;
  /** the flip-card reveal and 3-2-1 before the prove clock starts */
  revealMs?: number;
  /** schedules fn after ms and returns a cancel function; tests drive it by hand */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

const ACTIVE_TTL = 2 * 3_600_000;
const FINISHED_TTL = 24 * 3_600_000;
/** rows are kept this long past expiry so an old link still says "expired" */
const KEEP_MS = 24 * 3_600_000;

// ---- Room state (this is what pl_rooms.state holds; it never leaves the server) ----

interface SeatRec { name: string; token: string }
interface Play { state: State; moves: Move[]; status: PlayStatus }
interface Round {
  bids: [number | null, number | null];
  mode: 'none' | 'single' | 'equal' | null;
  prover: Seat | null;
  limit: number;
  /** when proving opens (set at reveal) */
  startsAt: number | null;
  plays: [Play | null, Play | null];
  scored: [number, number] | null;
  reason: RoundResultView['reason'] | null;
}
export interface Room {
  code: string;
  packVersion: number;
  /** the three duel boards, drawn at creation; only the current one is ever sent */
  boards: string[];
  seats: [SeatRec | null, SeatRec | null];
  /** each seat has had a live socket at least once; bidding starts when both have */
  seen: [boolean, boolean];
  phase: DuelPhase;
  round: number;
  deadline: number | null;
  /** the length of the phase that `deadline` ends (rooms stored before this field have none) */
  phaseMs?: number | null;
  scores: [number, number];
  rounds: Round[];
  rematch: { code: string; by: Seat } | null;
  createdAt: number;
  expiresAt: number;
  finishedAt: number | null;
}

type BoardOf = (room: Room, round: number) => BoardView | null;

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const playView = (p: Play): PlayView => ({ state: p.state, moves: p.moves, swaps: p.moves.length, status: p.status });

/** The theme answers (fit hashes) reach a client only once the round is being proved or is over: before that they would let it solve the board. */
function boardFor(room: Room, boardOf: BoardOf) {
  const b = boardOf(room, room.round);
  if (!b || room.phase === 'proving' || room.phase === 'roundEnd') return b;
  return { ...b, fit: { salt: '', hashes: [] } };
}

/**
 * What one seat may see. Pure: the only way anything reaches a client.
 * No par, solution, token, unrevealed bid, other copy's moves before roundEnd, or future board.
 */
export function viewFor(room: Room, seat: Seat, now: number, boardOf: BoardOf): DuelView {
  const them = other(seat);
  const rd: Round | undefined = room.rounds[room.round];
  const live = room.phase === 'bidding' || room.phase === 'reveal' || room.phase === 'proving' || room.phase === 'roundEnd';
  let opponentBid: DuelView['opponentBid'] = 'hidden';
  if (rd) {
    if (room.phase === 'bidding') opponentBid = rd.bids[them] === null ? 'hidden' : 'submitted';
    else if (room.phase !== 'lobby') opponentBid = rd.bids[them];
  }
  let prove: DuelView['prove'] = null;
  if (room.phase === 'proving' && rd && (rd.mode === 'single' || rd.mode === 'equal')) {
    if (rd.mode === 'single') {
      prove = { mode: 'single', limit: rd.limit, role: rd.prover === seat ? 'prover' : 'watcher', play: playView(rd.plays[rd.prover!]!), opponentDone: null };
    } else {
      prove = { mode: 'equal', limit: rd.limit, role: 'solo', play: playView(rd.plays[seat]!), opponentDone: rd.plays[them]!.status !== 'playing' };
    }
  }
  const reveal: DuelView['reveal'] = room.phase === 'reveal' && rd && (rd.mode === 'single' || rd.mode === 'equal')
    ? { mode: rd.mode, prover: rd.prover, limit: rd.limit, startsAt: rd.startsAt! } : null;
  const results: RoundResultView[] = [];
  room.rounds.forEach((r, i) => {
    if (!r.scored) return;
    results.push({
      round: i, bids: [...r.bids], mode: r.mode ?? 'none', prover: r.prover, scored: [...r.scored],
      plays: [r.plays[0] && playView(r.plays[0]), r.plays[1] && playView(r.plays[1])], reason: r.reason!,
    });
  });
  const winner = room.phase !== 'finished' ? null : room.scores[0] === room.scores[1] ? 'draw' : room.scores[0] > room.scores[1] ? 0 : 1;
  return {
    code: room.code, you: seat, phase: room.phase, round: room.round, rounds: ROUNDS,
    names: [room.seats[0]?.name ?? null, room.seats[1]?.name ?? null],
    scores: [...room.scores], deadline: room.deadline, phaseMs: room.deadline === null ? null : (room.phaseMs ?? null), serverNow: now, finishedAt: room.finishedAt,
    board: live ? boardFor(room, boardOf) : null,
    yourBid: rd?.bids[seat] ?? null, opponentBid, reveal, prove, results, winner,
    rematch: room.rematch?.code ?? null, rematchBy: room.rematch ? room.seats[room.rematch.by]?.name ?? null : null,
  };
}

// ---- Round flow (pure edits of a Room; the caller persists) ----

interface Timing { bidMs: number; proveMs: number; breakMs: number; revealMs: number }

const newRound = (): Round => ({ bids: [null, null], mode: null, prover: null, limit: 0, startsAt: null, plays: [null, null], scored: null, reason: null });

function startBidding(room: Room, now: number, t: Timing) {
  room.phase = 'bidding';
  room.deadline = now + t.bidMs;
  room.phaseMs = t.bidMs;
  room.rounds.push(newRound());
}

function endRound(room: Room, rd: Round, scored: [number, number], reason: RoundResultView['reason'], now: number, t: Timing) {
  rd.mode ??= 'none';
  rd.scored = scored;
  rd.reason = reason;
  room.scores = [room.scores[0] + scored[0], room.scores[1] + scored[1]];
  room.phase = 'roundEnd';
  room.deadline = now + t.breakMs;
  room.phaseMs = t.breakMs;
}

function startReveal(room: Room, rd: Round, start: State, now: number, t: Timing) {
  const [a, b] = rd.bids as [number, number];
  rd.limit = Math.min(a, b);
  const fresh = (): Play => ({ state: start, moves: [], status: 'playing' });
  if (a === b) {
    rd.mode = 'equal';
    rd.plays = [fresh(), fresh()];
  } else {
    rd.mode = 'single';
    rd.prover = a < b ? 0 : 1;
    rd.plays[rd.prover] = fresh();
  }
  rd.startsAt = now + t.revealMs;
  room.phase = 'reveal';
  room.deadline = rd.startsAt;
  room.phaseMs = t.revealMs;
}

/** Closes an equal-bid round once both copies are finished. */
function maybeEndEqual(room: Room, rd: Round, now: number, t: Timing) {
  if (rd.plays.some((p) => p!.status === 'playing')) return;
  endRound(room, rd, [rd.plays[0]!.status === 'solved' ? 1 : 0, rd.plays[1]!.status === 'solved' ? 1 : 0], 'equal', now, t);
}

/** Moves a room past its deadline, if it has passed. Returns whether anything changed. */
function advance(room: Room, now: number, t: Timing): boolean {
  if (room.deadline === null || now < room.deadline) return false;
  const rd = room.rounds[room.round];
  if (room.phase === 'bidding') {
    const [a, b] = rd.bids;
    const sole = a !== null ? 0 : b !== null ? 1 : null;
    endRound(room, rd, sole === 0 ? [1, 0] : sole === 1 ? [0, 1] : [0, 0], sole === null ? 'no-bids' : 'bid-timeout', now, t);
  } else if (room.phase === 'reveal') {
    room.phase = 'proving';
    room.deadline = rd.startsAt! + t.proveMs;
    room.phaseMs = t.proveMs;
  } else if (room.phase === 'proving') {
    for (const p of rd.plays) if (p && p.status === 'playing') p.status = 'timeout';
    if (rd.mode === 'single') endRound(room, rd, rd.prover === 0 ? [0, 1] : [1, 0], 'timeout', now, t);
    else maybeEndEqual(room, rd, now, t);
  } else if (room.phase === 'roundEnd') {
    if (room.round >= ROUNDS - 1) {
      room.phase = 'finished';
      room.deadline = null;
      room.phaseMs = null;
      room.finishedAt = now;
      room.expiresAt = now + FINISHED_TTL;
    } else {
      room.round++;
      startBidding(room, now, t);
    }
  } else return false;
  return true;
}

// ---- Helpers ----

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};

function limiter(max: number, windowMs: number, clock: () => number) {
  const hits = new Map<string, { n: number; until: number }>();
  return (key: string) => {
    const now = clock();
    const h = hits.get(key);
    if (!h || h.until < now) {
      hits.set(key, { n: 1, until: now + windowMs });
      if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
      return true;
    }
    return ++h.n <= max;
  };
}

const randomCode = () => [...randomBytes(5)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
const newToken = () => randomBytes(18).toString('base64url');
const seedOf = (code: string) => {
  let h = 0x811c9dc5;
  for (const ch of `pocket-duel-${code}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return h >>> 0;
};
const actionIdOk = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 64;

interface Conn { send(m: ServerMsg): void; close(): void }

export function registerPocketDuel(app: FastifyInstance, db: Db, store: PackStore, opts: PocketDuelOptions = {}) {
  const now = opts.now ?? Date.now;
  const t: Timing = { bidMs: opts.bidMs ?? 45_000, proveMs: opts.proveMs ?? 30_000, breakMs: opts.breakMs ?? 5_000, revealMs: opts.revealMs ?? 3_500 };
  const setTimer = opts.setTimer ?? ((fn, ms) => {
    const h = setTimeout(fn, ms);
    return () => clearTimeout(h);
  });
  const sql = db.sql;

  sql.exec(`
    CREATE TABLE IF NOT EXISTS pl_rooms (
      code TEXT PRIMARY KEY, state TEXT NOT NULL, version INTEGER NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pl_actions (
      code TEXT NOT NULL, seat INTEGER NOT NULL, action_id TEXT NOT NULL, PRIMARY KEY (code, seat, action_id)
    );
  `);
  const upsert = sql.prepare(
    `INSERT INTO pl_rooms (code, state, version, updated_at, expires_at) VALUES (?, ?, 1, ?, ?)
     ON CONFLICT(code) DO UPDATE SET state = excluded.state, version = pl_rooms.version + 1, updated_at = excluded.updated_at, expires_at = excluded.expires_at`,
  );
  const insertAction = sql.prepare('INSERT INTO pl_actions (code, seat, action_id) VALUES (?, ?, ?)');
  const seenAction = sql.prepare('SELECT 1 FROM pl_actions WHERE code = ? AND seat = ? AND action_id = ?');

  const rooms = new Map<string, Room>();
  const conns = new Map<string, [Conn | null, Conn | null]>();
  const timers = new Map<string, () => void>();
  const accepted = new Map<string, Set<string>>();

  const expired = (r: Room) => now() >= r.expiresAt;
  const puzzleOf = (r: Room, round: number): Puzzle | undefined => {
    const pack = store.get(r.packVersion);
    return pack && store.find(pack, r.boards[round])?.puzzle;
  };
  const boardOf: BoardOf = (r, round) => {
    const pack = store.get(r.packVersion);
    return (pack && store.view(pack, r.boards[round])) ?? null;
  };
  const isFitFor = (r: Room, p: Puzzle) => {
    const key = `${r.packVersion}:${p.theme}`;
    let set = accepted.get(key);
    if (!set) {
      const pack = store.get(r.packVersion)!;
      accepted.set(key, (set = new Set(store.theme(pack, p.theme)?.accepted)));
    }
    return (w: string) => set!.has(w);
  };

  // ---- persistence: every change is one BEGIN IMMEDIATE transaction ----

  function persist(changed: Room[], action?: { code: string; seat: Seat; id: string }) {
    sql.exec('BEGIN IMMEDIATE');
    try {
      if (action) insertAction.run(action.code, action.seat, action.id);
      for (const r of changed) upsert.run(r.code, JSON.stringify(r), now(), r.expiresAt);
      sql.exec('COMMIT');
    } catch (e) {
      sql.exec('ROLLBACK');
      throw e;
    }
    for (const r of changed) {
      rooms.set(r.code, r);
      arm(r);
    }
  }

  const touch = (r: Room) => {
    r.expiresAt = r.finishedAt !== null ? r.finishedAt + FINISHED_TTL : now() + ACTIVE_TTL;
  };

  function purge() {
    const cutoff = now() - KEEP_MS;
    sql.exec('BEGIN IMMEDIATE');
    try {
      sql.prepare('DELETE FROM pl_actions WHERE code IN (SELECT code FROM pl_rooms WHERE expires_at < ?)').run(cutoff);
      sql.prepare('DELETE FROM pl_rooms WHERE expires_at < ?').run(cutoff);
      sql.exec('COMMIT');
    } catch (e) {
      sql.exec('ROLLBACK');
      throw e;
    }
    for (const [code, r] of rooms) if (r.expiresAt < cutoff) rooms.delete(code);
  }

  // ---- views and sockets ----

  const sendTo = (code: string, seat: Seat, msg: ServerMsg) => conns.get(code)?.[seat]?.send(msg);
  const viewMsg = (r: Room, seat: Seat): ServerMsg => ({ t: 'view', view: viewFor(r, seat, now(), boardOf) });
  function broadcast(r: Room, only?: Seat) {
    for (const seat of [0, 1] as const) if (only === undefined || only === seat) sendTo(r.code, seat, viewMsg(r, seat));
  }

  // ---- deadline timers: one per room ----

  function arm(r: Room) {
    timers.get(r.code)?.();
    timers.delete(r.code);
    if (r.deadline === null || expired(r)) return;
    timers.set(r.code, setTimer(() => {
      timers.delete(r.code);
      fire(r.code);
    }, Math.max(0, r.deadline - now())));
  }

  /** The deadline passed: resolve it, store it, tell the players. */
  function fire(code: string) {
    const room = rooms.get(code);
    if (!room || expired(room)) return;
    const next = structuredClone(room);
    if (!advance(next, now(), t)) return arm(room);
    try {
      persist([next]);
    } catch (e) {
      // the room stays as it was; try again shortly
      app.log.error(e, 'pocket duel: could not store a deadline');
      timers.set(code, setTimer(() => {
        timers.delete(code);
        fire(code);
      }, 1000));
      return;
    }
    broadcast(next);
  }

  // ---- actions ----

  /** Applies one player action. Returns the reply for the actor and the rooms to broadcast. */
  function act(code: string, seat: Seat, msg: ClientMsg): { reply: ServerMsg; changed: Room | null; only?: Seat } {
    const id = msg.actionId;
    const refuse = (c: 'stale' | 'not-your-turn' | 'invalid' | 'not-yet'): { reply: ServerMsg; changed: null } => ({ reply: { t: 'error', code: c, actionId: id }, changed: null });
    let room = rooms.get(code)!;
    if (seenAction.get(code, seat, id)) return { reply: { t: 'ack', actionId: id, duplicate: true }, changed: null };
    if (room.deadline !== null && now() >= room.deadline) {
      const late = structuredClone(room);
      if (advance(late, now(), t)) {
        persist([late]);
        broadcast(late);
        room = late;
      }
    }
    const next = structuredClone(room);
    const rd = next.rounds[next.round] as Round | undefined;
    const t0 = now();
    const done = (...extra: Room[]) => {
      touch(next);
      persist([next, ...extra], { code, seat, id });
      return { reply: { t: 'ack', actionId: id } as ServerMsg, changed: next };
    };

    if (msg.t === 'rematch') {
      if (next.phase !== 'finished') return refuse('stale');
      if (next.rematch) {
        // already asked for: the other player takes the free seat there with their own token
        const fresh = rooms.get(next.rematch.code);
        if (fresh && fresh.seats[seat] === null && !expired(fresh)) {
          const joined = structuredClone(fresh);
          joined.seats[seat] = { name: next.seats[seat]!.name, token: next.seats[seat]!.token };
          touch(joined);
          const res = done(joined);
          sendTo(code, seat, { t: 'rematch', code: joined.code });
          return res;
        }
        sendTo(code, seat, { t: 'rematch', code: next.rematch.code });
        return { reply: { t: 'ack', actionId: id }, changed: null };
      }
      const fresh = makeRoom(next.seats[seat]!.name, next.seats[seat]!.token, seat);
      if (!fresh) return refuse('invalid');
      next.rematch = { code: fresh.code, by: seat };
      const res = done(fresh);
      sendTo(code, seat, { t: 'rematch', code: fresh.code });
      return res;
    }

    if (msg.roundId !== next.round || !rd) return refuse('stale');

    if (msg.t === 'bid') {
      if (next.phase !== 'bidding') return refuse('stale');
      if (!Number.isInteger(msg.bid) || msg.bid < MIN_BID || msg.bid > MAX_BID || rd.bids[seat] !== null) return refuse('invalid');
      rd.bids[seat] = msg.bid;
      if (rd.bids[0] !== null && rd.bids[1] !== null) {
        const p = puzzleOf(next, next.round);
        if (!p) return refuse('invalid');
        startReveal(next, rd, startOf(p), t0, t);
      }
      return done();
    }

    if (next.phase === 'reveal') return refuse('not-yet');
    if (next.phase !== 'proving') return refuse('stale');
    const play = rd.plays[seat];
    if (!play) return refuse('not-your-turn');
    if (play.status !== 'playing') return refuse('stale');

    if (msg.t === 'concede') {
      play.status = 'conceded';
      if (rd.mode === 'single') endRound(next, rd, seat === 0 ? [0, 1] : [1, 0], 'conceded', t0, t);
      else maybeEndEqual(next, rd, t0, t);
      return done();
    }

    // tap
    const puzzle = puzzleOf(next, next.round)!;
    const pack = store.get(next.packVersion)!;
    const r = step(play.state, msg.row, msg.col, store.lexicon(pack));
    if (!r.ok) return { reply: { t: 'reject', actionId: id, reason: r.reason, ...(r.candidate ? { candidate: r.candidate } : {}) }, changed: null };
    play.state = r.state;
    play.moves.push(r.move);
    if (won(r.state, isFitFor(next, puzzle))) play.status = 'solved';
    else if (play.moves.length >= rd.limit) play.status = 'exhausted';
    // equal bids: a swap that leaves you still playing is nobody else's business, so only you hear of it
    const quiet = rd.mode === 'equal' && play.status === 'playing';
    if (play.status !== 'playing') {
      if (rd.mode === 'single') {
        const prover = seat;
        endRound(next, rd, (play.status === 'solved') === (prover === 0) ? [1, 0] : [0, 1], play.status === 'solved' ? 'solved' : 'exhausted', t0, t);
      } else maybeEndEqual(next, rd, t0, t);
    }
    const res = done();
    return quiet ? { ...res, only: seat } : res;
  }

  // ---- rooms ----

  /** A fresh lobby with its three boards drawn, or null if there is no pack to draw from. */
  function makeRoom(name: string, token: string, seat: Seat): Room | null {
    const pack = store.current;
    if (!pack) return null;
    const pool = pack.duels.filter((p) => store.view(pack, p.id));
    if (pool.length < ROUNDS) return null;
    let code = randomCode();
    while (rooms.has(code)) code = randomCode();
    const seats: Room['seats'] = [null, null];
    seats[seat] = { name, token };
    const t0 = now();
    const room: Room = {
      code, packVersion: pack.version, boards: shuffle(pool, rng(seedOf(code))).slice(0, ROUNDS).map((p) => p.id),
      seats, seen: [false, false], phase: 'lobby', round: 0, deadline: null, scores: [0, 0], rounds: [], rematch: null,
      createdAt: t0, expiresAt: t0 + ACTIVE_TTL, finishedAt: null,
    };
    return room;
  }

  const allowCreate = limiter(60, 10 * 60_000, now);
  const allowJoin = limiter(240, 10 * 60_000, now);
  const cleanName = (v: unknown) => {
    const name = String(v ?? '').trim();
    return NAME_RE.test(name) ? name : fail(400, 'Use 1 to 16 letters, numbers, spaces, dots, dashes or underscores.');
  };

  // A phone that switched apps can hold a dead socket for minutes; a steady ping lets the client tell.
  const pinger = setInterval(() => {
    for (const pair of conns.values()) for (const c of pair) c?.send({ t: 'ping' });
  }, 10_000);
  pinger.unref();

  app.addHook('onClose', async () => {
    clearInterval(pinger);
    for (const cancel of timers.values()) cancel();
    timers.clear();
    for (const pair of conns.values()) for (const c of pair) c?.close();
    conns.clear();
  });

  // Back after a restart: purge the old, then every room's deadline is armed again; any that passed resolve now.
  purge();
  for (const row of sql.prepare('SELECT state FROM pl_rooms').all() as { state: string }[]) {
    try {
      const room = JSON.parse(row.state) as Room;
      if (typeof room.code !== 'string' || !Array.isArray(room.rounds) || !Array.isArray(room.seats)) throw new Error('not a room');
      rooms.set(room.code, room);
    } catch (e) {
      app.log.error(e, 'pocket duel: skipped a room that would not load');
    }
  }
  for (const room of [...rooms.values()]) {
    if (room.deadline !== null && !expired(room) && now() >= room.deadline) fire(room.code);
    else arm(room);
  }

  app.register(
    async (api) => {
      api.setErrorHandler((err, _req, reply) => {
        if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
        const e = err as { statusCode?: number; message?: string };
        if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: e.message });
        app.log.error(err);
        return reply.code(500).send({ error: 'Something went wrong. Try again.' });
      });

      api.post<{ Body: { name?: string } }>('/api/duel', async (req): Promise<CreateRes> => {
        if (!allowCreate(req.ip)) fail(429, 'Too many tries. Wait a few minutes.');
        const name = cleanName(req.body?.name);
        const token = newToken();
        const room = makeRoom(name, token, 0);
        if (!room) return fail(503, 'unavailable');
        persist([room]);
        purge();
        return { code: room.code, seatToken: token };
      });

      api.post<{ Params: { code: string }; Body: { name?: string; seatToken?: string } }>('/api/duel/:code/join', async (req): Promise<JoinRes> => {
        if (!allowJoin(req.ip)) fail(429, 'Too many tries. Wait a few minutes.');
        const room = rooms.get(String(req.params.code).toLowerCase());
        if (!room) return fail(404, 'not-found');
        if (expired(room)) return fail(410, 'expired');
        const token = req.body?.seatToken;
        const known = typeof token === 'string' ? room.seats.findIndex((s) => s?.token === token) : -1;
        if (known >= 0) return { seatToken: token!, seat: known as Seat };
        const free = room.seats.findIndex((s) => s === null);
        if (free < 0) return fail(409, 'full');
        const name = cleanName(req.body?.name);
        const next = structuredClone(room);
        const seatToken = newToken();
        next.seats[free] = { name, token: seatToken };
        touch(next);
        persist([next]);
        broadcast(next);
        return { seatToken, seat: free as Seat };
      });

      api.get<{ Querystring: { code?: string; token?: string } }>('/ws', { websocket: true }, (socket, req) => {
        const send = (m: ServerMsg) => {
          if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m));
        };
        const code = String(req.query.code ?? '').toLowerCase();
        const room = rooms.get(code);
        if (!room || expired(room)) {
          send({ t: 'expired' });
          socket.close(4004, 'expired');
          return;
        }
        const token = req.query.token;
        const seat = room.seats.findIndex((s) => s !== null && s.token === token);
        if (seat < 0) {
          send({ t: 'error', code: 'invalid' });
          socket.close(4001, 'auth');
          return;
        }
        const me = seat as Seat;
        const conn: Conn = { send, close: () => socket.close(4000, 'closed') };
        const pair = conns.get(code) ?? [null, null];
        conns.set(code, pair);
        const old = pair[me];
        pair[me] = conn;
        if (old) {
          old.send({ t: 'taken' });
          old.close();
        }
        if (!room.seen[me]) {
          // first live socket for this seat; bidding opens once both seats have had one
          const next = structuredClone(room);
          next.seen[me] = true;
          if (next.phase === 'lobby' && next.seats[0] && next.seats[1] && next.seen[0] && next.seen[1]) startBidding(next, now(), t);
          try {
            persist([next]);
            broadcast(next);
          } catch (e) {
            app.log.error(e, 'pocket duel: could not store a connect');
            send(viewMsg(room, me));
          }
        } else send(viewMsg(room, me));

        socket.on('message', (raw: Buffer) => {
          let msg: ClientMsg | ClientPing;
          try {
            msg = JSON.parse(raw.toString());
          } catch {
            return;
          }
          if (conns.get(code)?.[me] !== conn) return; // a newer tab holds this seat
          if (msg && msg.t === 'ping') return send({ t: 'ping' });
          const live = rooms.get(code);
          if (!live || !msg || typeof msg.t !== 'string') return;
          if (expired(live)) return send({ t: 'expired' });
          if (!actionIdOk((msg as { actionId?: unknown }).actionId)) return send({ t: 'error', code: 'invalid' });
          const m = msg as ClientMsg;
          const ok =
            m.t === 'rematch' ||
            ((m.t === 'bid' || m.t === 'tap' || m.t === 'concede') && Number.isInteger(m.roundId)) &&
              (m.t !== 'bid' || typeof m.bid === 'number') && (m.t !== 'tap' || (typeof m.row === 'number' && typeof m.col === 'number'));
          if (!ok) return send({ t: 'error', code: 'invalid', actionId: m.actionId });
          try {
            const { reply, changed, only } = act(code, me, m);
            send(reply);
            if (changed) broadcast(changed, only);
          } catch (e) {
            app.log.error(e, 'pocket duel: action failed');
            send({ t: 'error', code: 'server', actionId: m.actionId });
          }
        });
        socket.on('close', () => {
          const p = conns.get(code);
          if (!p || p[me] !== conn) return;
          p[me] = null;
          if (!p[0] && !p[1]) conns.delete(code);
        });
      });
    },
    { prefix: '/pocket' },
  );
}
