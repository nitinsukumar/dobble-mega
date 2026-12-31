import { cricketer, fill, type Candidate } from './eleven.ts';
import { newMatch, now, oversOf, surname, team, type Innings, type Kind, type Match, type Sky } from './match.ts';
import type { PitchName } from './flight.ts';
import type { Level } from './nets.ts';
import { SEAT, type Seat } from './seat.ts';
import { isNation } from './world.ts';

/** A real match, stopped at the ball where you take over. */
export interface Famous {
  id: string; title: string; year: number; day: string; kind: Kind; overs: number; event: string; stage: string;
  ground: string; pitch: PitchName; sky: Sky;
  side: 0 | 1; me: string;
  /** win, save (a draw will do) or score:200 */
  goal: string;
  /** what really happened, and what your player really did */
  real: string; did: string;
  /** balls left in a Test */
  left: number;
  toss: { won: 0 | 1; chose: 'bat' | 'bowl' };
  teams: [{ name: string; ids: string[] }, { name: string; ids: string[] }];
  innings: Innings[];
}
export interface FamousRow { id: string; title: string; year: number; kind: Kind; sides: [string, string]; who: string; ground: string; job: string; stars: number }
export interface FamousGame { match: Famous; squads: [Candidate[], Candidate[]] }

const s = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** What you're asked to do, in a line. */
export function job(f: Famous): string {
  const i = f.innings.at(-1);
  const batting = i && !i.why ? i.side : f.innings.length ? (f.innings.length === (f.kind === 'test' ? 3 : 1) ? (f.innings.at(-1)!.side ? 0 : 1) : null) : null;
  const [kind, n] = f.goal.split(':');
  if (kind === 'score') return `Make ${n}`;
  if (kind === 'save') return 'Don’t lose';
  const live = i && !i.why ? i : null;
  const target = live ? live.target : aim(f);
  if (!target || batting === null) return 'Win it';
  const want = target - (live?.runs ?? 0);
  const balls = f.kind === 'test' ? null : f.overs * 6 - (live?.balls ?? 0);
  const wkts = 10 - (live?.wickets ?? 0);
  if (batting === f.side) return balls ? `Make ${want} from ${s(balls, 'ball')}` : `Make ${want} with ${s(wkts, 'wicket')} left`;
  return balls ? `Stop them making ${want} from ${s(balls, 'ball')}` : `Take ${s(wkts, 'wicket')} before they make ${want}`;
}
/** What the side batting last has to get, before they've started. */
function aim(f: Famous): number | null {
  if (f.innings.length !== (f.kind === 'test' ? 3 : 1)) return null;
  const last = f.innings.at(-1)!.side;
  return f.innings.reduce((n, i) => n + (i.side === last ? i.runs : -i.runs), 0) + 1;
}
/** Where things stand when you walk in. */
export function scene(f: Famous): string {
  const i = f.innings.at(-1);
  if (!i) return `${f.teams[f.toss.chose === 'bat' ? f.toss.won : f.toss.won ? 0 : 1].name} are about to bat.`;
  if (i.why) return `${f.teams[i.side].name} made ${i.runs}${i.why === 'declared' ? ' and declared' : ''}. ${f.teams[i.side ? 0 : 1].name} need ${aim(f) ?? 'a reply'}.`;
  return `${f.teams[i.side].name} are ${i.runs} for ${i.wickets} after ${oversOf(i.balls)} overs${i.target ? `, chasing ${i.target}` : ''}.`;
}

/** The match as it stood, ready to be played on. */
export function takeOver(g: FamousGame, difficulty: Level, calls: Seat['calls'], seed: number): { match: Match; seat: Seat } {
  const f = g.match;
  const teams = ([0, 1] as const).map((k) => {
    const t = f.teams[k];
    const found = new Map(g.squads[k].map((c) => [c.id, c]));
    const players = t.ids.map((id) => cricketer(found.get(id)!));
    const keeper = g.squads[k].find((c) => c.role === 'keeper')?.id ?? t.ids[5]!;
    return { name: t.name, players, keeper, captain: k === f.side ? f.me : t.ids[0]! };
  }) as Match['setup']['teams'];
  const m = newMatch({ kind: f.kind, overs: f.overs, days: f.kind === 'test' ? 5 : 1, year: f.year, teams, ground: f.ground, pitch: f.pitch, sky: f.sky, home: null, seed, day: Math.round((Number(f.day.slice(5, 7)) - 1) * 30.4 + Number(f.day.slice(8, 10))), level: isNation(teams[0].name) ? 'country' : 'league', comp: f.event, knockout: /final/i.test(f.stage), star: f.me });
  // It's under way already: the weather was what it was, and nothing more is lost to it.
  m.setup.overs = f.overs;
  m.rain = null;
  delete m.weather;
  m.toss = { ...f.toss };
  m.innings = structuredClone(f.innings);
  m.news = [];
  if (f.kind === 'test') {
    // Only what's left of it matters.
    m.day = 5;
    m.allowed = [0, 0, 0, 0, f.left];
  }
  for (const b of m.innings.at(-1)?.bowl ?? []) m.tired[b.id] = Math.min(0.75, b.balls * (f.kind === 'test' ? 0.0035 : 0.008));
  const i = now(m);
  const bowls = f.goal === 'win' && !!i && (i.why ? i.side === f.side : i.side !== f.side);
  return { match: m, seat: { ...SEAT, side: f.side, me: f.me, way: i && !i.why && i.side === f.side && i.wickets >= 8 ? 'all' : 'part', difficulty, calls, captain: true, ask: bowls } };
}
/** Did you do it? Null while it can still go either way. */
export function verdict(m: Match, seat: Seat, goal: string): boolean | null {
  const [kind, n] = goal.split(':');
  if (kind === 'score') {
    const lines = m.innings.flatMap((i) => i.bat.filter((b) => b.id === seat.me).map((b) => ({ b, i })));
    const runs = lines.reduce((t, x) => t + x.b.runs, 0);
    if (runs >= Number(n)) return true;
    const last = lines.at(-1);
    return m.done || last?.b.out || last?.i.why || (!last && m.innings.some((i) => i.side === seat.side && i.why)) ? false : null;
  }
  if (!m.done) return null;
  return kind === 'save' ? m.done.winner !== (seat.side ? 0 : 1) : m.done.winner === seat.side;
}
export const whoIs = (m: Match, seat: Seat) => surname(team(m, seat.side).players.find((p) => p.id === seat.me)?.name ?? '');
/** Everyone who really played gets a card, even where the ratings run out. */
export const complete = (name: string, country: string, year: number, kind: Kind, ids: string[], known: Candidate[]): Candidate[] => {
  const have = new Map(known.map((c) => [c.id, c]));
  const spare = fill(name, country, year, kind, []);
  return ids.map((id, n) => have.get(id) ?? { ...spare[n % spare.length]!, id });
};
