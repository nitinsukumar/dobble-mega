import type { FastifyInstance } from 'fastify';
import { randomBytes, randomInt } from 'node:crypto';
import { randomSeed } from '../shared/rng.ts';
import { CODE_LENGTH, CODE_LETTERS, cleanName, normalizeCode } from '../shared/lastcall-proto.ts';
import { canMove, deal, isLevel, isSorted, move, replay, type Cols, type Level, type Move } from '../shared/stack/game.ts';
import { MAX_PLAYERS, type ClientMsg, type RoomView, type ServerMsg } from '../shared/stack/proto.ts';

/**
 * Color Stack on two phones: rooms of two over /stack/ws. Both get the same board and the first to
 * sort it wins; nothing is timed. Either player can pick the level and start. Rooms live in memory, so a restart closes them. The server keeps
 * each board and checks every move.
 */
export interface StackOptions {
  /** ms of 3-2-1 before a race */
  countdown?: number;
  idleMs?: number;
}

interface Conn { send(m: ServerMsg): void; close(): void }
interface Player { id: number; name: string; token: string; conn: Conn | null; wins: number; cols: Cols; log: Move[] }
interface Room {
  code: string;
  phase: RoomView['phase'];
  level: Level;
  players: Player[];
  nextId: number;
  gameId: number;
  start: Cols;
  startsAt: number;
  winner: number | null;
  lastActive: number;
}

const MAX_ROOMS = 500;
/** Far more than anyone needs; stops a log growing for ever. */
const MAX_MOVES = 2000;

export function registerStack(app: FastifyInstance, opts: StackOptions = {}): void {
  const countdown = opts.countdown ?? 3000;
  const idleMs = opts.idleMs ?? 60 * 60_000;
  const now = () => performance.now();
  const rooms = new Map<string, Room>();

  const close = (r: Room) => {
    rooms.delete(r.code);
    for (const p of r.players) p.conn?.close();
  };
  const sweep = setInterval(() => {
    for (const r of [...rooms.values()]) if (now() - r.lastActive > idleMs) close(r);
  }, 60_000);
  sweep.unref();
  app.addHook('onClose', async () => {
    clearInterval(sweep);
    for (const r of [...rooms.values()]) close(r);
  });

  const newCode = () => {
    for (;;) {
      const c = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
      if (!rooms.has(c)) return c;
    }
  };

  const view = (r: Room, me: Player): RoomView => ({
    code: r.code,
    you: me.id,
    phase: r.phase,
    level: r.level,
    players: r.players.map((p) => ({ id: p.id, name: p.name, connected: !!p.conn, wins: p.wins, cols: p.cols, moves: p.log.length })),
    start: r.start,
    log: me.log,
    startsIn: r.phase === 'playing' ? Math.max(0, Math.round(r.startsAt - now())) : 0,
    winner: r.winner,
    gameId: r.gameId,
  });
  const broadcast = (r: Room) => {
    for (const p of r.players) p.conn?.send({ t: 'room', view: view(r, p) });
  };

  function handle(r: Room, me: Player, msg: ClientMsg) {
    r.lastActive = now();
    switch (msg.t) {
      case 'level':
        if (r.phase === 'playing' || !isLevel(msg.level)) return;
        r.level = msg.level;
        return broadcast(r);
      case 'start':
        if (r.phase === 'playing' || r.players.filter((p) => p.conn).length < 2) return;
        r.start = deal(r.level, randomSeed()).cols;
        r.phase = 'playing';
        r.gameId++;
        r.winner = null;
        r.startsAt = now() + countdown;
        for (const p of r.players) {
          p.cols = r.start;
          p.log = [];
        }
        return broadcast(r);
      case 'move':
        if (r.phase !== 'playing' || msg.g !== r.gameId || msg.k !== me.log.length || me.log.length >= MAX_MOVES) return;
        if (now() < r.startsAt || !Number.isInteger(msg.from) || !Number.isInteger(msg.to) || !canMove(me.cols, msg.from, msg.to)) return;
        me.cols = move(me.cols, msg.from, msg.to);
        me.log.push([msg.from, msg.to]);
        if (isSorted(me.cols)) {
          r.phase = 'finished';
          r.winner = me.id;
          me.wins++;
        }
        return broadcast(r);
      case 'undo':
        if (r.phase !== 'playing' || msg.g !== r.gameId || msg.k !== me.log.length || !me.log.length) return;
        me.log.pop();
        me.cols = replay(r.start, me.log);
        return broadcast(r);
      case 'leave':
        r.players = r.players.filter((p) => p !== me);
        me.conn?.close();
        me.conn = null;
        if (!r.players.length) return close(r);
        if (r.phase === 'playing') r.phase = 'lobby';
        return broadcast(r);
    }
  }

  app.get('/stack/api/health', async () => ({ ok: true, rooms: rooms.size }));

  app.register(async (api) => {
    api.get('/stack/ws', { websocket: true }, (socket) => {
      const conn: Conn = {
        send: (m) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m)); },
        close: () => socket.close(4000, 'closed'),
      };
      const fail = (message: string) => conn.send({ t: 'error', message });
      let room: Room | null = null;
      let me: Player | null = null;

      const sit = (r: Room, p: Player) => {
        const old = p.conn;
        p.conn = conn;
        room = r;
        me = p;
        r.lastActive = now();
        if (old && old !== conn) {
          old.send({ t: 'error', message: 'This seat was opened somewhere else.' });
          old.close();
        }
        conn.send({ t: 'seated', code: r.code, token: p.token });
        broadcast(r);
      };
      const add = (r: Room, name: unknown): Player => {
        const p: Player = { id: r.nextId++, name: cleanName(name), token: randomBytes(18).toString('base64url'), conn: null, wins: 0, cols: r.start, log: [] };
        r.players.push(p);
        return p;
      };

      socket.on('message', (raw: Buffer) => {
        let msg: ClientMsg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;
        if (room && me) {
          if (rooms.get(room.code) === room && me.conn === conn) handle(room, me, msg);
          return;
        }
        if (msg.t === 'create') {
          if (rooms.size >= MAX_ROOMS) return fail('Too many rooms are open. Try again in a few minutes.');
          const r: Room = {
            code: newCode(), phase: 'lobby', level: isLevel(msg.level) ? msg.level : 'medium', players: [], nextId: 0, gameId: 0,
            start: [], startsAt: 0, winner: null, lastActive: now(),
          };
          rooms.set(r.code, r);
          return sit(r, add(r, msg.name));
        }
        if (msg.t === 'join' || msg.t === 'resume') {
          const code = normalizeCode(String(msg.code ?? ''));
          if (!code) return fail('That code isn’t right. Codes are five letters.');
          const r = rooms.get(code);
          if (!r) return fail('There’s no room with that code. It may have closed.');
          if (msg.t === 'resume') {
            const p = r.players.find((x) => x.token === msg.token);
            return p ? sit(r, p) : fail('Your seat in that room is gone. Join again with the code.');
          }
          if (r.phase !== 'playing') r.players = r.players.filter((p) => p.conn);
          if (r.players.length >= MAX_PLAYERS) return fail('That room already has two players.');
          return sit(r, add(r, msg.name));
        }
      });

      socket.on('close', () => {
        if (!room || !me || me.conn !== conn) return;
        me.conn = null;
        room.lastActive = now();
        if (rooms.get(room.code) !== room) return;
        broadcast(room);
      });
    });
  });
}
