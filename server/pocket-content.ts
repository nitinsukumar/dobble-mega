import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fitHash, normalizePack, validatePack, type Lexicon, type Pack, type Puzzle, type Theme } from '../shared/pocket.ts';
import type { BoardKind, BoardView, ExampleView } from '../shared/pocket-api.ts';

/**
 * Pocket Letter content: every pack version found in server/pocket-data (kept out of the
 * public repo). The highest version is current; older ones stay available to finish pinned games.
 */

export const PACK_DIR = resolve(import.meta.dirname, 'pocket-data');

export interface Found { puzzle: Puzzle; kind: BoardKind; /** 0-based index in `daily` */ index: number }

export interface PackStore {
  readonly current: Pack | null;
  get(version: number): Pack | undefined;
  theme(pack: Pack, id: string): Theme | undefined;
  lexicon(pack: Pack): Lexicon;
  /** examples, then daily, then duels */
  find(pack: Pack, id: string): Found | undefined;
  /** BoardView without day/date (the season start is not the store's business); undefined if the board failed its hash check */
  view(pack: Pack, id: string): BoardView | undefined;
  example(pack: Pack, id: string): ExampleView | undefined;
}

interface Loaded {
  pack: Pack;
  lexicon: Set<string>;
  themes: Map<string, Theme>;
  boards: Map<string, Found>;
  views: Map<string, BoardView>;
}

/** Validation replays the opening-count search (about 0.25 s a pack), so each file's content is checked once per process. */
const checked = new Map<string, Loaded | null>();

function index(pack: Pack): Loaded {
  const lexicon = new Set(pack.dictionary);
  const themes = new Map(pack.themes.map((t) => [t.id, t]));
  const boards = new Map<string, Found>();
  const put = (list: Puzzle[], kind: BoardKind) => list.forEach((puzzle, i) => boards.set(puzzle.id, { puzzle, kind, index: i }));
  put(pack.examples, 'example');
  put(pack.daily, 'daily');
  put(pack.duels, 'duel');
  const views = new Map<string, BoardView>();
  const accepted = new Map<string, Set<string>>(pack.themes.map((t) => [t.id, new Set(t.accepted)]));
  for (const { puzzle, kind } of boards.values()) {
    const theme = themes.get(puzzle.theme)!;
    const salt = `${pack.version}:${puzzle.id}`;
    const yes = accepted.get(theme.id)!;
    const hashes = [...yes].map((w) => fitHash(salt, w)).sort();
    const taken = new Set(hashes);
    const clash = pack.dictionary.find((w) => !yes.has(w) && taken.has(fitHash(salt, w)));
    if (clash) {
      console.error(`pocket: ${puzzle.id} (v${pack.version}) skipped: a non-accepted word shares a fit hash`);
      continue;
    }
    const view: BoardView = {
      id: puzzle.id, version: pack.version, kind, theme: { id: theme.id, name: theme.name, clue: theme.clue },
      words: [...puzzle.words], pocket: puzzle.pocket, fit: { salt, hashes },
    };
    if (kind === 'daily') view.difficulty = puzzle.difficulty;
    views.set(puzzle.id, view);
  }
  return { pack, lexicon, themes, boards, views };
}

function loadFile(file: string): Loaded | null {
  const raw = readFileSync(file);
  const hash = createHash('sha256').update(raw).digest('hex');
  if (checked.has(hash)) return checked.get(hash)!;
  let out: Loaded | null = null;
  try {
    const json = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
    if (json && typeof json === 'object' && 'version' in json && 'dictionary' in json && 'daily' in json) {
      const pack = normalizePack(json);
      const problems = validatePack(pack);
      if (problems.length) console.error(`pocket: ${file} skipped: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? ` (+${problems.length - 5} more)` : ''}`);
      else out = index(pack);
    }
  } catch (e) {
    console.error(`pocket: ${file} skipped: ${(e as Error).message}`);
  }
  checked.set(hash, out);
  return out;
}

export function makeStore(loaded: Loaded[]): PackStore {
  const byVersion = new Map<number, Loaded>();
  for (const l of loaded) byVersion.set(l.pack.version, l);
  const top = Math.max(-1, ...byVersion.keys());
  const of = (pack: Pack) => byVersion.get(pack.version)!;
  return {
    current: byVersion.get(top)?.pack ?? null,
    get: (version) => byVersion.get(version)?.pack,
    theme: (pack, id) => of(pack).themes.get(id),
    lexicon: (pack) => of(pack).lexicon,
    find: (pack, id) => of(pack).boards.get(id),
    view: (pack, id) => of(pack).views.get(id),
    example(pack, id) {
      const f = of(pack).boards.get(id);
      const v = of(pack).views.get(id);
      return f && v && f.kind === 'example' ? { ...v, par: f.puzzle.par, solution: f.puzzle.solution } : undefined;
    },
  };
}

/** Reads, normalizes and validates every pack in the folder; a bad pack is logged and skipped. A missing folder gives an empty store. */
export function loadPacks(dir = PACK_DIR): PackStore {
  const loaded: Loaded[] = [];
  if (existsSync(dir)) {
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
      const l = loadFile(resolve(dir, name));
      if (l) loaded.push(l);
    }
  }
  return makeStore(loaded);
}
