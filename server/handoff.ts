import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import type { Db, User } from './db.ts';
import { Content, importPack, readPack } from './handoff-content.ts';
import {
  LINKS, addDays, dayEnds, daysBetween, deadEnd, isDay, istDay, leftOf, offRoute, phrasesFor, ranks, score, submit, weekStart,
  type Board, type Difficulty, type Pack, type RunState, type Score,
} from '../shared/handoff.ts';
import type {
  BoardRow, CatalogEntry, CheckResult, DuelView, PhraseInfo, PuzzleInfo, Results, RunSummary, RunView, Today,
} from '../shared/handoff-api.ts';

/**
 * Word Handoff API, under /handoff/api. Same accounts and sessions as the
 * other games. Ranked runs, duels, boards and friends need a signed-in player;
 * guests can practise Catalog puzzles with a random key kept on their device.
 *
 * Boards, solutions, dead ends and the phrase table never leave the server
 * before a run is finished. Today's and future dailies are never served as
 * practice, and future dailies are not listed at all.
 */

export interface HandoffOptions {
  /** the clock; tests move it */
  now?: () => number;
  /** first daily, YYYY-MM-DD in India time (WH_LAUNCH_DATE) */
  launchDate?: string | null;
  /** tests pass a pack instead of reading server/handoff-data */
  pack?: Pack | null;
}

const DUEL_MS = 24 * 3_600_000;
const GUEST_RE = /^[A-Za-z0-9_-]{16,64}$/;
const SUB_RE = /^[A-Za-z0-9_-]{6,64}$/;
export const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

interface RunRow {
  id: number;
  owner: string;
  user_id: number | null;
  puzzle_id: string;
  puzzle_version: number;
  difficulty: Difficulty;
  kind: 'daily' | 'practice' | 'duel';
  day: string | null;
  duel_id: string | null;
  ranked: number;
  status: 'playing' | 'done' | 'abandoned';
  path: string;
  attempts: number;
  rewinds: number;
  hints: number;
  revealed: number;
  /** 0 hidden, 1 shown for free, 2 shown in ranked play (+15 s) */
  bank_shown: number;
  revision: number;
  started_at: number;
  finished_at: number | null;
  elapsed_ms: number | null;
  adjusted: number | null;
}

interface DuelRow {
  id: string;
  difficulty: Difficulty;
  creator_id: number;
  opponent_id: number | null;
  puzzle_id: string | null;
  puzzle_version: number | null;
  created_at: number;
  expires_at: number;
  rematch_of: string | null;
  rematch_id: string | null;
}

type Who = { owner: string; user: User | null };

class HttpError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, message: string, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.body = body;
  }
}
const fail = (status: number, message: string, body: Record<string, unknown> = {}): never => {
  throw new HttpError(status, message, body);
};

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

