import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from './db.ts';
import { highScores } from './scores.ts';
import { STARTERS, validWalk, type Station } from '../shared/excuse.ts';

/**
 * Excuse Me API, under /excuse/api. The game runs on the phone; the server only keeps each
 * player's latest walk, so friends meet each other in the station. Names are shown to
 * signed-in players only: without a session the station has just its regulars.
 */
export function registerExcuse(app: FastifyInstance, db: Db): void {
  const hits = new Map<number, { n: number; until: number }>();
  const allow = (id: number) => {
    const now = Date.now();
    const h = hits.get(id);
    if (!h || h.until < now) return hits.set(id, { n: 1, until: now + 600_000 }), true;
    return ++h.n <= 200;
  };
  const who = (req: FastifyRequest) => {
    const h = req.headers.authorization;
    return h?.startsWith('Bearer ') ? db.userByToken(h.slice(7)) : null;
  };

  app.get('/excuse/api/station', async (req, reply): Promise<Station> => {
    reply.header('Cache-Control', 'no-store');
    const me = who(req);
    if (!me) return { friends: [], best: [], stopped: 0 };
    return { friends: db.excuseWalks(me.id, STARTERS), best: highScores(db).find((b) => b.id === 'excuse.solo')!.rows, stopped: db.excuseStopped(me.id) };
  });

  /** After a run: your last finished walk joins your friends' stations, and whoever's walk stopped you gets the credit. */
  app.post<{ Body: { walk?: unknown; stoppedBy?: unknown } }>('/excuse/api/run', { bodyLimit: 16_384 }, async (req, reply) => {
    const me = who(req);
    if (!me) return reply.code(401).send({ error: 'Sign in to share your walk.' });
    const { walk, stoppedBy } = req.body ?? {};
    if (walk != null && !validWalk(walk)) return reply.code(400).send({ error: 'That isn’t a walk.' });
    if (!allow(me.id)) return reply.code(429).send({ error: 'Too many runs at once.' });
    if (walk != null) db.saveExcuseWalk(me.id, walk);
    if (Number.isInteger(stoppedBy) && stoppedBy !== me.id) db.excuseCredit(stoppedBy as number);
    return { ok: true };
  });
}
