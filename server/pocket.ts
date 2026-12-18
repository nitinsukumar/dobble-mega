import type { FastifyInstance } from 'fastify';
import type { Db } from './db.ts';
import { loadPacks, type PackStore } from './pocket-content.ts';
import { dayOrdinal, isoOfOrdinal, replay, seasonDay, startOf, utcToday, won, type Difficulty, type Pack, type Tap } from '../shared/pocket.ts';
import type { ArchiveEntry, BoardView, DailyView, DictionaryView, PathEntry, PathView, Reveal, Season } from '../shared/pocket-api.ts';

/**
 * Pocket Letter API, under /pocket/api. The path (every daily-pool board, all open) is what the app plays; the dated daily routes remain. No sign-in: everything here is open.
 * Par, routes and opening counts stay on the server until a replay of the player's taps wins.
 * The day boundary is UTC; the season starts on PL_SEASON_START (or the first boot's date).
 */

export interface PocketOptions {
  /** the clock; tests move it */
  now?: () => number;
  /** first daily, YYYY-MM-DD in UTC (PL_SEASON_START); defaults to the date of the first boot */
  seasonStart?: string | null;
  /** tests pass a store instead of reading server/pocket-data */
  packs?: PackStore;
}

const TOTAL = 600;
const MAX_TAPS = 500;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

