import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Standing, RoundEntry } from '../shared/game.ts';
import type { DeckId } from '../shared/deck.ts';
import { roundFeatures, type RoundRow } from '../shared/coach.ts';
import { SYMBOL_SET } from '../shared/symbols.ts';
import { ALL_GAMES, type ActivityEvent, type ActivitySummary, type AnyGame, type GameTally } from '../shared/activity.ts';

export interface User {
  id: number;
  name: string;
  createdAt: number;
  isAdmin: boolean;
}

export interface GameRecord {
  mode: string;
  deck: DeckId;
  modifiers: { mono: boolean; spin: boolean; flash?: boolean };
  rounds: number;
  roomCode: string | null;
  startedAt: number;
  endedAt: number;
  standings: Standing[];
  /** for recomputing where each target sat on its cards */
  seed: number;
  /** round log entries for registered players, keyed by player id */
  log?: RoundEntry[];
}

/** How a game moved one player's rating. */
export interface RatingChange {
  before: number;
  delta: number;
}

export const START_RATING = 1200;
const RATING_K = 32;

/**
 * Chess-style rating for room games with two or more people: every pair of
 * humans is a mini match (higher rank wins, same rank draws), scaled so a big
 * table moves ratings about as much as a head-to-head.
 */
export function rateGame(players: { userId: number; rank: number; rating: number }[]): Map<number, number> {
  const out = new Map<number, number>();
  const n = players.length;
  if (n < 2) return out;
  for (const a of players) {
    let sum = 0;
    for (const b of players) {
      if (a === b) continue;
      const expected = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
      const actual = a.rank < b.rank ? 1 : a.rank === b.rank ? 0.5 : 0;
      sum += actual - expected;
    }
    out.set(a.userId, (RATING_K / (n - 1)) * sum);
  }
  return out;
}

/** Lower-case, and for Gmail drop dots and +tags, so "Nitin.S+x@gmail.com" matches "nitins@gmail.com". */
export function normEmail(email: string): string {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.split('+')[0].replace(/\./g, '');
  return `${local}@${domain}`;
}

/** The day for the Daily Glint, in India time, as YYYY-MM-DD. */
export const dayKey = (now = Date.now()) => new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 10);

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(24).toString('base64url');
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function readable(len: number, groups: number[]): string {
  const bytes = randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) {
    s += ALPHABET[bytes[i] % ALPHABET.length];
    if (groups.includes(i)) s += '-';
  }
  return s;
}

/** Readable code for signing in on another device, e.g. K7QM-2XRT-9PLA. */
export const newRecoveryCode = () => readable(12, [3, 7]);
const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

export const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,18}[\p{L}\p{N}]$/u;
export const INVITE_DAYS = 7;
const DAY = 86_400_000;
const SEEN_EVERY_MS = 60_000;

type UserRow = { id: number; name: string; created_at: number; is_admin: number };
const toUser = (r: UserRow): User => ({ id: r.id, name: r.name, createdAt: r.created_at, isAdmin: !!r.is_admin });

/** How long a deleted career can still be brought back. */
const INNINGS_KEPT = 30 * 24 * 60 * 60 * 1000;

