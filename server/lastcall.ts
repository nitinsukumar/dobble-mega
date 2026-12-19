import type { FastifyInstance } from 'fastify';
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BEATS, BEAT_MS, COUNTDOWN_MS, GRACE_MS, TIERS, parsePack, type Pack, type Tier } from '../shared/lastcall.ts';
import { wordPoints, forgetDrafts, isOver, newMatch, noteDraft, submitWord, settleUntil, totals, type Match, type Seat } from '../shared/lastcall-match.ts';
import {
  CODE_LENGTH, CODE_LETTERS, cleanName, normalizeCode,
  RULES_VERSION, type BeatView, type ClientMsg, type ErrorCode, type MatchView, type Phase, type RoomView, type ServerMsg,
} from '../shared/lastcall-proto.ts';

/**
 * Last Call Versus: private two-player rooms over one WebSocket at /lastcall/ws.
 * Rooms live in memory: restarting the server closes them. The server owns the clock
 * (performance.now()), validation, word history, speed points and reveals; it never takes
 * a client's score or time. Every change bumps the room's revision.
 */

export interface LastCallOptions {
  pack?: Pack;
  now?: () => number;
  /** schedules fn after ms and returns a cancel function; tests drive it by hand */
  setTimer?: (fn: () => void, ms: number) => () => void;
  /** a lobby or finished room with no activity for this long expires */
  idleMs?: number;
}

const GONE_MS = 6 * 3_600_000;
const SWEEP_MS = 5 * 60_000;
const MAX_TEXT = 32;

export function loadLastCallPack(): Pack {
  const file = (p: string) => readFileSync(new URL(`../lastcall-kit/content/${p}`, import.meta.url), 'utf8');
  return parsePack(JSON.parse(file('sequences.json')), file('words.txt'), file('familiar.txt'));
}

interface Conn { send(m: ServerMsg): void; close(): void }
interface SeatRec { name: string; token: string; conn: Conn | null; ready: boolean; rematch: boolean }
interface MatchRec { id: string; runId: string; tier: Tier; stream: string; startAt: number; m: Match; winner: Seat | 'draw' | null }
interface Room {
  code: string;
  host: Seat;
  tier: Tier;
  phase: Phase;
  seats: [SeatRec | null, SeatRec | null];
  match: MatchRec | null;
  lastRunId: string | null;
  /** the opponent of whoever is still here left on purpose */
  left: boolean;
  rev: number;
  lastActive: number;
  cancel: (() => void) | null;
}

const defaultTimer = (fn: () => void, ms: number) => {
  const h = setTimeout(fn, ms);
  h.unref?.();
  return () => clearTimeout(h);
};

