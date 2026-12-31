import type { FastifyInstance, FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Db } from './db.ts';
import type { Outs } from '../shared/innings/match.ts';
import { fill, hash, pickEleven, powerOf, type Candidate } from '../shared/innings/eleven.ts';
import { BUILT, LANDS, NATIONS, isNation, secondString, type Best, type League, type Nation, type Power, type Top, type SeasonPack, type Side, type Tour } from '../shared/innings/world.ts';
import { complete, job, type Famous, type FamousGame, type FamousRow } from '../shared/innings/famous.ts';
import type { PitchName } from '../shared/innings/flight.ts';
import { FIRST_YEAR, FORMATS, LAST_YEAR, SORTS, type About, type Format, type GroundRow, type Player, type Rating, type Row, type Season, type Sort, type Split, type SquadRow, type TeamRow } from '../shared/innings/library.ts';

export interface InningsOptions {
  /** The player library (scripts/cricket builds it; never in the repo). Tests pass their own. */
  library?: string;
}

/** County sides that go by another name in T20: not a franchise. */
const BLAST = new Set(['Birmingham Bears', 'Wellington Firebirds', 'Auckland Aces', 'Central Stags', 'Otago Volts', 'Boland', 'Border', 'North West', 'KwaZulu-Natal Inland', 'Mpumalanga', 'Impi', 'Easterns', 'Northern Cape']);
const PAGE = 40;
export const SLOTS = 5;
/** A long career with a Test in progress is under a megabyte. */
const SAVE_LIMIT = 6 * 1024 * 1024;
const flag = <T extends { guess: unknown }>(r: T) => ({ ...r, guess: !!r.guess });

