import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Standing, RoundEntry } from '../shared/game.ts';
import type { DeckId } from '../shared/deck.ts';
import { roundFeatures, type RoundRow } from '../shared/coach.ts';

export interface User {
  id: number;
  name: string;
  createdAt: number;
  isAdmin: boolean;
}

export interface GameRecord {
  mode: string;
  deck: DeckId;
  modifiers: { mono: boolean; spin: boolean };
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

  userByName(name: string): User | null {
    const row = this.sql.prepare('SELECT id, name, created_at, is_admin FROM users WHERE name = ? AND disabled_at IS NULL').get(name) as
      | UserRow
      | undefined;
    return row ? toUser(row) : null;
  }

  nameTaken(name: string): boolean {
    return !!this.sql.prepare('SELECT 1 FROM users WHERE name = ?').get(name);
  }

  members() {
    return this.sql
      .prepare(
        `SELECT u.id, u.name, u.created_at AS createdAt, u.last_seen AS lastSeen, u.is_admin AS isAdmin,
                u.disabled_at AS disabledAt, i.name AS invitedBy,
                (SELECT COUNT(*) FROM game_players gp WHERE gp.user_id = u.id) AS games
         FROM users u LEFT JOIN users i ON i.id = u.invited_by
         ORDER BY u.disabled_at IS NOT NULL, u.last_seen DESC`,
      )
      .all()
      .map((r) => ({ ...r, isAdmin: !!r.isAdmin, disabled: r.disabledAt !== null }));
  }

  /** Removes someone from the circle (their history stays) or lets them back in. */
  setDisabled(userId: number, disabled: boolean) {
    this.tx(() => {
      this.sql.prepare('UPDATE users SET disabled_at = ? WHERE id = ? AND is_admin = 0').run(disabled ? Date.now() : null, userId);
      if (disabled) this.sql.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    });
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

  saveGame(g: GameRecord): number {
    return this.tx(() => {
      const r = this.sql
        .prepare(
          'INSERT INTO games (mode, deck, modifiers, rounds, room_code, player_count, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(g.mode, g.deck, JSON.stringify(g.modifiers), g.rounds, g.roomCode, g.standings.length, g.startedAt, g.endedAt);
      const gameId = Number(r.lastInsertRowid);
      const ins = this.sql.prepare(
        'INSERT INTO game_players (game_id, user_id, name, bot, rank, score, best_streak, avg_reaction_ms, fastest_ms, wrong) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const s of g.standings) {
        ins.run(gameId, s.userId ?? null, s.name, s.bot ?? null, s.rank, s.score, s.bestStreak, s.avgReactionMs, s.fastestMs, s.wrong);
      }
      if (g.log?.length) {
        const users = new Map(g.standings.filter((s) => s.userId).map((s) => [s.id, s.userId!]));
        const insR = this.sql.prepare(
          'INSERT INTO rounds (game_id, user_id, mode, deck, round, target, held, center, won, ms, wrong, size_rel, edge) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        );
        for (const e of g.log) {
          const userId = users.get(e.playerId);
          if (!userId) continue;
          const f = roundFeatures(g.deck, g.seed, e.held, e.center, e.target);
          insR.run(gameId, userId, g.mode, g.deck, e.round, e.target, e.held, e.center, e.won ? 1 : 0, e.ms, JSON.stringify(e.wrong), f.sizeRel, f.edge);
        }
      }
      return gameId;
    });
  }

  /** Most recent rounds, oldest first, for coaching. */
  coachRows(userId: number, limit = 3000): RoundRow[] {
    const rows = this.sql
      .prepare(
        `SELECT game_id, mode, deck, target, won, ms, wrong, size_rel, edge FROM rounds
         WHERE user_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(userId, limit) as { game_id: number; mode: string; deck: DeckId; target: number; won: number; ms: number; wrong: string; size_rel: number; edge: number }[];
    return rows.reverse().map((r) => ({
      gameId: r.game_id, mode: r.mode, deck: r.deck, target: r.target, won: !!r.won, ms: r.ms,
      wrong: JSON.parse(r.wrong), sizeRel: r.size_rel, edge: r.edge,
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
         WHERE gp.user_id = ? AND g.mode != 'training'`,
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
                gp.rank, gp.score, gp.best_streak AS bestStreak, gp.avg_reaction_ms AS avgReactionMs,
                (SELECT GROUP_CONCAT(o.name, ', ') FROM game_players o WHERE o.game_id = g.id AND o.rowid != gp.rowid) AS opponents
         FROM game_players gp JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? ORDER BY g.ended_at DESC LIMIT 20`,
      )
      .all(userId) as Record<string, unknown>[];
    return {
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
         WHERE g.mode = 'sprint' AND g.deck = ? AND u.disabled_at IS NULL GROUP BY u.id ORDER BY score DESC LIMIT 10`,
      )
      .all(deck);
    const wins = this.sql
      .prepare(
        `SELECT u.name, SUM(CASE WHEN gp.rank = 1 THEN 1 ELSE 0 END) AS wins, COUNT(*) AS games
         FROM game_players gp JOIN games g ON g.id = gp.game_id JOIN users u ON u.id = gp.user_id
         WHERE g.mode = 'rush' AND g.room_code IS NOT NULL AND u.disabled_at IS NULL GROUP BY u.id HAVING wins > 0 ORDER BY wins DESC LIMIT 10`,
      )
      .all();
    return { sprint, wins };
  }

  /** Consistent copy of the database, safe while it's in use. */
  backup(file: string) {
    this.sql.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  }
}
