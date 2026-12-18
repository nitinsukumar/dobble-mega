import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { board, publishProblems, type Board, type Pack, type Phrase, type Puzzle } from '../shared/handoff.ts';

/**
 * Word Handoff puzzle content: one import format (the pack's combined JSON),
 * imported once into versioned rows, then served only from the database.
 * The pack lives in server/handoff-data, which stays out of the public repo.
 */

export const PACK_FILE = resolve(import.meta.dirname, 'handoff-data', 'Word_Handoff_100.json');
export const PACK_FORMAT = 'word-handoff/1';

export interface ImportReport {
  catalogVersion: string;
  /** true when this catalog version was already in the database */
  skipped: boolean;
  imported: number;
  alreadyThere: number;
  rejected: { id: string; problems: string[] }[];
  phrases: number;
}

/** Publish checks are pure, so a board seen before in this process isn't re-solved (tests build many servers). */
const checked = new Map<string, string[]>();
const problemsOf = (p: Puzzle, lexicon: Map<string, Phrase>, hash: string) => {
  const key = `${hash}:${p.id}@${p.version}`;
  let out = checked.get(key);
  if (!out) checked.set(key, (out = publishProblems(p, lexicon)));
  return out;
};

function tx<T>(sql: DatabaseSync, fn: () => T): T {
  sql.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    sql.exec('COMMIT');
    return out;
  } catch (e) {
    sql.exec('ROLLBACK');
    throw e;
  }
}

export function readPack(file = PACK_FILE): { pack: Pack; hash: string } | null {
  if (!existsSync(file)) return null;
  const raw = readFileSync(file);
  return { pack: JSON.parse(raw.toString('utf8')) as Pack, hash: createHash('sha256').update(raw).digest('hex') };
}

/**
 * Imports a combined pack. Each (puzzle id, version) is stored once; a pack
 * already imported is skipped, and so is any puzzle that fails the publish
 * checks (zero or several routes, no wrong turn, missing phrases).
 */
export function importPack(sql: DatabaseSync, pack: Pack, hash: string, now = Date.now()): ImportReport {
  if (pack.format !== PACK_FORMAT || !Array.isArray(pack.puzzles) || !Array.isArray(pack.phraseLexicon)) {
    throw new Error(`Not a ${PACK_FORMAT} pack`);
  }
  const report: ImportReport = { catalogVersion: pack.catalogVersion, skipped: false, imported: 0, alreadyThere: 0, rejected: [], phrases: 0 };
  const done = sql.prepare('SELECT 1 FROM wh_imports WHERE catalog_version = ?').get(pack.catalogVersion);
  if (done) return { ...report, skipped: true };
  const lexicon = new Map<string, Phrase>(pack.phraseLexicon.map((p) => [p.id, p]));
  if (lexicon.size !== pack.phraseLexicon.length) throw new Error('The phrase lexicon repeats an id');
  const seen = new Set<string>();
  return tx(sql, () => {
    const putPhrase = sql.prepare('INSERT INTO wh_phrases (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
    for (const p of pack.phraseLexicon) {
      putPhrase.run(p.id, JSON.stringify(p));
      report.phrases++;
    }
    const has = sql.prepare('SELECT 1 FROM wh_puzzles WHERE id = ? AND version = ?');
    const put = sql.prepare('INSERT INTO wh_puzzles (id, version, difficulty, pool, day, slot, data, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const p of pack.puzzles) {
      const key = `${p.id}@${p.version}`;
      if (seen.has(key)) throw new Error(`The pack lists ${key} twice`);
      seen.add(key);
      if (has.get(p.id, p.version)) {
        report.alreadyThere++;
        continue;
      }
      const problems = hash === 'test' ? publishProblems(p, lexicon) : problemsOf(p, lexicon, hash);
      if (problems.length) {
        report.rejected.push({ id: p.id, problems });
        continue;
      }
      put.run(p.id, p.version, p.difficulty, p.allocation.pool, p.allocation.day ?? null, p.allocation.slot ?? null, JSON.stringify(p), now);
      report.imported++;
    }
    sql.prepare('INSERT INTO wh_imports (catalog_version, file_hash, puzzles, imported_at) VALUES (?, ?, ?, ?)').run(pack.catalogVersion, hash, report.imported, now);
    return report;
  });
}

/** Everything the game needs at runtime, from the database only. */
export class Content {
  /** latest version of each puzzle */
  readonly latest = new Map<string, Board>();
  /** every imported version, for runs pinned to an older one: "id@version" */
  readonly versions = new Map<string, Board>();
  readonly phrases = new Map<string, Phrase>();
  /** daily slots: day number → [slot 1, slot 2, slot 3] puzzle ids */
  readonly schedule = new Map<number, string[]>();
  scheduleDays = 0;

  constructor(sql: DatabaseSync) {
    const rows = sql.prepare('SELECT id, version, data FROM wh_puzzles ORDER BY id, version').all() as { id: string; version: number; data: string }[];
    for (const r of rows) {
      const b = board(JSON.parse(r.data) as Puzzle);
      this.versions.set(`${r.id}@${r.version}`, b);
      this.latest.set(r.id, b);
    }
    for (const r of sql.prepare('SELECT data FROM wh_phrases').all() as { data: string }[]) {
      const p = JSON.parse(r.data) as Phrase;
      this.phrases.set(p.id, p);
    }
    for (const b of this.latest.values()) {
      const a = b.puzzle.allocation;
      if (a.pool !== 'daily' || !a.day || !a.slot) continue;
      const slots = this.schedule.get(a.day) ?? [];
      slots[a.slot - 1] = b.puzzle.id;
      this.schedule.set(a.day, slots);
      this.scheduleDays = Math.max(this.scheduleDays, a.day);
    }
  }

  get size() {
    return this.latest.size;
  }

  pinned(id: string, version: number): Board | undefined {
    return this.versions.get(`${id}@${version}`);
  }

  /** The pack, rebuilt from what was imported, for the supplied validator. */
  exportPack(catalogVersion = 'export'): Pack {
    const puzzles = [...this.latest.values()].map((b) => b.puzzle);
    const used = new Set(puzzles.flatMap((p) => p.phraseIds));
    return {
      format: PACK_FORMAT,
      catalogVersion,
      phraseLexicon: [...this.phrases.values()].filter((p) => used.has(p.id)).sort((a, b) => a.id.localeCompare(b.id)),
      puzzles,
    };
  }
}
