import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { Db } from './db.ts';
import { answers, Nope } from '../shared/innings/answers.ts';
import type { About } from '../shared/innings/library.ts';

export interface InningsOptions {
  /** The player library (scripts/cricket builds it; never in the repo). Tests pass their own. */
  library?: string;
}

export const SLOTS = 5;
/** A long career with a Test in progress is under a megabyte. */
const SAVE_LIMIT = 6 * 1024 * 1024;

/** The Long Innings: the player library, for the host and whoever the host has let in. */
export function registerInnings(app: FastifyInstance, db: Db, opts: InningsOptions = {}): void {
  const file = opts.library ?? resolve('server/cricket-data/library.db');
  const lib = existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : null;
  app.addHook('onClose', async () => lib?.close());
  const all = <T>(sql: string, ...args: (string | number)[]) => lib!.prepare(sql).all(...args) as T[];
  const book = lib && answers(all);
  /** Squeezed once, and named by what's in it, so a phone only fetches it again when it has changed. */
  const packed = lib && (async () => {
    const raw = await readFile(file);
    const zipped = await promisify(gzip)(raw);
    return { zipped, about: { v: createHash('sha256').update(raw).digest('hex').slice(0, 16), size: raw.length, zipped: zipped.length } };
  })();
  packed?.catch(() => {});

  app.register(
    async (api) => {
      const ids = new WeakMap<FastifyRequest, number>();
      api.addHook('preHandler', async (req, reply) => {
        const h = req.headers.authorization;
        const user = db.userByToken(h?.startsWith('Bearer ') ? h.slice(7) : undefined);
        if (!user) return reply.code(401).send({ error: 'Sign in to see the players.' });
        if (!db.inningsAllowed(user.id)) return reply.code(403).send({ error: 'The Long Innings is private for now. Ask the host to let you in.' });
        if (!lib && !req.url.includes('/saves')) return reply.code(503).send({ error: 'The player library isn’t on this server yet.' });
        ids.set(req, user.id);
        reply.header('Cache-Control', 'private, no-store');
      });

      // ---------- saved games ----------
      type S = { Params: { slot: string } };
      const slotOf = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= SLOTS ? n : null; };
      const clean = (v: unknown, long: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, long) : '');
      api.get('/saves', async (req) => ({ saves: db.inningsSaves(ids.get(req)!) }));
      api.get<S>('/saves/:slot', async (req, reply) => {
        const slot = slotOf(req.params.slot);
        const s = slot && db.inningsSave(ids.get(req)!, slot);
        return s ? { id: s.id, rev: s.rev, at: s.at, name: s.name, data: JSON.parse(s.data) as unknown } : reply.code(404).send({ error: 'There’s nothing saved there.' });
      });
      /** One that's been deleted, for a phone to keep in case it's wanted back. */
      api.get<{ Params: { id: string } }>('/saves/deleted/:id', async (req, reply) => {
        const s = db.inningsDeleted(ids.get(req)!, Number(req.params.id) || 0);
        return s ? { rev: s.rev, at: s.at, name: s.name, data: JSON.parse(s.data) as unknown } : reply.code(404).send({ error: 'There’s nothing saved there.' });
      });
      api.put<S & { Body: { base?: number; id?: number; name?: string; about?: string; data?: unknown } }>('/saves/:slot', { bodyLimit: SAVE_LIMIT }, async (req, reply) => {
        const slot = slotOf(req.params.slot);
        const b = req.body ?? {};
        const name = clean(b.name, 40);
        if (!slot || !name || !Number.isInteger(b.base) || !b.data || typeof b.data !== 'object') return reply.code(400).send({ error: 'That save is damaged, so it wasn’t kept.' });
        const r = db.putInningsSave(ids.get(req)!, slot, { base: b.base!, ...(Number.isInteger(b.id) ? { id: b.id! } : {}), name, about: clean(b.about, 160), data: JSON.stringify(b.data) });
        return r.ok ? { rev: r.rev, id: r.id } : reply.code(409).send({ error: 'This game has moved on somewhere else.', rev: r.rev });
      });
      api.patch<S & { Body: { name?: string } }>('/saves/:slot', async (req, reply) => {
        const slot = slotOf(req.params.slot);
        const name = clean(req.body?.name, 40);
        if (!name) return reply.code(400).send({ error: 'Give it a name.' });
        return slot && db.renameInningsSave(ids.get(req)!, slot, name) ? { ok: true } : reply.code(404).send({ error: 'There’s nothing saved there.' });
      });
      api.delete<S & { Querystring: { id?: string; rev?: string } }>('/saves/:slot', async (req, reply) => {
        const slot = slotOf(req.params.slot);
        const s = slot && db.inningsSave(ids.get(req)!, slot);
        if (s && ((req.query.id && Number(req.query.id) !== s.id) || (req.query.rev && Number(req.query.rev) !== s.rev))) return reply.code(409).send({ error: 'This game has moved on somewhere else.' });
        return slot && db.deleteInningsSave(ids.get(req)!, slot) ? { ok: true } : reply.code(404).send({ error: 'There’s nothing saved there.' });
      });
      api.post<S & { Body: { to?: number } }>('/saves/:slot/copy', async (req, reply) => {
        const [slot, to] = [slotOf(req.params.slot), slotOf(req.body?.to)];
        return slot && to && db.copyInningsSave(ids.get(req)!, slot, to) ? { ok: true } : reply.code(409).send({ error: 'That slot isn’t free.' });
      });
      api.post<{ Body: { id?: number; to?: number } }>('/saves/restore', async (req, reply) => {
        const to = slotOf(req.body?.to);
        return to && Number.isInteger(req.body?.id) && db.restoreInningsSave(ids.get(req)!, req.body.id!, to) ? { ok: true } : reply.code(409).send({ error: 'That slot isn’t free.' });
      });

      // ---------- the player library ----------
      api.post<{ Params: { id: string }; Body: { stars?: number } }>('/famous/:id/stars', async (req, reply) => {
        const n = req.body?.stars;
        if (!book!.famous(req.params.id) || (n !== 1 && n !== 2 && n !== 3)) return reply.code(400).send({ error: 'That didn’t count.' });
        db.addInningsStars(ids.get(req)!, req.params.id, n);
        return { ok: true };
      });
      /** The whole library, for a phone to keep so it can play without a connection. */
      api.get('/library', async (_req, reply) => {
        const { zipped } = await packed!;
        return reply.type('application/octet-stream').header('Content-Length', zipped.length).send(zipped);
      });
      api.get('/*', async (req, reply) => {
        const path = req.url.split('?')[0]!.slice('/innings/api/'.length);
        try {
          const got = book!.answer(path, req.query as Record<string, unknown>, path === 'famous' ? db.inningsStars(ids.get(req)!) : {});
          return path === 'about' ? { ...(got as About), library: (await packed!).about } : got;
        } catch (e) {
          if (e instanceof URIError) return reply.code(404).send({ error: 'Not found' });
          if (e instanceof Nope) return reply.code(e.status).send({ error: e.message });
          throw e;
        }
      });
    },
    { prefix: '/innings/api' },
  );
}
