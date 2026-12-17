import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Standing } from '../shared/game.ts';

export interface User {
  id: number;
  name: string;
  createdAt: number;
}

export interface GameRecord {
  mode: string;
  deck: string;
  modifiers: { mono: boolean; spin: boolean };
  rounds: number;
  roomCode: string | null;
  startedAt: number;
  endedAt: number;
  standings: Standing[];
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(24).toString('base64url');

/** Readable code for signing in on another device, e.g. K7QM-2XRT-9PLA. */
export function newRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  let s = '';
  for (let i = 0; i < 12; i++) {
    s += alphabet[bytes[i] % alphabet.length];
    if (i === 3 || i === 7) s += '-';
  }
  return s;
}
const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

export const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,18}[\p{L}\p{N}]$/u;

export class Db {
  readonly sql: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.sql = new DatabaseSync(file);
    this.sql.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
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
      CREATE INDEX IF NOT EXISTS game_players_user ON game_players(user_id);
    `);
  }

  createUser(name: string): { user: User; token: string; recoveryCode: string } | null {
    const token = newToken();
    const recoveryCode = newRecoveryCode();
    try {
      const now = Date.now();
      const r = this.sql
        .prepare('INSERT INTO users (name, token_hash, recovery_hash, created_at, last_seen) VALUES (?, ?, ?, ?, ?)')
        .run(name, hash(token), hash(normCode(recoveryCode)), now, now);
      return { user: { id: Number(r.lastInsertRowid), name, createdAt: now }, token, recoveryCode };
    } catch (e) {
      if (String(e).includes('UNIQUE')) return null;
      throw e;
    }
  }

  /** Creates the user if missing, with a known recovery code. Returns true if created. */
  seedUser(name: string, recoveryCode: string): boolean {
    if (normCode(recoveryCode).length < 8) throw new Error('Seed recovery code is too short');
    const exists = this.sql.prepare('SELECT id FROM users WHERE name = ?').get(name);
    if (exists) return false;
    this.sql
      .prepare('INSERT INTO users (name, token_hash, recovery_hash, created_at) VALUES (?, NULL, ?, ?)')
      .run(name, hash(normCode(recoveryCode)), Date.now());
    return true;
  }

  userByToken(token: string | undefined): User | null {
    if (!token) return null;
    const row = this.sql.prepare('SELECT id, name, created_at FROM users WHERE token_hash = ?').get(hash(token)) as
      | { id: number; name: string; created_at: number }
      | undefined;
    if (!row) return null;
    this.sql.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(Date.now(), row.id);
    return { id: row.id, name: row.name, createdAt: row.created_at };
  }

  /** Signs in on a new device: checks the recovery code and issues a new token. */
  signIn(name: string, recoveryCode: string): { user: User; token: string } | null {
    const row = this.sql.prepare('SELECT id, name, created_at, recovery_hash FROM users WHERE name = ?').get(name) as
      | { id: number; name: string; created_at: number; recovery_hash: string }
      | undefined;
    const code = normCode(recoveryCode);
    if (!row || code.length < 8 || row.recovery_hash !== hash(code)) return null;
    const token = newToken();
    this.sql.prepare('UPDATE users SET token_hash = ?, last_seen = ? WHERE id = ?').run(hash(token), Date.now(), row.id);
    return { user: { id: row.id, name: row.name, createdAt: row.created_at }, token };
  }

  userByName(name: string): User | null {
    const row = this.sql.prepare('SELECT id, name, created_at FROM users WHERE name = ?').get(name) as
      | { id: number; name: string; created_at: number }
      | undefined;
    return row ? { id: row.id, name: row.name, createdAt: row.created_at } : null;
  }

  nameTaken(name: string): boolean {
    return !!this.sql.prepare('SELECT 1 FROM users WHERE name = ?').get(name);
  }

  saveGame(g: GameRecord): number {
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
    return gameId;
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
         WHERE gp.user_id = ?`,
      )
      .get(userId) as Record<string, number | null>;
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
      sprintBest: Object.fromEntries(sprintBest.map((r) => [r.deck, r.best])),
      recent: recent.map((r) => ({ ...r, modifiers: JSON.parse(String(r.modifiers)) })),
    };
  }

  leaderboard(deck: string) {
    const sprint = this.sql
      .prepare(
        `SELECT u.name, MAX(gp.score) AS score
         FROM game_players gp JOIN games g ON g.id = gp.game_id JOIN users u ON u.id = gp.user_id
         WHERE g.mode = 'sprint' AND g.deck = ? GROUP BY u.id ORDER BY score DESC LIMIT 10`,
      )
      .all(deck);
    const wins = this.sql
      .prepare(
        `SELECT u.name, SUM(CASE WHEN gp.rank = 1 THEN 1 ELSE 0 END) AS wins, COUNT(*) AS games
         FROM game_players gp JOIN games g ON g.id = gp.game_id JOIN users u ON u.id = gp.user_id
         WHERE g.mode = 'rush' AND g.room_code IS NOT NULL GROUP BY u.id HAVING wins > 0 ORDER BY wins DESC LIMIT 10`,
      )
      .all();
    return { sprint, wins };
  }
}
