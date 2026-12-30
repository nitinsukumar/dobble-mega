import type { Side } from './batting.ts';
import type { Style } from './bowling.ts';
import type { Confidence } from './confidence.ts';
import type { PitchName } from './flight.ts';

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
}
export interface Eleven { name: string; players: Cricketer[]; captain: string; keeper: string }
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
}
export interface Mark { runs: number; out: boolean; extra: Extra }
export interface Result { winner: 0 | 1 | null; text: string; tie?: boolean; best: string | null }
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
  reviews: [number, number];
  news: string[];
  done: Result | null;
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
    reviews: setup.year >= 2009 ? [KIND[setup.kind].reviews, KIND[setup.kind].reviews] : [0, 0],
  };
  for (const t of setup.teams) for (const p of t.players) m.tired[p.id] = p.tired ?? 0;
  if (setup.kind === 'test') {
    m.allowed = Array.from({ length: setup.days }, () => {
      const wet = draw(m) < (setup.sky === 'cloud' ? 0.3 : 0.1);
      return Math.round(setup.overs * (wet ? 0.35 + 0.5 * draw(m) : 1)) * 6;
    });
  } else if (setup.sky === 'cloud' && setup.overs >= 20 && draw(m) < 0.12) {
    setup.overs = Math.round(setup.overs * (0.55 + 0.3 * draw(m)));
    m.news.push(`Rain delayed the start. ${setup.overs} overs a side.`);
  }
  return m;
}

export const team = (m: Match, side: 0 | 1) => m.setup.teams[side];
export const now = (m: Match): Innings | null => m.innings.at(-1) ?? null;
export const man = (m: Match, id: string | null): Cricketer | null => (id ? m.setup.teams[0].players.find((p) => p.id === id) ?? m.setup.teams[1].players.find((p) => p.id === id) ?? null : null);
export const nameOf = (m: Match, id: string | null) => man(m, id)?.name ?? '';
/** "Sachin Tendulkar" as a scorecard has it. */
export const surname = (name: string) => name.split(' ').slice(1).join(' ') || name;
export const limited = (m: Match) => m.setup.kind !== 'test';
export const maxOvers = (m: Match) => (limited(m) ? m.setup.overs : Infinity);
export const quota = (m: Match) => (limited(m) ? Math.ceil(m.setup.overs / 5) : Infinity);
export const oversOf = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;
export const totals = (m: Match, side: 0 | 1) => m.innings.filter((i) => i.side === side).reduce((s, i) => s + i.runs, 0);
/** Balls left in the match (a Test) or the innings. */
export function ballsLeft(m: Match): number {
  const i = now(m);
  if (limited(m)) return m.setup.overs * 6 - (i?.balls ?? 0);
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

export function openInnings(m: Match, side: 0 | 1 = nextSide(m)) {
  const n = m.innings.length;
  const last = limited(m) ? n === 1 : n === 3;
  const target = last ? totals(m, other(side)) - totals(m, side) + 1 : null;
  m.innings.push({
    side, runs: 0, wickets: 0, balls: 0, extras: { wide: 0, 'no-ball': 0, bye: 0, 'leg bye': 0 }, bat: [], bowl: [], striker: null, partner: null, bowler: null, last: null, next: null,
    stand: { runs: 0, balls: 0 }, falls: [], overs: [], target, age: 0, over: [], free: false, why: null,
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
  if (limited(m)) i.free = extra === 'no-ball' ? m.setup.year >= 2008 : i.free && !legal;

  const ran = o.boundary ? 0 : o.runs + more;
  if (ran % 2) [i.striker, i.partner] = [i.partner, i.striker];
  if (out) {
    const gone = out === 'run out' && o.partner ? partner! : striker!;
    const line = i.bat.find((b) => b.id === gone)!;
    line.how = out;
    line.out = describeOut(m, out, bowler!, o.fielder ?? null);
    i.wickets++;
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

export function declare(m: Match) { const i = now(m)!; i.why = 'declared'; close(m, i); }
function finish(m: Match, i: Innings) {
  if (i.target !== null && i.runs >= i.target) i.why = 'won';
  else if (i.wickets >= 10 || (i.wickets > 0 && (!i.striker || !i.partner) && !waiting(m).length)) i.why = 'all out';
  else if (limited(m) && i.balls >= m.setup.overs * 6) i.why = 'overs';
  if (!limited(m) && m.today >= m.allowed[m.day - 1]) {
    if (m.day >= m.setup.days) { if (!i.why) i.why = 'time'; }
    else {
      m.news.push(`Stumps, day ${m.day}: ${team(m, i.side).name} ${i.runs}/${i.wickets}.`);
      m.day++;
      m.today = 0;
      for (const id in m.tired) m.tired[id] = Math.max(0, m.tired[id] - 0.45);
    }
  }
  if (i.why) close(m, i);
}
function close(m: Match, i: Innings) {
  i.bowler = null;
  m.news.push(`${team(m, i.side).name} ${i.runs}${i.wickets < 10 ? `/${i.wickets}` : ' all out'}${i.why === 'declared' ? ' declared' : ''} (${oversOf(i.balls)} overs).`);
  const [a, b] = [totals(m, 0), totals(m, 1)];
  const n = m.innings.length;
  const end = (winner: 0 | 1 | null, text: string, tie = false) => { m.done = { winner, text, tie, best: bestOf(m, winner) }; };
  const s = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`;
  if (i.why === 'won') {
    const left = i.target !== null && limited(m) ? ` with ${s(m.setup.overs * 6 - i.balls, 'ball')} left` : '';
    return end(i.side, `${team(m, i.side).name} won by ${s(10 - i.wickets, 'wicket')}${left}`);
  }
  if (i.why === 'time') return end(null, 'Match drawn');
  if (limited(m) ? n === 2 : n === 4) {
    if (a === b) return superOver(m, end);
    const w: 0 | 1 = a > b ? 0 : 1;
    return end(w, `${team(m, w).name} won by ${s(Math.abs(a - b), 'run')}`);
  }
  // All out twice and still behind.
  if (!limited(m) && n === 3 && totals(m, i.side) < totals(m, other(i.side)) && m.innings.filter((x) => x.side === i.side).length === 2) {
    const w = other(i.side);
    return end(w, `${team(m, w).name} won by an innings and ${s(Math.abs(a - b), 'run')}`);
  }
}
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
