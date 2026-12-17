import { createGame, standings, isBotLevel, type BotLevel, type GameState } from '../shared/game.ts';
import { GameRunner, type GameEvent } from '../shared/runner.ts';
import { BOT_NAMES, defaultPaceMs } from '../shared/bots.ts';
import { DECK_IDS } from '../shared/deck.ts';
import { randomSeed } from '../shared/rng.ts';
import {
  MAX_PLAYERS, ROUND_OPTIONS,
  type ClientMsg, type Notice, type RoomPlayer, type RoomSettings, type RoomView, type ServerMsg,
} from '../shared/protocol.ts';
import type { Db, RatingChange } from './db.ts';
import { toGameView } from '../shared/view.ts';

export interface Conn {
  userId: number;
  name: string;
  send(msg: ServerMsg): void;
  /** end the connection (used when someone is removed from the circle) */
  close?(): void;
  room?: Room;
}

interface Member extends RoomPlayer {
  userId?: number;
  conn?: Conn;
  leftAt?: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LOBBY_GRACE_MS = 30_000;
const EMPTY_ROOM_MS = 5 * 60_000;

export const DEFAULT_SETTINGS: RoomSettings = { deck: 'mega', modifiers: { mono: false, spin: false, flash: false }, rounds: 30 };

export function cleanSettings(s: Partial<RoomSettings> | undefined): RoomSettings {
  const deck = DECK_IDS.includes(s?.deck as never) ? s!.deck! : DEFAULT_SETTINGS.deck;
  const rounds = ROUND_OPTIONS.includes(s?.rounds as never) ? s!.rounds! : DEFAULT_SETTINGS.rounds;
  return { deck, rounds, modifiers: { mono: !!s?.modifiers?.mono, spin: !!s?.modifiers?.spin, flash: !!s?.modifiers?.flash } };
}

export class Room {
  readonly code: string;
  hostId: string;
  settings: RoomSettings = { ...DEFAULT_SETTINGS, modifiers: { ...DEFAULT_SETTINGS.modifiers } };
  members: Member[] = [];
  runner: GameRunner | null = null;
  emptySince: number | null = null;
  private saved = false;
  /** how the last game moved people's ratings, by user id */
  private ratings = new Map<number, RatingChange>();
  private readonly db: Db;

  constructor(code: string, hostId: string, db: Db) {
    this.code = code;
    this.hostId = hostId;
    this.db = db;
  }

  get playing() {
    return !!this.runner;
  }

  private nextColor(): number {
    const used = new Set(this.members.map((m) => m.color));
    for (let c = 0; c < MAX_PLAYERS; c++) if (!used.has(c)) return c;
    return 0;
  }

  join(conn: Conn): string | null {
    const id = `u${conn.userId}`;
    const existing = this.members.find((m) => m.id === id);
    if (existing) {
      if (existing.conn && existing.conn !== conn) {
        existing.conn.room = undefined;
        existing.conn.send({ t: 'left' });
      }
      existing.conn = conn;
      existing.connected = true;
      existing.leftAt = undefined;
      existing.name = conn.name;
    } else {
      if (this.playing) return 'This room is mid-game. Join when the game ends.';
      if (this.members.length >= MAX_PLAYERS) return `This room is full (${MAX_PLAYERS} players).`;
      const color = this.nextColor();
      this.members.push({ id, name: conn.name, userId: conn.userId, conn, connected: true, color });
      this.notice({ kind: 'joined', name: conn.name, color }, id);
    }
    conn.room = this;
    this.emptySince = null;
    this.setConnected(id, true);
    this.broadcastRoom();
    if (this.runner) conn.send(this.gameMsg());
    return null;
  }

  leave(conn: Conn, disconnected: boolean) {
    const m = this.members.find((x) => x.conn === conn);
    conn.room = undefined;
    if (!m) return;
    m.conn = undefined;
    m.connected = false;
    m.leftAt = Date.now();
    this.setConnected(m.id, false);
    if (!disconnected) {
      this.notice({ kind: 'left', name: m.name, color: m.color }, m.id);
      if (!this.playing) this.members = this.members.filter((x) => x !== m);
    }
    this.fixHost();
    this.broadcastRoom();
    if (this.runner) this.broadcastGame();
    if (!this.members.some((x) => x.connected && !x.bot)) this.emptySince = Date.now();
  }

