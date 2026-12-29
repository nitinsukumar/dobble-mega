import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from './db.ts';
import type { AnyGame } from '../shared/activity.ts';
import { CHALLENGES, CHALLENGE_NAME } from '../shared/badly/game.ts';
import { LEVEL, LEVELS } from '../shared/stack/game.ts';
import { PHONE_BESTS, type Board, type ScoreRow } from '../shared/scores.ts';

const DECK = { easy: 'Easy', classic: 'Classic', mega: 'Mega', insane: 'Insane' };
const TOP = 10;

/** Every game's high scores, for signed-in players. Removed players drop out. */
export function highScores(db: Db): Board[] {
  /** `sql` gives uid and score; phone bests are merged in when `best` names one. */
  const board = (game: AnyGame, id: string, title: string, unit: Board['unit'], sql: string, args: string[] = [], opts: { low?: boolean; best?: string } = {}): Board => {
    const from = opts.best ? `SELECT uid, score FROM (${sql}) UNION ALL SELECT user_id, score FROM phone_bests WHERE board = ?` : sql;
    const pick = opts.low ? 'MIN' : 'MAX';
    const rows = db.sql
      .prepare(
        `SELECT u.id AS userId, u.name, ${pick}(s.score) AS score FROM (${from}) s JOIN users u ON u.id = s.uid
         WHERE u.disabled_at IS NULL AND s.score > 0 GROUP BY u.id
         ORDER BY score ${opts.low ? 'ASC' : 'DESC'}, u.name COLLATE NOCASE LIMIT ${TOP}`,
      )
      .all(...args, ...(opts.best ? [opts.best] : [])) as unknown as ScoreRow[];
    return { id: `${game}.${id}`, game, title, unit, ...(opts.low && { low: true }), rows };
  };
  const plays = 'SELECT user_id AS uid, score FROM activity WHERE game = ? AND mode = ? AND score IS NOT NULL';
  const wins = "SELECT user_id AS uid, COUNT(*) AS score FROM activity WHERE game = ? AND mode = ? AND result = 'won' GROUP BY user_id";
  const solved = "SELECT user_id AS uid, COUNT(DISTINCT label) AS score FROM activity WHERE game = ? AND mode = ? AND result = 'solved' GROUP BY user_id";
  const points: [string, string] = ['point', 'points'];
  const won: [string, string] = ['win', 'wins'];

  return [
    ...Object.entries(DECK).map(([deck, name]) =>
      board(
        'glint', `sprint-${deck}`, `60-second sprint, ${name} deck`, points,
        `SELECT gp.user_id AS uid, gp.score FROM game_players gp JOIN games g ON g.id = gp.game_id
         WHERE g.mode = 'sprint' AND g.deck = ? AND g.modifiers NOT LIKE '%"flash":true%' AND gp.user_id IS NOT NULL`,
        [deck],
      ),
    ),
    board(
      'glint', 'wins', 'Room games won', won,
      `SELECT gp.user_id AS uid, COUNT(*) AS score FROM game_players gp JOIN games g ON g.id = gp.game_id
       WHERE g.mode = 'rush' AND g.room_code IS NOT NULL AND gp.rank = 1 AND gp.user_id IS NOT NULL GROUP BY gp.user_id`,
    ),
    ...['Normal', 'Hard'].map((d) =>
      board(
        'handoff', d.toLowerCase(), `Fastest daily, ${d}`, 'time',
        "SELECT user_id AS uid, adjusted AS score FROM wh_runs WHERE kind = 'daily' AND ranked = 1 AND status = 'done' AND difficulty = ? AND user_id IS NOT NULL",
        [d], { low: true },
      ),
    ),
    board(
      'case', 'stars', 'Stars earned', ['star', 'stars'],
      "SELECT c.user_id AS uid, SUM(s.value) AS score FROM case_progress c, json_each(c.state, '$.stars') s GROUP BY c.user_id",
    ),
    board('pocket', 'solved', 'Puzzles solved', ['puzzle', 'puzzles'], solved, ['pocket', 'path'], { best: 'pocket.solved' }),
    board('pocket', 'duels', 'Duels won', won, wins, ['pocket', 'duel']),
    board('bellwether', 'solved', 'Towers solved', ['tower', 'towers'], solved, ['bellwether', 'path'], { best: 'bellwether.solved' }),
    board('bellwether', 'races', 'Live races won', won, wins, ['bellwether', 'versus']),
    ...['Easy', 'Medium', 'Hard'].map((tier) =>
      board('lastcall', tier.toLowerCase(), `Best run, ${tier}`, points, `${plays} AND label = ?`, ['lastcall', 'practice', `${tier} tier`], { best: `lastcall.${tier.toLowerCase()}` }),
    ),
    board('lastcall', 'daily', 'Best Daily', points, plays, ['lastcall', 'daily'], { best: 'lastcall.daily' }),
    board('lastcall', 'versus', 'Live matches won', won, wins, ['lastcall', 'versus']),
    board('excuse', 'solo', 'Most crossings', ['crossing', 'crossings'], plays, ['excuse', 'solo'], { best: 'excuse.solo' }),
    ...CHALLENGES.map((c) =>
      board('badly', String(c), `Most films in ${CHALLENGE_NAME[c]}`, ['film', 'films'], `${plays} AND label = ?`, ['badly', 'solo', CHALLENGE_NAME[c]], { best: `badly.${c}` }),
    ),
    board('badly', 'room', 'Games won with friends', won, wins, ['badly', 'room']),
    // A won match sends its place on the ladder; a lost one sends no score.
    board('loveall', 'ladder', 'Highest on the ladder', ['opponent beaten', 'opponents beaten'], plays, ['loveall', 'match'], { best: 'loveall.ladder' }),
    board('loveall', 'rally', 'Long rally', ['shot', 'shots'], plays, ['loveall', 'rally'], { best: 'loveall.rally' }),
    ...LEVELS.map((l) =>
      board('stack', l, `Boards sorted, ${LEVEL[l].name}`, ['board', 'boards'], solved.replace(' GROUP BY', ' AND label LIKE ? GROUP BY'), ['stack', 'solo', `${LEVEL[l].name} %`], { best: `stack.${l}` }),
    ),
    board('stack', 'room', 'Races won', won, wins, ['stack', 'room']),
  ];
}

export function registerScores(app: FastifyInstance, db: Db): void {
  const who = (req: FastifyRequest) => {
    const h = req.headers.authorization;
    return h?.startsWith('Bearer ') ? db.userByToken(h.slice(7)) : null;
  };

  app.get('/scores/api/boards', async (req, reply) => {
    if (!who(req)) return reply.code(401).send({ error: 'Sign in to see the high scores.' });
    return reply.header('Cache-Control', 'no-store').send({ boards: highScores(db) });
  });

  /** Bests kept on a phone from before plays were reported. Only ever raises a score. */
  app.post<{ Body: Record<string, unknown> }>('/scores/api/bests', { bodyLimit: 4096 }, async (req, reply) => {
    const me = who(req);
    if (!me) return reply.code(401).send({ error: 'Sign in to save your scores.' });
    const save = db.sql.prepare(
      'INSERT INTO phone_bests (user_id, board, score) VALUES (?, ?, ?) ON CONFLICT(user_id, board) DO UPDATE SET score = MAX(score, excluded.score)',
    );
    for (const [id, max] of Object.entries(PHONE_BESTS)) {
      const n = req.body?.[id];
      if (Number.isInteger(n) && (n as number) > 0 && (n as number) <= max) save.run(me.id, id, n as number);
    }
    return { ok: true };
  });
}