const code = (len = 8) => [...randomBytes(len)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
const other = (d: Difficulty): Difficulty => (d === 'Normal' ? 'Hard' : 'Normal');
const isDifficulty = (v: unknown): v is Difficulty => v === 'Normal' || v === 'Hard';

export function registerHandoff(app: FastifyInstance, db: Db, opts: HandoffOptions = {}) {
  const sql = db.sql;
  const now = opts.now ?? Date.now;

  // ---------- content: imported once, then served from the database ----------
  const supplied = opts.pack !== undefined ? (opts.pack ? { pack: opts.pack, hash: 'test' } : null) : readPack();
  if (supplied) {
    const r = importPack(sql, supplied.pack, supplied.hash, now());
    if (!r.skipped) app.log.info({ imported: r.imported, rejected: r.rejected, already: r.alreadyThere }, 'Word Handoff pack imported');
    for (const x of r.rejected) app.log.warn({ puzzle: x.id, problems: x.problems }, 'Word Handoff puzzle rejected');
  }
  const content = new Content(sql);

  const meta = (key: string) => (sql.prepare('SELECT value FROM wh_meta WHERE key = ?').get(key) as { value: string } | undefined)?.value;
  // The launch date: from the environment, or fixed the first time the server starts, so day 1 is playable at once.
  let launch = opts.launchDate ?? process.env.WH_LAUNCH_DATE?.trim() ?? null;
  if (launch && !isDay(launch)) throw new Error(`WH_LAUNCH_DATE must be YYYY-MM-DD, got "${launch}"`);
  if (!launch) {
    launch = meta('launch') ?? istDay(now());
    sql.prepare('INSERT OR IGNORE INTO wh_meta (key, value) VALUES (?, ?)').run('launch', launch);
  }
  const LAUNCH = launch;

  const today = () => istDay(now());
  const dateOfDay = (n: number) => addDays(LAUNCH, n - 1);
  const dayNumber = (date: string) => daysBetween(LAUNCH, date) + 1;
  const dailyDate = (b: Board) => (b.puzzle.allocation.pool === 'daily' && b.puzzle.allocation.day ? dateOfDay(b.puzzle.allocation.day) : null);
  /** catalog: open for practice; today: ranked only; future: hidden */
  const visibility = (b: Board): 'catalog' | 'today' | 'future' => {
    const d = dailyDate(b);
    if (!d) return 'catalog';
    const t = today();
    return d < t ? 'catalog' : d === t ? 'today' : 'future';
  };
  const tutorialId = [...content.latest.values()]
    .filter((b) => b.puzzle.allocation.pool === 'catalog' && b.puzzle.difficulty === 'Normal')
    .map((b) => b.puzzle.id)
    .sort()[0] ?? null;

  const display = (id: string) => content.phrases.get(id)?.display ?? id.replace('/', ' ');
  const phraseInfo = (id: string): PhraseInfo => {
    const p = content.phrases.get(id);
    return { id, display: display(id), sense: p?.sense ?? '', publisher: p?.source.publisher ?? '', url: p?.source.url ?? '' };
  };

  // ---------- runs ----------

  const runById = (id: number) => sql.prepare('SELECT * FROM wh_runs WHERE id = ?').get(id) as RunRow | undefined;
  const boardOf = (r: RunRow) => content.pinned(r.puzzle_id, r.puzzle_version) ?? fail(410, 'This puzzle is no longer available.');
  const stateOf = (r: RunRow): RunState => ({ path: JSON.parse(r.path), attempts: r.attempts, rewinds: r.rewinds, done: r.status === 'done' });

  /** A ranked daily left unfinished at midnight carries on as practice. */
  function settle(r: RunRow): RunRow {
    if (r.kind === 'daily' && r.ranked && r.status === 'playing' && r.day !== today()) {
      sql.prepare('UPDATE wh_runs SET ranked = 0 WHERE id = ?').run(r.id);
      return { ...r, ranked: 0 };
    }
    return r;
  }

  /** Hints, side feedback and Show solution: unranked, not a duel, and the puzzle is in the Catalog. */
  const practiceMode = (r: RunRow) => !r.ranked && r.kind !== 'duel' && visibility(boardOf(r)) === 'catalog';

  const scoreOf = (r: RunRow, b: Board): Score | null =>
    r.status === 'done' && r.elapsed_ms !== null ? score(r.elapsed_ms, r.attempts, b.links, r.bank_shown === 2) : null;

  function view(r: RunRow): RunView {
    const b = boardOf(r);
    const s = stateOf(r);
    const rows = s.path.map((word, i) => {
      const left = leftOf(b, s.path, i);
      const [a, c] = phrasesFor(b, i, left, word);
      return { left, word, right: b.puzzle.rightClues[i], phrases: [display(a), display(c)] as [string, string] };
    });
    return {
      id: r.id,
      puzzleId: r.puzzle_id,
      kind: r.kind,
      difficulty: b.puzzle.difficulty,
      links: b.links,
      ranked: !!r.ranked,
      status: r.status,
      day: r.day,
      duelId: r.duel_id,
      startWord: b.puzzle.startWord,
      rightClues: b.puzzle.rightClues,
      wordBank: r.bank_shown ? b.puzzle.wordBank : null,
      bankSize: b.puzzle.wordBank.length,
      bankShown: !!r.bank_shown,
      path: s.path,
      rows,
      attempts: r.attempts,
      rewinds: r.rewinds,
      hints: r.hints,
      revealed: !!r.revealed,
      revision: r.revision,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      serverNow: now(),
      deadEnd: r.status === 'playing' && deadEnd(b, s),
      practice: practiceMode(r),
      score: scoreOf(r, b),
    };
  }

  const summary = (r: RunRow | undefined): RunSummary | null => {
    if (!r) return null;
    const b = boardOf(r);
    return { id: r.id, kind: r.kind, status: r.status, ranked: !!r.ranked, attempts: r.attempts, rows: JSON.parse(r.path).length, score: scoreOf(r, b) };
  };

  function insertRun(who: Who, b: Board, kind: RunRow['kind'], extra: { day?: string; duel?: string; ranked?: boolean } = {}): RunRow {
    const t = now();
    const res = sql
      .prepare(
        `INSERT INTO wh_runs (owner, user_id, puzzle_id, puzzle_version, difficulty, kind, day, duel_id, ranked, started_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(who.owner, who.user?.id ?? null, b.puzzle.id, b.puzzle.version, b.puzzle.difficulty, kind, extra.day ?? null, extra.duel ?? null, extra.ranked ? 1 : 0, t, t);
    return runById(Number(res.lastInsertRowid))!;
  }

  function tx<T>(fn: () => T): T {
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

  const myRuns = (owner: string, puzzleId: string) =>
    sql.prepare('SELECT * FROM wh_runs WHERE owner = ? AND puzzle_id = ? ORDER BY id DESC').all(owner, puzzleId) as unknown as RunRow[];

  /** The run a Catalog puzzle resumes: the latest practice run, or a daily chain that carried on past midnight. */
  const practiceRun = (owner: string, puzzleId: string) => {
    const runs = myRuns(owner, puzzleId).map(settle);
    return runs.find((r) => r.kind === 'practice') ?? runs.find((r) => r.kind === 'daily' && !r.ranked && r.status !== 'abandoned');
  };

  // ---------- duels ----------

  const duelById = (id: string) => sql.prepare('SELECT * FROM wh_duels WHERE id = ?').get(id) as DuelRow | undefined;
  const userName = (id: number | null) => (id === null ? null : ((sql.prepare('SELECT name FROM users WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? null));
  const duelRun = (d: DuelRow, userId: number | null) =>
    userId === null ? undefined : (sql.prepare("SELECT * FROM wh_runs WHERE kind = 'duel' AND duel_id = ? AND owner = ?").get(d.id, `u:${userId}`) as RunRow | undefined);

  /** A live duel's puzzle can't be opened in the Catalog by either player until their own run is over. */
  function lockedByDuel(userId: number, puzzleId: string): boolean {
    const duels = sql
      .prepare('SELECT * FROM wh_duels WHERE puzzle_id = ? AND (creator_id = ? OR opponent_id = ?) AND expires_at > ?')
      .all(puzzleId, userId, userId, now()) as unknown as DuelRow[];
    return duels.some((d) => duelRun(d, userId)?.status !== 'done');
  }

  /** Catalog puzzles (and expired dailies) of a difficulty that none of these players has opened or been dealt. */
  function fresh(difficulty: Difficulty, userIds: number[]): Board[] {
    const owners = userIds.map((id) => `u:${id}`);
    const opened = new Set(
      (sql.prepare(`SELECT DISTINCT puzzle_id FROM wh_runs WHERE owner IN (${owners.map(() => '?').join(',')})`).all(...owners) as { puzzle_id: string }[]).map((r) => r.puzzle_id),
    );
    const marks = userIds.map(() => '?').join(',');
    const dealt = new Set(
      (sql
        .prepare(`SELECT DISTINCT puzzle_id FROM wh_duels WHERE puzzle_id IS NOT NULL AND (creator_id IN (${marks}) OR opponent_id IN (${marks}))`)
        .all(...userIds, ...userIds) as { puzzle_id: string }[]).map((r) => r.puzzle_id),
    );
    return [...content.latest.values()].filter(
      (b) => b.puzzle.difficulty === difficulty && visibility(b) === 'catalog' && !opened.has(b.puzzle.id) && !dealt.has(b.puzzle.id) && b.puzzle.id !== tutorialId,
    );
  }
  const pick = (boards: Board[]) => boards[randomBytes(4).readUInt32BE(0) % boards.length];

  function noFresh(difficulty: Difficulty, userIds: number[], pair: boolean): never {
    const alt = other(difficulty);
    const hasAlt = fresh(alt, userIds).length > 0;
    return fail(409, `There’s no ${difficulty} puzzle ${pair ? 'that neither of you has opened' : 'you haven’t opened'} yet.${hasAlt ? ` Try ${alt} instead.` : ' New puzzles arrive with each day’s dailies; try again tomorrow.'}`, {
      code: 'no-fresh',
      other: hasAlt ? alt : null,
    });
  }

  function duelView(d: DuelRow, me: User | null): DuelView {
    const t = now();
    const role = me?.id === d.creator_id ? 'creator' : me && me.id === d.opponent_id ? 'opponent' : 'visitor';
    const themId = role === 'creator' ? d.opponent_id : role === 'opponent' ? d.creator_id : null;
    const mine = role === 'visitor' ? undefined : duelRun(d, me!.id);
    const theirs = duelRun(d, themId);
    const b = d.puzzle_id ? content.pinned(d.puzzle_id, d.puzzle_version!) : undefined;
    const st = (r: RunRow | undefined) => (!r ? 'not-started' : r.status === 'done' ? 'finished' : r.status === 'abandoned' ? 'gave-up' : 'playing');
    const expired = t >= d.expires_at;
    const sc = (r: RunRow | undefined) => (r && b ? scoreOf(r, b) : null);
    // Over once both runs have ended (finished or given up), or at expiry (24 hours after the invite).
    const over = (id: number) => {
      const r = duelRun(d, id);
      return !!r && r.status !== 'playing';
    };
    const bothOver = d.opponent_id !== null && over(d.creator_id) && over(d.opponent_id);
    const phase: DuelView['phase'] = bothOver || expired ? 'final' : d.opponent_id === null ? 'open' : 'playing';

    let result: DuelView['result'] = null;
    if (phase === 'final' && role !== 'visitor') {
      const a = sc(mine);
      const z = sc(theirs);
      let outcome: 'win' | 'loss' | 'draw' | 'none';
      let reason: 'time' | 'completion' | 'none';
      if (a && z) {
        outcome = a.adjusted === z.adjusted ? 'draw' : a.adjusted < z.adjusted ? 'win' : 'loss';
        reason = 'time';
      } else if (a || z) {
        outcome = a ? 'win' : 'loss';
        reason = 'completion';
      } else {
        outcome = 'none';
        reason = 'none';
      }
      result = { outcome, reason, you: a, them: z };
    }
    let label: string;
    const themName = userName(themId) ?? 'your friend';
    if (d.opponent_id === null) label = expired ? 'Expired: nobody joined.' : role === 'creator' ? 'Waiting for a friend to join.' : 'Join to play.';
    else if (phase === 'final') label = 'Finished.';
    else if (role === 'visitor') label = 'This duel already has two players.';
    else if (st(mine) === 'finished') label = `Waiting for ${themName}.`;
    else if (st(mine) === 'gave-up') label = `You gave up. Waiting for ${themName}.`;
    else if (st(theirs) === 'finished' || st(theirs) === 'gave-up') label = `${themName} has ${st(theirs) === 'finished' ? 'finished' : 'given up'}. Your turn.`;
    else if (st(mine) === 'playing' && st(theirs) === 'playing') label = 'Both playing.';
    else if (st(mine) === 'not-started') label = 'Your turn.';
    else label = `Waiting for ${themName} to start.`;

    return {
      code: d.id,
      difficulty: d.difficulty,
      links: LINKS[d.difficulty],
      createdAt: d.created_at,
      expiresAt: d.expires_at,
      creator: userName(d.creator_id)!,
      opponent: userName(d.opponent_id),
      role,
      phase,
      label,
      you: role === 'visitor' ? null : { state: st(mine), runId: mine?.id ?? null },
      them: role === 'visitor' || themId === null ? null : { name: themName, state: st(theirs) },
      result,
      rematch: d.rematch_id,
      rematchOf: d.rematch_of,
      serverNow: t,
    };
  }

  function befriend(a: number, b: number) {
    if (a === b) return;
    const put = sql.prepare('INSERT OR IGNORE INTO wh_friends (user_id, friend_id, created_at) VALUES (?, ?, ?)');
    put.run(a, b, now());
    put.run(b, a, now());
  }

  function makeDuel(creator: number, difficulty: Difficulty, opponent: number | null, rematchOf: string | null): DuelRow {
    const t = now();
    let puzzle: Board | null = null;
    if (opponent !== null) {
      const pool = fresh(difficulty, [creator, opponent]);
      if (!pool.length) noFresh(difficulty, [creator, opponent], true);
      puzzle = pick(pool);
    }
    const id = code();
    sql
      .prepare('INSERT INTO wh_duels (id, difficulty, creator_id, opponent_id, puzzle_id, puzzle_version, created_at, expires_at, rematch_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, difficulty, creator, opponent, puzzle?.puzzle.id ?? null, puzzle?.puzzle.version ?? null, t, t + DUEL_MS, rematchOf);
    return duelById(id)!;
  }

  // ---------- leaderboards ----------

  const friendIds = (userId: number) => [
    userId,
    ...(sql.prepare('SELECT friend_id FROM wh_friends WHERE user_id = ?').all(userId) as { friend_id: number }[]).map((r) => r.friend_id),
  ];

  function standings(difficulty: Difficulty, from: string, to: string, only: number[] | null, me: number): BoardRow[] {
    const rows = sql
      .prepare(
        `SELECT r.user_id AS userId, u.name, COUNT(*) AS clears, SUM(r.adjusted) AS total
         FROM wh_runs r JOIN users u ON u.id = r.user_id
         WHERE r.kind = 'daily' AND r.ranked = 1 AND r.status = 'done' AND r.difficulty = ? AND r.day BETWEEN ? AND ? AND u.disabled_at IS NULL
         GROUP BY r.user_id ORDER BY clears DESC, total ASC, u.name COLLATE NOCASE`,
      )
      .all(difficulty, from, to) as { userId: number; name: string; clears: number; total: number }[];
    const kept = only ? rows.filter((r) => only.includes(r.userId)) : rows;
    const rk = ranks(kept, (a, b) => a.clears === b.clears && a.total === b.total);
    return kept.map((r, i) => ({ rank: rk[i], name: r.name, clears: r.clears, total: r.total, you: r.userId === me }));
  }

  function puzzleStandings(puzzleId: string, only: number[] | null, me: number | null) {
    const rows = sql
      .prepare(
        `SELECT r.user_id AS userId, u.name, r.adjusted, r.elapsed_ms AS elapsed, r.attempts, r.bank_shown AS bankShown
         FROM wh_runs r JOIN users u ON u.id = r.user_id
         WHERE r.kind = 'daily' AND r.ranked = 1 AND r.status = 'done' AND r.puzzle_id = ? AND u.disabled_at IS NULL
         ORDER BY r.adjusted ASC, u.name COLLATE NOCASE`,
      )
      .all(puzzleId) as { userId: number; name: string; adjusted: number; elapsed: number; attempts: number; bankShown: number }[];
    const b = content.latest.get(puzzleId)!;
    const kept = only ? rows.filter((r) => only.includes(r.userId)) : rows;
    const rk = ranks(kept, (a, c) => a.adjusted === c.adjusted);
    return kept.map((r, i) => ({ rank: rk[i], name: r.name, you: r.userId === me, ...score(r.elapsed, r.attempts, b.links, r.bankShown === 2) }));
  }

  // ---------- routes ----------

  const startLimit = limiter(60, 10 * 60_000);
  const bearer = (h: string | undefined) => (h?.startsWith('Bearer ') ? h.slice(7) : undefined);

  app.register(
    async (api) => {
      api.setErrorHandler((err, _req, reply) => {
        if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message, ...err.body });
        const e = err as { statusCode?: number; message?: string };
        if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: e.message });
        app.log.error(err);
        return reply.code(500).send({ error: 'Something went wrong. Try again.' });
      });

      api.addHook('preHandler', async (req) => {
        req.user = db.userByToken(bearer(req.headers.authorization));
      });

      const who = (req: FastifyRequest): Who | null => {
        if (req.user) return { owner: `u:${req.user.id}`, user: req.user };
        const g = req.headers['x-handoff-guest'];
        if (typeof g === 'string' && GUEST_RE.test(g)) return { owner: `g:${createHash('sha256').update(g).digest('hex').slice(0, 32)}`, user: null };
        return null;
      };
      const needWho = (req: FastifyRequest) => who(req) ?? fail(401, 'Sign in, or refresh the page to practise as a guest.');
      const needUser = (req: FastifyRequest, what = 'do that') => req.user ?? fail(401, `Sign in to ${what}.`);
      const ownRun = (req: FastifyRequest, id: string | number, raw = false) => {
        const w = needWho(req);
        const r = runById(Number(id));
        if (!r || r.owner !== w.owner) fail(404, 'No such run.');
        return { w, r: raw ? r! : settle(r!) };
      };
      const puzzleOr404 = (id: string) => content.latest.get(id) ?? fail(404, 'No such puzzle.');

      api.get('/today', async (req): Promise<Today> => {
        const t = today();
        const n = dayNumber(t);
        const w = who(req);
        const ids = content.schedule.get(n) ?? [];
        const phase = n < 1 ? 'before' : n > content.scheduleDays ? 'ended' : 'live';
        return {
          today: t,
          launch: LAUNCH,
          dayNumber: n,
          scheduleDays: content.scheduleDays,
          phase,
          nextRolloverAt: dayEnds(t),
          tutorialId,
          signedIn: !!req.user,
          puzzles: phase !== 'live'
            ? []
            : ids.map((id, i) => {
                const b = content.latest.get(id)!;
                const mine = w ? myRuns(w.owner, id).map(settle).find((r) => r.kind === 'daily') : undefined;
                return { id, slot: i + 1, difficulty: b.puzzle.difficulty, links: b.links, run: summary(mine) };
              }),
        };
      });

      api.get<{ Querystring: { difficulty?: string } }>('/catalog', async (req): Promise<{ tutorialId: string | null; puzzles: CatalogEntry[] }> => {
        const w = who(req);
        const want = isDifficulty(req.query.difficulty) ? req.query.difficulty : null;
        const runs = w ? (sql.prepare('SELECT * FROM wh_runs WHERE owner = ? ORDER BY id DESC').all(w.owner) as unknown as RunRow[]) : [];
        const out: CatalogEntry[] = [];
        for (const b of content.latest.values()) {
          if (visibility(b) !== 'catalog' || (want && b.puzzle.difficulty !== want)) continue;
          const mine = runs.filter((r) => r.puzzle_id === b.puzzle.id);
          const solved = mine.some((r) => r.status === 'done');
          const playing = mine.some((r) => r.status === 'playing' && r.kind !== 'duel');
          out.push({
            id: b.puzzle.id,
            difficulty: b.puzzle.difficulty,
            links: b.links,
            date: dailyDate(b),
            slot: b.puzzle.allocation.slot ?? null,
            tutorial: b.puzzle.id === tutorialId,
            status: solved ? 'solved' : playing ? 'playing' : mine.length ? 'tried' : 'new',
          });
        }
        // Tutorial first, then the dedicated practice boards, then expired dailies, newest first.
        out.sort((a, z) => Number(z.tutorial) - Number(a.tutorial) || Number(!!a.date) - Number(!!z.date) || (z.date ?? '').localeCompare(a.date ?? '') || (a.slot ?? 0) - (z.slot ?? 0) || a.id.localeCompare(z.id));
        return { tutorialId, puzzles: out };
      });

      api.get<{ Params: { id: string } }>('/puzzles/:id', async (req): Promise<PuzzleInfo> => {
        const b = puzzleOr404(req.params.id);
        const vis = visibility(b);
        if (vis === 'future') fail(404, 'No such puzzle.');
        const w = who(req);
        const runs = w ? myRuns(w.owner, b.puzzle.id).map(settle) : [];
        const date = dailyDate(b);
        return {
          id: b.puzzle.id,
          difficulty: b.puzzle.difficulty,
          links: b.links,
          ranked: vis === 'today',
          date,
          slot: b.puzzle.allocation.slot ?? null,
          tutorial: b.puzzle.id === tutorialId,
          daily: summary(runs.find((r) => r.kind === 'daily')),
          practice: vis === 'catalog' ? summary(practiceRun(w?.owner ?? '', b.puzzle.id)) : null,
          lockedByDuel: vis === 'catalog' && !!req.user && lockedByDuel(req.user.id, b.puzzle.id),
          closesAt: vis === 'today' ? dayEnds(date!) : null,
        };
      });

      /** Press Start: the words appear and, for a ranked daily, the server's clock starts. */
      api.post<{ Params: { id: string }; Body: { kind?: string; fresh?: boolean } }>('/puzzles/:id/start', async (req): Promise<RunView> => {
        const b = puzzleOr404(req.params.id);
        const vis = visibility(b);
        if (vis === 'future') fail(404, 'No such puzzle.');
        if (req.body?.kind === 'daily') {
          const user = needUser(req, 'play today’s puzzle for the leaderboard');
          if (vis !== 'today') fail(409, 'This daily has closed. It’s in the Catalog for practice.');
          const owner = `u:${user.id}`;
          return tx(() => {
            const had = myRuns(owner, b.puzzle.id).find((r) => r.kind === 'daily');
            return view(settle(had ?? insertRun({ owner, user }, b, 'daily', { day: today(), ranked: true })));
          });
        }
        if (vis === 'today') fail(403, 'This is one of today’s puzzles. It joins the Catalog after midnight.');
        const w = needWho(req);
        if (req.user && lockedByDuel(req.user.id, b.puzzle.id)) fail(403, 'This puzzle is in one of your live duels. Finish the duel first.');
        return tx(() => {
          const had = practiceRun(w.owner, b.puzzle.id);
          if (had && !req.body?.fresh) return view(had);
          if (!startLimit(req.ip)) fail(429, 'Too many new games. Wait a few minutes and try again.');
          return view(insertRun(w, b, 'practice'));
        });
      });

      api.get<{ Params: { id: string } }>('/runs/:id', async (req) => view(ownRun(req, req.params.id).r));

      /**
       * One deliberate Check. Idempotent by submission id; a request carrying an
       * older revision than the run's is refused, so a stale tab can't overwrite.
       */
      api.post<{ Params: { id: string }; Body: { subId?: string; rev?: number; row?: number; word?: string } }>(
        '/runs/:id/check',
        async (req): Promise<CheckResult> => {
          const { r: r0 } = ownRun(req, req.params.id, true);
          const subId = String(req.body?.subId ?? '');
          if (!SUB_RE.test(subId)) fail(400, 'Missing submission id.');
          return tx(() => {
            const prior = sql.prepare('SELECT result FROM wh_submissions WHERE run_id = ? AND sub_id = ?').get(r0.id, subId) as { result: string } | undefined;
            const r = settle(runById(r0.id)!);
            if (prior) return { ...(JSON.parse(prior.result) as Omit<CheckResult, 'run' | 'duplicate'>), duplicate: true, run: view(r) };
            const rolledOver = r0.kind === 'daily' && r0.ranked === 1 && !r.ranked;
            if (r.status !== 'playing') fail(409, r.status === 'done' ? 'This puzzle is already finished.' : 'You gave up this run.', { run: view(r) });
            if (r.kind === 'duel') {
              const d = duelById(r.duel_id!)!;
              if (now() >= d.expires_at) fail(409, 'This duel has ended.', { run: view(r) });
            }
            if (Number(req.body?.rev) !== r.revision) fail(409, 'This game moved on in another tab. Here’s where it is now.', { code: 'stale', run: view(r) });
            const b = boardOf(r);
            const o = submit(b, stateOf(r), Number(req.body?.row), String(req.body?.word ?? ''));
            const practice = practiceMode(r);
            let result: Omit<CheckResult, 'run' | 'duplicate'>;
            if (o.kind === 'ignored') {
              result = { result: 'ignored', reason: o.reason, row: Number(req.body?.row), word: String(req.body?.word ?? '').trim().toLowerCase() };
            } else {
              const s = o.state;
              const t = now();
              const elapsed = s.done ? t - r.started_at : null;
              const adjusted = s.done ? score(elapsed!, s.attempts, b.links, r.bank_shown === 2).adjusted : null;
              sql
                .prepare(
                  `UPDATE wh_runs SET path = ?, attempts = ?, rewinds = ?, revision = revision + 1, updated_at = ?,
                     status = ?, finished_at = ?, elapsed_ms = ?, adjusted = ? WHERE id = ?`,
                )
                .run(JSON.stringify(s.path), s.attempts, s.rewinds, t, s.done ? 'done' : 'playing', s.done ? t : null, elapsed, adjusted, r.id);
              result =
                o.kind === 'fit'
                  ? { result: 'fit', row: o.row, word: o.word, phrases: [display(o.phrases[0]), display(o.phrases[1])], replaced: o.replaced }
                  : { result: 'miss', row: o.row, word: o.word, ...(practice ? { leftFits: o.leftFits, rightFits: o.rightFits } : {}) };
            }
            if (rolledOver) result.notice = 'rolled-over';
            sql.prepare('INSERT INTO wh_submissions (run_id, sub_id, result) VALUES (?, ?, ?)').run(r.id, subId, JSON.stringify(result));
            return { ...result, duplicate: false, run: view(runById(r.id)!) };
          });
        },
      );

      /** Practice only: the first letter of the word the chain needs next (or where it went wrong). */
      api.post<{ Params: { id: string } }>('/runs/:id/hint', async (req) => {
        const { r } = ownRun(req, req.params.id);
        if (!practiceMode(r)) fail(403, 'Hints are for practice. They’re off in ranked dailies and duels.');
        if (r.status !== 'playing') fail(409, 'This puzzle is already finished.');
        const b = boardOf(r);
        const path = stateOf(r).path;
        const row = offRoute(b, path);
        sql.prepare('UPDATE wh_runs SET hints = hints + 1 WHERE id = ?').run(r.id);
        return { row, letter: b.puzzle.solution[row][0].toUpperCase(), offRoute: row < path.length, run: view(runById(r.id)!) };
      });

      /**
       * Show the word bank for the rest of the run. Costs 15 s once in a ranked
       * daily or a duel; free in practice. Doesn't change the revision, so another
       * open tab can keep checking.
       */
      api.post<{ Params: { id: string } }>('/runs/:id/bank', async (req) => {
        const { r } = ownRun(req, req.params.id);
        if (!r.bank_shown) {
          const cost = r.status === 'playing' && (r.ranked || r.kind === 'duel') ? 2 : 1;
          sql.prepare('UPDATE wh_runs SET bank_shown = ? WHERE id = ? AND bank_shown = 0').run(cost, r.id);
        }
        return view(runById(r.id)!);
      });

      /** Practice only: show the whole route. */
      api.post<{ Params: { id: string } }>('/runs/:id/reveal', async (req) => {
        const { r } = ownRun(req, req.params.id);
        if (!practiceMode(r)) fail(403, 'Show solution is for practice. It’s off in ranked dailies and duels.');
        sql.prepare('UPDATE wh_runs SET revealed = 1 WHERE id = ?').run(r.id);
        return results(runById(r.id)!);
      });

      /** Give up a ranked daily or duel. It can't be resumed for ranking. */
      api.post<{ Params: { id: string } }>('/runs/:id/abandon', async (req) => {
        const { r } = ownRun(req, req.params.id);
        if (r.kind === 'practice') fail(400, 'Practice runs can just be replayed.');
        if (r.status === 'playing') sql.prepare("UPDATE wh_runs SET status = 'abandoned', ranked = 0, revision = revision + 1, updated_at = ? WHERE id = ?").run(now(), r.id);
        return view(runById(r.id)!);
      });

      function results(r: RunRow): Results {
        const b = boardOf(r);
        const sol = b.puzzle.solution;
        const route = sol.map((word, i) => {
          const left = i === 0 ? b.puzzle.startWord : sol[i - 1];
          const [a, c] = phrasesFor(b, i, left, word);
          return { left, word, right: b.puzzle.rightClues[i], phrases: [phraseInfo(a), phraseInfo(c)] as [PhraseInfo, PhraseInfo] };
        });
        let place: Results['place'] = null;
        if (r.kind === 'daily' && r.ranked && r.status === 'done') {
          const all = puzzleStandings(r.puzzle_id, null, r.user_id);
          const me = all.find((x) => x.you);
          if (me) place = { rank: me.rank, of: all.length };
        }
        return { run: view(r), route, place, date: dailyDate(b), slot: b.puzzle.allocation.slot ?? null };
      }

      /** After finishing (or Show solution in practice): the route, each phrase's meaning and its dictionary source. */
      api.get<{ Params: { id: string } }>('/runs/:id/results', async (req) => {
        const { r } = ownRun(req, req.params.id);
        if (r.status !== 'done' && !(r.revealed && practiceMode(r))) fail(403, 'Finish the puzzle to see the route.');
        return results(r);
      });

      // ---------- duels ----------

      api.post<{ Body: { difficulty?: string } }>('/duels', async (req) => {
        const user = needUser(req, 'start a duel');
        const difficulty = isDifficulty(req.body?.difficulty) ? req.body.difficulty : fail(400, 'Pick Normal or Hard.');
        if (!fresh(difficulty, [user.id]).length) noFresh(difficulty, [user.id], false);
        return duelView(makeDuel(user.id, difficulty, null, null), user);
      });

      api.get('/duels', async (req) => {
        const user = needUser(req, 'see your duels');
        const rows = sql
          .prepare('SELECT * FROM wh_duels WHERE creator_id = ? OR opponent_id = ? ORDER BY created_at DESC LIMIT 40')
          .all(user.id, user.id) as unknown as DuelRow[];
        return rows.map((d) => duelView(d, user));
      });

      api.get<{ Params: { code: string } }>('/duels/:code', async (req) => {
        const user = needUser(req, 'open this duel');
        const d = duelById(req.params.code) ?? fail(404, 'No such duel. Check the link.');
        return duelView(d, user);
      });

      /** The friend joins: now the puzzle is dealt, one neither player has opened. */
      api.post<{ Params: { code: string }; Body: { difficulty?: string } }>('/duels/:code/join', async (req) => {
        const user = needUser(req, 'join this duel');
        return tx(() => {
          const d = duelById(req.params.code) ?? fail(404, 'No such duel. Check the link.');
          if (d.creator_id === user.id) fail(400, 'This is your own invite. Send the link to a friend.');
          if (d.opponent_id === user.id) return duelView(d, user);
          if (d.opponent_id !== null) fail(409, 'This duel already has two players.');
          if (now() >= d.expires_at) fail(410, 'This invite has expired. Ask for a new one.');
          const difficulty = isDifficulty(req.body?.difficulty) ? req.body.difficulty : d.difficulty;
          const pool = fresh(difficulty, [d.creator_id, user.id]);
          if (!pool.length) noFresh(difficulty, [d.creator_id, user.id], true);
          const b = pick(pool);
          sql.prepare('UPDATE wh_duels SET opponent_id = ?, difficulty = ?, puzzle_id = ?, puzzle_version = ? WHERE id = ?').run(user.id, difficulty, b.puzzle.id, b.puzzle.version, d.id);
          befriend(d.creator_id, user.id);
          return duelView(duelById(d.id)!, user);
        });
      });

      /** Each player starts their own timer; one go each. */
      api.post<{ Params: { code: string } }>('/duels/:code/start', async (req): Promise<RunView> => {
        const user = needUser(req, 'play this duel');
        return tx(() => {
          const d = duelById(req.params.code) ?? fail(404, 'No such duel.');
          if (d.creator_id !== user.id && d.opponent_id !== user.id) fail(403, 'This duel is between two other players.');
          const had = duelRun(d, user.id);
          if (had) return view(had);
          if (!d.puzzle_id) fail(409, 'Your friend hasn’t joined yet.');
          if (now() >= d.expires_at) fail(410, 'This duel has ended.');
          const b = content.pinned(d.puzzle_id!, d.puzzle_version!) ?? fail(410, 'This puzzle is no longer available.');
          return view(insertRun({ owner: `u:${user.id}`, user }, b, 'duel', { duel: d.id }));
        });
      });

      /** Same two players, a fresh puzzle. */
      api.post<{ Params: { code: string }; Body: { difficulty?: string } }>('/duels/:code/rematch', async (req) => {
        const user = needUser(req, 'ask for a rematch');
        return tx(() => {
          const d = duelById(req.params.code) ?? fail(404, 'No such duel.');
          if (d.creator_id !== user.id && d.opponent_id !== user.id) fail(403, 'This duel is between two other players.');
          if (d.rematch_id) return duelView(duelById(d.rematch_id)!, user);
          if (duelView(d, user).phase !== 'final' || d.opponent_id === null) fail(409, 'Finish this duel first.');
          const them = d.creator_id === user.id ? d.opponent_id! : d.creator_id;
          const difficulty = isDifficulty(req.body?.difficulty) ? req.body.difficulty : d.difficulty;
          const next = makeDuel(user.id, difficulty, them, d.id);
          sql.prepare('UPDATE wh_duels SET rematch_id = ? WHERE id = ?').run(next.id, d.id);
          return duelView(next, user);
        });
      });

      // ---------- leaderboards and friends ----------

      api.get<{ Querystring: { difficulty?: string; period?: string; scope?: string; day?: string } }>('/boards', async (req) => {
        const user = needUser(req, 'see the leaderboards');
        const difficulty: Difficulty = isDifficulty(req.query.difficulty) ? req.query.difficulty : 'Normal';
        const period = req.query.period === 'weekly' ? 'weekly' : 'daily';
        const scope = req.query.scope === 'friends' ? 'friends' : 'everyone';
        const day = isDay(req.query.day) && req.query.day <= today() ? req.query.day : today();
        const from = period === 'daily' ? day : weekStart(day);
        const to = period === 'daily' ? day : addDays(from, 6);
        const only = scope === 'friends' ? friendIds(user.id) : null;
        // Each day's puzzles in this mode, for the per-puzzle tables.
        const puzzles: { id: string; date: string; slot: number }[] = [];
        for (let d = from; d <= to && d <= today(); d = addDays(d, 1)) {
          (content.schedule.get(dayNumber(d)) ?? []).forEach((id, i) => {
            if (content.latest.get(id)?.puzzle.difficulty === difficulty) puzzles.push({ id, date: d, slot: i + 1 });
          });
        }
        const perDay = difficulty === 'Normal' ? 2 : 1;
        return {
          difficulty, period, scope, day, from, to, today: today(),
          max: perDay * (daysBetween(from, to) + 1),
          rows: standings(difficulty, from, to, only, user.id),
          puzzles: puzzles.reverse(),
        };
      });

      api.get<{ Params: { id: string }; Querystring: { scope?: string } }>('/boards/puzzle/:id', async (req) => {
        const user = needUser(req, 'see the leaderboards');
        const b = puzzleOr404(req.params.id);
        if (!dailyDate(b) || visibility(b) === 'future') fail(404, 'No such daily.');
        const only = req.query.scope === 'friends' ? friendIds(user.id) : null;
        return { id: b.puzzle.id, date: dailyDate(b), slot: b.puzzle.allocation.slot, difficulty: b.puzzle.difficulty, rows: puzzleStandings(b.puzzle.id, only, user.id) };
      });

      api.get('/friends', async (req) => {
        const user = needUser(req, 'see your friends');
        return sql
          .prepare('SELECT u.id, u.name FROM wh_friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND u.disabled_at IS NULL ORDER BY u.name COLLATE NOCASE')
          .all(user.id);
      });

      api.post<{ Body: { name?: string } }>('/friends', async (req) => {
        const user = needUser(req, 'add friends');
        const name = String(req.body?.name ?? '').trim();
        const friend = name ? db.userByName(name) : null;
        if (!friend) fail(404, `No player called “${name}”. Names are the ones people play under here.`);
        if (friend!.id === user.id) fail(400, 'That’s you.');
        befriend(user.id, friend!.id);
        return { id: friend!.id, name: friend!.name };
      });

      api.delete<{ Params: { id: string } }>('/friends/:id', async (req) => {
        const user = needUser(req, 'change your friends');
        const id = Number(req.params.id);
        sql.prepare('DELETE FROM wh_friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(user.id, id, id, user.id);
        return { ok: true };
      });
    },
    { prefix: '/handoff/api' },
  );

  return { content, launch: LAUNCH };
}