  /** Drops lobby members who never came back; reports whether the room should close. */
  sweep(now: number): boolean {
    if (!this.playing) {
      const before = this.members.length;
      this.members = this.members.filter((m) => m.bot || m.connected || now - (m.leftAt ?? now) < LOBBY_GRACE_MS);
      if (this.members.length !== before) {
        this.fixHost();
        this.broadcastRoom();
      }
    }
    return this.emptySince !== null && now - this.emptySince > EMPTY_ROOM_MS;
  }

  private setConnected(id: string, connected: boolean) {
    const p = this.runner?.state.players.find((x) => x.id === id);
    if (p) p.connected = connected;
  }

  private fixHost() {
    const host = this.members.find((m) => m.id === this.hostId);
    if (host?.connected) return;
    const next = this.members.find((m) => !m.bot && m.connected);
    if (next && next.id !== this.hostId) {
      this.hostId = next.id;
      this.notice({ kind: 'host', name: next.name, color: next.color });
    }
  }

  handle(conn: Conn, msg: ClientMsg) {
    const me = this.members.find((m) => m.conn === conn);
    if (!me) return;
    const isHost = me.id === this.hostId;
    const err = (code: string, message: string) => conn.send({ t: 'error', code, message });

    switch (msg.t) {
      case 'settings':
        if (!isHost || this.playing) return;
        this.settings = cleanSettings(msg.settings);
        this.broadcastRoom();
        return;
      case 'addBot': {
        if (!isHost || this.playing) return;
        if (this.members.length >= MAX_PLAYERS) return err('full', 'The room is full.');
        const level: BotLevel = isBotLevel(msg.level) ? msg.level : 'normal';
        const used = new Set(this.members.map((m) => m.name));
        const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${this.members.length}`;
        this.members.push({ id: `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name, bot: level, connected: true, color: this.nextColor() });
        this.broadcastRoom();
        return;
      }
      case 'kick': {
        if (!isHost || this.playing || msg.id === me.id) return;
        const target = this.members.find((m) => m.id === msg.id);
        if (!target) return;
        this.members = this.members.filter((m) => m !== target);
        if (target.conn) {
          target.conn.room = undefined;
          target.conn.send({ t: 'left' });
        }
        this.broadcastRoom();
        return;
      }
      case 'start':
        if (!isHost || this.playing) return;
        if (this.members.filter((m) => m.connected).length < 2) return err('alone', 'Add a bot or wait for someone to join.');
        this.start();
        return;
      case 'claim':
        if (!this.runner || typeof msg.symbol !== 'number' || typeof msg.round !== 'number') return;
        this.runner.claim(me.id, msg.symbol, msg.round, typeof msg.rt === 'number' ? msg.rt : undefined);
        return;
      case 'freeze':
        this.runner?.freeze(me.id);
        return;
      case 'lobby':
        if (!isHost || !this.runner || this.runner.state.phase !== 'over') return;
        this.endGame();
        return;
    }
  }

  private start() {
    // Drop anyone who disconnected in the lobby.
    this.members = this.members.filter((m) => m.connected);
    const players = this.members.map((m) => ({ id: m.id, name: m.name, bot: m.bot, userId: m.userId }));
    const state = createGame(
      {
        mode: 'rush', deck: this.settings.deck, modifiers: this.settings.modifiers, rounds: this.settings.rounds, sprintMs: 0, seed: randomSeed(),
        adaptiveBaseMs: this.members.some((m) => m.bot === 'adaptive') ? this.roomPace() : undefined,
      },
      players,
      Date.now(),
    );
    this.saved = false;
    this.ratings = new Map();
    this.runner = new GameRunner(state, { onEvent: (ev, s) => this.onGameEvent(ev, s) });
    this.broadcastRoom();
    this.broadcastGame();
    this.runner.start();
  }

  private onGameEvent(ev: GameEvent, s: GameState) {
    // Save before announcing the end, so the results can show rating changes.
    if (s.phase === 'over' && !this.saved) {
      this.saved = true;
      const st = standings(s);
      if (st.some((x) => x.userId)) {
        try {
          this.ratings = this.db.saveGame({
            mode: 'rush', deck: s.config.deck, modifiers: s.config.modifiers, rounds: s.totalRounds,
            roomCode: this.code, startedAt: s.startedAt, endedAt: Date.now(), standings: st, seed: s.config.seed, log: s.log,
          }).ratings;
        } catch (e) {
          console.error('Could not save room game', e);
        }
      }
    }
    this.broadcastGame(ev);
  }

  /** Pop-up for everyone in the room (except `skip`, usually the person it's about). */
  private notice(n: Notice, skip?: string) {
    for (const m of this.members) if (m.id !== skip) m.conn?.send({ t: 'notice', notice: n });
  }

  /** Adaptive bots start at the humans' median pace on this deck, a touch slower. */
  private roomPace(): number {
    const paces = this.members
      .filter((m) => m.userId && !m.bot)
      .map((m) => this.db.paceFor(m.userId!, this.settings.deck) ?? defaultPaceMs(this.settings.deck))
      .sort((a, b) => a - b);
    const mid = paces.length ? paces[paces.length >> 1] : defaultPaceMs(this.settings.deck);
    return Math.round(mid * 1.05);
  }

  /** Someone was removed from the circle: take them out of the room. */
  removeUser(userId: number) {
    const m = this.members.find((x) => x.userId === userId);
    if (!m) return;
    if (m.conn) {
      m.conn.room = undefined;
      m.conn.send({ t: 'left' });
      m.conn.close?.();
    }
    m.conn = undefined;
    m.connected = false;
    this.setConnected(m.id, false);
    if (!this.playing) this.members = this.members.filter((x) => x !== m);
    this.fixHost();
    this.broadcastRoom();
  }

  get inGame() {
    return !!this.runner && this.runner.state.phase !== 'over';
  }

  endGame() {
    this.runner?.stop();
    this.runner = null;
    this.members = this.members.filter((m) => m.connected);
    this.fixHost();
    this.broadcastRoom();
  }

  close() {
    this.runner?.stop();
    this.runner = null;
  }

  private gameMsg(ev?: GameEvent): ServerMsg {
    const game = toGameView(this.runner!.state);
    if (game.standings && this.ratings.size) {
      game.standings = game.standings.map((x) => {
        const r = x.userId ? this.ratings.get(x.userId) : undefined;
        return r ? { ...x, rating: Math.round(r.before + r.delta), ratingDelta: Math.round(r.delta) } : x;
      });
    }
    return { t: 'game', game, ev, now: Date.now() };
  }

  private broadcastGame(ev?: GameEvent) {
    if (!this.runner) return;
    const msg = this.gameMsg(ev);
    for (const m of this.members) m.conn?.send(msg);
  }

  broadcastRoom() {
    for (const m of this.members) {
      if (!m.conn) continue;
      const view: RoomView = {
        code: this.code,
        hostId: this.hostId,
        you: m.id,
        players: this.members.map(({ id, name, bot, connected, color }) => ({ id, name, bot, connected, color })),
        settings: this.settings,
        status: this.playing ? 'playing' : 'lobby',
      };
      m.conn.send({ t: 'room', room: view });
    }
  }
}

