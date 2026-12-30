import Fastify, { type FastifyRequest } from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Db, NAME_RE, dayKey, newRecoveryCode, normEmail, type User } from './db.ts';
import { googleVerifier, type GoogleVerifier } from './google.ts';
import { Rooms, type Conn } from './rooms.ts';
import { loadEpisodes, registerCase } from './case.ts';
import { registerHandoff, type HandoffOptions } from './handoff.ts';
import { registerPocket, type PocketOptions } from './pocket.ts';
import { registerPocketDuel, type PocketDuelOptions } from './pocket-duel.ts';
import { registerBellwether, type BellwetherOptions } from './bellwether.ts';
import { registerExcuse } from './excuse.ts';
import { registerBadly, type BadlyOptions } from './badly.ts';
import { registerStack, type StackOptions } from './stack.ts';
import { registerScores } from './scores.ts';
import { registerInnings, type InningsOptions } from './innings.ts';
import { registerLastCall, type LastCallOptions } from './lastcall.ts';
import type { Episode } from '../shared/case.ts';
import { ACTIVITY_MODES, ACTIVITY_RESULTS, type ActivityGame } from '../shared/activity.ts';
import { DECK_IDS, deckCards, sharedSymbol, type DeckId } from '../shared/deck.ts';
import { buildCoach } from '../shared/coach.ts';
import { isBotLevel, type RoundEntry, type Standing } from '../shared/game.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';

const BASE = (process.env.BASE_PATH ?? '/glint').replace(/\/$/, '');
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const DB_FILE = process.env.DB_FILE ?? resolve('data/glint.db');
const DIST = resolve('dist');
/** The home page and Case Closed?, built separately (vite.site.config.ts) */
const DIST_SITE = resolve('dist-site');
const SEED_NAME = process.env.SEED_USER ?? 'Nitin Sugu';
const MAX_LOG = 400;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID?.trim() || null;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL?.trim() || null;
/** Solo modes with their own rules (not the centre-card race): best score only. */
const SIDE_MODES = ['hattrick', 'oddone', 'shrink'];
const DAILY_DECK: DeckId = 'mega';
const DAILY_MS = 60_000;