export class Db {
  readonly sql: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.sql = new DatabaseSync(file);
    this.sql.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  private migrate() {
    const version = (this.sql.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    const steps: string[] = [
      // 1: the first release
      `CREATE TABLE IF NOT EXISTS users (
         id INTEGER PRIMARY KEY,
         name TEXT NOT NULL UNIQUE COLLATE NOCASE,
         token_hash TEXT,
         recovery_hash TEXT NOT NULL,
         created_at INTEGER NOT NULL,
         last_seen INTEGER
       );
       CREATE TABLE IF NOT EXISTS games (
         id INTEGER PRIMARY KEY,
         mode TEXT NOT NULL,
         deck TEXT NOT NULL,
         modifiers TEXT NOT NULL,
         rounds INTEGER NOT NULL,
         room_code TEXT,
         player_count INTEGER NOT NULL,
         started_at INTEGER NOT NULL,
         ended_at INTEGER NOT NULL
       );
       CREATE TABLE IF NOT EXISTS game_players (
         game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
         user_id INTEGER REFERENCES users(id),
         name TEXT NOT NULL,
         bot TEXT,
         rank INTEGER NOT NULL,
         score INTEGER NOT NULL,
         best_streak INTEGER NOT NULL,
         avg_reaction_ms INTEGER NOT NULL,
         fastest_ms INTEGER NOT NULL,
         wrong INTEGER NOT NULL
       );
       CREATE INDEX IF NOT EXISTS game_players_user ON game_players(user_id);`,
      // 2: private circle (admin, invites, one session per device) and round-by-round history
      `ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
       ALTER TABLE users ADD COLUMN disabled_at INTEGER;
       ALTER TABLE users ADD COLUMN invited_by INTEGER;
       CREATE TABLE sessions (
         token_hash TEXT PRIMARY KEY,
         user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
         created_at INTEGER NOT NULL,
         last_seen INTEGER NOT NULL
       );
       INSERT INTO sessions (token_hash, user_id, created_at, last_seen)
         SELECT token_hash, id, created_at, COALESCE(last_seen, created_at) FROM users WHERE token_hash IS NOT NULL;
       CREATE TABLE invites (
         code TEXT PRIMARY KEY,
         created_by INTEGER NOT NULL REFERENCES users(id),
         note TEXT,
         created_at INTEGER NOT NULL,
         expires_at INTEGER NOT NULL,
         uses_left INTEGER NOT NULL
       );
       CREATE TABLE rounds (
         id INTEGER PRIMARY KEY,
         game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
         user_id INTEGER NOT NULL REFERENCES users(id),
         mode TEXT NOT NULL,
         deck TEXT NOT NULL,
         round INTEGER NOT NULL,
         target INTEGER NOT NULL,
         held INTEGER NOT NULL,
         center INTEGER NOT NULL,
         won INTEGER NOT NULL,
         ms INTEGER NOT NULL,
         wrong TEXT NOT NULL,
         size_rel REAL NOT NULL,
         edge REAL NOT NULL
       );
       CREATE INDEX rounds_user ON rounds(user_id, id);`,
      // 3: Google sign-in, ratings, the Daily Glint
      `ALTER TABLE users ADD COLUMN google_sub TEXT;
       ALTER TABLE users ADD COLUMN email TEXT;
       ALTER TABLE users ADD COLUMN rating REAL NOT NULL DEFAULT ${START_RATING};
       ALTER TABLE users ADD COLUMN rated_games INTEGER NOT NULL DEFAULT 0;
       CREATE UNIQUE INDEX users_google ON users(google_sub) WHERE google_sub IS NOT NULL;
       CREATE TABLE allowed_emails (
         email TEXT PRIMARY KEY,
         added_by INTEGER NOT NULL REFERENCES users(id),
         note TEXT,
         created_at INTEGER NOT NULL
       );
       CREATE TABLE join_requests (
         email TEXT PRIMARY KEY,
         name TEXT NOT NULL,
         created_at INTEGER NOT NULL
       );
       ALTER TABLE game_players ADD COLUMN rating_before REAL;
       ALTER TABLE game_players ADD COLUMN rating_delta REAL;
       CREATE TABLE daily (
         user_id INTEGER NOT NULL REFERENCES users(id),
         day TEXT NOT NULL,
         started_at INTEGER NOT NULL,
         game_id INTEGER REFERENCES games(id),
         score INTEGER,
         avg_ms INTEGER,
         PRIMARY KEY (user_id, day)
       );`,
      // Case Closed?: where each player is in each episode
      `CREATE TABLE case_progress (
         user_id INTEGER NOT NULL REFERENCES users(id),
         episode TEXT NOT NULL,
         state TEXT NOT NULL,
         updated_at INTEGER NOT NULL,
         PRIMARY KEY (user_id, episode)
       );`,
      // Word Handoff: imported puzzle versions, runs, duels and friends
      `CREATE TABLE wh_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
       CREATE TABLE wh_imports (
         catalog_version TEXT PRIMARY KEY,
         file_hash TEXT NOT NULL,
         puzzles INTEGER NOT NULL,
         imported_at INTEGER NOT NULL
       );
       CREATE TABLE wh_puzzles (
         id TEXT NOT NULL,
         version INTEGER NOT NULL,
         difficulty TEXT NOT NULL,
         pool TEXT NOT NULL,
         day INTEGER,
         slot INTEGER,
         data TEXT NOT NULL,
         imported_at INTEGER NOT NULL,
         PRIMARY KEY (id, version)
       );
       CREATE TABLE wh_phrases (id TEXT PRIMARY KEY, data TEXT NOT NULL);
       CREATE TABLE wh_runs (
         id INTEGER PRIMARY KEY,
         owner TEXT NOT NULL,
         user_id INTEGER REFERENCES users(id),
         puzzle_id TEXT NOT NULL,
         puzzle_version INTEGER NOT NULL,
         difficulty TEXT NOT NULL,
         kind TEXT NOT NULL,
         day TEXT,
         duel_id TEXT,
         ranked INTEGER NOT NULL DEFAULT 0,
         status TEXT NOT NULL DEFAULT 'playing',
         path TEXT NOT NULL DEFAULT '[]',
         attempts INTEGER NOT NULL DEFAULT 0,
         rewinds INTEGER NOT NULL DEFAULT 0,
         hints INTEGER NOT NULL DEFAULT 0,
         revealed INTEGER NOT NULL DEFAULT 0,
         revision INTEGER NOT NULL DEFAULT 0,
         started_at INTEGER NOT NULL,
         finished_at INTEGER,
         elapsed_ms INTEGER,
         adjusted INTEGER,
         updated_at INTEGER NOT NULL
       );
       CREATE UNIQUE INDEX wh_runs_daily ON wh_runs(owner, puzzle_id) WHERE kind = 'daily';
       CREATE UNIQUE INDEX wh_runs_duel ON wh_runs(owner, duel_id) WHERE kind = 'duel';
       CREATE INDEX wh_runs_owner ON wh_runs(owner, puzzle_id);
       CREATE INDEX wh_runs_ranked ON wh_runs(kind, ranked, status, day);
       CREATE TABLE wh_submissions (
         run_id INTEGER NOT NULL REFERENCES wh_runs(id) ON DELETE CASCADE,
         sub_id TEXT NOT NULL,
         result TEXT NOT NULL,
         PRIMARY KEY (run_id, sub_id)
       );
       CREATE TABLE wh_duels (
         id TEXT PRIMARY KEY,
         difficulty TEXT NOT NULL,
         creator_id INTEGER NOT NULL REFERENCES users(id),
         opponent_id INTEGER REFERENCES users(id),
         puzzle_id TEXT,
         puzzle_version INTEGER,
         created_at INTEGER NOT NULL,
         expires_at INTEGER NOT NULL,
         rematch_of TEXT,
         rematch_id TEXT
       );
       CREATE TABLE wh_friends (
         user_id INTEGER NOT NULL REFERENCES users(id),
         friend_id INTEGER NOT NULL REFERENCES users(id),
         created_at INTEGER NOT NULL,
         PRIMARY KEY (user_id, friend_id)
       );`,
      // Word Handoff: the word bank stays hidden until asked for (2 = shown in ranked play, +15 s)
      `ALTER TABLE wh_runs ADD COLUMN bank_shown INTEGER NOT NULL DEFAULT 0;`,
      // Glint: which symbol set a round was played with (rows before this are set 1)
      `ALTER TABLE rounds ADD COLUMN symset INTEGER NOT NULL DEFAULT 1;`,
      // Plays reported by games that keep progress on the phone (Pocket Letter, Bellwether, Last Call)
      `CREATE TABLE activity (
         id INTEGER PRIMARY KEY,
         user_id INTEGER NOT NULL REFERENCES users(id),
         game TEXT NOT NULL,
         mode TEXT NOT NULL,
         label TEXT,
         score INTEGER,
         result TEXT,
         at INTEGER NOT NULL
       );
       CREATE INDEX activity_user ON activity(user_id, at);
       CREATE INDEX activity_at ON activity(at);`,
      // Excuse Me: each player's latest walk, and how many people their walks have stopped
      `CREATE TABLE excuse_walks (
         user_id INTEGER PRIMARY KEY REFERENCES users(id),
         path TEXT NOT NULL,
         stopped INTEGER NOT NULL DEFAULT 0,
         at INTEGER NOT NULL
       );`,
      // High scores: bests players' phones already held before plays were reported
      `CREATE TABLE phone_bests (
         user_id INTEGER NOT NULL REFERENCES users(id),
         board TEXT NOT NULL,
         score INTEGER NOT NULL,
         PRIMARY KEY (user_id, board)
       );`,
      // The Long Innings: who the host has let in
      `ALTER TABLE users ADD COLUMN innings INTEGER NOT NULL DEFAULT 0;`,
      // The Long Innings: five saved games each. A deleted one is kept for 30 days.
      `CREATE TABLE innings_saves (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         user_id INTEGER NOT NULL REFERENCES users(id),
         slot INTEGER NOT NULL,
         name TEXT NOT NULL,
         about TEXT NOT NULL,
         rev INTEGER NOT NULL,
         saved_at INTEGER NOT NULL,
         deleted_at INTEGER,
         data TEXT NOT NULL
       );
       CREATE UNIQUE INDEX innings_slot ON innings_saves(user_id, slot) WHERE deleted_at IS NULL;`,
      // The Long Innings: famous matches won, and how well
      `CREATE TABLE innings_stars (
        user_id INTEGER NOT NULL REFERENCES users(id),
        famous TEXT NOT NULL,
        stars INTEGER NOT NULL,
        PRIMARY KEY (user_id, famous)
      ) WITHOUT ROWID;`,
    ];
    for (let v = version; v < steps.length; v++) {
      this.sql.exec('BEGIN');
      try {
        this.sql.exec(steps[v]);
        this.sql.exec(`PRAGMA user_version = ${v + 1}`);
        this.sql.exec('COMMIT');
      } catch (e) {
        this.sql.exec('ROLLBACK');
        throw e;
      }
    }
  }

  private tx<T>(fn: () => T): T {
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.sql.exec('COMMIT');
      return out;
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    }
  }