/** The Long Innings: the player library, for the host and whoever the host has let in. */
export function registerInnings(app: FastifyInstance, db: Db, opts: InningsOptions = {}): void {
  const file = opts.library ?? resolve('server/cricket-data/library.db');
  const lib = existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : null;
  app.addHook('onClose', async () => lib?.close());
  const all = <T>(sql: string, ...args: (string | number)[]) => lib!.prepare(sql).all(...args) as T[];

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
        return s ? { rev: s.rev, at: s.at, name: s.name, data: JSON.parse(s.data) as unknown } : reply.code(404).send({ error: 'There’s nothing saved there.' });
      });
      api.put<S & { Body: { base?: number; name?: string; about?: string; data?: unknown } }>('/saves/:slot', { bodyLimit: SAVE_LIMIT }, async (req, reply) => {
        const slot = slotOf(req.params.slot);
        const b = req.body ?? {};
        const name = clean(b.name, 40);
        if (!slot || !name || !Number.isInteger(b.base) || !b.data || typeof b.data !== 'object') return reply.code(400).send({ error: 'That save is damaged, so it wasn’t kept.' });
        const r = db.putInningsSave(ids.get(req)!, slot, { base: b.base!, name, about: clean(b.about, 160), data: JSON.stringify(b.data) });
        return r.ok ? { rev: r.rev } : reply.code(409).send({ error: 'This game has moved on somewhere else.', rev: r.rev });
      });
      api.patch<S & { Body: { name?: string } }>('/saves/:slot', async (req, reply) => {
        const slot = slotOf(req.params.slot);
        const name = clean(req.body?.name, 40);
        if (!name) return reply.code(400).send({ error: 'Give it a name.' });
        return slot && db.renameInningsSave(ids.get(req)!, slot, name) ? { ok: true } : reply.code(404).send({ error: 'There’s nothing saved there.' });
      });
      api.delete<S>('/saves/:slot', async (req, reply) => {
        const slot = slotOf(req.params.slot);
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

      type Q = FastifyRequest<{ Querystring: Record<string, unknown> }>;
      const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 60) : '');
      const year = (req: Q) => {
        const y = Math.round(Number(req.query.year));
        return Number.isFinite(y) ? Math.max(FIRST_YEAR, Math.min(LAST_YEAR, y)) : LAST_YEAR - 1;
      };
      const format = (req: Q): Format => (FORMATS.includes(req.query.format as Format) ? (req.query.format as Format) : 'odi');

      api.get('/about', async (): Promise<About> => {
        const a = Object.fromEntries(all<{ key: string; value: string }>('SELECT key, value FROM about').map((r) => [r.key, r.value]));
        return { matches: Number(a.matches), upTo: a.upto!, players: all<{ n: number }>('SELECT COUNT(*) AS n FROM player')[0]!.n };
      });

      /** With a name: anyone who matches, whenever they played. Without: the best of that year. */
      api.get('/players', async (req: Q): Promise<{ rows: Row[]; more: boolean }> => {
        const sort: Sort = SORTS.includes(req.query.sort as Sort) ? (req.query.sort as Sort) : 'best';
        const from = Math.max(0, Math.min(5000, Math.round(Number(req.query.from)) || 0));
        const words = text(req.query.q).normalize('NFD').toLowerCase().replace(/[^a-z ]/g, '').split(' ').filter(Boolean).slice(0, 5);
        const country = text(req.query.country);
        const by = { best: 'MAX(COALESCE(r.bat, 0), COALESCE(r.bowl, 0)) + MAX(0, MIN(COALESCE(r.bat, 0), COALESCE(r.bowl, 0)) - 45) * 0.3', bat: 'COALESCE(r.bat, 0)', bowl: 'COALESCE(r.bowl, 0)' }[sort];
        const rows = all<Row>(
          `SELECT p.id, p.name, p.country, p.role, r.bat, r.bowl, COALESCE(r.guess, 0) AS guess
           FROM player p ${words.length ? 'LEFT ' : ''}JOIN rating r ON r.player = p.id AND r.year = ? AND r.format = ?
           WHERE 1 ${words.map(() => "AND (' ' || p.sort) LIKE ?").join(' ')} ${country ? 'AND p.country = ?' : ''} ${words.length ? '' : 'AND r.guess = 0'}
           ORDER BY ${words.length ? 'p.best DESC' : `${by} DESC, p.best DESC`}, p.id LIMIT ${PAGE + 1} OFFSET ?`,
          year(req), format(req), ...words.map((w) => `% ${w}%`), ...(country ? [country] : []), from,
        );
        return { rows: rows.slice(0, PAGE).map(flag), more: rows.length > PAGE };
      });

      api.get<{ Params: { id: string } }>('/players/:id', async (req, reply): Promise<Player | void> => {
        const id = req.params.id;
        const p = all<Omit<Player, 'career' | 'ratings' | 'seasons' | 'splits' | 'teams'> & { career: string }>(
          'SELECT id, name, full_name AS fullName, born, birth_place AS birthPlace, country, role, hand, arm, bowls, height, first, last, career FROM player WHERE id = ?', id)[0];
        if (!p) return reply.code(404).send({ error: 'No player by that name.' });
        return {
          ...p,
          career: JSON.parse(p.career),
          ratings: all<Rating>('SELECT year, format, bat, bowl, avg, sr, bavg, econ, guess FROM rating WHERE player = ? ORDER BY year, format', id).map(flag),
          seasons: all<Season>('SELECT year, format, level, matches, innings, outs, runs, balls, bowled, cost, wickets, fives, caught, stumped FROM season WHERE player = ? ORDER BY year, format, level', id),
          splits: all<Split>('SELECT format, side, what, balls, runs, outs FROM split WHERE player = ? ORDER BY format, side, what', id),
          teams: all<Player['teams'][number]>('SELECT team, level, MIN(year) AS "from", MAX(year) AS "to" FROM squad WHERE player = ? GROUP BY team, level ORDER BY level DESC, MIN(year), team', id),
        };
      });

      api.get('/teams', async (req: Q): Promise<{ teams: TeamRow[] }> => ({
        teams: all<TeamRow>('SELECT DISTINCT team, level FROM squad WHERE year = ? AND format = ? GROUP BY team, level HAVING COUNT(*) >= 11 ORDER BY level DESC, team', year(req), format(req)),
      }));

      /** Everyone a side could pick that year, made up to a full squad where the records run out. */
      const COUNTRY = new Map<string, string>();
      const countryOf = (team: string) => {
        if (!COUNTRY.has(team)) COUNTRY.set(team, all<{ country: string | null }>('SELECT p.country FROM squad s JOIN player p ON p.id = s.player WHERE s.team = ? AND p.country IS NOT NULL GROUP BY p.country ORDER BY COUNT(*) DESC LIMIT 1', team)[0]?.country ?? team);
        return COUNTRY.get(team)!;
      };
      const COLUMNS = 'p.id, p.name, p.country, p.role, p.hand, p.arm, p.bowls, r.bat, r.bowl, r.avg, r.sr, r.bavg, r.econ, r.load';
      const most = { test: 260, odi: 60, t20: 24 };
      /** Who's better against what, for the few it's worth knowing about. */
      const better = new Map<string, { spin?: number; lefts?: number; outs?: Outs }>();
      if (lib && all('SELECT 1 FROM sqlite_master WHERE name = ?', 'edge').length) for (const r of all<{ player: string; spin: number; lefts: number }>('SELECT player, spin, lefts FROM edge')) better.set(r.player, { spin: r.spin, lefts: r.lefts });
      /** And how they've really been getting out, in every format together: bowled, leg before, caught, stumped. */
      const HOW: Record<string, number> = { bowled: 0, lbw: 1, caught: 2, 'caught and bowled': 2, stumped: 3 };
      if (lib) for (const r of all<{ player: string; what: string; n: number }>("SELECT player, what, SUM(outs) AS n FROM split WHERE side = 'out' GROUP BY player, what")) {
        const k = HOW[r.what];
        if (k === undefined || !r.n) continue;
        const b = better.get(r.player) ?? {};
        (b.outs ??= [0, 0, 0, 0])[k]! += r.n;
        better.set(r.player, b);
      }
      const sides = new Map<string, Candidate[]>();
      /** The same squads are asked for again and again, so the last few hundred are kept. */
      const candidates = (team: string, y: number, f: Format): Candidate[] => {
        const key = `${team}/${y}/${f}`;
        let got = sides.get(key);
        if (!got) {
          got = find(team, y, f).map((c) => ({ ...c, load: Math.min(c.load, most[f]), ...better.get(c.id) }));
          if (sides.size > 600) sides.clear();
          sides.set(key, got);
        }
        return got;
      };
      const find = (team: string, y: number, f: Format): Candidate[] => {
        const main = secondString(team);
        if (main) {
          const pool = candidates(main, y, f);
          const first = new Set(pickEleven(main, pool, f).players.map((p) => p.id));
          return fill(team, main, y, f, pool.filter((c) => !first.has(c.id)));
        }
        const land = BUILT.get(team);
        const known = all<{ n: number }>('SELECT COUNT(*) AS n FROM squad WHERE team = ? AND year = ? AND format = ?', team, y, f)[0]!.n;
        if (land && known < 11) {
          // No state squads on record here, so the country's players are shared out, always the same way.
          const clubs = LANDS[land].clubs!;
          const mine = all<Omit<Candidate, 'matches'>>(`SELECT ${COLUMNS}, c.place FROM player p JOIN rating r ON r.player = p.id AND r.year = ? AND r.format = ? LEFT JOIN place c ON c.player = p.id AND c.format = r.format WHERE p.country = ? ORDER BY MAX(r.bat, r.bowl) DESC, p.id`, y, f, land)
            .filter((r) => hash(r.id) % clubs.length === clubs.indexOf(team)).slice(0, 18);
          return fill(team, land, y, f, mine.map((r) => ({ ...r, matches: 5 })));
        }
        if (known < 16 && isNation(team)) {
          // Before a country played this format, or when it hardly did: whoever was in its other sides.
          const rows = all<Candidate>(`SELECT ${COLUMNS}, SUM(s.matches * (1 + (s.format = ?) * 3)) AS matches, c.place FROM squad s JOIN player p ON p.id = s.player JOIN rating r ON r.player = p.id AND r.year = s.year AND r.format = ? LEFT JOIN place c ON c.player = p.id AND c.format = r.format
            WHERE s.team = ? AND s.year = ? GROUP BY p.id ORDER BY matches DESC, MAX(r.bat, r.bowl) DESC, p.id LIMIT 30`, f, f, team, y);
          return fill(team, team, y, f, rows.map((r) => ({ ...r })));
        }
        const rows = all<Candidate>(
          `SELECT p.id, p.name, p.country, p.role, p.hand, p.arm, p.bowls, r.bat, r.bowl, r.avg, r.sr, r.bavg, r.econ, r.load, s.matches, c.place
           FROM squad s JOIN player p ON p.id = s.player JOIN rating r ON r.player = p.id AND r.year = s.year AND r.format = s.format LEFT JOIN place c ON c.player = p.id AND c.format = s.format
           WHERE s.team = ? AND s.year = ? AND s.format = ? ORDER BY s.matches DESC, MAX(r.bat, r.bowl) DESC, p.id LIMIT 40`, team, y, f);
        return fill(team, countryOf(team), y, f, rows.map((r) => ({ ...r })));
      };
      api.get('/candidates', async (req: Q, reply): Promise<{ squad: Candidate[] } | void> => {
        const team = text(req.query.team);
        const known = BUILT.has(team) || secondString(team) || all<{ n: number }>('SELECT COUNT(*) AS n FROM squad WHERE team = ?', team)[0]!.n;
        if (!known) return reply.code(404).send({ error: 'No side by that name.' });
        return { squad: candidates(team, year(req), format(req)) };
      });
      const powers = new Map<string, Power>();
      const powerFor = (team: string, y: number): Power => {
        const key = `${team}/${y}`;
        if (!powers.has(key)) powers.set(key, Object.fromEntries(FORMATS.map((f) => [f, powerOf(pickEleven(team, candidates(team, y, f), f))])) as unknown as Power);
        return powers.get(key)!;
      };
      /** Ranked on figures good enough to go on, and only if they played for their country that year. */
      const bestOf = (y: number): Best => Object.fromEntries(FORMATS.map((f) => {
        const top = (side: 'bat' | 'bowl') => all<Top>(
          `SELECT p.id, p.name, p.country, r.${side} AS at FROM rating r JOIN player p ON p.id = r.player
           WHERE r.year = ? AND r.format = ? AND r.guess = 0 AND EXISTS (SELECT 1 FROM squad s WHERE s.player = p.id AND s.team = p.country AND s.year = r.year AND s.format = r.format AND s.matches > 0)
           ORDER BY r.${side} DESC, p.best DESC, p.id LIMIT 30`, y, f);
        return [f, { bat: top('bat'), bowl: top('bowl') }];
      })) as unknown as Best;
      const PITCHES_AT: PitchName[] = ['true', 'lively', 'turning'];
      /** One year of cricket for someone from this country: who plays, how good they are, and the real tours. */
      const packs = new Map<string, SeasonPack>();
      api.get('/season', async (req: Q, reply): Promise<SeasonPack | void> => {
        const country = text(req.query.country);
        if (!isNation(country)) return reply.code(404).send({ error: 'No country by that name.' });
        const y = year(req);
        const key = `${country}/${y}`;
        if (packs.has(key)) return packs.get(key)!;
        const grounds = all<GroundRow>('SELECT name, city, home, matches, spin, runs, pitch FROM ground WHERE home IS NOT NULL AND matches >= 8 ORDER BY matches DESC');
        const side = (name: string, land: string): Side => {
          const here = grounds.filter((g) => g.home === land);
          const g = here.find((x) => name.toLowerCase().includes((x.city || '-').toLowerCase())) ?? here[hash(name) % Math.max(1, here.length)];
          return { name, power: powerFor(name, y), ground: g?.name ?? `${name} Cricket Ground`, pitch: g?.pitch ?? PITCHES_AT[hash(name) % 3]! };
        };
        const land = LANDS[country];
        const known = land.clubs ? [] : all<{ team: string; n: number }>("SELECT s.team, COUNT(*) AS n FROM squad s WHERE s.level = 'club' AND s.year = ? AND s.format = 'test' GROUP BY s.team ORDER BY s.team", y).filter((r) => countryOf(r.team) === country && !BUILT.has(r.team));
        const full = known.filter((r) => r.n >= 8);
        const states = land.clubs ?? (full.length >= 6 ? full : [...known].sort((a, b) => b.n - a.n).slice(0, 8)).map((r) => r.team);
        // The franchise leagues someone from here could play in: their own, and the IPL.
        const leagues: League[] = [];
        for (const n of [country, 'India'] as Nation[]) {
          const l = LANDS[n].league;
          if (!l || y < l.from || leagues.some((x) => x.name === l.name) || (n === 'India' && country === 'Pakistan' && y > 2008)) continue;
          const domestic = new Set([...(LANDS[n].clubs ?? []), ...all<{ team: string }>("SELECT DISTINCT team FROM squad WHERE level = 'club' AND format = 'test'").map((r) => r.team)]);
          const teams = all<{ team: string }>("SELECT team FROM squad WHERE level = 'club' AND year = ? AND format = 't20' AND matches > 0 GROUP BY team HAVING COUNT(*) >= 11", y).map((r) => r.team).filter((t) => !domestic.has(t) && countryOf(t) === n && !BLAST.has(t));
          if (teams.length >= 4) leagues.push({ name: l.name, country: n, teams: teams.slice(0, 10).map((t) => side(t, n)) });
        }
        const tours = all<Omit<Tour, 'grounds' | 'sides'> & { grounds: string | null; sides: string | null }>('SELECT name, start, format, n, a, b, home, grounds, sides FROM series WHERE year = ? AND (a = ? OR b = ? OR sides LIKE ?) ORDER BY start', y, country, country, `%"${country}"%`)
          .map((t) => ({ ...t, grounds: JSON.parse(t.grounds ?? '[]') as string[], sides: t.sides ? JSON.parse(t.sides) as string[] : null }));
        const pack: SeasonPack = { year: y, country, clubs: states.map((t) => side(t, country)), nations: NATIONS.map((n) => side(n, n)), best: bestOf(y), leagues, tours, grounds: grounds.filter((g) => isNation(g.home!)) };
        if (packs.size > 60) packs.clear();
        packs.set(key, pack);
        return pack;
      });
      api.get('/grounds', async (): Promise<{ grounds: GroundRow[] }> => ({ grounds: all<GroundRow>('SELECT name, city, home, matches, spin, runs, pitch FROM ground WHERE matches >= 8 ORDER BY matches DESC') }));

      // ---------- famous matches ----------
      const famous = new Map<string, Famous>();
      if (lib && all('SELECT 1 FROM sqlite_master WHERE name = ?', 'famous').length) for (const r of all<{ id: string; data: string }>('SELECT id, data FROM famous ORDER BY place')) famous.set(r.id, JSON.parse(r.data) as Famous);
      const nameOf = (id: string) => all<{ name: string }>('SELECT name FROM player WHERE id = ?', id)[0]?.name ?? '';
      api.get('/famous', async (req): Promise<{ rows: FamousRow[] }> => {
        const stars = db.inningsStars(ids.get(req)!);
        return { rows: [...famous.values()].map((f) => ({ id: f.id, title: f.title, year: f.year, kind: f.kind, sides: [f.teams[f.side].name, f.teams[f.side ? 0 : 1].name], who: nameOf(f.me), ground: f.ground, job: job(f), stars: stars[f.id] ?? 0 })) };
      });
      api.get<{ Params: { id: string } }>('/famous/:id', async (req, reply): Promise<FamousGame | void> => {
        const f = famous.get(req.params.id);
        if (!f) return reply.code(404).send({ error: 'No match by that name.' });
        const squads = f.teams.map((t) => {
          // Their rating from that year, or the nearest one.
          const known = t.ids.flatMap((id) => all<Candidate>(`SELECT ${COLUMNS}, 1 AS matches, c.place FROM player p JOIN rating r ON r.player = p.id AND r.format = ? LEFT JOIN place c ON c.player = p.id AND c.format = r.format WHERE p.id = ? ORDER BY ABS(r.year - ?) LIMIT 1`, f.kind, id, f.year));
          return complete(t.name, isNation(t.name) ? t.name : 'India', f.year, f.kind, t.ids, known).map((c) => ({ ...c, name: nameOf(c.id) || c.name, ...better.get(c.id) }));
        });
        return { match: f, squads: squads as FamousGame['squads'] };
      });
      api.post<{ Params: { id: string }; Body: { stars?: number } }>('/famous/:id/stars', async (req, reply) => {
        const n = req.body?.stars;
        if (!famous.has(req.params.id) || (n !== 1 && n !== 2 && n !== 3)) return reply.code(400).send({ error: 'That didn’t count.' });
        db.addInningsStars(ids.get(req)!, req.params.id, n);
        return { ok: true };
      });

      api.get('/squad', async (req: Q): Promise<{ rows: SquadRow[] }> => ({
        rows: all<Omit<SquadRow, 'sure'> & { sure: number }>(
          `SELECT p.id, p.name, p.country, p.role, r.bat, r.bowl, COALESCE(r.guess, 1) AS guess, s.matches, s.sure
           FROM squad s JOIN player p ON p.id = s.player LEFT JOIN rating r ON r.player = p.id AND r.year = s.year AND r.format = s.format
           WHERE s.team = ? AND s.year = ? AND s.format = ? ORDER BY s.matches DESC, MAX(COALESCE(r.bat, 0), COALESCE(r.bowl, 0)) DESC, p.id LIMIT 80`,
          text(req.query.team), year(req), format(req),
        ).map((r) => ({ ...flag(r), sure: !!r.sure })),
      }));
    },
    { prefix: '/innings/api' },
  );
}