/** Everyone gets the same deck order on the same day. */
export function dailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (const ch of `glint-daily-${day}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return h >>> 0;
}

export interface ServerOptions {
  /** Google sign-in; tests pass a fake */
  google?: { clientId: string; verify: GoogleVerifier } | null;
  adminEmail?: string | null;
  /** Case Closed? episodes; tests pass their own */
  episodes?: Episode[];
  /** Word Handoff: clock, launch date and puzzle pack (tests pass their own) */
  handoff?: HandoffOptions;
  /** Pocket Letter: clock, season start and puzzle packs (tests pass their own) */
  pocket?: PocketOptions;
  /** Pocket Letter duels: clock, timers and phase lengths (tests pass their own) */
  pocketDuel?: PocketDuelOptions;
  /** Bellwether Versus rooms: clock and timers (tests pass their own) */
  bellwether?: BellwetherOptions;
  lastCall?: LastCallOptions;
  badly?: BadlyOptions;
  stack?: StackOptions;
  innings?: InningsOptions;
}

/** Shorter duel phases for the browser tests; never read in production. */
function duelTimersFromEnv(): PocketDuelOptions {
  if (process.env.NODE_ENV === 'production') return {};
  const ms = (name: string) => {
    const n = Number(process.env[name]);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  return { bidMs: ms('PL_DUEL_BID_MS'), proveMs: ms('PL_DUEL_PROVE_MS'), breakMs: ms('PL_DUEL_BREAK_MS'), revealMs: ms('PL_DUEL_REVEAL_MS') };
}

/**
 * A clock for the browser tests: PL_FAKE_NOW is the time (ms since the epoch) the server believes it is at
 * boot, and it then runs at normal speed from there. Start a few seconds before 00:00 UTC to watch a day roll over.
 * Never read in production.
 */
function fakeClockFromEnv(): (() => number) | undefined {
  if (process.env.NODE_ENV === 'production') return undefined;
  const start = Number(process.env.PL_FAKE_NOW);
  if (!process.env.PL_FAKE_NOW || !Number.isFinite(start)) return undefined;
  const offset = start - Date.now();
  return () => Date.now() + offset;
}

/** Turn a Google first name into something that passes the name rules, if possible. */
function suggestName(given: string): string {
  const s = given.normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 20);
  return NAME_RE.test(s) ? s : '';
}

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

export function buildServer(db: Db, opts: ServerOptions = {}) {
  const google =
    opts.google !== undefined ? opts.google : GOOGLE_CLIENT_ID ? { clientId: GOOGLE_CLIENT_ID, verify: googleVerifier(GOOGLE_CLIENT_ID) } : null;
  const adminEmail = opts.adminEmail !== undefined ? opts.adminEmail : ADMIN_EMAIL;
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      // The game socket signs in with ?token=…, so keep tokens out of the logs.
      serializers: { req: (req) => ({ method: req.method, url: req.url.replace(/([?&]token=)[^&]*/, '$1[hidden]'), remoteAddress: req.ip }) },
    },
    trustProxy: true,
  });
  const rooms = new Rooms(db);
  app.addHook('onClose', async () => rooms.stop());
  const allow = limiter(30, 10 * 60_000);
  const playLimit = limiter(120, 10 * 60_000);
  const troubleLimit = limiter(12, 10 * 60_000);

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
        if (!cfg.open && !req.user) return reply.code(401).send({ error: 'Sign in to play.' });
      });
      const admin = (req: FastifyRequest) => req.user?.isAdmin === true;

      api.get('/health', { config: { open: true } }, async () => ({ ok: true, rooms: rooms.size, playing: rooms.playing }));

      api.get('/config', { config: { open: true } }, async () => ({ googleClientId: google?.clientId ?? null }));

      /**
       * Sign in with Google. Known accounts go straight in; the host's email is
       * tied to the host account; anyone else with a Google account picks a name
       * and is in. Removing someone from the circle is how the host keeps them out.
       */
      api.post<{ Body: { credential?: string; name?: string; invite?: string } }>(
        '/auth/google',
        { config: { open: true, limited: true } },
        async (req, reply) => {
          if (!google) return reply.code(404).send({ error: 'Google sign-in isn’t set up yet.' });
          const id = await google.verify(String(req.body?.credential ?? ''));
          if (!id) return reply.code(401).send({ error: 'Google sign-in didn’t go through. Try again.' });
          const known = db.userByGoogle(id.sub);
          if (known) {
            if (known.disabled) return reply.code(403).send({ error: 'This account has been removed from the circle.' });
            const { disabled: _, ...user } = known;
            return { user, token: db.sessionFor(user.id) };
          }
          if (adminEmail && normEmail(id.email) === normEmail(adminEmail)) {
            const host = db.hostId();
            if (host !== null) return db.linkGoogle(host, id.sub, id.email);
          }
          const invite = String(req.body?.invite ?? '');
          const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ');
          if (!name) return { needName: true, suggested: suggestName(id.givenName), email: id.email };
          if (!NAME_RE.test(name)) {
            return reply.code(400).send({ error: 'Use 2–20 letters or numbers. Spaces, dots, dashes and underscores are fine in the middle.' });
          }
          const res = db.createGoogleUser(name, id.sub, id.email, invite || undefined);
          if ('error' in res) return reply.code(409).send({ error: `${name} is taken. Pick another name.` });
          return res;
        },
      );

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
          mode?: string; deck?: string; rounds?: number;
          startedAt?: number; standings?: Standing[]; seed?: number; log?: unknown; day?: string;
          modifiers?: { mono?: boolean; spin?: boolean; flash?: boolean };
        };
      }>('/games', async (req, reply) => {
        const user = req.user!;
        const b = req.body ?? {};
        const bad = () => reply.code(400).send({ error: 'Bad game record' });
        if (!['sprint', 'rush', 'training', 'daily', ...SIDE_MODES].includes(String(b.mode)) || !DECK_IDS.includes(b.deck as never) || !Array.isArray(b.standings)) return bad();
        const deck = b.deck as DeckId;
        const you = b.standings.filter((s) => s.id === 'you');
        if (you.length !== 1 || b.standings.length > 10) return bad();
        const solo = ['sprint', 'training', 'daily', ...SIDE_MODES].includes(b.mode!);
        if (solo && b.standings.length !== 1) return bad();
        // The Daily Glint: today's deck, one attempt, started on the server.
        const daily = b.mode === 'daily';
        if (daily && (deck !== DAILY_DECK || !b.day || !db.dailyOpen(user.id, b.day) || Number(b.seed) >>> 0 !== dailySeed(b.day))) {
          return reply.code(409).send({ error: 'That Daily Glint has already been recorded.' });
        }
        // Side modes have their own rules, so there is no round log to check.
        const log = SIDE_MODES.includes(b.mode!) ? [] : cleanLog(deck, b.log);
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
        const { id } = db.saveGame({
          mode: b.mode!,
          deck,
          modifiers: daily ? { mono: false, spin: false, flash: false } : { mono: !!b.modifiers?.mono, spin: !!b.modifiers?.spin, flash: !!b.modifiers?.flash },
          rounds: num(b.rounds),
          roomCode: null,
          startedAt: num(b.startedAt) || Date.now(),
          endedAt: Date.now(),
          standings: st,
          seed: num(b.seed) >>> 0,
          log,
        });
        if (daily) db.dailyFinish(user.id, b.day!, id, st[0].score, st[0].avgReactionMs);
        return { id };
      });

      /** A page that couldn't start, or broke, says what happened (boot/boot.js). Kept in the log, with no name on it. */
      api.post<{ Body: { page?: string; stage?: string; what?: string; screen?: string } }>('/trouble', { config: { open: true }, bodyLimit: 4096 }, async (req, reply) => {
        if (!troubleLimit(req.ip)) return reply.code(429).send({ error: 'Enough for now.' });
        const words = (v: unknown, long: number) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').slice(0, long);
        const b = req.body ?? {};
        // The room code in a link is nobody's business.
        app.log.warn({ trouble: { page: words(b.page, 80).replace(/\/r\/.*/, '/r/'), stage: words(b.stage, 12), what: words(b.what, 600), screen: words(b.screen, 30), browser: words(req.headers['user-agent'], 260) } }, 'page trouble');
        return { ok: true };
      });

      // ---------- plays from games that keep progress on the phone ----------

      /** Pocket Letter, Bellwether, Last Call and Excuse Me report each finished play so the host can see it. */
      api.post<{ Body: { game?: string; mode?: string; label?: string; score?: number; result?: string; at?: number } }>('/activity', async (req, reply) => {
        const b = req.body ?? {};
        const game = String(b.game) as ActivityGame;
        if (!(game in ACTIVITY_MODES) || !ACTIVITY_MODES[game].includes(String(b.mode))) return reply.code(400).send({ error: 'Unknown game or mode' });
        if (b.result != null && !ACTIVITY_RESULTS.includes(String(b.result))) return reply.code(400).send({ error: 'Unknown result' });
        if (!playLimit(String(req.user!.id))) return reply.code(429).send({ error: 'Too many plays at once.' });
        const score = Number.isFinite(Number(b.score)) && b.score != null ? Math.max(-1e6, Math.min(1e6, Math.round(Number(b.score)))) : null;
        // Plays held offline by the service worker arrive late: keep when they happened, within a week.
        const now = Date.now();
        const at = Number.isFinite(Number(b.at)) ? Math.min(now, Math.max(now - 7 * 24 * 3600_000, Math.round(Number(b.at)))) : now;
        db.recordActivity(req.user!.id, game, String(b.mode), String(b.label ?? '').slice(0, 60) || null, score, b.result == null ? null : String(b.result), at);
        return { ok: true };
      });

      // ---------- the Daily Glint ----------

      api.get('/daily', async (req) => ({ ...db.daily(req.user!.id, dayKey()), deck: DAILY_DECK, ms: DAILY_MS }));

      /** One go per day: the attempt counts from the moment it starts. */
      api.post('/daily/start', async (req, reply) => {
        const day = dayKey();
        if (!db.dailyStart(req.user!.id, day)) return reply.code(409).send({ error: 'You’ve played today’s Glint. A new one opens at midnight.' });
        return { day, seed: dailySeed(day), deck: DAILY_DECK, ms: DAILY_MS };
      });

      // ---------- the circle (admin) ----------

      api.get('/admin/circle', async (req, reply) => {
        if (!admin(req)) return reply.code(403).send({ error: 'Only the host of the circle can do that.' });
        return { members: db.members(), summary: db.activitySummary(), invites: db.pendingInvites(), google: !!google };
      });

      api.get('/admin/activity', async (req, reply) => {
        if (!admin(req)) return reply.code(403).send({ error: 'Only the host of the circle can do that.' });
        return { events: db.recentActivity() };
      });

      api.get<{ Params: { id: string } }>('/admin/members/:id/activity', async (req, reply) => {
        if (!admin(req)) return reply.code(403).send({ error: 'Only the host of the circle can do that.' });
        return { events: db.memberActivity(Number(req.params.id)) };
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

      /** Lets someone into The Long Innings, or takes it back. */
      api.post<{ Params: { id: string }; Body: { allowed?: boolean } }>('/admin/members/:id/innings', async (req, reply) => {
        if (!admin(req)) return reply.code(403).send({ error: 'Only the host of the circle can do that.' });
        db.setInnings(Number(req.params.id), req.body?.allowed === true);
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

  registerCase(app, db, opts.episodes ?? loadEpisodes());
  registerHandoff(app, db, opts.handoff);
  const fakeNow = fakeClockFromEnv();
  const pocketPacks = registerPocket(app, db, { ...(fakeNow && { now: fakeNow }), ...opts.pocket });
  registerPocketDuel(app, db, pocketPacks, { ...(fakeNow && { now: fakeNow }), ...duelTimersFromEnv(), ...opts.pocketDuel });
  registerBellwether(app, opts.bellwether);
  registerLastCall(app, opts.lastCall);
  registerBadly(app, opts.badly);
  registerStack(app, opts.stack);
  registerExcuse(app, db);
  registerScores(app, db);
  registerInnings(app, db, opts.innings);

  const site = existsSync(DIST_SITE);
  if (existsSync(DIST)) {
    app.register(fastifyStatic, {
      root: DIST,
      prefix: `${BASE}/`,
      setHeaders(res, path) {
        if (path.includes('/assets/')) res.header('Cache-Control', 'public, max-age=31536000, immutable');
        else res.header('Cache-Control', 'no-cache');
      },
    });
    if (site) {
      // The home page at / and Case Closed? at /case/, from the second build.
      app.register(fastifyStatic, {
        root: DIST_SITE,
        prefix: '/',
        decorateReply: false,
        setHeaders(res, path) {
          if (path.includes('/assets/')) res.header('Cache-Control', 'public, max-age=31536000, immutable');
          else res.header('Cache-Control', 'no-cache');
        },
      });
    }
    // Client-side routes fall back to their app shell.
    app.setNotFoundHandler((req, reply) => {
      const path = req.url.split('?')[0];
      const page = req.method === 'GET' && !/\.[a-z0-9]+$/i.test(path);
      if (page && path.startsWith(BASE) && !path.startsWith(`${BASE}/api`)) {
        return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
      }
      if (page && site && (path === '/case' || (path.startsWith('/case/') && !path.startsWith('/case/api')))) {
        return reply.header('Cache-Control', 'no-cache').sendFile('case/index.html', DIST_SITE);
      }
      if (page && site && path.startsWith('/handoff/') && !path.startsWith('/handoff/api')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('handoff/index.html', DIST_SITE);
      }
      if (page && site && path.startsWith('/pocket/') && !path.startsWith('/pocket/api')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('pocket/index.html', DIST_SITE);
      }
      if (page && site && path.startsWith('/bellwether/') && !path.startsWith('/bellwether/api')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('bellwether/index.html', DIST_SITE);
      }
      if (page && site && path.startsWith('/lastcall/') && !path.startsWith('/lastcall/api')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('lastcall/index.html', DIST_SITE);
      }
      if (page && site && path.startsWith('/badly/') && !path.startsWith('/badly/api')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('badly/index.html', DIST_SITE);
      }
      if (page && site && path.startsWith('/stack/') && !path.startsWith('/stack/api')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('stack/index.html', DIST_SITE);
      }
      if (page && site && path.startsWith('/loveall/')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('loveall/index.html', DIST_SITE);
      }
      if (page && site && path.startsWith('/innings/') && !path.startsWith('/innings/api')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('innings/index.html', DIST_SITE);
      }
      if (page && site && path.startsWith('/excuse/') && !path.startsWith('/excuse/api')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('excuse/index.html', DIST_SITE);
      }
      reply.code(404).send({ error: 'Not found' });
    });
  }
  if (!site) app.get('/', (_req, reply) => reply.redirect(`${BASE}/`));
  else {
    app.get('/admin', (_req, reply) => reply.redirect('/admin/'));
    app.get('/handoff', (_req, reply) => reply.redirect('/handoff/'));
    app.get('/pocket', (_req, reply) => reply.redirect('/pocket/'));
    app.get('/bellwether', (_req, reply) => reply.redirect('/bellwether/'));
    app.get('/lastcall', (_req, reply) => reply.redirect('/lastcall/'));
    app.get('/scores', (_req, reply) => reply.redirect('/scores/'));
    app.get('/badly', (_req, reply) => reply.redirect('/badly/'));
    app.get('/stack', (_req, reply) => reply.redirect('/stack/'));
    app.get('/loveall', (_req, reply) => reply.redirect('/loveall/'));
    app.get('/innings', (_req, reply) => reply.redirect('/innings/'));
    app.get('/excuse', (_req, reply) => reply.redirect('/excuse/'));
  }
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
