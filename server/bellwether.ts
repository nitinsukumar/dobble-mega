import type { FastifyInstance } from 'fastify';
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HZ, PACK_VERSION, parsePack, playInputs, validInputs, TIERS, type Input, type Pack, type Puzzle, type Tier } from '../shared/bellwether.ts';
import { PHYSICS_VERSION } from '../shared/bellwether-physics.ts';
import {
  CODE_LENGTH, CODE_LETTERS, COUNTDOWN_MS, FORFEIT_MS, JUDGE_MS, ROUND_MS, cleanName, normalizeCode,
  type ClientMsg, type EndReason, type ErrorCode, type Phase, type PlayerView, type RoomView, type Seat, type ServerMsg,
} from '../shared/bellwether-proto.ts';

/**
 * Bellwether Versus: private two-phone rooms over one WebSocket at /bellwether/ws.
 * Rooms live in memory, so a restart closes them. The server owns the round clock and the
 * verdict: it replays every claimed solve through the shared reducer and never takes a client's
 * word for a strike. Every change bumps the room's revision.
 */

export interface BellwetherOptions {
  pack?: Pack;
  now?: () => number;
  /** schedules fn after ms and returns a cancel function; tests drive it by hand */
  setTimer?: (fn: () => void, ms: number) => () => void;
  /** a lobby or finished room with no activity for this long expires */
  idleMs?: number;
  /** picks a puzzle for a round (tests pin it) */
  pick?: (pool: Puzzle[]) => Puzzle;
}

export function loadBellwetherPack(): Pack {
  return parsePack(JSON.parse(readFileSync(new URL('../bellwether-kit/puzzles/towers.json', import.meta.url), 'utf8')));
}

/** How far ahead of the server's own round clock a client may claim to be, and how far behind it may start an attempt. */
const AHEAD = HZ / 2;
const BEHIND = 3 * HZ;
const GONE_MS = 6 * 3_600_000;
const SWEEP_MS = 5 * 60_000;
const MAX_ATTEMPTS = 400;

interface Conn { send(m: ServerMsg): void; close(): void }
interface AttemptRec { n: number; at: number; inputs: Input[] }
interface SeatRec {
  name: string;
  token: string;
  conn: Conn | null;
  ready: boolean;
  rematch: boolean;
  left: boolean;
  attempts: AttemptRec[];
  solvedAt: number | null;
  forfeit: (() => void) | null;
}
interface Room {
  code: string;
  host: Seat;
  tier: Tier;
  phase: Phase;
  round: number;
  puzzle: Puzzle | null;
  startAt: number | null;
  endsAt: number | null;
  seats: [SeatRec | null, SeatRec | null];
  result: { winner: Seat | null; reason: EndReason } | null;
  rev: number;
  lastActive: number;
  timers: (() => void)[];
}

const defaultTimer = (fn: () => void, ms: number) => {
  const h = setTimeout(fn, ms);
  h.unref?.();
  return () => clearTimeout(h);
};
const other = (s: Seat): Seat => (s === 0 ? 1 : 0);