export function registerLastCall(app: FastifyInstance, opts: LastCallOptions = {}): void {
  const pack = opts.pack ?? loadLastCallPack();
  const now = opts.now ?? (() => performance.now());
  const setTimer = opts.setTimer ?? defaultTimer;
  const idleMs = opts.idleMs ?? 30 * 60_000;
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

  const idle = (r: Room) => r.phase !== 'countdown' && r.phase !== 'playing' && now() - r.lastActive > idleMs;

  function close(r: Room, why: ErrorCode | null) {
    r.cancel?.();
    rooms.delete(r.code);
    gone.set(r.code, now());
    for (const s of r.seats) {
      if (!s?.conn) continue;
      if (why) s.conn.send({ t: 'error', code: why, message: 'This room has expired.' });
      s.conn.close();
      s.conn = null;
    }
  }

  /** The live room for a code, or why there isn't one. */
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
    for (const r of rooms.values()) r.cancel?.();
  });

  // ---- views ----

  function matchView(r: Room, you: Seat): MatchView | null {
    const mr = r.match;
    if (!mr) return null;
    const { m } = mr;
    const beats: BeatView[] = [];
    for (let i = 0; i < BEATS; i++) {
      const acc = m.accepted[i];
      const s = m.settled[i];
      beats.push(
        s
          ? { settled: true, scored: acc.map((words) => words.length > 0), words: s.words, points: s.points, speed: s.speed }
          : {
              settled: false,
              scored: acc.map((words) => words.length > 0),
              words: acc.map((words, k) => (k === you ? words.map((a) => a.word) : [])),
              points: acc.map((words, k) => (k === you ? wordPoints(words) : 0)),
              speed: null,
            },
      );
    }
    return { id: mr.id, runId: mr.runId, version: pack.version, tier: mr.tier, stream: mr.stream, startAt: mr.startAt, beats, totals: totals(m), winner: mr.winner };
  }

  const view = (r: Room, you: Seat): RoomView => ({
    code: r.code,
    you,
    host: r.host,
    tier: r.tier,
    phase: r.phase,
    seats: r.seats.map((s) => s && { name: s.name, connected: !!s.conn, ready: s.ready, rematch: s.rematch }),
    match: matchView(r, you),
    left: r.left,
    serverNow: now(),
  });

  function broadcast(r: Room) {
    r.rev++;
    r.seats.forEach((s, i) => s?.conn?.send({ t: 'snap', rev: r.rev, view: view(r, i as Seat) }));
  }

  // ---- the match clock ----

  /** Applies every clock event that is due (start, settlements, the end). True if anything changed. */
  function catchUp(r: Room): boolean {
    const mr = r.match;
    if (!mr || (r.phase !== 'countdown' && r.phase !== 'playing')) return false;
    const t = now() - mr.startAt;
    let changed = false;
    if (r.phase === 'countdown' && t >= 0) {
      r.phase = 'playing';
      changed = true;
    }
    if (r.phase === 'playing' && settleUntil(mr.m, t).length > 0) {
      changed = true;
      if (isOver(mr.m)) {
        const [a, b] = totals(mr.m);
        mr.winner = a === b ? 'draw' : a > b ? 0 : 1;
        r.phase = 'finished';
        r.lastActive = now();
      }
    }
    return changed;
  }

  function schedule(r: Room) {
    r.cancel?.();
    r.cancel = null;
    const mr = r.match;
    if (!mr || (r.phase !== 'countdown' && r.phase !== 'playing')) return;
    const next = r.phase === 'countdown' ? mr.startAt : mr.startAt + (mr.m.settled.length + 1) * BEAT_MS + GRACE_MS;
    r.cancel = setTimer(() => {
      if (rooms.get(r.code) !== r) return;
      if (catchUp(r)) broadcast(r);
      schedule(r);
    }, Math.max(0, next - now()));
  }

  function startMatch(r: Room) {
    const pool = pack.runs.filter((x) => x.tier === r.tier && x.id !== r.lastRunId);
    const run = pool[randomInt(pool.length)];
    r.match = { id: randomBytes(8).toString('base64url'), runId: run.id, tier: r.tier, stream: run.stream, startAt: now() + COUNTDOWN_MS, m: newMatch(run.stream, 2), winner: null };
    r.lastRunId = run.id;
    r.phase = 'countdown';
    r.left = false;
    for (const s of r.seats) if (s) { s.ready = false; s.rematch = false; }
    schedule(r);
  }

  // ---- messages ----

  const isTier = (x: unknown): x is Tier => TIERS.includes(x as Tier);
  const str = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;

  function seatIn(r: Room, conn: Conn, seat: Seat, token: string) {
    const s = r.seats[seat]!;
    const old = s.conn;
    s.conn = conn;
    if (old && old !== conn) {
      old.send({ t: 'error', code: 'taken', message: 'This seat was opened somewhere else.' });
      old.close();
    }
    if (r.match) forgetDrafts(r.match.m, seat);
    r.lastActive = now();
    conn.send({ t: 'seated', code: r.code, seat, token });
    catchUp(r);
    broadcast(r);
  }

  function handleSeated(r: Room, me: Seat, msg: ClientMsg, send: (m: ServerMsg) => void, bad: () => void) {
    const s = r.seats[me]!;
    r.lastActive = now();
    switch (msg.t) {
      case 'tier':
        if (!isTier(msg.tier)) return bad();
        if (r.phase !== 'lobby' || me !== r.host) return;
        r.tier = msg.tier;
        for (const x of r.seats) if (x) x.ready = false;
        return broadcast(r);
      case 'ready':
        if (r.phase !== 'lobby' || !r.seats[0] || !r.seats[1]) return;
        s.ready = msg.ready === true;
        if (r.seats[0].ready && r.seats[1].ready) startMatch(r);
        return broadcast(r);
      case 'rematch':
        if (r.phase !== 'finished' || !r.seats[0] || !r.seats[1]) return;
        s.rematch = true;
        if (r.seats[0].rematch && r.seats[1].rematch) startMatch(r);
        return broadcast(r);
      case 'leave': {
        const conn = s.conn;
        r.seats[me] = null;
        conn?.close();
        if (!r.seats[0] && !r.seats[1]) return close(r, null);
        const other = (me === 0 ? 1 : 0) as Seat;
        r.host = other;
        r.left = true;
        r.seats[other]!.ready = false;
        r.seats[other]!.rematch = false;
        return broadcast(r);
      }
      case 'draft': {
        if (!str(msg.text, MAX_TEXT) || !Number.isInteger(msg.beat) || !str(msg.matchId, 64)) return bad();
        const mr = r.match;
        if (!mr || msg.matchId !== mr.id) return;
        if (catchUp(r)) broadcast(r);
        if (r.phase === 'playing') noteDraft(mr.m, me, msg.beat, msg.text, now() - mr.startAt);
        return;
      }
      case 'submit': {
        if (!str(msg.text, MAX_TEXT) || !Number.isInteger(msg.beat) || !str(msg.attemptId, 64) || !msg.attemptId || !str(msg.matchId, 64)) return bad();
        const mr = r.match;
        if (!mr || msg.matchId !== mr.id) {
          return send({ t: 'ack', matchId: msg.matchId, ack: { attemptId: msg.attemptId, beat: msg.beat, ok: false, error: 'stale' } });
        }
        let changed = catchUp(r);
        const before = mr.m.accepted[msg.beat]?.[me].length ?? 0;
        const ack = submitWord(mr.m, me, msg.beat, msg.attemptId, msg.text, now() - mr.startAt, pack.words);
        send({ t: 'ack', matchId: mr.id, ack });
        if (ack.ok && mr.m.accepted[msg.beat]?.[me].length !== before) changed = true;
        if (changed) broadcast(r);
        return;
      }
      default:
        return bad();
    }
  }

  app.get('/lastcall/api/health', async () => ({ ok: true, rooms: rooms.size }));

  app.register(
    async (api) => {
      api.get('/ws', { websocket: true }, (socket) => {
        const conn: Conn = {
          send: (m) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m)); },
          close: () => socket.close(4000, 'closed'),
        };
        const fail = (code: ErrorCode, message: string) => conn.send({ t: 'error', code, message });
        const bad = () => fail('bad', 'That message was not understood.');
        let bound: { code: string; seat: Seat } | null = null;

        socket.on('message', (raw: Buffer) => {
          let msg: ClientMsg;
          try {
            msg = JSON.parse(raw.toString());
          } catch {
            return bad();
          }
          if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return bad();
          if (msg.t === 'ping') return conn.send({ t: 'pong', c: Number(msg.c) || 0, s: now() });

          if (bound) {
            const r = rooms.get(bound.code);
            if (!r || r.seats[bound.seat]?.conn !== conn) return; // closed, left, or taken by a newer tab
            return handleSeated(r, bound.seat, msg, conn.send, bad);
          }

          if ((msg.t === 'create' || msg.t === 'join' || msg.t === 'resume') && msg.rulesVersion !== RULES_VERSION) {
            return fail('version', 'Reload Last Call to use the current rules.');
          }
          if (msg.t === 'create') {
            if (!isTier(msg.tier)) return bad();
            const r: Room = {
              code: newCode(), host: 0, tier: msg.tier, phase: 'lobby',
              seats: [{ name: cleanName(msg.name), token: newToken(), conn: null, ready: false, rematch: false }, null],
              match: null, lastRunId: null, left: false, rev: 0, lastActive: now(), cancel: null,
            };
            rooms.set(r.code, r);
            bound = { code: r.code, seat: 0 };
            return seatIn(r, conn, 0, r.seats[0]!.token);
          }
          if (msg.t === 'join' || msg.t === 'resume') {
            const code = normalizeCode(String(msg.code ?? ''));
            if (!code) return fail('invalid', 'That room code isn’t right. Codes are five letters.');
            const r = lookup(code);
            if (r === 'expired') return fail('expired', 'That room has expired. Ask for a new code.');
            if (r === 'invalid') return fail('invalid', 'There’s no room with that code.');
            if (msg.t === 'resume') {
              const seat = r.seats.findIndex((s) => s !== null && s.token === msg.token);
              if (seat < 0) return fail('invalid', 'Your seat in that room is gone.');
              bound = { code, seat: seat as Seat };
              return seatIn(r, conn, seat as Seat, msg.token);
            }
            const free = r.seats.findIndex((s) => s === null);
            if (free < 0 || r.phase === 'countdown' || r.phase === 'playing') return fail('full', 'That room already has two players.');
            const token = newToken();
            r.seats[free] = { name: cleanName(msg.name), token, conn: null, ready: false, rematch: false };
            r.left = false;
            if (r.phase === 'finished') {
              r.phase = 'lobby';
              r.match = null;
            }
            for (const s of r.seats) if (s) { s.ready = false; s.rematch = false; }
            bound = { code, seat: free as Seat };
            return seatIn(r, conn, free as Seat, token);
          }
          return bad();
        });

        socket.on('close', () => {
          if (!bound) return;
          const r = rooms.get(bound.code);
          const s = r?.seats[bound.seat];
          if (!r || !s || s.conn !== conn) return;
          s.conn = null;
          s.ready = false;
          s.rematch = false;
          r.lastActive = now();
          broadcast(r);
        });
      });
    },
    { prefix: '/lastcall' },
  );
}
