import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Db, NAME_RE, newRecoveryCode } from './db.ts';
import { Rooms, type Conn } from './rooms.ts';
import { DECK_IDS } from '../shared/deck.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import type { Standing } from '../shared/game.ts';

const BASE = (process.env.BASE_PATH ?? '/glint').replace(/\/$/, '');
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const DB_FILE = process.env.DB_FILE ?? resolve('data/glint.db');
const DIST = resolve('dist');
const SEED_NAME = process.env.SEED_USER ?? 'Nitin Sugu';

export function buildServer(db: Db) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, trustProxy: true });
  const rooms = new Rooms(db);
  app.addHook('onClose', async () => rooms.stop());

  const bearer = (h: string | undefined) => (h?.startsWith('Bearer ') ? h.slice(7) : undefined);

  app.register(websocket, { options: { maxPayload: 16 * 1024 } });

  app.register(
    async (api) => {
      api.get('/health', async () => ({ ok: true, rooms: rooms.size }));

      api.post<{ Body: { name?: string } }>('/users', async (req, reply) => {
        const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ');
        if (!NAME_RE.test(name)) {
          return reply.code(400).send({ error: 'Use 2–20 letters or numbers. Spaces, dots, dashes and underscores are fine in the middle.' });
        }
        const created = db.createUser(name);
        if (!created) return reply.code(409).send({ error: `${name} is taken. If it's yours, sign in with its recovery code.` });
        return created;
      });

      api.post<{ Body: { name?: string; recoveryCode?: string } }>('/session', async (req, reply) => {
        const res = db.signIn(String(req.body?.name ?? '').trim(), String(req.body?.recoveryCode ?? ''));
        if (!res) return reply.code(401).send({ error: 'That name and recovery code don’t match.' });
        return res;
      });

      api.get('/me', async (req, reply) => {
        const user = db.userByToken(bearer(req.headers.authorization));
        if (!user) return reply.code(401).send({ error: 'Not signed in' });
        return { user, stats: db.profile(user.id) };
      });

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
        Body: { mode?: string; deck?: string; modifiers?: { mono?: boolean; spin?: boolean }; rounds?: number; startedAt?: number; standings?: Standing[] };
      }>('/games', async (req, reply) => {
        const user = db.userByToken(bearer(req.headers.authorization));
        if (!user) return reply.code(401).send({ error: 'Not signed in' });
        const b = req.body ?? {};
        if ((b.mode !== 'sprint' && b.mode !== 'rush') || !DECK_IDS.includes(b.deck as never) || !Array.isArray(b.standings)) {
          return reply.code(400).send({ error: 'Bad game record' });
        }
        const you = b.standings.filter((s) => s.id === 'you');
        if (you.length !== 1 || b.standings.length > 8) return reply.code(400).send({ error: 'Bad game record' });
        const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
        const st: Standing[] = b.standings.map((s) => ({
          id: String(s.id),
          name: s.id === 'you' ? user.name : String(s.name).slice(0, 20),
          userId: s.id === 'you' ? user.id : undefined,
          bot: s.id === 'you' ? undefined : (['easy', 'normal', 'hard', 'insane'].includes(String(s.bot)) ? s.bot : 'normal'),
          rank: num(s.rank) || 1,
          score: num(s.score),
          bestStreak: num(s.bestStreak),
          avgReactionMs: num(s.avgReactionMs),
          fastestMs: num(s.fastestMs),
          wrong: num(s.wrong),
        }));
        const id = db.saveGame({
          mode: b.mode,
          deck: b.deck!,
          modifiers: { mono: !!b.modifiers?.mono, spin: !!b.modifiers?.spin },
          rounds: num(b.rounds),
          roomCode: null,
          startedAt: num(b.startedAt) || Date.now(),
          endedAt: Date.now(),
          standings: st,
        });
        return { id };
      });

      api.get<{ Querystring: { token?: string } }>('/ws', { websocket: true }, (socket, req) => {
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
  if (db.seedUser(SEED_NAME, code)) {
    console.log(`Seeded player "${SEED_NAME}". Recovery code (shown once): ${code}`);
  }
  const app = buildServer(db);
  app.listen({ port: PORT, host: HOST }).catch((e) => {
    app.log.error(e);
    process.exit(1);
  });
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => app.close().then(() => process.exit(0)));
}