export function registerBellwether(app: FastifyInstance, opts: BellwetherOptions = {}): void {
  const pack = opts.pack ?? loadBellwetherPack();
  const now = opts.now ?? (() => performance.now());
  const setTimer = opts.setTimer ?? defaultTimer;
  const idleMs = opts.idleMs ?? 30 * 60_000;
  const pick = opts.pick ?? ((pool: Puzzle[]) => pool[randomInt(pool.length)]);
  const rooms = new Map<string, Room>();
  const gone = new Map<string, number>();

  // ---- room lifecycle ----

  const newCode = () => {
    for (;;) {
      let c = '';
      for (let i = 0; i < CODE_LENGTH; i++) c += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
      if (!rooms.has(c) && !gone.has(c)) return c;
    }
  };
  const newToken = () => randomBytes(18).toString('base64url');
  const inPlay = (r: Room) => r.phase === 'countdown' || r.phase === 'playing' || r.phase === 'judging';
  const idle = (r: Room) => !inPlay(r) && now() - r.lastActive > idleMs;
  const clearTimers = (r: Room) => {
    r.timers.forEach((c) => c());
    r.timers = [];
    for (const s of r.seats) if (s?.forfeit) (s.forfeit(), (s.forfeit = null));
  };

  function close(r: Room, why: ErrorCode | null) {
    clearTimers(r);
    rooms.delete(r.code);
    gone.set(r.code, now());
    for (const s of r.seats) {
      if (!s?.conn) continue;
      if (why) s.conn.send({ t: 'error', code: why, message: 'This room has closed.' });
      s.conn.close();
      s.conn = null;
    }
  }

  function lookup(code: string): Room | 'invalid' | 'expired' {
    const r = rooms.get(code);
    if (r && idle(r)) close(r, 'expired');
    const live = rooms.get(code);
    if (live) return live;
    const at = gone.get(code);
    if (at !== undefined && now() - at < GONE_MS) return 'expired';
    gone.delete(code);
    return 'invalid';
  }

  let stopSweep: (() => void) | null = null;
  const sweep = () => {
    for (const r of [...rooms.values()]) if (idle(r)) close(r, 'expired');
    for (const [c, at] of gone) if (now() - at >= GONE_MS) gone.delete(c);
    stopSweep = setTimer(sweep, SWEEP_MS);
  };
  stopSweep = setTimer(sweep, SWEEP_MS);
  app.addHook('onClose', async () => {
    stopSweep?.();
    for (const r of rooms.values()) clearTimers(r);
  });

  // ---- views ----

  const playerView = (s: SeatRec | null): PlayerView | null =>
    s && { name: s.name, connected: !!s.conn, ready: s.ready, rematch: s.rematch, left: s.left, attempts: s.attempts.length, solvedAt: s.solvedAt };

  const view = (r: Room, you: Seat): RoomView => ({
    code: r.code, rev: r.rev, you, host: r.host, phase: r.phase, tier: r.tier, round: r.round,
    puzzleId: r.phase === 'lobby' ? null : (r.puzzle?.id ?? null),
    packVersion: PACK_VERSION, physicsVersion: PHYSICS_VERSION,
    startAt: r.startAt, endsAt: r.endsAt,
    players: [playerView(r.seats[0]), playerView(r.seats[1])],
    result: r.result,
  });

  function changed(r: Room) {
    r.rev++;
    r.lastActive = now();
    r.seats.forEach((s, i) => s?.conn?.send({ t: 'room', view: view(r, i as Seat) }));
  }

  const roundTick = (r: Room) => (r.startAt === null ? -Infinity : Math.floor(((now() - r.startAt) * HZ) / 1000));

  // ---- rounds ----

  function startRound(r: Room) {
    clearTimers(r);
    const pool = pack.puzzles.filter((p) => p.tier === r.tier);
    const prev = r.puzzle?.id;
    let p = pick(pool);
    for (let i = 0; i < 5 && p.id === prev && pool.length > 1; i++) p = pick(pool);
    r.puzzle = p;
    r.round++;
    r.phase = 'countdown';
    r.startAt = now() + COUNTDOWN_MS;
    r.endsAt = r.startAt + ROUND_MS;
    r.result = null;
    for (const s of r.seats) if (s) Object.assign(s, { ready: false, rematch: false, attempts: [], solvedAt: null });
    r.timers.push(
      setTimer(() => {
        if (r.phase !== 'countdown') return;
        r.phase = 'playing';
        changed(r);
      }, COUNTDOWN_MS),
      setTimer(() => {
        if (r.phase === 'playing') finish(r, null, 'timeout');
      }, COUNTDOWN_MS + ROUND_MS),
    );
    // A player already gone when the round starts gets the same grace as one who drops mid-round.
    r.seats.forEach((s, i) => s && !s.conn && armForfeit(r, i as Seat));
    changed(r);
  }

  function finish(r: Room, winner: Seat | null, reason: EndReason) {
    clearTimers(r);
    r.phase = 'over';
    r.result = { winner, reason };
    changed(r);
  }

  /** The verdict from the accepted solves: the earliest round tick wins, equal ticks tie. */
  function judge(r: Room) {
    const [a, b] = r.seats.map((s) => s?.solvedAt ?? null);
    if (a === null && b === null) return finish(r, null, 'timeout');
    if (a !== null && b !== null && a === b) return finish(r, null, 'tie');
    const winner: Seat = b === null || (a !== null && a < b) ? 0 : 1;
    finish(r, winner, 'solved');
  }

  function armForfeit(r: Room, seat: Seat) {
    const s = r.seats[seat]!;
    s.forfeit?.();
    s.forfeit = setTimer(() => {
      s.forfeit = null;
      if (!inPlay(r) || s.conn) return;
      if (r.phase === 'judging') return judge(r);
      const o = r.seats[other(seat)];
      if (!o || !o.conn) finish(r, null, 'abandoned');
      else finish(r, other(seat), 'forfeit');
    }, FORFEIT_MS);
  }

  // ---- seats ----

  function seat(r: Room, i: Seat, conn: Conn) {
    const s = r.seats[i]!;
    const old = s.conn;
    if (old && old !== conn) {
      old.send({ t: 'error', code: 'taken', message: 'This seat was opened somewhere else.' });
      old.close();
    }
    s.conn = conn;
    s.forfeit?.();
    s.forfeit = null;
    conn.send({ t: 'seated', code: r.code, seat: i, token: s.token });
    changed(r);
    // Let a returning phone rebuild the opponent's current attempt.
    const o = r.seats[other(i)];
    const last = o?.attempts.at(-1);
    if (inPlay(r) && last) {
      conn.send({ t: 'opp', round: r.round, n: last.n, at: last.at });
      if (last.inputs.length) conn.send({ t: 'opp', round: r.round, n: last.n, k: last.inputs });
    }
  }

  const newSeat = (name: string): SeatRec => ({ name, token: newToken(), conn: null, ready: false, rematch: false, left: false, attempts: [], solvedAt: null, forfeit: null });

  function handleSeated(r: Room, me: Seat, msg: ClientMsg, bad: (why: string) => void) {
    const s = r.seats[me]!;
    const o = r.seats[other(me)];
    const relay = (m: ServerMsg) => o?.conn?.send(m);
    switch (msg.t) {
      case 'tier':
        if (me !== r.host || r.phase !== 'lobby' || !TIERS.includes(msg.tier)) return bad('tier');
        r.tier = msg.tier;
        return changed(r);
      case 'ready':
        if (r.phase !== 'lobby') return bad('ready');
        s.ready = true;
        if (o?.ready && o.conn && s.conn) return startRound(r);
        return changed(r);
      case 'rematch':
        if (r.phase !== 'over' || !o || o.left) return bad('rematch');
        s.rematch = true;
        if (o.rematch) return startRound(r);
        return changed(r);
      case 'leave':
        s.left = true;
        s.conn?.close();
        s.conn = null;
        if (r.phase === 'lobby' && me !== r.host) {
          r.seats[me] = null;
          return changed(r);
        }
        if (!o || o.left) return close(r, null);
        if (r.phase === 'countdown' || r.phase === 'playing') return finish(r, other(me), 'forfeit');
        if (r.phase === 'judging') return judge(r);
        return changed(r);
      case 'attempt': {
        if (msg.round !== r.round || !inPlay(r)) return;
        const prev = s.attempts.at(-1);
        const tick = roundTick(r);
        if (msg.n !== s.attempts.length + 1 || s.attempts.length >= MAX_ATTEMPTS || !Number.isInteger(msg.at) || msg.at < 0) return bad('attempt');
        if (msg.at > tick + AHEAD || msg.at < tick - BEHIND || (prev && msg.at < prev.at)) return bad('attempt time');
        s.attempts.push({ n: msg.n, at: msg.at, inputs: [] });
        relay({ t: 'opp', round: r.round, n: msg.n, at: msg.at });
        return changed(r);
      }
      case 'in': {
        if (msg.round !== r.round || !inPlay(r)) return;
        const a = s.attempts.at(-1);
        if (!a || a.n !== msg.n || !Array.isArray(msg.k) || msg.k.length === 0) return bad('in');
        const all = a.inputs.concat(msg.k);
        if (!validInputs(all) || a.at + all[all.length - 1][0] > roundTick(r) + AHEAD) return bad('in');
        a.inputs = all;
        r.lastActive = now();
        return relay({ t: 'opp', round: r.round, n: msg.n, k: msg.k });
      }
      case 'claim': {
        if (msg.round !== r.round || !r.puzzle) return;
        const a = s.attempts.find((x) => x.n === msg.n);
        const open = r.phase === 'playing' || r.phase === 'judging';
        const replay = a && Number.isInteger(msg.tick) && a.inputs.length ? playInputs(r.puzzle, a.inputs, msg.tick) : null;
        const ok = !!a && open && !!replay && replay.status === 'won' && replay.solveTick === msg.tick && a.at + msg.tick <= roundTick(r) + AHEAD;
        if (!ok) return s.conn?.send({ t: 'claimed', round: r.round, n: msg.n, ok: false });
        const at = a!.at + msg.tick;
        if (s.solvedAt === null || at < s.solvedAt) s.solvedAt = at;
        s.conn?.send({ t: 'claimed', round: r.round, n: msg.n, ok: true, at });
        if (o?.solvedAt != null) return judge(r);
        if (r.phase === 'playing') {
          r.phase = 'judging';
          r.timers.push(setTimer(() => r.phase === 'judging' && judge(r), JUDGE_MS));
        }
        return changed(r);
      }
      default:
        return bad('unknown');
    }
  }

  // ---- transport ----

  app.get('/bellwether/api/health', async () => ({ ok: true, rooms: rooms.size, packVersion: PACK_VERSION, physicsVersion: PHYSICS_VERSION }));

  app.register(async (api) => {
    api.get('/bellwether/ws', { websocket: true }, (socket) => {
      const conn: Conn = {
        send: (m) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m)); },
        close: () => socket.close(4000, 'closed'),
      };
      const fail = (code: ErrorCode, message: string) => conn.send({ t: 'error', code, message });
      let mine: { room: Room; seat: Seat } | null = null;

      socket.on('message', (raw: Buffer) => {
        let msg: ClientMsg;
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return fail('bad', 'That message could not be read.');
        }
        if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return fail('bad', 'That message could not be read.');
        if (msg.t === 'ping') return conn.send({ t: 'pong', c: Number(msg.c) || 0, s: now() });

        if (msg.t === 'create' || msg.t === 'join' || msg.t === 'resume') {
          if (mine) return fail('bad', 'Already in a room.');
          if (msg.t === 'create') {
            const r: Room = {
              code: newCode(), host: 0, tier: 'Easy', phase: 'lobby', round: 0, puzzle: null, startAt: null, endsAt: null,
              seats: [newSeat(cleanName(msg.name) || 'Player 1'), null], result: null, rev: 0, lastActive: now(), timers: [],
            };
            rooms.set(r.code, r);
            mine = { room: r, seat: 0 };
            return seat(r, 0, conn);
          }
          const r = lookup(normalizeCode(String(msg.code ?? '')));
          if (r === 'invalid') return fail('invalid', 'No room has that code.');
          if (r === 'expired') return fail('expired', 'That room has closed.');
          if (msg.t === 'resume') {
            const i = r.seats.findIndex((s) => s && !s.left && s.token === msg.token);
            if (i < 0) return fail('invalid', 'That seat is no longer yours.');
            mine = { room: r, seat: i as Seat };
            return seat(r, i as Seat, conn);
          }
          const free = r.seats.findIndex((s) => s === null);
          if (free < 0 || r.phase !== 'lobby') return fail('full', 'That room already has two players.');
          r.seats[free] = newSeat(cleanName(msg.name) || `Player ${free + 1}`);
          mine = { room: r, seat: free as Seat };
          return seat(r, free as Seat, conn);
        }

        if (!mine || rooms.get(mine.room.code) !== mine.room || mine.room.seats[mine.seat]?.conn !== conn) return fail('bad', 'Join a room first.');
        handleSeated(mine.room, mine.seat, msg, (why) => fail('bad', `That move is not allowed (${why}).`));
      });

      socket.on('close', () => {
        if (!mine) return;
        const { room: r, seat: i } = mine;
        const s = r.seats[i];
        if (!s || s.conn !== conn) return;
        s.conn = null;
        if (inPlay(r)) armForfeit(r, i);
        if (rooms.get(r.code) === r) changed(r);
      });
    });
  });
}