  private newSession(userId: number): string {
    const token = newToken();
    const now = Date.now();
    this.sql.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen) VALUES (?, ?, ?, ?)').run(hash(token), userId, now, now);
    return token;
  }

  // ---------- people ----------

  /** Joins with an invite. Errors: 'invite' (bad, used or expired), 'taken'. */
  createUser(name: string, inviteCode: string): { user: User; token: string; recoveryCode: string } | { error: 'invite' | 'taken' } {
    return this.tx(() => {
      const inv = this.inviteRow(inviteCode);
      if (!inv) return { error: 'invite' as const };
      if (this.nameTaken(name)) return { error: 'taken' as const };
      const recoveryCode = newRecoveryCode();
      const now = Date.now();
      const r = this.sql
        .prepare('INSERT INTO users (name, recovery_hash, created_at, last_seen, invited_by) VALUES (?, ?, ?, ?, ?)')
        .run(name, hash(normCode(recoveryCode)), now, now, inv.created_by);
      this.sql.prepare('UPDATE invites SET uses_left = uses_left - 1 WHERE code = ?').run(inv.code);
      const id = Number(r.lastInsertRowid);
      return { user: { id, name, createdAt: now, isAdmin: false }, token: this.newSession(id), recoveryCode };
    });
  }

  /** Creates the admin if missing, with a known recovery code, and makes sure they're admin. */
  seedAdmin(name: string, recoveryCode: string): boolean {
    if (normCode(recoveryCode).length < 8) throw new Error('Seed recovery code is too short');
    const exists = this.sql.prepare('SELECT id FROM users WHERE name = ?').get(name);
    if (!exists) {
      this.sql
        .prepare('INSERT INTO users (name, recovery_hash, created_at, is_admin) VALUES (?, ?, ?, 1)')
        .run(name, hash(normCode(recoveryCode)), Date.now());
    } else {
      this.sql.prepare('UPDATE users SET is_admin = 1 WHERE name = ?').run(name);
    }
    return !exists;
  }

  userByToken(token: string | undefined): User | null {
    if (!token) return null;
    const row = this.sql
      .prepare(
        `SELECT u.id, u.name, u.created_at, u.is_admin, s.last_seen AS seen
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND u.disabled_at IS NULL`,
      )
      .get(hash(token)) as (UserRow & { seen: number }) | undefined;
    if (!row) return null;
    const now = Date.now();
    if (now - row.seen > SEEN_EVERY_MS) {
      this.sql.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').run(now, hash(token));
      this.sql.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now, row.id);
    }
    return toUser(row);
  }

  /** Signs in on another device with the recovery code. Other devices stay signed in. */
  signIn(name: string, recoveryCode: string): { user: User; token: string } | null {
    const row = this.sql
      .prepare('SELECT id, name, created_at, is_admin, recovery_hash FROM users WHERE name = ? AND disabled_at IS NULL')
      .get(name) as (UserRow & { recovery_hash: string }) | undefined;
    const code = normCode(recoveryCode);
    if (!row || code.length < 8 || row.recovery_hash !== hash(code)) return null;
    return { user: toUser(row), token: this.newSession(row.id) };
  }

  signOut(token: string) {
    this.sql.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash(token));
  }

  // ---------- Google sign-in ----------

  /** The person this Google account belongs to. disabled: removed from the circle. */
  userByGoogle(sub: string): (User & { disabled: boolean }) | null {
    const r = this.sql.prepare('SELECT id, name, created_at, is_admin, disabled_at FROM users WHERE google_sub = ?').get(sub) as
      | (UserRow & { disabled_at: number | null })
      | undefined;
    return r ? { ...toUser(r), disabled: r.disabled_at !== null } : null;
  }

  /** Ties a Google account to an existing player, e.g. the host's, and signs them in. */
  linkGoogle(userId: number, sub: string, email: string): { user: User; token: string } {
    this.sql.prepare('UPDATE users SET google_sub = ?, email = ? WHERE id = ?').run(sub, normEmail(email), userId);
    const r = this.sql.prepare('SELECT id, name, created_at, is_admin FROM users WHERE id = ?').get(userId) as UserRow;
    return { user: toUser(r), token: this.newSession(userId) };
  }

  /** The host: the first admin. */
  hostId(): number | null {
    const r = this.sql.prepare('SELECT id FROM users WHERE is_admin = 1 ORDER BY id LIMIT 1').get() as { id: number } | undefined;
    return r?.id ?? null;
  }

  sessionFor(userId: number): string {
    return this.newSession(userId);
  }

  /** Who let this email in, if anyone. */
  allowedBy(email: string): number | null {
    const r = this.sql.prepare('SELECT added_by FROM allowed_emails WHERE email = ?').get(normEmail(email)) as { added_by: number } | undefined;
    return r?.added_by ?? null;
  }

  /**
   * A new player signing in with Google. Anyone with a Google account may join;
   * an invite link only records who brought them. Error: 'taken' name.
   */
  createGoogleUser(name: string, sub: string, email: string, inviteCode?: string): { user: User; token: string } | { error: 'taken' } {
    return this.tx(() => {
      let invitedBy = this.allowedBy(email);
      if (invitedBy === null && inviteCode) {
        const inv = this.inviteRow(inviteCode);
        if (inv) {
          invitedBy = inv.created_by;
          this.sql.prepare('UPDATE invites SET uses_left = uses_left - 1 WHERE code = ?').run(inv.code);
        }
      }
      if (this.nameTaken(name)) return { error: 'taken' as const };
      const now = Date.now();
      const r = this.sql
        .prepare('INSERT INTO users (name, recovery_hash, created_at, last_seen, invited_by, google_sub, email) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(name, hash(newToken()), now, now, invitedBy, sub, normEmail(email));
      const id = Number(r.lastInsertRowid);
      return { user: { id, name, createdAt: now, isAdmin: false }, token: this.newSession(id) };
    });
  }

  userByName(name: string): User | null {
    const row = this.sql.prepare('SELECT id, name, created_at, is_admin FROM users WHERE name = ? AND disabled_at IS NULL').get(name) as
      | UserRow
      | undefined;
    return row ? toUser(row) : null;
  }

  nameTaken(name: string): boolean {
    return !!this.sql.prepare('SELECT 1 FROM users WHERE name = ?').get(name);
  }

  /**
   * Everything anyone did, from every game, as one list: Glint games, Word Handoff
   * runs, Case Closed episodes and plays the phone games reported.
   */
  private static readonly EVENTS = `
    SELECT gp.user_id AS uid, 'glint' AS game, g.mode AS mode, g.deck AS detail, gp.score AS score,
           gp.rank AS rank, g.player_count AS players, NULL AS result, g.ended_at AS at
      FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE gp.user_id IS NOT NULL
    UNION ALL
    SELECT user_id, 'handoff', kind, difficulty, NULL, NULL, NULL, status, COALESCE(finished_at, updated_at)
      FROM wh_runs WHERE user_id IS NOT NULL
    UNION ALL
    SELECT user_id, 'case', 'episode', episode, json_extract(state, '$.done'), NULL, NULL,
           CASE WHEN json_extract(state, '$.solved') THEN 'solved' ELSE 'playing' END, updated_at
      FROM case_progress
    UNION ALL
    SELECT user_id, game, mode, label, score, NULL, NULL, result, at FROM activity`;

  members() {
    const counts = new Map<number, { counts: Record<AnyGame, number>; plays: number; last: number }>();
    for (const r of this.sql.prepare(`SELECT uid, game, COUNT(*) AS n, MAX(at) AS last FROM (${Db.EVENTS}) GROUP BY uid, game`).all() as {
      uid: number; game: AnyGame; n: number; last: number;
    }[]) {
      let c = counts.get(r.uid);
      if (!c) counts.set(r.uid, (c = { counts: Object.fromEntries(ALL_GAMES.map((g) => [g, 0])) as Record<AnyGame, number>, plays: 0, last: 0 }));
      c.counts[r.game] = r.n;
      c.plays += r.n;
      c.last = Math.max(c.last, r.last);
    }
    return (this.sql
      .prepare(
        `SELECT u.id, u.name, u.email, u.created_at AS createdAt, u.last_seen AS lastSeen, u.is_admin AS isAdmin,
                u.disabled_at AS disabledAt, u.innings, i.name AS invitedBy
         FROM users u LEFT JOIN users i ON i.id = u.invited_by`,
      )
      .all() as { id: number; lastSeen: number | null; disabledAt: number | null; isAdmin: number; innings: number }[])
      .map((r) => {
        const c = counts.get(r.id);
        return {
          ...r,
          isAdmin: !!r.isAdmin,
          innings: !!r.isAdmin || !!r.innings,
          disabled: r.disabledAt !== null,
          counts: c?.counts ?? (Object.fromEntries(ALL_GAMES.map((g) => [g, 0])) as Record<AnyGame, number>),
          plays: c?.plays ?? 0,
          lastActive: Math.max(r.lastSeen ?? 0, c?.last ?? 0) || null,
        };
      })
      .sort((a, b) => Number(a.disabled) - Number(b.disabled) || (b.lastActive ?? 0) - (a.lastActive ?? 0));
  }

  /** The host's overview: who's been around, and how much each game is played. */
  activitySummary(now = Date.now()): ActivitySummary {
    const day = now - 24 * 3600_000;
    const week = now - 7 * 24 * 3600_000;
    const games = Object.fromEntries(ALL_GAMES.map((g) => [g, { total: 0, week: 0, players: 0 }])) as Record<AnyGame, GameTally>;
    for (const r of this.sql
      .prepare(`SELECT game, COUNT(*) AS total, SUM(at >= ?) AS week, COUNT(DISTINCT CASE WHEN at >= ? THEN uid END) AS players FROM (${Db.EVENTS}) GROUP BY game`)
      .all(week, week) as { game: AnyGame; total: number; week: number; players: number }[]) {
      games[r.game] = { total: r.total, week: r.week ?? 0, players: r.players };
    }
    const active = (since: number) =>
      (this.sql
        .prepare(
          `SELECT COUNT(*) AS n FROM users u WHERE u.disabled_at IS NULL
             AND (u.last_seen >= ? OR EXISTS (SELECT 1 FROM (${Db.EVENTS}) e WHERE e.uid = u.id AND e.at >= ?))`,
        )
        .get(since, since) as { n: number }).n;
    return { activeDay: active(day), activeWeek: active(week), games };
  }

  /** One player's recent plays across every game, newest first. */
  memberActivity(userId: number, limit = 60): ActivityEvent[] {
    return this.sql
      .prepare(`SELECT game, mode, detail, score, rank, players, result, at FROM (${Db.EVENTS}) WHERE uid = ? ORDER BY at DESC LIMIT ?`)
      .all(userId, limit) as unknown as ActivityEvent[];
  }

  /** Everyone's recent plays, newest first, with who played. */
  recentActivity(limit = 60): (ActivityEvent & { userId: number; name: string })[] {
    return this.sql
      .prepare(
        `SELECT e.uid AS userId, u.name, e.game, e.mode, e.detail, e.score, e.rank, e.players, e.result, e.at
         FROM (${Db.EVENTS}) e JOIN users u ON u.id = e.uid ORDER BY e.at DESC LIMIT ?`,
      )
      .all(limit) as unknown as (ActivityEvent & { userId: number; name: string })[];
  }

  recordActivity(userId: number, game: string, mode: string, label: string | null, score: number | null, result: string | null, at = Date.now()) {
    this.sql
      .prepare('INSERT INTO activity (user_id, game, mode, label, score, result, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(userId, game, mode, label, score, result, at);
  }

  // ---------- Excuse Me ----------

  saveExcuseWalk(userId: number, path: number[]) {
    this.sql
      .prepare('INSERT INTO excuse_walks (user_id, path, at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET path = excluded.path, at = excluded.at')
      .run(userId, JSON.stringify(path), Date.now());
  }

  /** The latest walks of other players, most recent first. */
  excuseWalks(exceptUser: number, limit: number): { userId: number; name: string; path: number[] }[] {
    const rows = this.sql
      .prepare(
        `SELECT w.user_id AS userId, u.name, w.path FROM excuse_walks w JOIN users u ON u.id = w.user_id
         WHERE w.user_id != ? AND u.disabled_at IS NULL ORDER BY w.at DESC, w.user_id LIMIT ?`,
      )
      .all(exceptUser, limit) as { userId: number; name: string; path: string }[];
    return rows.map((r) => ({ userId: r.userId, name: r.name, path: JSON.parse(r.path) as number[] }));
  }

  excuseCredit(userId: number) {
    this.sql.prepare('UPDATE excuse_walks SET stopped = stopped + 1 WHERE user_id = ?').run(userId);
  }

  excuseStopped(userId: number): number {
    return (this.sql.prepare('SELECT stopped FROM excuse_walks WHERE user_id = ?').get(userId) as { stopped: number } | undefined)?.stopped ?? 0;
  }

  /** Removes someone from the circle (their history stays) or lets them back in. */
  setDisabled(userId: number, disabled: boolean) {
    this.tx(() => {
      this.sql.prepare('UPDATE users SET disabled_at = ? WHERE id = ? AND is_admin = 0').run(disabled ? Date.now() : null, userId);
      if (disabled) this.sql.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    });
  }

  /** The Long Innings is private: the host, and whoever the host lets in. */
  setInnings(userId: number, allowed: boolean) {
    this.sql.prepare('UPDATE users SET innings = ? WHERE id = ?').run(allowed ? 1 : 0, userId);
  }

  inningsAllowed(userId: number): boolean {
    return !!this.sql.prepare('SELECT 1 FROM users WHERE id = ? AND disabled_at IS NULL AND (is_admin = 1 OR innings = 1)').get(userId);
  }

  /** Every saved game, without the game itself; deleted ones for as long as they can come back. */
  inningsSaves(userId: number, now = Date.now()) {
    this.sql.prepare('DELETE FROM innings_saves WHERE deleted_at < ?').run(now - INNINGS_KEPT);
    return this.sql
      .prepare('SELECT id, slot, name, about, rev, saved_at AS at, deleted_at AS deleted FROM innings_saves WHERE user_id = ? ORDER BY deleted_at DESC, slot')
      .all(userId) as { id: number; slot: number; name: string; about: string; rev: number; at: number; deleted: number | null }[];
  }
  inningsStars(userId: number): Record<string, number> {
    return Object.fromEntries((this.sql.prepare('SELECT famous, stars FROM innings_stars WHERE user_id = ?').all(userId) as { famous: string; stars: number }[]).map((r) => [r.famous, r.stars]));
  }
  /** Keeps the best of what they've had. */
  addInningsStars(userId: number, famous: string, stars: number) {
    this.sql.prepare('INSERT INTO innings_stars (user_id, famous, stars) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET stars = max(stars, excluded.stars)').run(userId, famous, stars);
  }
  inningsSave(userId: number, slot: number): { id: number; rev: number; at: number; name: string; data: string } | null {
    return (this.sql.prepare('SELECT id, rev, saved_at AS at, name, data FROM innings_saves WHERE user_id = ? AND slot = ? AND deleted_at IS NULL').get(userId, slot) as { id: number; rev: number; at: number; name: string; data: string } | undefined) ?? null;
  }
  inningsDeleted(userId: number, id: number): { rev: number; at: number; name: string; data: string } | null {
    return (this.sql.prepare('SELECT rev, saved_at AS at, name, data FROM innings_saves WHERE user_id = ? AND id = ? AND deleted_at IS NOT NULL').get(userId, id) as { rev: number; at: number; name: string; data: string } | undefined) ?? null;
  }
  /** Writes a game down, unless another phone has got further since `base`. Returns the revision now held. */
  putInningsSave(userId: number, slot: number, s: { base: number; /** the game it should be: another may be in that slot by now */ id?: number; name: string; about: string; data: string }): { ok: boolean; rev: number; id?: number } {
    const now = this.sql.prepare('SELECT id, rev FROM innings_saves WHERE user_id = ? AND slot = ? AND deleted_at IS NULL').get(userId, slot) as { id: number; rev: number } | undefined;
    if ((now?.rev ?? 0) !== s.base || (s.id && s.id !== now?.id)) return { ok: false, rev: now?.rev ?? 0 };
    const rev = s.base + 1;
    if (now) this.sql.prepare('UPDATE innings_saves SET name = ?, about = ?, rev = ?, saved_at = ?, data = ? WHERE id = ?').run(s.name, s.about, rev, Date.now(), s.data, now.id);
    const id = now?.id ?? Number(this.sql.prepare('INSERT INTO innings_saves (user_id, slot, name, about, rev, saved_at, data) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, slot, s.name, s.about, rev, Date.now(), s.data).lastInsertRowid);
    return { ok: true, rev, id };
  }
  copyInningsSave(userId: number, from: number, to: number): boolean {
    if (from === to || this.inningsSave(userId, to)) return false;
    return Number(this.sql.prepare(`INSERT INTO innings_saves (user_id, slot, name, about, rev, saved_at, data)
      SELECT user_id, ?, substr(name, 1, 34) || ' copy', about, 1, ?, data FROM innings_saves WHERE user_id = ? AND slot = ? AND deleted_at IS NULL`).run(to, Date.now(), userId, from).changes) > 0;
  }
  renameInningsSave(userId: number, slot: number, name: string): boolean {
    return Number(this.sql.prepare('UPDATE innings_saves SET name = ? WHERE user_id = ? AND slot = ? AND deleted_at IS NULL').run(name, userId, slot).changes) > 0;
  }
  deleteInningsSave(userId: number, slot: number): boolean {
    return Number(this.sql.prepare('UPDATE innings_saves SET deleted_at = ? WHERE user_id = ? AND slot = ? AND deleted_at IS NULL').run(Date.now(), userId, slot).changes) > 0;
  }
  restoreInningsSave(userId: number, id: number, slot: number): boolean {
    if (this.inningsSave(userId, slot)) return false;
    return Number(this.sql.prepare('UPDATE innings_saves SET deleted_at = NULL, slot = ? WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL').run(slot, id, userId).changes) > 0;
  }

  // ---------- invites ----------

  private inviteRow(code: string) {
    return this.sql
      .prepare('SELECT code, created_by FROM invites WHERE code = ? AND uses_left > 0 AND expires_at > ?')
      .get(normCode(code), Date.now()) as { code: string; created_by: number } | undefined;
  }

  createInvite(adminId: number, note: string, uses = 1): { code: string; expiresAt: number } {
    const code = normCode(readable(8, []));
    const now = Date.now();
    const expiresAt = now + INVITE_DAYS * DAY;
    this.sql
      .prepare('INSERT INTO invites (code, created_by, note, created_at, expires_at, uses_left) VALUES (?, ?, ?, ?, ?, ?)')
      .run(code, adminId, note.slice(0, 40), now, expiresAt, Math.max(1, Math.min(10, uses)));
    return { code, expiresAt };
  }

  /** Who sent a still-valid invite, for the welcome screen. */
  inviteInfo(code: string): { invitedBy: string } | null {
    const r = this.sql
      .prepare(
        `SELECT u.name FROM invites i JOIN users u ON u.id = i.created_by
         WHERE i.code = ? AND i.uses_left > 0 AND i.expires_at > ?`,
      )
      .get(normCode(code), Date.now()) as { name: string } | undefined;
    return r ? { invitedBy: r.name } : null;
  }

  pendingInvites() {
    return this.sql
      .prepare('SELECT code, note, created_at AS createdAt, expires_at AS expiresAt, uses_left AS usesLeft FROM invites WHERE uses_left > 0 AND expires_at > ? ORDER BY created_at DESC')
      .all(Date.now());
  }

  revokeInvite(code: string) {
    this.sql.prepare('UPDATE invites SET uses_left = 0 WHERE code = ?').run(normCode(code));
  }

  // ---------- games ----------

  /** Saves a finished game. Room games between people also move their ratings. */
  saveGame(g: GameRecord): { id: number; ratings: Map<number, RatingChange> } {
    return this.tx(() => {
      const ratings = new Map<number, RatingChange>();
      const humans = g.standings.filter((s) => s.userId);
      if (g.roomCode && humans.length >= 2) {
        const getR = this.sql.prepare('SELECT rating FROM users WHERE id = ?');
        const ps = humans.map((s) => ({ userId: s.userId!, rank: s.rank, rating: (getR.get(s.userId!) as { rating: number }).rating }));
        const deltas = rateGame(ps);
        const upd = this.sql.prepare('UPDATE users SET rating = rating + ?, rated_games = rated_games + 1 WHERE id = ?');
        for (const p of ps) {
          const delta = deltas.get(p.userId) ?? 0;
          upd.run(delta, p.userId);
          ratings.set(p.userId, { before: p.rating, delta });
        }
      }
      const r = this.sql
        .prepare(
          'INSERT INTO games (mode, deck, modifiers, rounds, room_code, player_count, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(g.mode, g.deck, JSON.stringify(g.modifiers), g.rounds, g.roomCode, g.standings.length, g.startedAt, g.endedAt);
      const gameId = Number(r.lastInsertRowid);
      const ins = this.sql.prepare(
        'INSERT INTO game_players (game_id, user_id, name, bot, rank, score, best_streak, avg_reaction_ms, fastest_ms, wrong, rating_before, rating_delta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const s of g.standings) {
        const rc = s.userId ? ratings.get(s.userId) : undefined;
        ins.run(gameId, s.userId ?? null, s.name, s.bot ?? null, s.rank, s.score, s.bestStreak, s.avgReactionMs, s.fastestMs, s.wrong, rc?.before ?? null, rc?.delta ?? null);
      }
      // Flash rounds are played from memory: keep them out of the coach's speed picture.
      if (g.log?.length && !g.modifiers.flash) {
        const users = new Map(g.standings.filter((s) => s.userId).map((s) => [s.id, s.userId!]));
        const insR = this.sql.prepare(
          'INSERT INTO rounds (game_id, user_id, mode, deck, round, target, held, center, won, ms, wrong, size_rel, edge, symset) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        );
        for (const e of g.log) {
          const userId = users.get(e.playerId);
          if (!userId) continue;
          const f = roundFeatures(g.deck, g.seed, e.held, e.center, e.target);
          insR.run(gameId, userId, g.mode, g.deck, e.round, e.target, e.held, e.center, e.won ? 1 : 0, e.ms, JSON.stringify(e.wrong), f.sizeRel, f.edge, SYMBOL_SET);
        }
      }
      return { id: gameId, ratings };
    });
  }

  // ---------- the Daily Glint ----------

  /** Records that someone started today's deck. False if they already have. */
  dailyStart(userId: number, day: string): boolean {
    const r = this.sql.prepare('INSERT OR IGNORE INTO daily (user_id, day, started_at) VALUES (?, ?, ?)').run(userId, day, Date.now());
    return Number(r.changes) === 1;
  }

  /** Attaches the finished game to the day's attempt. False if there's no open attempt. */
  dailyFinish(userId: number, day: string, gameId: number, score: number, avgMs: number): boolean {
    const r = this.sql
      .prepare('UPDATE daily SET game_id = ?, score = ?, avg_ms = ? WHERE user_id = ? AND day = ? AND game_id IS NULL')
      .run(gameId, score, avgMs, userId, day);
    return Number(r.changes) === 1;
  }

  dailyOpen(userId: number, day: string): boolean {
    return !!this.sql.prepare('SELECT 1 FROM daily WHERE user_id = ? AND day = ? AND game_id IS NULL').get(userId, day);
  }

  daily(userId: number, day: string) {
    const mine = this.sql.prepare('SELECT score, avg_ms AS avgMs FROM daily WHERE user_id = ? AND day = ?').get(userId, day) as
      | { score: number | null; avgMs: number | null }
      | undefined;
    const board = this.sql
      .prepare(
        `SELECT u.name, d.score, d.avg_ms AS avgMs FROM daily d JOIN users u ON u.id = d.user_id
         WHERE d.day = ? AND u.disabled_at IS NULL
         ORDER BY d.score IS NULL, d.score DESC, d.avg_ms ASC`,
      )
      .all(day) as { name: string; score: number | null; avgMs: number | null }[];
    // Days in a row with a finished attempt, counting back from today (or yesterday, if today's not played yet).
    const days = (this.sql.prepare('SELECT day FROM daily WHERE user_id = ? ORDER BY day DESC LIMIT 400').all(userId) as { day: string }[]).map((r) => r.day);
    let streak = 0;
    let cursor = new Date(`${day}T00:00:00Z`).getTime();
    if (days[0] !== day) cursor -= DAY;
    for (const d of days) {
      if (d !== new Date(cursor).toISOString().slice(0, 10)) break;
      streak++;
      cursor -= DAY;
    }
    return { day, played: !!mine, score: mine?.score ?? null, avgMs: mine?.avgMs ?? null, board, streak };
  }

  /** Most recent rounds, oldest first, for coaching. */
  coachRows(userId: number, limit = 3000): RoundRow[] {
    const rows = this.sql
      .prepare(
        `SELECT game_id, mode, deck, target, won, ms, wrong, size_rel, edge, symset FROM rounds
         WHERE user_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(userId, limit) as { game_id: number; mode: string; deck: DeckId; target: number; won: number; ms: number; wrong: string; size_rel: number; edge: number; symset: number }[];
    return rows.reverse().map((r) => ({
      gameId: r.game_id, mode: r.mode, deck: r.deck, target: r.target, won: !!r.won, ms: r.ms,
      wrong: JSON.parse(r.wrong), sizeRel: r.size_rel, edge: r.edge, symset: r.symset,
    }));
  }

  /** Median time to find a match on a deck, from the last 200 rounds won, or null. */
  paceFor(userId: number, deck: DeckId): number | null {
    const ms = (this.sql
      .prepare('SELECT ms FROM rounds WHERE user_id = ? AND deck = ? AND won = 1 AND ms BETWEEN 150 AND 30000 ORDER BY id DESC LIMIT 200')
      .all(userId, deck) as { ms: number }[]).map((r) => r.ms).sort((a, b) => a - b);
    if (ms.length < 5) return null;
    return ms[ms.length >> 1];
  }

  profile(userId: number) {
    const totals = this.sql
      .prepare(
        `SELECT
           COUNT(*) AS games,
           SUM(CASE WHEN g.mode = 'rush' AND gp.rank = 1 AND g.player_count > 1 THEN 1 ELSE 0 END) AS wins,
           SUM(CASE WHEN g.mode = 'rush' AND g.player_count > 1 THEN 1 ELSE 0 END) AS rushGames,
           SUM(gp.score) AS matches,
           MAX(gp.best_streak) AS bestStreak,
           MIN(NULLIF(gp.fastest_ms, 0)) AS fastestMs,
           CAST(SUM(gp.avg_reaction_ms * gp.score) AS REAL) / NULLIF(SUM(CASE WHEN gp.avg_reaction_ms > 0 THEN gp.score END), 0) AS avgReactionMs
         FROM game_players gp JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? AND g.mode NOT IN ('training', 'hattrick', 'oddone', 'shrink')`,
      )
      .get(userId) as Record<string, number | null>;
    const training = (this.sql
      .prepare(`SELECT COUNT(*) AS n FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE gp.user_id = ? AND g.mode = 'training'`)
      .get(userId) as { n: number }).n;
    const sprintBest = this.sql
      .prepare(
        `SELECT g.deck AS deck, MAX(gp.score) AS best
         FROM game_players gp JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? AND g.mode = 'sprint' GROUP BY g.deck`,
      )
      .all(userId) as { deck: string; best: number }[];
    const recent = this.sql
      .prepare(
        `SELECT g.id, g.mode, g.deck, g.modifiers, g.player_count AS players, g.ended_at AS endedAt,
                gp.rank, gp.score, gp.best_streak AS bestStreak, gp.avg_reaction_ms AS avgReactionMs, gp.rating_delta AS ratingDelta,
                (SELECT GROUP_CONCAT(o.name, ', ') FROM game_players o WHERE o.game_id = g.id AND o.rowid != gp.rowid) AS opponents
         FROM game_players gp JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? ORDER BY g.ended_at DESC LIMIT 20`,
      )
      .all(userId) as Record<string, unknown>[];
    const rating = this.sql.prepare('SELECT rating, rated_games AS ratedGames FROM users WHERE id = ?').get(userId) as { rating: number; ratedGames: number };
    const sideBest = Object.fromEntries(
      (this.sql
        .prepare(
          `SELECT g.mode AS mode, MAX(gp.score) AS best FROM game_players gp JOIN games g ON g.id = gp.game_id
           WHERE gp.user_id = ? AND g.mode IN ('hattrick', 'oddone', 'shrink') GROUP BY g.mode`,
        )
        .all(userId) as { mode: string; best: number }[]).map((r) => [r.mode, r.best]),
    );
    return {
      rating: Math.round(rating.rating),
      ratedGames: rating.ratedGames,
      hattrickBest: sideBest.hattrick ?? 0,
      oddoneBest: sideBest.oddone ?? 0,
      shrinkBest: sideBest.shrink ?? 0,
      games: Number(totals.games ?? 0),
      rushGames: Number(totals.rushGames ?? 0),
      wins: Number(totals.wins ?? 0),
      matches: Number(totals.matches ?? 0),
      bestStreak: Number(totals.bestStreak ?? 0),
      fastestMs: Number(totals.fastestMs ?? 0),
      avgReactionMs: Math.round(Number(totals.avgReactionMs ?? 0)),
      trainingSessions: training,
      sprintBest: Object.fromEntries(sprintBest.map((r) => [r.deck, r.best])),
      recent: recent.map((r) => ({ ...r, modifiers: JSON.parse(String(r.modifiers)) })),
    };
  }

  leaderboard(deck: string) {
    const sprint = this.sql
      .prepare(
        `SELECT u.name, MAX(gp.score) AS score
         FROM game_players gp JOIN games g ON g.id = gp.game_id JOIN users u ON u.id = gp.user_id
         WHERE g.mode = 'sprint' AND g.deck = ? AND g.modifiers NOT LIKE '%"flash":true%' AND u.disabled_at IS NULL
         GROUP BY u.id ORDER BY score DESC LIMIT 10`,
      )
      .all(deck);
    const wins = this.sql
      .prepare(
        `SELECT u.name, SUM(CASE WHEN gp.rank = 1 THEN 1 ELSE 0 END) AS wins, COUNT(*) AS games
         FROM game_players gp JOIN games g ON g.id = gp.game_id JOIN users u ON u.id = gp.user_id
         WHERE g.mode = 'rush' AND g.room_code IS NOT NULL AND u.disabled_at IS NULL GROUP BY u.id HAVING wins > 0 ORDER BY wins DESC LIMIT 10`,
      )
      .all();
    const ratings = this.sql
      .prepare('SELECT name, ROUND(rating) AS rating, rated_games AS games FROM users WHERE rated_games > 0 AND disabled_at IS NULL ORDER BY rating DESC LIMIT 10')
      .all();
    const best = (mode: string) =>
      this.sql
        .prepare(
          `SELECT u.name, MAX(gp.score) AS score
           FROM game_players gp JOIN games g ON g.id = gp.game_id JOIN users u ON u.id = gp.user_id
           WHERE g.mode = ? AND g.deck = ? AND u.disabled_at IS NULL GROUP BY u.id ORDER BY score DESC LIMIT 10`,
        )
        .all(mode, deck);
    return { sprint, wins, ratings, hattrick: best('hattrick'), oddone: best('oddone'), shrink: best('shrink') };
  }

  // ---------- Case Closed? ----------

  caseProgress(userId: number, episode: string): unknown | null {
    const r = this.sql.prepare('SELECT state FROM case_progress WHERE user_id = ? AND episode = ?').get(userId, episode) as { state: string } | undefined;
    return r ? JSON.parse(r.state) : null;
  }

  saveCaseProgress(userId: number, episode: string, state: unknown) {
    this.sql
      .prepare(
        'INSERT INTO case_progress (user_id, episode, state, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, episode) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at',
      )
      .run(userId, episode, JSON.stringify(state), Date.now());
  }

  /** Who has solved an episode, and in how many tries, for the case board. */
  caseSolvers(episode: string) {
    return (this.sql
      .prepare(
        `SELECT u.name, c.state FROM case_progress c JOIN users u ON u.id = c.user_id
         WHERE c.episode = ? AND u.disabled_at IS NULL ORDER BY c.updated_at`,
      )
      .all(episode) as { name: string; state: string }[])
      .map((r) => ({ name: r.name, ...(JSON.parse(r.state) as { done?: number; solved?: boolean; tries?: number; stars?: number[] }) }))
      .map((r) => ({ name: r.name, done: r.done ?? 0, solved: !!r.solved, tries: r.tries ?? 0, stars: (r.stars ?? []).reduce((a, b) => a + b, 0) }));
  }

  /** Consistent copy of the database, safe while it's in use. */
  backup(file: string) {
    this.sql.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  }
}
