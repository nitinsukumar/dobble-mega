import Fastify, { type FastifyRequest } from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Db, NAME_RE, newRecoveryCode, type User } from './db.ts';
import { Rooms, type Conn } from './rooms.ts';
import { DECK_IDS, deckCards, sharedSymbol, type DeckId } from '../shared/deck.ts';
import { buildCoach } from '../shared/coach.ts';
import { isBotLevel, type RoundEntry, type Standing } from '../shared/game.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';

const BASE = (process.env.BASE_PATH ?? '/glint').replace(/\/$/, '');
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const DB_FILE = process.env.DB_FILE ?? resolve('data/glint.db');
const DIST = resolve('dist');
const SEED_NAME = process.env.SEED_USER ?? 'Nitin Sugu';
const MAX_LOG = 400;

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
  }
  interface FastifyContextConfig {
    /** reachable without signing in */
    open?: boolean;
    /** rate-limited per IP: guessing codes */
    limited?: boolean;
  }
}

/** A few attempts per IP per window, so invite and recovery codes can't be guessed. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; until: number }>();
  return (ip: string) => {
    const now = Date.now();
    const h = hits.get(ip);
    if (!h || h.until < now) {
      hits.set(ip, { n: 1, until: now + windowMs });
      if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
      return true;
    }
    return ++h.n <= max;
  };
}

/** Checks a solo game's round log against the deck, so stored history is sane. */
function cleanLog(deck: DeckId, raw: unknown): RoundEntry[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_LOG) return null;
  const cards = deckCards(deck);
  const out: RoundEntry[] = [];
  for (const e of raw as Record<string, unknown>[]) {
    const held = Number(e?.held);
    const center = Number(e?.center);
    const ms = Number(e?.ms);
    const wrong = Array.isArray(e?.wrong) ? (e.wrong as unknown[]).map(Number) : [];
    if (!Number.isInteger(held) || !Number.isInteger(center) || held === center) return null;
    if (held < 0 || center < 0 || held >= cards.length || center >= cards.length) return null;
    const target = sharedSymbol(cards[held], cards[center]);
    if (Number(e.target) !== target || !Number.isFinite(ms) || ms < 0 || ms > 120_000 || wrong.length > 12) return null;
    const onCards = new Set([...cards[held], ...cards[center]]);
    if (!wrong.every((w) => Number.isInteger(w) && onCards.has(w))) return null;
    out.push({ round: Number(e.round) || out.length + 1, playerId: 'you', held, center, target, won: !!e.won, ms: Math.round(ms), wrong });
  }
  return out;
}

