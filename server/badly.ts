import type { FastifyInstance } from 'fastify';
import { randomBytes, randomInt } from 'node:crypto';
import { randomSeed, rng } from '../shared/rng.ts';
import { CODE_LENGTH, CODE_LETTERS, cleanName, normalizeCode } from '../shared/lastcall-proto.ts';
import { CLUES, SOON, ask, cleanLangs, deal, type Question } from '../shared/badly/game.ts';
import { MAX_PLAYERS, ROUNDS, type ClientMsg, type RoomView, type ServerMsg } from '../shared/badly/proto.ts';
import type { Film, Lang } from '../shared/badly/films.ts';

/**
 * Badly Put with friends: rooms of up to eight over /badly/ws. Rooms live in memory, so a
 * restart closes them. The server keeps the answer; phones only see the clues shown so far.
 * There is no time limit: a new clue comes every ten seconds, and the film stays up until
 * someone gets it, everyone has used their one guess, or the host moves on.
 */
export interface BadlyOptions {
  /** ms between clues, and how long the answer stays up */
  step?: number;
  reveal?: number;
  idleMs?: number;
}

interface Conn { send(m: ServerMsg): void; close(): void }
interface Player { id: number; name: string; token: string; conn: Conn | null; score: number; guess: string | null }
interface Room {
  code: string;
  host: number;
  phase: RoomView['phase'];
  langs: Lang[];
  players: Player[];
  nextId: number;
  gameId: number;
  deck: Film[];
  /** titles already offered in this room, oldest first */
  titles: string[];
  /** films already played in this room, oldest first */
  seen: string[];
  n: number;
  question: Question | null;
  shown: number;
  result: { winner: number | null; points: number } | null;
  timer: ReturnType<typeof setTimeout> | null;
  lastActive: number;
}

const MAX_ROOMS = 500;

export function registerBadly(app: FastifyInstance, opts: BadlyOptions = {}): void {
  const step = opts.step ?? 10_000;
  const reveal = opts.reveal ?? 4500;
  const idleMs = opts.idleMs ?? 30 * 60_000;
  const now = () => performance.now();
  const rooms = new Map<string, Room>();

  const close = (r: Room) => {
    if (r.timer) clearTimeout(r.timer);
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
    host: r.host,
    phase: r.phase,
    langs: r.langs,
    gameId: r.gameId,
    players: r.players.map((p) => ({ id: p.id, name: p.name, connected: !!p.conn, score: p.score, guessed: p.guess !== null })),
    round: r.question && {
      n: r.n,
      clues: r.question.film.clues.slice(0, r.shown),
      options: r.question.options,
      yourGuess: me.guess,
      answer: r.result && { title: r.question.film.title, year: r.question.film.year, ...r.result },
    },
  });
  const broadcast = (r: Room) => {
    for (const p of r.players) p.conn?.send({ t: 'room', view: view(r, p) });
  };

  const later = (r: Room, ms: number, fn: () => void) => {
    if (r.timer) clearTimeout(r.timer);
    r.timer = setTimeout(fn, ms);
    r.timer.unref();
  };

  function nextRound(r: Room) {
    if (r.n >= ROUNDS) {
      r.phase = 'finished';
      r.question = null;
      r.lastActive = now();
      return broadcast(r);
    }
    const film = r.deck[r.n++];
    r.seen = [...r.seen.filter((id) => id !== film.id), film.id];
    r.question = ask(film, rng(randomSeed()), r.titles, r.deck.slice(r.n, r.n + SOON));
    r.titles.push(...r.question.options);
    r.result = null;
    r.shown = 1;
    for (const p of r.players) p.guess = null;
    broadcast(r);
    later(r, step, () => nextClue(r));
  }
  function nextClue(r: Room) {
    r.shown++;
    broadcast(r);
    if (r.shown < CLUES) later(r, step, () => nextClue(r));
  }
  function endRound(r: Room, winner: Player | null, points: number) {
    if (winner) winner.score += points;
    r.result = { winner: winner?.id ?? null, points };
    broadcast(r);
    later(r, reveal, () => nextRound(r));
  }
  /** Nobody left who could still guess: show the answer. */
  function endIfAllGuessed(r: Room) {
    if (r.phase !== 'playing' || !r.question || r.result) return;
    const here = r.players.filter((p) => p.conn);
    if (here.length && here.every((p) => p.guess !== null)) endRound(r, null, 0);
  }

  function handle(r: Room, me: Player, msg: ClientMsg) {
    r.lastActive = now();
    switch (msg.t) {
      case 'langs': {
        const langs = cleanLangs(msg.langs);
        if (me.id !== r.host || r.phase === 'playing' || !langs.length) return;
        r.langs = langs;
        return broadcast(r);
      }
      case 'start':
        if (me.id !== r.host || r.phase === 'playing' || r.players.filter((p) => p.conn).length < 2) return;
        r.phase = 'playing';
        r.gameId++;
        r.n = 0;
        r.deck = deal(r.langs, r.seen, rng(randomSeed()));
        r.players = r.players.filter((p) => p.conn);
        for (const p of r.players) p.score = 0;
        return nextRound(r);
      case 'guess': {
        const q = r.question;
        if (r.phase !== 'playing' || !q || r.result || msg.n !== r.n || me.guess !== null || !q.options.includes(msg.title)) return;
        me.guess = msg.title;
        if (msg.title === q.film.title) return endRound(r, me, CLUES + 1 - r.shown);
        broadcast(r);
        return endIfAllGuessed(r);
      }
      case 'skip':
        if (me.id !== r.host || r.phase !== 'playing' || r.result || msg.n !== r.n || r.shown < CLUES) return;
        return endRound(r, null, 0);
      case 'leave':
        r.players = r.players.filter((p) => p !== me);
        me.conn?.close();
        me.conn = null;
        if (!r.players.length) return close(r);
        passHost(r);
        broadcast(r);
        return endIfAllGuessed(r);
    }
  }
  function passHost(r: Room) {
    const host = r.players.find((p) => p.id === r.host);
    if (host?.conn) return;
    const other = r.players.find((p) => p.conn);
    if (other) r.host = other.id;
  }

  app.get('/badly/api/health', async () => ({ ok: true, rooms: rooms.size }));

  app.register(async (api) => {
    api.get('/badly/ws', { websocket: true }, (socket) => {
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
        passHost(r);
        broadcast(r);
      };
      const add = (r: Room, name: unknown): Player => {
        const p: Player = { id: r.nextId++, name: cleanName(name), token: randomBytes(18).toString('base64url'), conn: null, score: 0, guess: null };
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
          const langs = cleanLangs(msg.langs);
          const r: Room = {
            code: newCode(), host: 0, phase: 'lobby', langs: langs.length ? langs : ['english', 'hindi'], players: [], nextId: 0, gameId: 0,
            deck: [], titles: [], seen: [], n: 0, question: null, shown: 0, result: null, timer: null, lastActive: now(),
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
          if (r.players.length >= MAX_PLAYERS) return fail(`That room is full. ${MAX_PLAYERS} can play.`);
          return sit(r, add(r, msg.name));
        }
      });

      socket.on('close', () => {
        if (!room || !me || me.conn !== conn) return;
        me.conn = null;
        room.lastActive = now();
        if (rooms.get(room.code) !== room) return;
        passHost(room);
        broadcast(room);
        endIfAllGuessed(room);
      });
    });
  });
}
