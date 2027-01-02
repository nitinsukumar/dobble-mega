import { LEVEL } from './confidence.ts';
import type { Dare } from './dares.ts';
import type { Side } from './batting.ts';
import type { Style } from './bowling.ts';
import type { Confidence } from './confidence.ts';
import type { PitchName } from './flight.ts';
import { lawsFor, resources, revised, type Laws, type Tier } from './laws.ts';
import type { Book, Eyes } from './notebook.ts';

/** A whole match as plain data: it can be saved after any ball and picked up on another phone. */
export type Kind = 'test' | 'odi' | 't20';
export interface Cricketer {
  id: string; name: string; bat: number; bowl: number;
  /** what they'd do against a Test nation: runs per wicket, runs per 100 balls, runs a wicket and an over */
  avg: number; sr: number; bavg: number; econ: number;
  hand: Side; arm: Side; style: Style | null; pace: number;
  role: 'batter' | 'bowler' | 'allrounder' | 'keeper';
  /** -1 to 1: how it's been going lately; and 0 to 1: how tired they start */
  form?: number; tired?: number;
  /** extra help a career has earned, 0 to 1 by skill */
  skills?: Record<string, number>;
  /** -1 to 1: better against spin than pace, and better bowling to left-handers */
  spin?: number; lefts?: number;
  /** how they've really been getting out: bowled, leg before, caught, stumped */
  outs?: Outs;
}
export type Outs = [number, number, number, number];
export interface Eleven { name: string; players: Cricketer[]; captain: string; keeper: string; /** named substitutes, and anyone they've replaced */ bench?: Cricketer[] }
export type Sky = 'sun' | 'cloud' | 'night';
export interface Setup {
  kind: Kind;
  /** overs an innings, or a day in a Test */
  overs: number;
  days: number;
  year: number;
  teams: [Eleven, Eleven];
  ground: string;
  pitch: PitchName;
  sky: Sky;
  /** which side plays at home, if either */
  home: 0 | 1 | null;
  seed: number;
  /** what decides the rules, beyond the year: the day of it, the kind of cricket, and whether someone has to win */
  day?: number; level?: Tier; comp?: string; knockout?: boolean;
  /** who you are, so a super over comes to you */
  star?: string;
  /** a super over: two wickets and it's done */
  super?: boolean; wickets?: number;
}
export type How = 'bowled' | 'lbw' | 'caught' | 'stumped' | 'run out' | 'hit wicket';
export type Extra = 'wide' | 'no-ball' | 'bye' | 'leg bye' | null;
export interface Outcome {
  /** off the bat */
  runs: number;
  boundary?: boolean;
  extra?: Extra;
  /** byes and leg byes run, or wides that ran away */
  extras?: number;
  out?: How | null;
  fielder?: string | null;
  /** a run out at the other end */
  partner?: boolean;
  hand?: boolean;
  /** a bouncer, and a no-ball that wasn't for overstepping */
  short?: boolean; high?: boolean;
}
export interface BatLine { id: string; runs: number; balls: number; fours: number; sixes: number; out: string | null; how: How | null }
export interface BowlLine { id: string; balls: number; runs: number; wickets: number; maidens: number; extras: number; over: number }
export interface Innings {
  side: 0 | 1;
  runs: number; wickets: number; balls: number;
  extras: { wide: number; 'no-ball': number; bye: number; 'leg bye': number };
  bat: BatLine[];
  bowl: BowlLine[];
  /** who's in, by id */
  striker: string | null; partner: string | null; bowler: string | null; last: string | null;
  next: string | null;
  stand: { runs: number; balls: number };
  falls: { runs: number; balls: number; id: string }[];
  overs: number[];
  target: number | null;
  /** balls since a new one was taken */
  age: number;
  over: Mark[];
  free: boolean;
  why: 'all out' | 'overs' | 'won' | 'declared' | 'time' | null;
  /** overs this innings can last, and what it has to work with after any rain (per cent of a fresh fifty overs) */
  cap?: number; res?: number;
  /** bouncers this over */
  short?: number;
}
export interface Mark { runs: number; out: boolean; extra: Extra }
export interface Result { winner: 0 | 1 | null; text: string; tie?: boolean; best: string | null; /** a drawn match: who led on first innings */ lead?: 0 | 1 | null; }
/** A session of a Test, or a quarter of a limited match. */
export interface Spell { sky: Sky; balls: number; /** overs rain took */ lost: number }
export interface Match {
  v: 1;
  setup: Setup;
  dice: number;
  toss: { won: 0 | 1; chose: 'bat' | 'bowl' } | null;
  innings: Innings[];
  /** Tests: the day (from 1) and balls bowled in it */
  day: number; today: number;
  /** balls a day after rain */
  allowed: number[];
  field: Record<0 | 1, FieldPlan>;
  /** how worn out each bowler is, 0 fresh to 1 */
  tired: Record<string, number>;
  /** how confident the players you've played as are; matches saved before this have none */
  sure?: Record<string, Confidence>;
  /** how much pressure you've put each batter under, 0 to 1 */
  squeeze?: Record<string, number>;
  /** something to aim for this over */
  dare?: Dare | null;
  reviews: [number, number];
  news: string[];
  done: Result | null;
  /** everything below came later: a match without `laws` began before them, and finishes on the old rules */
  laws?: Laws;
  weather?: Spell[][];
  /** a shower still to come, that nobody knows about */
  rain?: { innings: number; over: number; lost: number } | null;
  /** super overs, each a little match of its own */
  extra?: Match[];
  /** what you've found out about the batters, and what the bowlers have found out about you */
  book?: Book; eyes?: Eyes;
}
/** `attack` runs from -1, everyone back, to 1, everyone round the bat. */
export interface FieldPlan { attack: number; /** fields set by hand, by bowler, for a right-hander */ own: Record<string, { x: number; y: number }[]> }

