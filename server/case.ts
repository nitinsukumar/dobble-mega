import type { FastifyInstance } from 'fastify';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Db } from './db.ts';
import type { Accusation, CaseProgress, Episode, StepState } from '../shared/case.ts';

/**
 * Case Closed? API, under /case/api. Same accounts and sessions as Glint.
 * Episodes are loaded from server/cases/*.ts, which stay out of the public
 * repo. A chapter is only sent once the one before it is done, and the
 * accusation is judged here, so the answer is never in the app.
 */

const CASES_DIR = resolve(import.meta.dirname, 'cases');

export async function loadEpisodes(dir = CASES_DIR): Promise<Episode[]> {
  if (!existsSync(dir)) return [];
  const out: Episode[] = [];
  for (const f of readdirSync(dir).filter((f) => /\.ts$/.test(f) && !f.endsWith('.test.ts')).sort()) {
    const mod = (await import(pathToFileURL(resolve(dir, f)).href)) as { episode?: Episode };
    if (mod.episode) out.push(mod.episode);
  }
  return out;
}

const EMPTY: CaseProgress = { done: 0, stars: [] };

function cleanState(raw: unknown): StepState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const strs = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, max).map((x) => (x as string).slice(0, 600)) : []);
  const seen: Record<string, string[]> = {};
  if (r.seen && typeof r.seen === 'object') {
    for (const [k, v] of Object.entries(r.seen as Record<string, unknown>).slice(0, 80)) seen[k.slice(0, 40)] = strs(v, 40);
  }
  return { findings: strs(r.findings, 30), cards: strs(r.cards, 80), penalty: Math.max(0, Math.min(99, Number(r.penalty) || 0)), seen };
}

export function registerCase(app: FastifyInstance, db: Db, episodesP: Promise<Episode[]> | Episode[]) {
  const bearer = (h: string | undefined) => (h?.startsWith('Bearer ') ? h.slice(7) : undefined);

  app.register(
    async (api) => {
      const episodes = await episodesP;
      const byId = new Map(episodes.map((e) => [e.id, e]));

      api.addHook('preHandler', async (req, reply) => {
        req.user = db.userByToken(bearer(req.headers.authorization));
        if (!req.user) return reply.code(401).send({ error: 'Sign in to open the case files.' });
      });

      const progressOf = (userId: number, id: string): CaseProgress => ({ ...EMPTY, ...((db.caseProgress(userId, id) as CaseProgress | null) ?? {}) });

      // An episode can go live before its later chapters are written. Players can finish
      // every written chapter; the last planned chapter only ends by solving the case.
      const total = (e: Episode) => Math.max(e.planned ?? 0, e.chapters.length);
      const lastFinishable = (e: Episode) => Math.min(total(e) - 1, e.chapters.length);

      api.get('/episodes', async (req) =>
        episodes.map((e) => ({
          id: e.id,
          title: e.title,
          blurb: e.blurb,
          chapters: [
            ...e.chapters.map((c) => ({ n: c.n, title: c.title })),
            ...Array.from({ length: Math.max(0, total(e) - e.chapters.length) }, (_, i) => ({ n: e.chapters.length + i + 1, title: '', soon: true })),
          ],
          progress: progressOf(req.user!.id, e.id),
        })),
      );

      api.get<{ Params: { id: string; n: string } }>('/episodes/:id/chapters/:n', async (req, reply) => {
        const ep = byId.get(req.params.id);
        const n = Number(req.params.n);
        const ch = ep?.chapters.find((c) => c.n === n);
        if (!ep || !ch) return reply.code(404).send({ error: 'No such chapter.' });
        const p = progressOf(req.user!.id, ep.id);
        if (n > p.done + 1) return reply.code(403).send({ error: 'Finish the chapter before this one first.' });
        return ch;
      });

      api.put<{ Params: { id: string }; Body: Partial<CaseProgress> }>('/episodes/:id/progress', async (req, reply) => {
        const ep = byId.get(req.params.id);
        if (!ep) return reply.code(404).send({ error: 'No such case.' });
        const before = progressOf(req.user!.id, ep.id);
        const b = req.body ?? {};
        // The last chapter is only finished by solving the case, which happens in /accuse.
        const maxDone = before.solved ? total(ep) : lastFinishable(ep);
        const done = Math.max(before.done, Math.min(Number(b.done) || 0, before.done + 1, maxDone));
        // Ratings for chapters already finished are final; the client only rates a chapter as it finishes it.
        const clamp = (v: unknown) => Math.max(1, Math.min(3, Number(v) || 1));
        const stars = [...before.stars.slice(0, before.done)];
        for (let i = before.done; i < done; i++) stars[i] = clamp(Array.isArray(b.stars) ? b.stars[i] : 1);
        let current: CaseProgress['current'];
        if (b.current && typeof b.current === 'object') {
          const chapter = Math.max(1, Math.min(done + 1, Number(b.current.chapter) || 1));
          const step = Math.max(0, Math.min(200, Number(b.current.step) || 0));
          const state = cleanState(b.current.state);
          if (state) current = { chapter, step, state };
        }
        const next: CaseProgress = { ...before, done, stars, current };
        db.saveCaseProgress(req.user!.id, ep.id, next);
        return next;
      });

      api.post<{ Params: { id: string }; Body: Partial<Accusation> }>('/episodes/:id/accuse', async (req, reply) => {
        const ep = byId.get(req.params.id);
        if (!ep) return reply.code(404).send({ error: 'No such case.' });
        const p = progressOf(req.user!.id, ep.id);
        if (p.done < total(ep) - 1 || ep.chapters.length < total(ep)) return reply.code(403).send({ error: 'You’re not ready to accuse anyone yet.' });
        const s = (v: unknown) => String(v ?? '').slice(0, 40);
        const a: Accusation = { suspect: s(req.body?.suspect), opportunity: s(req.body?.opportunity), proof: s(req.body?.proof), motive: req.body?.motive ? s(req.body.motive) : undefined };
        const result = ep.judge(a);
        const tries = (p.tries ?? 0) + (p.solved ? 0 : 1);
        if (result.correct && !p.solved) {
          // Fewer tries, better rating for the last chapter: 1 try 3★, 2 tries 2★, more 1★ (then capped by hints used).
          const tryStars = tries <= 1 ? 3 : tries === 2 ? 2 : 1;
          const hintStars = Number(p.current?.state?.penalty ?? 0) === 0 ? 3 : Number(p.current?.state?.penalty) <= 2 ? 2 : 1;
          const stars = [...p.stars.slice(0, total(ep) - 1), Math.min(tryStars, hintStars)];
          db.saveCaseProgress(req.user!.id, ep.id, { ...p, done: total(ep), stars, solved: true, tries, current: undefined });
        } else if (!p.solved) {
          db.saveCaseProgress(req.user!.id, ep.id, { ...p, tries });
        }
        return { ...result, tries };
      });

      api.get<{ Params: { id: string } }>('/episodes/:id/board', async (req, reply) => {
        if (!byId.has(req.params.id)) return reply.code(404).send({ error: 'No such case.' });
        return db.caseSolvers(req.params.id).filter((r) => r.done > 0);
      });
    },
    { prefix: '/case/api' },
  );
}