export function buildServer(db: Db) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, trustProxy: true });
  const rooms = new Rooms(db);
  app.addHook('onClose', async () => rooms.stop());
  const allow = limiter(20, 10 * 60_000);

  const bearer = (h: string | undefined) => (h?.startsWith('Bearer ') ? h.slice(7) : undefined);

  app.register(websocket, { options: { maxPayload: 16 * 1024 } });
  app.decorateRequest('user', null);

  app.register(
    async (api) => {
      // Everything is for the circle only, unless a route says otherwise.
      api.addHook('preHandler', async (req, reply) => {
        const cfg = req.routeOptions.config;
        if (cfg.limited && !allow(req.ip)) {
          return reply.code(429).send({ error: 'Too many tries. Wait ten minutes and try again.' });
        }
        req.user = db.userByToken(bearer(req.headers.authorization));
        if (!cfg.open && !req.user) return reply.code(401).send({ error: 'This is a private table. Ask for an invite link.' });
      });
      const admin = (req: FastifyRequest) => req.user?.isAdmin === true;

      api.get('/health', { config: { open: true } }, async () => ({ ok: true, rooms: rooms.size, playing: rooms.playing }));

      api.get<{ Params: { code: string } }>('/invites/:code', { config: { open: true, limited: true } }, async (req, reply) => {
        const info = db.inviteInfo(req.params.code);
        if (!info) return reply.code(404).send({ error: 'This invite link has been used or has expired. Ask for a new one.' });
        return info;
      });

      api.post<{ Body: { name?: string; invite?: string } }>('/users', { config: { open: true, limited: true } }, async (req, reply) => {
        const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ');
        if (!NAME_RE.test(name)) {
          return reply.code(400).send({ error: 'Use 2–20 letters or numbers. Spaces, dots, dashes and underscores are fine in the middle.' });
        }
        const res = db.createUser(name, String(req.body?.invite ?? ''));
        if ('error' in res) {
          return res.error === 'taken'
            ? reply.code(409).send({ error: `${name} is taken. Pick another name.` })
            : reply.code(403).send({ error: 'This invite link has been used or has expired. Ask for a new one.' });
        }
        return res;
      });

      api.post<{ Body: { name?: string; recoveryCode?: string } }>('/session', { config: { open: true, limited: true } }, async (req, reply) => {
        const res = db.signIn(String(req.body?.name ?? '').trim(), String(req.body?.recoveryCode ?? ''));
        if (!res) return reply.code(401).send({ error: 'That name and recovery code don’t match.' });
        return res;
      });

      api.post('/signout', async (req) => {
        db.signOut(bearer(req.headers.authorization)!);
        return { ok: true };
      });

      api.get('/me', async (req) => ({ user: req.user, stats: db.profile(req.user!.id) }));

      api.get('/me/coach', async (req) => buildCoach(db.coachRows(req.user!.id)));

      api.get<{ Params: { name: string } }>('/users/:name', async (req, reply) => {
        const user = db.userByName(req.params.name);
        if (!user) return reply.code(404).send({ error: 'No player by that name' });
        return { user, stats: db.profile(user.id) };
      });

      api.get<{ Querystring: { deck?: string } }>('/leaderboard', async (req) => {
        const deck = DECK_IDS.includes(req.query.deck as never) ? req.query.deck! : 'mega';
        return { deck, ...db.leaderboard(deck) };
      });

      api.post<{
        Body: {
          mode?: string; deck?: string; modifiers?: { mono?: boolean; spin?: boolean }; rounds?: number;
          startedAt?: number; standings?: Standing[]; seed?: number; log?: unknown;
        };
      }>('/games', async (req, reply) => {
        const user = req.user!;
        const b = req.body ?? {};
        const bad = () => reply.code(400).send({ error: 'Bad game record' });
        if (!['sprint', 'rush', 'training'].includes(String(b.mode)) || !DECK_IDS.includes(b.deck as never) || !Array.isArray(b.standings)) return bad();
        const deck = b.deck as DeckId;
        const you = b.standings.filter((s) => s.id === 'you');
        if (you.length !== 1 || b.standings.length > 10) return bad();
        const log = cleanLog(deck, b.log);
        if (!log) return bad();
        const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
        const st: Standing[] = b.standings.map((s) => ({
          id: String(s.id),
          name: s.id === 'you' ? user.name : String(s.name).slice(0, 20),
          userId: s.id === 'you' ? user.id : undefined,
          bot: s.id === 'you' ? undefined : isBotLevel(s.bot) ? s.bot : 'normal',
          rank: num(s.rank) || 1,
          score: num(s.score),
          bestStreak: num(s.bestStreak),
          avgReactionMs: num(s.avgReactionMs),
          fastestMs: num(s.fastestMs),
          wrong: num(s.wrong),
        }));
        const id = db.saveGame({
          mode: b.mode!,
          deck,
          modifiers: { mono: !!b.modifiers?.mono, spin: !!b.modifiers?.spin },
          rounds: num(b.rounds),
          roomCode: null,
          startedAt: num(b.startedAt) || Date.now(),
          endedAt: Date.now(),
          standings: st,
          seed: num(b.seed) >>> 0,
          log,
        });
        return { id };
      });

      // ---------- the circle (admin) ----------

      api.get('/admin/circle', async (req, reply) => {
        if (!admin(req)) return reply.code(403).send({ error: 'Only the host of the circle can do that.' });
        return { members: db.members(), invites: db.pendingInvites() };
      });

      api.post<{ Body: { note?: string } }>('/admin/invites', async (req, reply) => {
        if (!admin(req)) return reply.code(403).send({ error: 'Only the host of the circle can do that.' });
        return db.createInvite(req.user!.id, String(req.body?.note ?? '').trim());
      });

      api.delete<{ Params: { code: string } }>('/admin/invites/:code', async (req, reply) => {
        if (!admin(req)) return reply.code(403).send({ error: 'Only the host of the circle can do that.' });
        db.revokeInvite(req.params.code);
        return { ok: true };
      });

      api.post<{ Params: { id: string }; Body: { disabled?: boolean } }>('/admin/members/:id', async (req, reply) => {
        if (!admin(req)) return reply.code(403).send({ error: 'Only the host of the circle can do that.' });
        const id = Number(req.params.id);
        db.setDisabled(id, !!req.body?.disabled);
        if (req.body?.disabled) rooms.dropUser(id);
        return { ok: true };
      });

      api.get<{ Querystring: { token?: string } }>('/ws', { websocket: true, config: { open: true } }, (socket, req) => {
        const user = db.userByToken(req.query.token);
        if (!user) {
          socket.send(JSON.stringify({ t: 'error', code: 'auth', message: 'Sign in again to play online.' } satisfies ServerMsg));
          socket.close(4001, 'auth');
          return;
        }
        const conn: Conn = {
          userId: user.id,
          name: user.name,
          send: (msg) => {
            if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
          },
          close: () => socket.close(4001, 'removed'),
        };
        conn.send({ t: 'welcome', userId: user.id, name: user.name });
        socket.on('message', (raw: Buffer) => {
          let msg: ClientMsg;
          try {
            msg = JSON.parse(raw.toString());
          } catch {
            return;
          }
          if (msg && typeof msg.t === 'string') rooms.handle(conn, msg);
        });
        socket.on('close', () => rooms.disconnect(conn));
      });
    },
    { prefix: `${BASE}/api` },
  );

  if (existsSync(DIST)) {
    app.register(fastifyStatic, {
      root: DIST,
      prefix: `${BASE}/`,
      setHeaders(res, path) {
        if (path.includes('/assets/')) res.header('Cache-Control', 'public, max-age=31536000, immutable');
        else res.header('Cache-Control', 'no-cache');
      },
    });
    // Client-side routes fall back to the app shell.
    app.setNotFoundHandler((req, reply) => {
      const path = req.url.split('?')[0];
      if (req.method === 'GET' && path.startsWith(BASE) && !path.startsWith(`${BASE}/api`) && !/\.[a-z0-9]+$/i.test(path)) {
        return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
      }
      reply.code(404).send({ error: 'Not found' });
    });
  }
  app.get('/', (_req, reply) => reply.redirect(`${BASE}/`));
  app.get(BASE, (_req, reply) => reply.redirect(`${BASE}/`));

  return app;
}

if (process.argv[1]?.endsWith('server/index.ts')) {
  const db = new Db(DB_FILE);
  const code = process.env.SEED_RECOVERY_CODE?.trim() || newRecoveryCode();
  if (db.seedAdmin(SEED_NAME, code)) {
    console.log(`Seeded player "${SEED_NAME}". Recovery code (shown once): ${code}`);
  }
  const app = buildServer(db);
  app.listen({ port: PORT, host: HOST }).catch((e) => {
    app.log.error(e);
    process.exit(1);
  });
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => app.close().then(() => process.exit(0)));
}