export const KIND: Record<Kind, { name: string; overs: number; days: number; reviews: number }> = {
  test: { name: 'Test', overs: 90, days: 5, reviews: 3 }, odi: { name: 'One-day', overs: 50, days: 1, reviews: 2 }, t20: { name: 'T20', overs: 20, days: 1, reviews: 2 },
};
const other = (s: 0 | 1): 0 | 1 => (s ? 0 : 1);
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** The next random number, kept in the match so a saved game goes on the same way. */
export function draw(m: { dice: number }): number {
  m.dice = (m.dice + 0x6d2b79f5) >>> 0;
  let t = m.dice;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function newMatch(setup: Setup): Match {
  const m: Match = {
    v: 1, setup, dice: setup.seed >>> 0, toss: null, innings: [], day: 1, today: 0, allowed: [], tired: {}, news: [], done: null,
    field: { 0: { attack: 0, own: {} }, 1: { attack: 0, own: {} } },
    reviews: [0, 0], laws: lawsFor(setup), rain: null,
  };
  m.reviews = [m.laws!.reviews, m.laws!.reviews];
  for (const t of setup.teams) for (const p of [...t.players, ...(t.bench ?? [])]) m.tired[p.id] = p.tired ?? 0;
  if (setup.super) return m;
  if (setup.kind === 'test') {
    m.weather = Array.from({ length: setup.days }, (_, d) => {
      const dull = draw(m) < DULL[setup.sky];
      return [0, 1, 2].map((k): Spell => {
        const cloud = draw(m) < 0.22 ? !dull : dull;
        const all = Math.round(setup.overs / 3);
        // It can rain all day, but not on the first morning.
        const lost = cloud && draw(m) < 0.28 ? Math.round(all * Math.min(d || k ? 1 : 0.6, 0.25 + draw(m))) : 0;
        return { sky: cloud ? 'cloud' : setup.sky === 'night' && k ? 'night' : 'sun', balls: (all - lost) * 6, lost };
      });
    });
    m.allowed = m.weather.map((day) => day.reduce((n, x) => n + x.balls, 0));
  } else if (setup.sky === 'cloud' && setup.overs >= 20 && draw(m) < 0.12) {
    setup.overs = Math.round(setup.overs * (0.55 + 0.3 * draw(m)));
    m.news.push(`Rain delayed the start. ${setup.overs} overs a side.`);
  }
  if (limited(m)) {
    m.weather = [[0, 1, 2, 3].map((): Spell => ({ sky: setup.sky === 'night' ? 'night' : draw(m) < DULL[setup.sky] ? 'cloud' : 'sun', balls: 0, lost: 0 }))];
    if (setup.overs >= 15 && draw(m) < { cloud: 0.14, night: 0.05, sun: 0.03 }[setup.sky]) m.rain = { innings: draw(m) < 0.5 ? 0 : 1, over: Math.round(setup.overs * (0.2 + 0.5 * draw(m))), lost: Math.max(2, Math.round(setup.overs * (0.1 + 0.25 * draw(m)))) };
  }
  return m;
}
/** How likely a stretch is to be cloudy, from the forecast. */
const DULL: Record<Sky, number> = { sun: 0.15, cloud: 0.7, night: 0.15 };
/** What it's like overhead just now. */
export function skyNow(m: Match): Sky {
  if (!m.weather) return m.setup.sky;
  if (limited(m)) return m.weather[0]![Math.max(0, Math.min(3, Math.floor((m.innings.length - 1 + (now(m)?.balls ?? 0) / (capOf(m) * 6)) * 2)))]!.sky;
  const day = m.weather[m.day - 1] ?? m.weather.at(-1)!;
  let left = m.today;
  return (day.find((s) => (left -= s.balls) < 0) ?? day.at(-1)!).sky;
}

export const team = (m: Match, side: 0 | 1) => m.setup.teams[side];
export const now = (m: Match): Innings | null => m.innings.at(-1) ?? null;
export const man = (m: Match, id: string | null): Cricketer | null => {
  if (!id) return null;
  for (const t of m.setup.teams) { const p = t.players.find((x) => x.id === id) ?? t.bench?.find((x) => x.id === id); if (p) return p; }
  return null;
};
export const nameOf = (m: Match, id: string | null) => man(m, id)?.name ?? '';
/** "Sachin Tendulkar" as a scorecard has it. */
export const surname = (name: string) => name.split(' ').slice(1).join(' ') || name;
export const limited = (m: Match) => m.setup.kind !== 'test';
/** Overs in this innings, as things stand: rain can shorten one. */
export const capOf = (m: Match) => now(m)?.cap ?? m.setup.overs;
/** Wickets that end an innings. */
export const wicketsIn = (m: Match) => m.setup.wickets ?? 10;
export const maxOvers = (m: Match) => (limited(m) ? capOf(m) : Infinity);
export const quota = (m: Match) => (limited(m) ? Math.ceil(capOf(m) / 5) : Infinity);
export const oversOf = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;
export const totals = (m: Match, side: 0 | 1) => m.innings.filter((i) => i.side === side).reduce((s, i) => s + i.runs, 0);
/** Balls left in the match (a Test) or the innings. */
export function ballsLeft(m: Match): number {
  const i = now(m);
  if (limited(m)) return capOf(m) * 6 - (i?.balls ?? 0);
  return m.allowed.slice(m.day - 1).reduce((s, n) => s + n, 0) - m.today;
}
export const toWin = (m: Match) => { const i = now(m); return i?.target ? Math.max(0, i.target - i.runs) : null; };

// ---------- what has to be decided ----------

export type Need = { what: 'toss' | 'openers' | 'batter' | 'bowler' | 'follow-on'; side: 0 | 1 } | { what: 'ball' | 'done'; side: null };
export function need(m: Match): Need {
  if (m.done) return { what: 'done', side: null };
  if (!m.toss) return { what: 'toss', side: tossWinner(m) };
  const i = now(m);
  if (!i || i.why) {
    if (m.innings.length === 2 && canEnforce(m)) return { what: 'follow-on', side: m.innings[0].side };
    return { what: 'openers', side: nextSide(m) };
  }
  if (!i.striker || !i.partner) return { what: i.bat.length < 2 ? 'openers' : 'batter', side: i.side };
  if (!i.bowler) return { what: 'bowler', side: other(i.side) };
  return { what: 'ball', side: null };
}
const tossWinner = (m: Match): 0 | 1 => (((m.setup.seed >>> 3) ^ (m.setup.seed >>> 11)) & 1 ? 1 : 0);
export function takeToss(m: Match, chose: 'bat' | 'bowl') {
  const won = tossWinner(m);
  m.toss = { won, chose };
  m.news.push(`${team(m, won).name} won the toss and chose to ${chose}.`);
}
const firstIn = (m: Match): 0 | 1 => (m.toss!.chose === 'bat' ? m.toss!.won : other(m.toss!.won));
const canEnforce = (m: Match) => !limited(m) && m.innings.length === 2 && m.innings[0].side !== m.innings[1].side && m.innings[0].runs - m.innings[1].runs >= (m.setup.days >= 5 ? 200 : m.setup.days >= 3 ? 150 : 100);
const nextSide = (m: Match): 0 | 1 => (m.innings.length === 0 ? firstIn(m) : other(m.innings.at(-1)!.side));

/** What the side about to bat last needs, or null if they aren't batting last. */
export function chase(m: Match, side: 0 | 1 = nextSide(m)): number | null {
  const n = m.innings.length;
  if (limited(m) ? n !== 1 : n !== 3) return null;
  const first = m.innings[0]!;
  const res = resources(m.setup.overs, 0);
  if (limited(m) && first.res !== undefined && Math.abs(first.res - res) > 0.01) return revised(first.runs, first.res, res);
  return totals(m, other(side)) - totals(m, side) + 1;
}
/** Each side may send on one of its substitutes at the break: a bowler for a batter who's done, or the other way round. */
function impact(m: Match, batting: 0 | 1) {
  for (const side of [0, 1] as const) {
    const t = team(m, side);
    const free = t.players.filter((p) => p.id !== t.keeper && p.id !== t.captain && p.id !== m.setup.star);
    const best = (get: (p: Cricketer) => number, ok: (p: Cricketer) => boolean) => (t.bench ?? []).filter(ok).sort((a, b) => get(b) - get(a))[0];
    const bowls = [...t.players].filter((p) => p.style && p.id !== t.keeper).sort((a, b) => b.bowl - a.bowl);
    const on = side === batting ? best((p) => p.bat, () => true) : best((p) => p.bowl, (p) => !!p.style);
    const off = side === batting ? free.sort((a, b) => a.bat - b.bat)[0] : free.filter((p) => !bowls.slice(0, 5).includes(p)).sort((a, b) => a.bat + a.bowl - b.bat - b.bowl)[0];
    if (!on || !off || (side === batting ? on.bat < off.bat + 12 : on.bowl < (bowls[4]?.bowl ?? 0) + 3)) continue;
    t.players = t.players.filter((p) => p !== off);
    t.players.splice(side === batting ? 5 : t.players.length, 0, on);
    t.bench = [...t.bench!.filter((p) => p !== on), off];
    m.news.push(`${on.name} comes on for ${off.name} as ${t.name}’s impact player.`);
  }
}

export function openInnings(m: Match, side: 0 | 1 = nextSide(m)) {
  const n = m.innings.length;
  const target = chase(m, side);
  if (m.laws && n) m.reviews = [m.laws.reviews, m.laws.reviews];
  if (n === 1 && m.laws?.impact) impact(m, side);
  m.innings.push({
    side, runs: 0, wickets: 0, balls: 0, extras: { wide: 0, 'no-ball': 0, bye: 0, 'leg bye': 0 }, bat: [], bowl: [], striker: null, partner: null, bowler: null, last: null, next: null,
    stand: { runs: 0, balls: 0 }, falls: [], overs: [], target, age: 0, over: [], free: false, why: null,
    ...(m.laws && limited(m) ? { cap: m.setup.overs, res: resources(m.setup.overs, 0) } : {}),
  });
  // A rest between innings.
  for (const id in m.tired) m.tired[id] = Math.max(0, m.tired[id] - 0.35);
}
/** Sends the side that has just batted straight back in, or doesn't. */
export function followOn(m: Match, enforce: boolean) {
  const side = m.innings[1].side;
  m.news.push(enforce ? `${team(m, side).name} follow on.` : `${team(m, other(side)).name} bat again.`);
  openInnings(m, enforce ? side : other(side));
}
export function sendIn(m: Match, id: string) {
  const i = now(m)!;
  if (i.bat.some((b) => b.id === id)) return;
  i.bat.push({ id, runs: 0, balls: 0, fours: 0, sixes: 0, out: null, how: null });
  if (!i.striker) i.striker = id;
  else i.partner = id;
}
/** Who can still come in, in batting order. */
export const waiting = (m: Match) => { const i = now(m)!; return team(m, i.side).players.filter((p) => !i.bat.some((b) => b.id === p.id)); };
export function bowlLine(i: Innings, id: string): BowlLine {
  let b = i.bowl.find((x) => x.id === id);
  if (!b) i.bowl.push((b = { id, balls: 0, runs: 0, wickets: 0, maidens: 0, extras: 0, over: 0 }));
  return b;
}
export const canBowl = (m: Match, id: string) => {
  const i = now(m)!;
  return i.last !== id && team(m, other(i.side)).keeper !== id && (i.bowl.find((b) => b.id === id)?.balls ?? 0) < quota(m) * 6;
};
export function giveBall(m: Match, id: string) {
  const i = now(m)!;
  i.bowler = id;
  i.over = [];
  if (m.laws) i.short = 0;
  bowlLine(i, id).over = 0;
}

// ---------- the ball in the book ----------

const credit = new Set<How>(['bowled', 'lbw', 'caught', 'stumped', 'hit wicket']);
export function record(m: Match, o: Outcome): Mark {
  const i = now(m)!;
  const { striker, partner, bowler } = i;
  const bat = i.bat.find((b) => b.id === striker)!;
  const bowl = bowlLine(i, bowler!);
  const extra = o.extra ?? null;
  const wide = extra === 'wide';
  const legal = !wide && extra !== 'no-ball';
  const penalty = legal ? 0 : 1;
  const more = o.extras ?? 0;
  const runs = o.runs + penalty + more;
  // Only a run out counts off a no-ball or a free hit; stumpings can come off a wide.
  let out = o.out ?? null;
  if (out && out !== 'run out' && (extra === 'no-ball' || i.free || (wide && out !== 'stumped'))) out = null;
  i.runs += runs;
  i.stand.runs += runs;
  if (extra) i.extras[extra] += penalty + more;
  if (extra === 'no-ball') { /* any more run off it are the batter's */ }
  bat.runs += o.runs;
  if (!wide) { bat.balls++; i.stand.balls++; }
  if (o.boundary) { if (o.runs === 6) bat.sixes++; else if (o.runs === 4) bat.fours++; }
  const against = o.runs + penalty + (wide ? more : 0);
  bowl.runs += against;
  bowl.over += against;
  if (!legal) bowl.extras += penalty;
  if (legal) { i.balls++; i.age++; bowl.balls++; m.today++; }
  const mark: Mark = { runs: o.runs + more, out: !!out, extra };
  i.over.push(mark);
  if (limited(m)) i.free = extra === 'no-ball' ? (m.laws ? m.laws.free === 'all' || (m.laws.free === 'foot' && !o.high) : m.setup.year >= 2008) : i.free && !legal;
  if (o.short && m.laws) i.short = (i.short ?? 0) + 1;

  const ran = o.boundary ? 0 : o.runs + more;
  if (ran % 2) [i.striker, i.partner] = [i.partner, i.striker];
  if (out) {
    const gone = out === 'run out' && o.partner ? partner! : striker!;
    const line = i.bat.find((b) => b.id === gone)!;
    line.how = out;
    line.out = describeOut(m, out, bowler!, o.fielder ?? null);
    i.wickets++;
    // However they got out, they start again next time.
    if (m.squeeze) delete m.squeeze[gone];
    if (m.sure?.[gone]) m.sure[gone]!.bat = LEVEL;
    if (credit.has(out)) bowl.wickets++;
    i.falls.push({ runs: i.runs, balls: i.balls, id: gone });
    i.stand = { runs: 0, balls: 0 };
    if (i.striker === gone) i.striker = null;
    else i.partner = null;
    if (line.runs >= 50) m.news.push(`${nameOf(m, gone)} out for ${line.runs}.`);
  }
  const style = man(m, bowler)?.style;
  if (legal) m.tired[bowler!] = clamp(m.tired[bowler!] + (style === 'offspin' || style === 'legspin' ? 0.0045 : 0.0085) * (limited(m) ? 1.3 : 1), 0, 1);
  if (legal && i.balls % 6 === 0) endOver(m, i, bowl);
  finish(m, i);
  if (legal && !i.why && i.balls % 6 === 0) weather(m, i);
  return mark;
}
function endOver(m: Match, i: Innings, bowl: BowlLine) {
  const before = i.overs.reduce((s, n) => s + n, 0);
  i.overs.push(i.runs - before);
  if (bowl.over === 0) bowl.maidens++;
  i.last = i.bowler;
  i.bowler = null;
  [i.striker, i.partner] = [i.partner, i.striker];
  for (const id in m.tired) if (id !== i.last) m.tired[id] = Math.max(0, m.tired[id] - 0.0045);
  if (!limited(m) && i.age >= 480) { i.age = 0; m.news.push('They’ve taken the new ball.'); }
}
function describeOut(m: Match, how: How, bowler: string, fielder: string | null) {
  const b = surname(nameOf(m, bowler));
  const f = fielder ? surname(nameOf(m, fielder)) : '';
  const keeps = fielder && m.setup.teams.some((t) => t.keeper === fielder) ? '†' : '';
  switch (how) {
    case 'bowled': return `b ${b}`;
    case 'lbw': return `lbw b ${b}`;
    case 'caught': return fielder === bowler ? `c & b ${b}` : `c ${keeps}${f || 'sub'} b ${b}`;
    case 'stumped': return `st †${f} b ${b}`;
    case 'run out': return `run out${f ? ` (${f})` : ''}`;
    case 'hit wicket': return `hit wicket b ${b}`;
  }
}

/** Rain, clouds and sunshine come and go between overs. */
function weather(m: Match, i: Innings) {
  if (!m.weather) return;
  const gone = i.balls / 6;
  if (m.rain && m.rain.innings === m.innings.length - 1 && gone >= m.rain.over) {
    const { lost } = m.rain;
    m.rain = null;
    const first = m.innings.length === 1;
    const was = capOf(m);
    const to = Math.max(gone + 2, Math.round(m.setup.overs * 0.4), m.setup.kind === 't20' ? 5 : 20, was - (first ? Math.ceil(lost / 2) : lost));
    if (to >= was) return;
    i.res = i.res! - resources(was - gone, i.wickets) + resources(to - gone, i.wickets);
    i.cap = to;
    if (first) { m.setup.overs = to; m.news.push(`Rain. The match is cut to ${to} overs a side.`); return; }
    i.target = revised(m.innings[0]!.runs, m.innings[0]!.res!, i.res);
    m.news.push(`Rain. ${team(m, i.side).name} now need ${i.target} in ${to} overs.`);
    if (i.runs >= i.target || i.balls >= to * 6) finish(m, i);
    return;
  }
  if (limited(m)) return;
  // The end of a session: anything the rain took goes before the next one.
  let at = 0;
  const day = m.weather[m.day - 1] ?? [];
  day.forEach((s, k) => {
    at += s.balls;
    const next = day[k + 1];
    // An innings that ended in the middle of an over puts the overs out of step with the clock.
    if (at > m.today || at <= m.today - 6 || !next) return;
    const lost = next.lost;
    if (lost) m.news.push(`Rain after ${k ? 'tea' : 'lunch'}: ${lost} overs lost.`);
    else if (next.sky !== s.sky) m.news.push(next.sky === 'cloud' ? 'Cloud has come over. The ball should swing more.' : next.sky === 'night' ? 'The lights are on.' : 'The sun’s out.');
  });
}

export function declare(m: Match) { const i = now(m)!; i.why = 'declared'; close(m, i); }
function finish(m: Match, i: Innings) {
  if (i.target !== null && i.runs >= i.target) i.why = 'won';
  else if (i.wickets >= wicketsIn(m) || (i.wickets > 0 && (!i.striker || !i.partner) && !waiting(m).length)) i.why = 'all out';
  else if (limited(m) && i.balls >= capOf(m) * 6) i.why = 'overs';
  // A day can be lost altogether, so there may be more than one to turn over.
  while (!limited(m) && m.today >= m.allowed[m.day - 1]) {
    if (m.day >= m.setup.days) { if (!i.why) i.why = 'time'; break; }
    else {
      m.news.push(m.allowed[m.day - 1] ? `Stumps, day ${m.day}: ${team(m, i.side).name} ${i.runs}/${i.wickets}.` : `Rain all day. No play on day ${m.day}.`);
      m.day++;
      m.today = 0;
      for (const id in m.tired) m.tired[id] = Math.max(0, m.tired[id] - 0.45);
      const late = m.weather?.[m.day - 1]?.[0]?.lost;
      if (late && m.allowed[m.day - 1]) m.news.push(`Rain in the morning of day ${m.day}: ${late} overs lost.`);
    }
  }
  if (i.why) close(m, i);
}
function close(m: Match, i: Innings) {
  i.bowler = null;
  m.news.push(`${team(m, i.side).name} ${i.runs}${i.wickets < wicketsIn(m) ? `/${i.wickets}` : ' all out'}${i.why === 'declared' ? ' declared' : ''} (${oversOf(i.balls)} overs).`);
  const [a, b] = [totals(m, 0), totals(m, 1)];
  const n = m.innings.length;
  const end = (winner: 0 | 1 | null, text: string, tie = false) => { m.done = { winner, text, tie, best: bestOf(m, winner), ...(m.laws && !limited(m) ? { lead: leadOf(m) } : {}) }; };
  const rained = limited(m) && n === 2 && i.target !== null && i.target !== a + b - i.runs + 1 ? ', by the rain rule' : '';
  const s = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`;
  if (i.why === 'won') {
    const left = i.target !== null && limited(m) ? ` with ${s(capOf(m) * 6 - i.balls, 'ball')} left` : '';
    return end(i.side, `${team(m, i.side).name} won by ${s(wicketsIn(m) - i.wickets, 'wicket')}${left}${rained}`);
  }
  if (i.why === 'time') return end(null, 'Match drawn');
  if (limited(m) ? n === 2 : n === 4) {
    // Short of a target the rain moved, it's the target that counts.
    const short = limited(m) && i.target !== null ? i.target - 1 - i.runs : Math.abs(a - b);
    if (!short) return m.laws ? level(m, end) : superOver(m, end);
    const w: 0 | 1 = limited(m) && i.target !== null ? other(i.side) : a > b ? 0 : 1;
    return end(w, `${team(m, w).name} won by ${s(short, 'run')}${rained}`);
  }
  // All out twice and still behind.
  if (!limited(m) && n === 3 && totals(m, i.side) < totals(m, other(i.side)) && m.innings.filter((x) => x.side === i.side).length === 2) {
    const w = other(i.side);
    return end(w, `${team(m, w).name} won by an innings and ${s(Math.abs(a - b), 'run')}`);
  }
}
/** Who made more in the first innings of a Test, once the second side has finished or gone past. */
function leadOf(m: Match): 0 | 1 | null {
  const [a, b] = m.innings;
  if (!a || !b || a.runs === b.runs) return null;
  return b.runs > a.runs ? b.side : b.why && b.why !== 'time' ? a.side : null;
}
/** Scores level: whatever they did about it that year. */
function level(m: Match, end: (w: 0 | 1 | null, t: string, tie?: boolean) => void) {
  const how = m.laws!.tie;
  if (m.setup.super || how === 'tie') return end(null, 'Match tied', true);
  if (how === 'bowl-out') {
    const best = (side: 0 | 1) => [...team(m, side).players].sort((x, y) => y.bowl - x.bowl).slice(0, 5).reduce((n, p) => n + p.bowl, 0);
    const w: 0 | 1 = draw(m) < best(0) / (best(0) + best(1)) ? 0 : 1;
    return end(w, `Match tied. ${team(m, w).name} won the bowl-out`, true);
  }
  another(m);
}
/** Sets up a super over. Whoever batted last bats first; your best hitters go in first, and so do you. */
function another(m: Match) {
  const before = m.extra?.at(-1) ?? m;
  const first = before.innings.at(-1)!.side;
  const hits = (p: Cricketer) => p.bat + p.sr * 0.15 + (p.id === m.setup.star && p.bat >= 40 ? 200 : 0);
  const teams = m.setup.teams.map((t) => ({ ...t, players: [...t.players].sort((a, b) => hits(b) - hits(a)) })) as Setup['teams'];
  const { year, ground, pitch, home, day, level: tier, comp, star } = m.setup;
  const x = newMatch({ kind: 't20', overs: 1, days: 1, year, teams, ground, pitch, sky: skyNow(m), home, seed: Math.floor(draw(m) * 2 ** 31), day, level: tier, comp, star, super: true, wickets: 2 });
  x.laws = { ...m.laws!, reviews: Math.min(1, m.laws!.reviews), impact: false };
  x.reviews = [x.laws.reviews, x.laws.reviews];
  x.toss = { won: first, chose: 'bat' };
  for (const id in x.tired) x.tired[id] = Math.max(0, (m.tired[id] ?? 0) - 0.2);
  if (m.sure) x.sure = m.sure;
  if (m.squeeze) x.squeeze = m.squeeze;
  if (m.book) x.book = m.book;
  if (m.eyes) x.eyes = m.eyes;
  x.news.push(m.extra?.length ? 'Still level. There’ll be another super over.' : 'Scores level. It goes to a super over: one over each, and two wickets.');
  (m.extra ??= []).push(x);
}
/** The match being played just now: the super over, if there's one going. */
export const live = (m: Match): Match => (m.done ? m : m.extra?.at(-1) ?? m);
/** Once a super over is finished, says who won the match, or sets up another. */
export function settleExtra(m: Match) {
  const x = m.extra?.at(-1);
  if (!x?.done || m.done) return;
  Object.assign(m, { sure: x.sure ?? m.sure, book: x.book ?? m.book, eyes: x.eyes ?? m.eyes });
  const end = (winner: 0 | 1, how: string) => { m.done = { winner, text: `Match tied. ${team(m, winner).name} won ${how}`, tie: true, best: bestOf(m, winner) }; };
  if (x.done.winner !== null) return end(x.done.winner, 'the super over');
  if (m.laws!.tie === 'count') {
    const fours = (side: 0 | 1) => [m, ...m.extra!].flatMap((g) => g.innings.filter((i) => i.side === side)).reduce((n, i) => n + i.bat.reduce((k, b) => k + b.fours + b.sixes, 0), 0);
    if (fours(0) !== fours(1)) return end(fours(0) > fours(1) ? 0 : 1, 'by hitting more boundaries, after the super over was tied');
  }
  if (m.extra!.length < 6) another(m);
  else end(draw(m) < 0.5 ? 0 : 1, 'the super over');
}
/** Matches from before super overs could be played. */
function superOver(m: Match, end: (w: 0 | 1 | null, t: string, tie?: boolean) => void) {
  if (m.setup.kind !== 't20') return end(null, 'Match tied', true);
  const best = (side: 0 | 1) => [...team(m, side).players].sort((x, y) => y.bat - x.bat).slice(0, 2).reduce((n, p) => n + p.bat, 0);
  const w: 0 | 1 = draw(m) < best(0) / (best(0) + best(1)) ? 0 : 1;
  end(w, `Match tied. ${team(m, w).name} won the super over`, true);
}
/** Runs and wickets, weighed for the kind of match; the winners' players count for a little more. */
export function pointsOf(m: Match): Map<string, number> {
  const p = new Map<string, number>();
  const add = (id: string, n: number) => p.set(id, (p.get(id) ?? 0) + n);
  const t = m.setup.kind;
  for (const i of m.innings) {
    const rate = i.balls ? i.runs / i.balls : 1;
    for (const b of i.bat) add(b.id, b.runs * (t === 'test' ? 1 : 1) + (t === 'test' ? 0 : (b.runs - b.balls * rate) * 0.6));
    for (const b of i.bowl) add(b.id, b.wickets * (t === 'test' ? 22 : 24) + (t === 'test' ? 0 : (b.balls * rate - b.runs) * 0.9));
  }
  return p;
}
function bestOf(m: Match, winner: 0 | 1 | null): string | null {
  let best: string | null = null;
  let top = -Infinity;
  for (const [id, n] of pointsOf(m)) {
    const won = winner !== null && team(m, winner).players.some((p) => p.id === id);
    if (n * (won ? 1.25 : 1) > top) { top = n * (won ? 1.25 : 1); best = id; }
  }
  return best;
}