export class Rooms {
  private rooms = new Map<string, Room>();
  private timer: ReturnType<typeof setInterval>;
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
    this.timer = setInterval(() => this.sweep(), 5000);
    this.timer.unref?.();
  }

  get size() {
    return this.rooms.size;
  }

  /** rooms with a game in progress: don't redeploy while this is above zero */
  get playing() {
    let n = 0;
    for (const r of this.rooms.values()) if (r.inGame) n++;
    return n;
  }

  dropUser(userId: number) {
    for (const r of this.rooms.values()) r.removeUser(userId);
  }

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < 4; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  handle(conn: Conn, msg: ClientMsg) {
    switch (msg.t) {
      case 'ping':
        conn.send({ t: 'pong', c: msg.c, s: Date.now() });
        return;
      case 'create': {
        conn.room?.leave(conn, false);
        const room = new Room(this.newCode(), `u${conn.userId}`, this.db);
        room.settings = cleanSettings(msg.settings);
        this.rooms.set(room.code, room);
        room.join(conn);
        return;
      }
      case 'join': {
        const code = String(msg.code ?? '').toUpperCase().trim();
        const room = this.rooms.get(code);
        if (!room) return conn.send({ t: 'error', code: 'no-room', message: `No room with code ${code}. Check the code with whoever made it.` });
        if (conn.room && conn.room !== room) conn.room.leave(conn, false);
        const err = room.join(conn);
        if (err) conn.send({ t: 'error', code: 'cannot-join', message: err });
        return;
      }
      case 'leave':
        conn.room?.leave(conn, false);
        conn.send({ t: 'left' });
        return;
      default:
        conn.room?.handle(conn, msg);
    }
  }

  disconnect(conn: Conn) {
    conn.room?.leave(conn, true);
  }

  private sweep() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.sweep(now)) {
        room.close();
        this.rooms.delete(room.code);
      }
    }
  }

  stop() {
    clearInterval(this.timer);
    for (const r of this.rooms.values()) r.close();
  }
}