/** Fixed-window limiter, as in the other games. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; until: number }>();
  return (key: string) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.until < now) {
      hits.set(key, { n: 1, until: now + windowMs });
      if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
      return true;
    }
    return ++h.n <= max;
  };
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};

export function registerPocket(app: FastifyInstance, db: Db, opts: PocketOptions = {}): PackStore {
  const now = opts.now ?? Date.now;
  const store = opts.packs ?? loadPacks();

  db.sql.exec('CREATE TABLE IF NOT EXISTS pl_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  let configured = opts.seasonStart ?? process.env.PL_SEASON_START ?? null;
  if (configured) {
    try {
      dayOrdinal(configured);
    } catch {
      app.log.warn('pocket: ignoring malformed PL_SEASON_START');
      configured = null;
    }
  }
  let start: string;
  if (configured) {
    start = configured;
  } else {
    const row = db.sql.prepare("SELECT value FROM pl_meta WHERE key = 'season_start'").get() as { value: string } | undefined;
    start = row?.value ?? utcToday(now());
    if (!row) db.sql.prepare("INSERT INTO pl_meta (key, value) VALUES ('season_start', ?)").run(start);
  }
  const startOrd = dayOrdinal(start);
  const todayOrd = () => Math.floor(now() / 86_400_000);
  const revealLimit = limiter(300, 10 * 60_000);

  const dateOf = (index: number) => isoOfOrdinal(startOrd + index);
  const released = (index: number) => index >= 0 && index < TOTAL && startOrd + index <= todayOrd();
  const withDay = (pack: Pack, id: string): BoardView | undefined => {
    const v = store.view(pack, id);
    const f = store.find(pack, id);
    if (v && f?.kind === 'daily') return { ...v, day: f.index + 1, date: dateOf(f.index) };
    return v;
  };

  // The path: Easy, then Medium, then Hard, each in pack order, numbered 1..N. Never ordered by par.
  const paths = new WeakMap<Pack, PathEntry[]>();
  const pathOf = (pack: Pack): PathEntry[] => {
    let list = paths.get(pack);
    if (!list) {
      list = [];
      for (const d of DIFFICULTIES) {
        for (const p of pack.daily) {
          if (p.difficulty !== d || !store.view(pack, p.id)) continue;
          list.push({ id: p.id, n: list.length + 1, difficulty: d, theme: store.theme(pack, p.theme)?.name ?? p.theme });
        }
      }
      paths.set(pack, list);
    }
    return list;
  };

  app.register(
    async (api) => {
      api.setErrorHandler((err, _req, reply) => {
        if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
        const e = err as { statusCode?: number; message?: string };
        if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: e.message });
        app.log.error(err);
        return reply.code(500).send({ error: 'Something went wrong. Try again.' });
      });
      // No pack on disk: the server still boots, and every route says so.
      api.addHook('preHandler', async (_req, reply) => {
        if (!store.current) return reply.code(503).send({ error: 'no-content' });
      });
      const open = { config: { open: true } };
      const current = () => store.current!;

      api.get('/season', open, async (): Promise<Season> => {
        const day = seasonDay(start, now());
        return { version: current().version, start, today: utcToday(now()), day, total: TOTAL, status: day < 1 ? 'before' : day > TOTAL ? 'complete' : 'live' };
      });

      api.get<{ Querystring: { v?: string } }>('/dictionary', open, async (req, reply): Promise<DictionaryView> => {
        const pack = req.query.v === undefined ? current() : store.get(Number(req.query.v));
        if (!pack) return fail(404, 'No such dictionary version.');
        reply.header('Cache-Control', 'public, max-age=86400');
        return { version: pack.version, words: pack.dictionary };
      });

      api.get<{ Params: { id: string } }>('/examples/:id', open, async (req) => {
        const ex = store.example(current(), req.params.id);
        return ex ?? fail(404, 'No such example.');
      });

      api.get('/path', open, async (): Promise<PathView> => {
        const pack = current();
        return { version: pack.version, boards: pathOf(pack) };
      });

      api.get<{ Params: { id: string }; Querystring: { v?: string } }>('/board/:id', open, async (req): Promise<BoardView> => {
        const pack = req.query.v === undefined ? current() : store.get(Number(req.query.v));
        const found = pack && ID_RE.test(req.params.id) ? store.find(pack, req.params.id) : undefined;
        const view = pack && found?.kind === 'daily' ? store.view(pack, found.puzzle.id) : undefined;
        const at = pack && view ? pathOf(pack).find((e) => e.id === view.id) : undefined;
        if (!view || !at) return fail(404, 'No such puzzle.');
        return { ...view, n: at.n };
      });

      api.get('/daily', open, async (): Promise<DailyView> => {
        const day = seasonDay(start, now());
        if (day < 1) return { status: 'before', start };
        if (day > TOTAL) return { status: 'complete' };
        const pack = current();
        return withDay(pack, pack.daily[day - 1].id) ?? fail(503, 'no-content');
      });

      api.get<{ Params: { date: string }; Querystring: { v?: string } }>('/daily/:date', open, async (req) => {
        let ord: number;
        try {
          ord = dayOrdinal(req.params.date);
        } catch {
          return fail(404, 'No such day.');
        }
        const index = ord - startOrd;
        if (!released(index)) return fail(404, 'No such day.');
        const pack = req.query.v === undefined ? current() : store.get(Number(req.query.v));
        const id = pack?.daily[index]?.id;
        return (pack && id && withDay(pack, id)) || fail(404, 'No such day.');
      });

      api.get<{ Querystring: { difficulty?: string } }>('/archive', open, async (req): Promise<ArchiveEntry[]> => {
        const want = req.query.difficulty;
        if (want !== undefined && !DIFFICULTIES.includes(want as Difficulty)) return fail(400, 'Unknown difficulty.');
        const pack = current();
        const out: ArchiveEntry[] = [];
        for (let i = Math.min(pack.daily.length, TOTAL) - 1; i >= 0; i--) {
          const p = pack.daily[i];
          if (!released(i) || !p.difficulty || (want && p.difficulty !== want)) continue;
          out.push({ id: p.id, day: i + 1, date: dateOf(i), difficulty: p.difficulty, theme: store.theme(pack, p.theme)?.name ?? p.theme });
        }
        return out;
      });

      api.post<{ Body: { id?: unknown; version?: unknown; taps?: unknown } }>('/reveal', open, async (req, reply): Promise<Reveal> => {
        if (!revealLimit(req.ip)) return fail(429, 'Too many tries. Wait a few minutes.');
        const { id, version, taps } = req.body ?? {};
        const isTap = (t: unknown): t is Tap => typeof t === 'object' && t !== null && Number.isInteger((t as Tap).row) && Number.isInteger((t as Tap).col);
        if (typeof id !== 'string' || !ID_RE.test(id) || typeof version !== 'number' || !Array.isArray(taps) || taps.length > MAX_TAPS || !taps.every(isTap)) {
          return fail(400, 'Send { id, version, taps } with at most 500 taps.');
        }
        const notSolved = () => reply.code(403).send({ error: 'not-solved' }) as never;
        const pack = store.get(version);
        const found = pack && store.find(pack, id);
        if (!pack || !found || !store.view(pack, id)) return notSolved();
        if (found.kind === 'duel') return notSolved();
        const accepted = new Set(store.theme(pack, found.puzzle.theme)?.accepted);
        const end = replay(startOf(found.puzzle), taps.map((t) => ({ row: t.row, col: t.col })), store.lexicon(pack));
        if (!end || !won(end.state, (w) => accepted.has(w))) return notSolved();
        const p = found.puzzle;
        const out: Reveal = { id: p.id, version: pack.version, par: p.par, solution: p.solution, accepted: [...accepted], yourSwaps: taps.length, best: taps.length === p.par };
        if (p.legalOpenings !== undefined) out.legalOpenings = p.legalOpenings;
        if (p.optimalOpenings !== undefined) out.optimalOpenings = p.optimalOpenings;
        return out;
      });
    },
    { prefix: '/pocket/api' },
  );

  return store;
}
