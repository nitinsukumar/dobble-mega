import { benchOf, hash, numbers, pickEleven, powerOf, type Candidate } from './eleven.ts';
import type { Bowls, Format, Role } from './library.ts';
import { draw, limited, man, newMatch, team, type Cricketer, type Eleven, type Match, type Sky } from './match.ts';
import type { PitchName } from './flight.ts';
import { BALLS, GRIPS, LEARNT } from './bowling.ts';
import { EARNED, shotOf, type ShotId } from './batting.ts';
import type { Level } from './nets.ts';
import { GAMES, TRIALS, type Trial } from './trials.ts';
import { LEVEL } from './confidence.ts';
import { SEAT, type Seat, type Way } from './seat.ts';
import { lawsFor } from './laws.ts';
import { heardOf, keepBook, noticed, scout, TAG_SAYS, type Book, type Eye, type Tag } from './notebook.ts';
import { cricketer } from './eleven.ts';
import { coachFor, grade, help, settleStaff, who } from './people.ts';
import { closeBooks, dealSays, hoped, life, mend, newTarget, openBooks, settleUp, type Life, type Target } from './wealth.ts';
import { CUPS, LANDS, isNation, playsTests, prizeOf, type Best, type Nation, type Power, type SeasonPack, type Top, type Side } from './world.ts';

/** A whole life in cricket, as plain data: it saves, it copies, and it can be played out a thousand times over in a test. */
export type Skill = 'gaps' | 'short' | 'spin' | 'power' | 'finish' | 'yorker' | 'swing' | 'length' | 'fool' | 'slip' | 'throw' | 'running' | 'captain';
export const BATTING: Skill[] = ['gaps', 'short', 'spin', 'power', 'finish'];
export const BOWLING: Skill[] = ['length', 'swing', 'yorker', 'fool'];
export const FIELDING: Skill[] = ['slip', 'throw', 'running', 'captain'];
export interface Learnt { /** 0 to 1 */ at: number; /** best medal at each standard: 0 none, 3 gold */ medals: number[]; /** the same for the skill's other drills, once you've won one */ more?: Partial<Record<Trial, number[]>>; /** when it was last worked on, in days since 2000 */ last: number }
export type Where = 'club' | 'league' | 'a' | 'country';
export interface Me {
  id: string; name: string; country: Nation; born: number; hand: 'L' | 'R'; arm: 'L' | 'R'; bowls: Bowls | null; role: Role; face: string; number: string;
  /** what they were born with: ratings before any skill or experience */
  nat: { bat: number; bowl: number };
}
export interface Fixture {
  id: number; day: number; length: number; comp: number; level: Where; format: Format; us: string; them: string; home: boolean | null; ground: string; pitch: PitchName; sky: Sky;
  name: string; stage: 'group' | 'semi' | 'final'; days: number; state: 'open' | 'played' | 'missed'; result?: 'won' | 'lost' | 'drawn'; said?: string;
}
export interface Comp {
  id: number; name: string; level: Where; format: Format; us: string; sides: string[]; pts: Record<string, number>; games: Record<string, number>; power: Record<string, number>;
  /** a series between two sides, or a table with knock-outs; a world title is worth more than the rest */
  kind: 'series' | 'table'; world: boolean; over: string | null; picked?: boolean;
  /** scored the way it really is: first-innings points, and run rate to split level sides. Competitions already under way carry on as they were */
  rate?: Record<string, Rate>;
}
/** Runs and balls, for and against. A side bowled out is charged for its full overs. */
export type Rate = [number, number, number, number];
export interface Totals { m: number; inns: number; no: number; runs: number; balls: number; top: number; topOut: boolean; fifties: number; hundreds: number; fours: number; sixes: number; bowled: number; cost: number; wkts: number; fives: number; best: [number, number] | null; caught: number }
/** One innings, or one spell, as the selectors remember it. */
interface Note { v: number; out: number; lift: number }
export interface Ask { id: number; kind: 'captain' | 'country-captain' | 'sponsor' | 'shoot' | 'contract' | 'injury' | 'league' | 'raise' | 'poach' | 'row' | 'renew' | 'fix'; title: string; text: string; yes: string; no: string | null; /** something to bargain over */ more?: string; data?: Record<string, number | string> }
export interface News { year: number; day: number; text: string; big?: boolean }
export interface Career {
  v: 1;
  start: 'new' | 'real' | 'captain' | 'tour';
  dice: number;
  me: Me;
  year: number; day: number; since: number;
  stage: number; done: string[];
  skills: Record<Skill, Learnt>;
  /** 0 to 1: what only playing teaches */
  exp: number;
  notes: Record<Format, { bat: Note[]; bowl: Note[] }>;
  club: string; league: { comp: string; team: string; fee: number; until: number } | null;
  /** the last year whose diary has been filled in */
  planned: number;
  /** what the auction came to this year, until you've chosen */
  offers: { comp: string; country: Nation; bids: Bid[] }[];
  /** the one series or cup this is all about, for a game that's just a tour */
  only: string | null;
  /** how much each dressing room believes in you, 0 to 100, and whether you lead it */
  trust: Record<Where, number>;
  leads: { club: boolean; league: boolean; country: boolean };
  caps: Record<Format, number>;
  body: { tired: number; sore: { what: string; days: number; bad: number; playing: boolean } | null };
  cash: number;
  ledger: { year: number; day: number; what: string; n: number }[];
  /** how it was before your people had names; see `life` */
  staff: { coach: number; physio: number; agent: number };
  /** your people, your money and what you own */
  life?: Life;
  base: { nets: number; machine: number; gym: number; pool: number };
  sponsors: { name: string; fee: number; until: number; goal?: Target }[];
  central: number;
  diary: Fixture[]; comps: Comp[];
  stats: Record<Where, Record<Format, Totals>>;
  seasons: { year: number; club: string; runs: number; wkts: number; m: number; caps: number; titles: string[]; best: string }[];
  honours: { year: number; what: string; world?: boolean }[];
  news: News[];
  asks: Ask[];
  rival: { name: string; rating: number } | null;
  goal: { text: string; kind: 'runs' | 'balls' | 'wkts' | 'rate' | 'econ' | 'win'; n: number } | null;
  test: { won: number; lost: number; drawn: number };
  difficulty: Level; way: Way; calls: 'me' | 'auto';
  nextId: number;
  /** this year's best in the world */
  best?: Best;
  /** the match being played now */
  playing: number | null;
  /** how the last one went, until it's been read */
  report: (Report & { title: string; text: string }) | null;
  over: null | string;
  /** your notebook on batters you've bowled to, and what bowlers have noticed about you */
  book?: Book; eye?: Eye;
}
export const STAGES = [
  { name: 'Domestic cricket', about: 'Win your place, then win something.' }, { name: 'Knocking on the door', about: 'Make the selectors pick you.' }, { name: 'International regular', about: 'Keep your place, home and away.' },
  { name: 'National captain', about: 'Build a side of your own.' }, { name: 'Legacy', about: 'Be one of the names people remember.' },
];
const FORMATS: Format[] = ['test', 'odi', 't20'];
const WHERE: Where[] = ['club', 'league', 'a', 'country'];
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
export const dayNo = (c: { year: number; day: number }) => (c.year - 2000) * 365 + c.day;
export const dateOf = (year: number, day: number) => new Date(Date.UTC(year, 0, clamp(day, 1, 365)));
export const age = (c: Career) => c.year - c.me.born;
const blank = (): Totals => ({ m: 0, inns: 0, no: 0, runs: 0, balls: 0, top: 0, topOut: false, fifties: 0, hundreds: 0, fours: 0, sixes: 0, bowled: 0, cost: 0, wkts: 0, fives: 0, best: null, caught: 0 });
const each = <T>(make: () => T): Record<Format, T> => ({ test: make(), odi: make(), t20: make() });
export const sum = (c: Career, where: Where[] = WHERE, formats: Format[] = FORMATS): Totals => {
  const t = blank();
  for (const w of where) for (const f of formats) {
    const x = c.stats[w][f];
    for (const k of ['m', 'inns', 'no', 'runs', 'balls', 'fifties', 'hundreds', 'fours', 'sixes', 'bowled', 'cost', 'wkts', 'fives', 'caught'] as const) t[k] += x[k];
    if (x.top > t.top) { t.top = x.top; t.topOut = x.topOut; }
    if (x.best && (!t.best || x.best[0] > t.best[0] || (x.best[0] === t.best[0] && x.best[1] < t.best[1]))) t.best = x.best;
  }
  return t;
};
export const bats = (c: Career) => c.me.role !== 'bowler';
export const bowls = (c: Career) => !!c.me.bowls && (c.me.role === 'bowler' || c.me.role === 'allrounder');
export const say = (c: Career, text: string, big = false) => { c.news.push({ year: c.year, day: c.day, text, ...(big ? { big } : {}) }); if (c.news.length > 80) c.news.shift(); };
/** Money in or out. What you earn is taxed at the end of the year; moving your own money about isn't. */
export const pay = (c: Career, what: string, n: number, taxed = n > 0) => { n = Math.round(n); if (!n) return; if (taxed && c.start !== 'tour') life(c).made += n; c.cash += n; c.ledger.push({ year: c.year, day: c.day, what, n }); if (c.ledger.length > 90) c.ledger.shift(); };
/** Whole dollars, short: $1.2m, $45k. */
export const money = (n: number) => { const a = Math.abs(n); const t = a >= 1e6 ? `${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}m` : a >= 1000 ? `${a < 9950 ? Number((a / 1000).toFixed(1)) : Math.round(a / 1000)}k` : `${Math.round(a)}`; return `${n < 0 ? '−' : ''}$${t}`; };

// ---------- starting out ----------

export interface Want { start: Career['start']; me: Me; year: number; club: string; difficulty: Level; way: Way; calls: 'me' | 'auto'; seed: number; /** a real player's ratings that year */ rated?: { bat: number; bowl: number; caps: Record<Format, number>; seen: number }; leads?: Partial<Career['leads']> }
export function newCareer(w: Want): Career {
  const skill = (s: number): Learnt => ({ at: s, medals: [0, 0, 0], last: (w.year - 2000) * 365 });
  const skills = {} as Career['skills'];
  const c = { v: 1, dice: w.seed >>> 0, me: w.me } as Career;
  const wob = () => (draw(c) - 0.5) * 0.12;
  const known = w.rated;
  for (const s of BATTING) skills[s] = skill(known ? clamp((known.bat - 38) / 62 + wob(), 0.02, 0.92) : 0.04);
  for (const s of BOWLING) skills[s] = skill(known ? clamp((known.bowl - 38) / 62 + wob(), 0.02, 0.92) : 0.04);
  for (const s of FIELDING) skills[s] = skill(known ? 0.3 + clamp(known.seen, 0, 1) * 0.3 : 0.04);
  const fresh: Career = {
    ...c, start: w.start, year: w.year, day: 1, since: w.year, stage: 0, done: [], skills, exp: known?.seen ?? 0, notes: each(() => ({ bat: [], bowl: [] })), club: w.club, league: null, planned: 0, offers: [], only: null,
    trust: { club: known ? 45 : 22, league: 30, a: 40, country: known && w.rated!.caps.test + w.rated!.caps.odi + w.rated!.caps.t20 > 20 ? 55 : 25 }, leads: { club: false, league: false, country: false, ...w.leads }, caps: known?.caps ?? { test: 0, odi: 0, t20: 0 },
    body: { tired: 0, sore: null }, cash: known ? 40_000 + known.seen * 800_000 : 4000, ledger: [], staff: { coach: 0, physio: 0, agent: 0 }, base: { nets: 0, machine: 0, gym: 0, pool: 0 }, sponsors: [], central: 0,
    diary: [], comps: [], stats: { club: each(blank), league: each(blank), a: each(blank), country: each(blank) }, seasons: [], honours: [], news: [], asks: [], rival: null, goal: null, test: { won: 0, lost: 0, drawn: 0 }, difficulty: w.difficulty, way: w.way, calls: w.calls, nextId: 1, playing: null, report: null, over: null,
  };
  if (known) {
    // Set what they were born with so that today they're as good as they really were.
    fresh.me = { ...w.me, nat: { bat: 0, bowl: 0 } };
    const at = rating(fresh);
    fresh.me.nat = { bat: known.bat - at.bat, bowl: known.bowl - at.bowl };
    const n = fresh.caps.test + fresh.caps.odi + fresh.caps.t20;
    if (n > 0) fresh.done.push('hundred', 'title', 'club-captain', 'a-tour', 'auction', 'cap');
    if (n >= 60) fresh.done.push('regular', 'three', 'away');
    if (fresh.leads.country) fresh.done.push('country-captain');
  }
  stageUp(fresh, true);
  life(fresh);
  return fresh;
}

// ---------- how good you are ----------

const mean = (c: Career, list: Skill[]) => list.reduce((n, s) => n + c.skills[s].at, 0) / list.length;
/** What your body still lets you do: best from 25 to 34. */
const years = (c: Career) => { const a = age(c); return a < 25 ? -(25 - a) * 0.7 : a > 34 ? -((a - 34) ** 1.35) * (1.5 - c.base.gym * 0.2 - help(c, 'fitness') * 0.08) : 0; };
/** Your ratings out of 99, from talent, skills, experience and age. */
export function rating(c: Career): { bat: number; bowl: number } {
  const lift = c.exp * 11 + years(c);
  const at = (nat: number, list: Skill[], share: number) => clamp(nat + mean(c, list) * 36 * share + lift * share, 5, 99);
  return { bat: Math.round(at(c.me.nat.bat, BATTING, bats(c) ? 1 : 0.45)), bowl: Math.round(at(c.me.nat.bowl, BOWLING, bowls(c) ? 1 : 0.3)) };
}
const PAR = { test: { avg: 33, sr: 50, bavg: 31, econ: 3.1 }, odi: { avg: 32, sr: 80, bavg: 33, econ: 5.2 }, t20: { avg: 24, sr: 130, bavg: 26, econ: 8 } };
const LIFT: Record<Where, number> = { club: 50, league: 60, a: 57, country: 64 };
const CAP: Record<Where, number> = { club: 82, league: 88, a: 86, country: 99 };
const capAt = (lift: number) => CAP[WHERE.find((w) => LIFT[w] === lift) ?? 'club'];
/** What your scores say you're worth, and how sure anyone can be: 0 to 1. */
function shown(notes: Note[], prior: number): { at: number; sure: number } {
  if (!notes.length) return { at: 0, sure: 0 };
  let v = 0;
  let out = 0;
  let lift = 0;
  let cap = 0;
  let w = 0;
  notes.forEach((n, i) => { const k = 0.9 ** (notes.length - 1 - i); v += n.v * k; out += n.out * k; lift += n.lift * k; cap += capAt(n.lift) * k; w += k; });
  const ratio = (v + prior) / (out + prior);
  return { at: clamp(lift / w + 27 * Math.log2(Math.max(0.25, ratio)), 15, cap / w), sure: Math.min(0.72, notes.length / 16) };
}
/** Your standing with selectors in a format: ability, and what you've done lately. */
export function standing(c: Career, f: Format): { bat: number; bowl: number } {
  const r = rating(c);
  const mix = (at: number, side: 'bat' | 'bowl') => {
    const mine = shown(c.notes[f][side], 2);
    // Runs in one format count for something in the others.
    const rest = shown(FORMATS.filter((x) => x !== f).flatMap((x) => c.notes[x][side].slice(-6)), 3);
    const a = mine.sure ? at * (1 - mine.sure) + mine.at * mine.sure : at;
    const k = rest.sure * 0.3 * (1 - mine.sure);
    return Math.round(a * (1 - k) + rest.at * k);
  };
  return { bat: mix(r.bat, 'bat'), bowl: mix(r.bowl, 'bowl') };
}
/** The world rankings with you among them: the table, and where you come in it. Null until you've played for your country. */
export function ranking(c: Career, f: Format, side: 'bat' | 'bowl'): { table: Top[]; at: number | null } | null {
  const best = (c.best?.[f][side] ?? []).filter((x) => x.id !== c.me.id);
  if (!best.length || !c.caps[f] || !(side === 'bat' ? bats(c) : bowls(c))) return null;
  const mine: Top = { id: c.me.id, name: c.me.name, country: c.me.country, at: standing(c, f)[side] };
  const above = best.filter((x) => x.at >= mine.at).length;
  // Only so many are sent, so below the last of them all that's known is that you're not in the list.
  return above === best.length ? { table: best, at: null } : { table: [...best.slice(0, above), mine, ...best.slice(above)], at: above + 1 };
}
/** -1 to 1: recent scores against what you'd expect. */
export function form(c: Career, f: Format): number {
  const s = standing(c, f);
  const r = rating(c);
  const at = clamp(((bats(c) ? s.bat - r.bat : 0) + (bowls(c) ? s.bowl - r.bowl : 0)) / (bats(c) && bowls(c) ? 24 : 14), -1, 1);
  return at < 0 ? at * (1 - help(c, 'mind') * 0.18) : at;
}
const PLACE: Record<Role, number> = { batter: 3.5, keeper: 6.5, allrounder: 6, bowler: 9 };
/** You, as a selector or a scorecard would list you. */
export function candidate(c: Career, f: Format, matches = 6): Candidate {
  const s = standing(c, f);
  return { id: c.me.id, name: c.me.name, country: c.me.country, role: c.me.role, hand: c.me.hand, arm: c.me.arm, bowls: c.me.bowls, bat: s.bat, bowl: s.bowl, ...numbers(f, s.bat, s.bowl), load: bowls(c) ? { test: 150, odi: 54, t20: 22 }[f] : c.me.bowls ? 4 : 0, matches, place: PLACE[c.me.role] };
}
/** You, as you walk out: your own ratings, the skills you've earned, and how you feel. */
export function player(c: Career, f: Format): Cricketer {
  const r = rating(c);
  const sore = c.body.sore ? 5 + c.body.sore.bad * 5 : 0;
  const [bat, bowl] = [Math.max(5, r.bat - sore), Math.max(5, r.bowl - sore)];
  const base = cricketer({ ...candidate(c, f), bat, bowl, ...numbers(f, bat, bowl) });
  const quick = c.me.bowls === 'fast' || c.me.bowls === 'medium';
  return { ...base, pace: base.pace + (quick ? c.base.gym : 0), form: form(c, f), tired: c.body.tired * 0.6, skills: Object.fromEntries(Object.entries(c.skills).map(([k, v]) => [k, v.at])) };
}

// ---------- the year ahead ----------

const spells = (s: string) => { const [, m, d] = s.split('-').map(Number); return Math.round((m! - 1) * 30.4 + d!); };
const skyFor = (c: Career, f: Format, land: string): Sky => { const r = draw(c); const wet = land === 'England' || land === 'Ireland' || land === 'New Zealand' ? 0.42 : 0.14; return f !== 'test' && r > 0.45 ? 'night' : r < wet ? 'cloud' : 'sun'; };
export const LENGTH: Record<Format, number> = { test: 5, odi: 1, t20: 1 };
interface Slot { day: number; them: string; home: boolean | null; ground: string; pitch: PitchName; stage?: Fixture['stage']; land: string }
function add(c: Career, comp: Comp, s: Slot): Fixture {
  const days = comp.format === 'test' ? (comp.level === 'country' ? 5 : 4) : 1;
  const f: Fixture = { id: c.nextId++, day: s.day, length: days, days, comp: comp.id, level: comp.level, format: comp.format, us: comp.us, them: s.them, home: s.home, ground: s.ground, pitch: s.pitch, sky: skyFor(c, comp.format, s.land), name: comp.name, stage: s.stage ?? 'group', state: 'open' };
  c.diary.push(f);
  return f;
}
function table(c: Career, p: { name: string; level: Where; format: Format; us: string; sides: { name: string; power: Power }[]; kind?: Comp['kind']; world?: boolean }): Comp {
  const comp: Comp = { id: c.nextId++, name: p.name, level: p.level, format: p.format, us: p.us, sides: p.sides.map((s) => s.name), pts: {}, games: {}, power: {}, kind: p.kind ?? 'table', world: !!p.world, over: null, rate: {} };
  for (const s of p.sides) { comp.rate![s.name] = [0, 0, 0, 0]; comp.pts[s.name] = 0; comp.games[s.name] = 0; comp.power[s.name] = s.power[p.format]; }
  c.comps.push(comp);
  return comp;
}
const shuffle = <T>(c: Career, list: T[]) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(draw(c) * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; };

function league(c: Career, sides: Side[], us: string, p: { name: string; level: Where; format: Format; day: number; gap: number; most: number }, land: string) {
  const mine = sides.find((s) => s.name === us);
  if (!mine) return;
  const others = shuffle(c, sides.filter((s) => s.name !== us)).slice(0, p.most);
  const comp = table(c, { ...p, us, sides: [mine, ...others] });
  others.forEach((o, i) => { const home = (i + mine.name.length) % 2 === 0; const at = home ? mine : o; add(c, comp, { day: p.day + i * p.gap, them: o.name, home, ground: at.ground, pitch: at.pitch, land }); });
}
/** Fills the diary for the year: your state's competitions, any league you've been bought for, and your country's tours. */
export function plan(c: Career, pack: SeasonPack) {
  c.diary = [];
  c.comps = [];
  const land = LANDS[c.me.country];
  const s = land.summer;
  if (c.start !== 'tour') {
    if (!pack.clubs.some((x) => x.name === c.club)) c.club = [...pack.clubs].sort((a, b) => a.power.test - b.power.test)[0]?.name ?? c.club;
    league(c, pack.clubs, c.club, { name: land.list, level: 'club', format: 'odi', day: s ? 190 : 8, gap: 4, most: 5 }, c.me.country);
    league(c, pack.clubs, c.club, { name: land.t20, level: 'club', format: 't20', day: s ? 158 : 62, gap: 3, most: 5 }, c.me.country);
    league(c, pack.clubs, c.club, { name: land.first, level: 'club', format: 'test', day: s ? 100 : 276, gap: 8, most: 7 }, c.me.country);
  }
  countryYear(c, pack);
  c.diary.sort((a, b) => a.day - b.day);
}
const groundIn = (c: Career, pack: SeasonPack, land: string, name?: string): { ground: string; pitch: PitchName } => {
  const here = pack.grounds.filter((g) => g.home === land);
  const g = pack.grounds.find((x) => x.name === name) ?? here[Math.floor(draw(c) * Math.min(6, here.length))];
  return { ground: g?.name ?? `${land} National Ground`, pitch: g?.pitch ?? 'true' };
};
/** Your country's real tours that year, or made-up ones where the records are thin, with the world tournaments on their dates. */
function countryYear(c: Career, pack: SeasonPack) {
  const me = c.me.country;
  const cups = (CUPS[c.year] ?? []).filter((k) => k.size !== 2 || (playsTests(me, c.year) && c.test.won / Math.max(1, c.test.won + c.test.lost + c.test.drawn) >= 0.52));
  const nations = Object.fromEntries(pack.nations.map((n) => [n.name, n]));
  interface Go { day: number; format: Format; n: number; them: string; home: boolean | null; grounds: string[]; land: string; name: string }
  let goes: Go[] = [];
  const many = { test: [2, 5], odi: [3, 5], t20: [2, 5] } as const;
  const used = new Set<string>();
  for (const t of pack.tours) {
    if (/world cup|champions trophy|world test championship final|world t20|world twenty20/i.test(t.name) || (t.format === 'test' && !playsTests(me, c.year))) continue;
    const them = t.a === me ? t.b : t.b === me ? t.a : null;
    if (!them || !nations[them] || them === me) continue;
    const key = `${them}/${t.format}/${Math.round(spells(t.start) / 60)}`;
    if (used.has(key)) continue;
    used.add(key);
    const home = t.home === me ? true : t.home === them ? false : null;
    goes.push({ day: spells(t.start), format: t.format, n: clamp(t.n, ...(many[t.format] as unknown as [number, number])), them, home, grounds: t.grounds, land: home === null ? me : home ? me : them, name: '' });
  }
  if (goes.length < 5) {
    const all = shuffle(c, pack.nations.filter((n) => n.name !== me && (n.power.test > 60 || n.power.odi > 60)));
    const day = [20, 95, 150, 215, 290];
    for (let i = goes.length ? 2 : 0; i < 5 && all[i]; i++) {
      const home = i % 2 === 0;
      const them = all[i]!.name;
      for (const [k, format] of (['test', 'odi', ...(c.year >= 2006 ? ['t20'] : [])] as Format[]).entries()) {
        if (format === 'test' && (!playsTests(me, c.year) || !playsTests(them, c.year))) continue;
        goes.push({ day: day[i]! + k * 26, format, n: { test: 3, odi: 3, t20: 3 }[format], them, home, grounds: [], land: home ? me : them, name: '' });
      }
    }
  }
  goes.sort((a, b) => a.day - b.day);
  // Nobody can play more than this in a year.
  const left = { test: 11, odi: 17, t20: 12 };
  goes = goes.filter((g) => { g.n = Math.min(g.n, left[g.format]); left[g.format] -= g.n; return g.n > 0; });
  const busy: [number, number][] = cups.map((k) => [k.day - 3, k.day + (k.size === 2 ? 8 : 34)]);
  const gap = { test: 9, odi: 4, t20: 3 };
  let at = 1;
  for (const g of goes) {
    const long = g.n * gap[g.format];
    let day = Math.max(at, g.day);
    for (const [a, b] of busy) if (day < b && day + long > a) day = b;
    if (day + long > 362) continue;
    const prize = g.format === 'test' ? prizeOf(me, g.them) : null;
    const comp = table(c, { name: prize ?? (g.home === false ? `${me} in ${g.them}` : `${g.them} in ${me}`), level: 'country', format: g.format, us: me, sides: [nations[me]!, nations[g.them]!], kind: 'series' });
    for (let i = 0; i < g.n; i++) add(c, comp, { day: day + i * gap[g.format], them: g.them, home: g.home, ...groundIn(c, pack, g.land, g.grounds[i]), land: g.land });
    at = day + long + 2;
  }
  for (const k of cups) {
    const best = [...pack.nations].filter((n) => k.format !== 'test' || playsTests(n.name, c.year)).sort((a, b) => b.power[k.format] - a.power[k.format]);
    if (k.size === 2) {
      const them = best.find((n) => n.name !== me)!;
      const comp = table(c, { name: k.name, level: 'country', format: 'test', us: me, sides: [nations[me]!, them], world: true });
      add(c, comp, { day: k.day, them: them.name, home: null, ...groundIn(c, pack, k.host), stage: 'final', land: k.host });
      continue;
    }
    const field = best.slice(0, k.size);
    if (!field.some((n) => n.name === me)) continue;
    // Your group is drawn from every other place in the seeding.
    const others = shuffle(c, field.filter((n) => n.name !== me)).slice(0, k.size >= 12 ? 5 : k.size === 10 ? 6 : 3);
    const comp = table(c, { name: k.name, level: 'country', format: k.format, us: me, sides: [nations[me]!, ...others], world: true });
    others.forEach((o, i) => add(c, comp, { day: k.day + i * gap[k.format], them: o.name, home: k.host === me ? true : k.host === o.name ? false : null, ...groundIn(c, pack, k.host), land: k.host }));
  }
}
/** Being picked for an A side: three games against another country's, slotted into a quiet spell. */
export function aTour(c: Career, pack: SeasonPack) {
  if (c.comps.some((x) => x.level === 'a')) return;
  const format: Format = draw(c) < 0.5 ? 'test' : 'odi';
  const gap = format === 'test' ? 8 : 4;
  const free = (d: number) => !c.diary.some((f) => f.state === 'open' && f.level !== 'country' && f.day < d + gap * 3 && f.day + f.length > d);
  let day = c.day + 6;
  while (day < 330 && !free(day)) day += 5;
  if (day >= 330) return;
  const them = shuffle(c, pack.nations.filter((n) => n.name !== c.me.country && n.power.odi > 60))[0]!;
  const us = pack.nations.find((n) => n.name === c.me.country)!;
  const less = (s: Side) => ({ name: `${s.name} A`, power: { test: s.power.test - 7, odi: s.power.odi - 7, t20: s.power.t20 - 7 } });
  const home = draw(c) < 0.4;
  const comp = table(c, { name: `${them.name} A tour`, level: 'a', format, us: `${c.me.country} A`, sides: [less(us), less(them)], kind: 'series' });
  comp.picked = true;
  for (let i = 0; i < 3; i++) add(c, comp, { day: day + i * gap, them: `${them.name} A`, home, ...groundIn(c, pack, home ? c.me.country : them.name), land: home ? c.me.country : them.name });
  c.diary.sort((a, b) => a.day - b.day);
  say(c, `You’re in the ${c.me.country} A side to play ${them.name} A.`, true);
  reach(c, 'a-tour');
}

// ---------- the auction ----------

export interface Bid { team: string; at: number }
/** One franchise after another puts a hand up. Returns the bids in order; none means nobody wanted you. */
export function auction(c: Career, l: SeasonPack['leagues'][number]): Bid[] {
  const s = standing(c, 't20');
  const worth = Math.max(bats(c) ? s.bat : 0, bowls(c) ? s.bowl : 0) + (c.me.role === 'allrounder' ? 6 : 0) + Math.min(8, sum(c, ['country']).m / 12) + help(c, 'agent') * 1.5;
  const rich = l.country === 'India' ? 1 : 0.3;
  const top = worth < 57 ? 0 : 30_000 * rich * 2 ** ((worth - 57) / 5.2) * (0.8 + draw(c) * 0.5);
  const bids: Bid[] = [];
  const keen = shuffle(c, l.teams.map((t) => t.name)).slice(0, worth > 74 ? 4 : worth > 64 ? 3 : 2);
  for (let at = 25_000 * rich, i = 0; at <= top && bids.length < 22; i++, at *= at < 200_000 ? 1.25 : 1.16) bids.push({ team: keen[i % keen.length]!, at: Math.round(at / 1000) * 1000 });
  return bids;
}
/** Puts the league you've been bought for into the diary. */
export function joinLeague(c: Career, pack: SeasonPack, name: string, team: string, fee: number) {
  const l = pack.leagues.find((x) => x.name === name)!;
  if (c.league?.team !== team) c.leads.league = false;
  c.league = { comp: name, team, fee, until: Math.max(c.league?.team === team ? c.league.until : 0, c.year + 2) };
  c.offers = [];
  const day = Math.max(c.day + 3, LANDS[l.country].league!.day);
  league(c, l.teams, team, { name, level: 'league', format: 't20', day, gap: 3, most: 9 }, l.country);
  c.diary.sort((a, b) => a.day - b.day);
  pay(c, `${team} contract`, fee * (1 - cut(c)));
  say(c, `${team} buy you for ${money(fee)}.`, true);
  reach(c, 'auction');
}

/** The start of a year: the diary, then whichever league you belong to, or the auction for one. */
export function openYear(c: Career, pack: SeasonPack) {
  plan(c, pack);
  c.planned = c.year;
  c.best = pack.best;
  c.offers = [];
  if (c.start === 'tour') return;
  const mine = c.league && pack.leagues.find((l) => l.name === c.league!.comp && l.teams.some((t) => t.name === c.league!.team));
  if (mine) return joinLeague(c, pack, mine.name, c.league!.team, c.league!.fee);
  if (c.league) { c.league = null; c.leads.league = false; }
  for (const l of pack.leagues) { const bids = auction(c, l); if (bids.length) c.offers.push({ comp: l.name, country: l.country, bids }); }
  if (pack.leagues.length && !c.offers.length) say(c, `The ${pack.leagues[0]!.name} auction went by without a bid for you.`);
}
/** Cuts a year down to one series or tournament. */
export function justThis(c: Career, id: number) {
  const comp = c.comps.find((x) => x.id === id)!;
  c.only = comp.name;
  c.comps = [comp];
  comp.picked = true;
  c.diary = c.diary.filter((f) => f.comp === id);
  c.day = Math.max(1, c.diary[0]!.day - 4);
  c.planned = c.year;
}

// ---------- picking sides ----------

/** Has this player done enough for the selectors to have an opinion? */
export const known = (c: Career) => c.caps.test + c.caps.odi + c.caps.t20 > 0 || c.start === 'tour' || c.leads.country || (c.done.includes('a-tour') && FORMATS.reduce((n, x) => n + Math.max(c.notes[x].bat.length, c.notes[x].bowl.length), 0) >= 14);
/** Your next match. Your country's games aren't yours to worry about until the selectors know who you are. */
export const nextFixture = (c: Career): Fixture | null => { const k = known(c); return c.diary.find((f) => f.state === 'open' && (k || f.level !== 'country')) ?? null; };
/** Your country's games that have come and gone without you. */
function meanwhile(c: Career, until = c.day) {
  if (known(c)) return;
  for (let f; (f = c.diary.find((x) => x.state === 'open' && x.level === 'country' && x.day <= until)); ) { compOf(c, f).picked ??= false; skip(c, f, 'without you'); }
}
export const compOf = (c: Career, f: Fixture): Comp => c.comps.find((x) => x.id === f.comp)!;
export const leading = (c: Career, f: Fixture) => (f.level === 'club' ? c.leads.club : f.level === 'league' ? c.leads.league : f.level === 'country' ? c.leads.country : false);
export interface Picked { squad: Candidate[]; in: boolean; /** why not, or who made way */ text: string; rival: { name: string; rating: number } | null }
/** Would they pick you today? The answer comes with the man you're up against. */
export function select(c: Career, f: Fixture, pool: Candidate[]): Picked {
  const others = pool.filter((p) => p.id !== c.me.id);
  const most = Math.max(1, ...others.map((p) => p.matches));
  const capped = c.caps.test + c.caps.odi + c.caps.t20;
  // A state side gives a youngster a run of games; a country wants reasons.
  const soft = f.level === 'club' ? 14 : f.level === 'league' ? 9 : f.level === 'a' ? 20 : capped === 0 ? -5 : 2 + c.trust.country * 0.06;
  const me = candidate(c, f.format, most);
  const mine = { ...me, bat: me.bat + (bats(c) ? soft : 0), bowl: me.bowl + (bowls(c) ? soft : 0) };
  const squad = [me, ...others];
  if (leading(c, f)) return { squad, in: true, text: '', rival: null };
  const side = pickEleven(f.us, [mine, ...others], f.format, f.pitch === 'turning');
  const ready = f.level !== 'country' || known(c);
  const kin = side.players.filter((p) => p.id !== c.me.id && (c.me.role === 'bowler' ? !!p.style && p.role !== 'batter' : c.me.role === 'keeper' ? p.role === 'keeper' || p.role === 'batter' : p.role === c.me.role || p.role === 'batter'));
  const key = c.me.role === 'bowler' ? 'bowl' : 'bat';
  const last = [...kin].sort((a, b) => a[key] - b[key])[0];
  const rival = last ? { name: last.name, rating: last[key] } : null;
  const ok = ready && side.players.some((p) => p.id === c.me.id);
  return { squad, in: ok, text: ok ? '' : rival ? `The selectors went with ${rival.name}.` : 'You missed out.', rival };
}
const SHORT: Record<Format, string> = { test: 'Tests', odi: 'one-dayers', t20: 'T20s' };
/** Settles whether you're playing in this one. Being left out of a tour leaves you out of all of it. */
export function pick(c: Career, f: Fixture, pool: Candidate[]): Picked {
  const comp = compOf(c, f);
  const p = select(c, f, pool);
  if (f.level === 'country' || f.level === 'a') c.rival = p.rival;
  if (p.in) {
    if (f.level === 'country' && comp.picked === undefined) say(c, `You’re in the ${f.us} squad: ${comp.name}, ${SHORT[f.format]}.`, true);
    comp.picked = true;
    // Whatever else was on, they'll have to manage without you.
    for (const g of c.diary) if (g !== f && g.state === 'open' && rank(g) < rank(f) && g.day < f.day + f.length && g.day + g.length > f.day - 2) skip(c, g, 'away');
    return p;
  }
  if (f.level === 'country') {
    say(c, `${c.me.country} name their ${SHORT[f.format]} side for ${comp.name}. ${p.text}`);
    comp.picked = false;
    for (const g of c.diary) if (g.comp === comp.id && g.state === 'open') skip(c, g, 'not picked');
  } else {
    say(c, `Left out by ${f.us}. ${p.text}`);
    skip(c, f, 'not picked');
  }
  return p;
}
const rank = (f: Fixture) => ({ club: 0, a: 1, league: 2, country: 3 })[f.level];
/** A match that happens without you. */
export function skip(c: Career, f: Fixture, why: string) {
  f.state = 'missed';
  const comp = compOf(c, f);
  const r = chanceOf(comp, f.us, f.them, f.format, f.home);
  const x = draw(c);
  // Four-day games are drawn more often than Tests. A drawn knock-out still has a winner, so it's only called one here.
  const res = f.format === 'test' && f.stage === 'group' && x > (comp.rate && f.days < 5 ? 0.72 : 0.78) ? 'drawn' : draw(c) < r ? 'won' : 'lost';
  f.result = res;
  f.said = why;
  // Runs and wickets in the second eleven: old failures are forgotten, and there's a way back.
  if (why === 'not picked') {
    const r = rating(c);
    for (const k of ['bat', 'bowl'] as const) {
      const n = c.notes[f.format][k];
      if (n.length > 3) n.splice(0, 2);
      if (k === 'bat' ? bats(c) : bowls(c)) n.push({ v: 2 ** ((r[k] - LIFT.club) / 27) * (0.55 + draw(c) * 0.9), out: 1, lift: LIFT.club });
    }
  }
  settle(c, f, res, comp.rate ? madeUp(c, comp, res, r) : undefined);
}
const chanceOf = (comp: Comp, a: string, b: string, f: Format, home: boolean | null) => 1 / (1 + 10 ** (((comp.power[b] ?? 60) - (comp.power[a] ?? 60) - (home === true ? 3 : home === false ? -3 : 0)) / { test: 14, odi: 18, t20: 24 }[f]));

// ---------- results ----------

const point = (comp: Comp, name: string, n: number) => { comp.pts[name] = (comp.pts[name] ?? 0) + n; comp.games[name] = (comp.games[name] ?? 0) + 1; };
/** Runs an over scored, less runs an over given away. */
export const netRate = (comp: Comp, name: string): number => { const [r, b, x, y] = comp.rate?.[name] ?? [0, 0, 0, 0]; return b && y ? (r * 6) / b - (x * 6) / y : 0; };
export const standings = (comp: Comp) => [...comp.sides].sort((a, b) => comp.pts[b]! - comp.pts[a]! || netRate(comp, b) - netRate(comp, a) || comp.power[b]! - comp.power[a]!);
/** What a result was worth knowing about: who led on first innings, whether it was a thrashing, and the runs and balls. All from your side of it. */
export interface How { lead?: 'us' | 'them' | null; big?: boolean; tied?: boolean; rate?: Rate }
/** The details of a match nobody watched. */
function madeUp(c: Career, comp: Comp, res: 'won' | 'lost' | 'drawn', chance: number): How {
  if (comp.format === 'test') return { lead: res === 'drawn' ? (draw(c) < 0.12 ? null : draw(c) < chance ? 'us' : 'them') : null, big: draw(c) < 0.2 };
  const balls = comp.format === 'odi' ? 300 : 120;
  const runs = Math.round((comp.format === 'odi' ? 205 : 130) + draw(c) * (comp.format === 'odi' ? 90 : 50));
  const by = Math.round((comp.format === 'odi' ? 70 : 32) * draw(c)) + 1;
  return { rate: res === 'won' ? [runs, balls, runs - by, balls] : [runs - by, balls, runs, balls] };
}
/** The details of one that was. You're always side 0. */
function howOf(m: Match): How {
  if (!limited(m)) {
    const lead = m.done?.lead;
    const w = m.done?.winner ?? null;
    const last = m.innings.at(-1)!;
    // Won by an innings, or without losing a wicket.
    const big = w !== null && (m.innings.filter((i) => i.side === w).length === 1 || (last.side === w && last.why === 'won' && last.wickets === 0));
    return { lead: lead === 0 ? 'us' : lead === 1 ? 'them' : null, big, tied: !!m.done?.tie };
  }
  const line = (side: 0 | 1): [number, number] => {
    const i = m.innings.find((x) => x.side === side);
    if (!i) return [0, 0];
    const full = (i.cap ?? m.setup.overs) * 6;
    // After rain, the first side counts as having made one short of the target, in the overs the second side had.
    const next = m.innings[1];
    if (i === m.innings[0] && next?.target && next.target !== i.runs + 1) return [next.target - 1, (next.cap ?? m.setup.overs) * 6];
    return [i.runs, i.why === 'all out' ? full : i.balls];
  };
  return { rate: [...line(0), ...line(1)], tied: !!m.done?.tie };
}
/** Points from a first-class game: six for a win, one more for a thrashing, three for a first-innings lead in a draw. */
const FIRST = { win: 6, big: 1, lead: 3, behind: 1, level: 1 };
/** Puts one game in the table for both sides. */
function table2(comp: Comp, a: string, b: string, res: 'won' | 'lost' | 'drawn', how: How) {
  if (comp.format === 'test') {
    const win = FIRST.win + (how.big ? FIRST.big : 0);
    const half = how.tied ? [FIRST.lead, FIRST.lead] : how.lead === 'us' ? [FIRST.lead, FIRST.behind] : how.lead === 'them' ? [FIRST.behind, FIRST.lead] : [FIRST.level, FIRST.level];
    point(comp, a, res === 'won' ? win : res === 'drawn' ? half[0]! : 0);
    point(comp, b, res === 'lost' ? win : res === 'drawn' ? half[1]! : 0);
    return;
  }
  point(comp, a, res === 'won' ? 2 : res === 'drawn' ? 1 : 0);
  point(comp, b, res === 'lost' ? 2 : res === 'drawn' ? 1 : 0);
  if (!how.rate) return;
  const [r, s, x, y] = how.rate;
  for (const [name, add] of [[a, [r, s, x, y]], [b, [x, y, r, s]]] as const) comp.rate![name] = (comp.rate![name] ?? [0, 0, 0, 0]).map((n, k) => n + add[k]!) as Rate;
}
/** Puts a result in the table, plays the other games, and sets up whatever it leads to. */
export function settle(c: Career, f: Fixture, res: 'won' | 'lost' | 'drawn', how: How = {}): string | null {
  const comp = compOf(c, f);
  const told = place(c, comp, f, res, how);
  c.diary.sort((a, b) => a.day - b.day);
  return told;
}
function place(c: Career, comp: Comp, f: Fixture, res: 'won' | 'lost' | 'drawn', how: How): string | null {
  if (f.level === 'country' && f.format === 'test') c.test[res]++;
  const left = () => c.diary.some((g) => g.comp === comp.id && g.state === 'open');
  if (comp.kind === 'series') {
    point(comp, res === 'won' ? f.us : f.them, res === 'drawn' ? 0 : 1);
    if (left()) return null;
    const [a, b] = [comp.pts[f.us] ?? 0, comp.pts[f.them] ?? 0];
    comp.over = a > b ? f.us : a < b ? f.them : 'shared';
    if (comp.picked) {
      say(c, comp.over === 'shared' ? `${comp.name} is shared, ${a} each.` : a > b ? `${f.us} win ${comp.name} ${a}–${b}.` : `${f.them} win ${comp.name} ${b}–${a}.`, true);
      if (a > b && f.level === 'country') {
        c.honours.push({ year: c.year, what: `${comp.name}, ${a}–${b}` });
        if (c.leads.country) { reach(c, 'series'); if (f.home === false) reach(c, 'away-series'); }
        if (f.home === false) reach(c, 'away');
      }
    }
    return null;
  }
  if (f.stage === 'group') {
    if (comp.rate) table2(comp, f.us, f.them, res, how);
    else if (res === 'drawn') { point(comp, f.us, 1); point(comp, f.them, 1); } else { point(comp, f.us, res === 'won' ? 2 : 0); point(comp, f.them, res === 'won' ? 0 : 2); }
    // The rest of the round.
    const rest = shuffle(c, comp.sides.filter((s) => s !== f.us && s !== f.them));
    for (let i = 0; i + 1 < rest.length; i += 2) {
      const p = chanceOf(comp, rest[i]!, rest[i + 1]!, comp.format, null);
      if (comp.rate) { const r = comp.format === 'test' && draw(c) < 0.28 ? 'drawn' : draw(c) < p ? 'won' : 'lost'; table2(comp, rest[i]!, rest[i + 1]!, r, madeUp(c, comp, r, p)); continue; }
      const w = draw(c) < p;
      point(comp, rest[i]!, w ? 2 : 0);
      point(comp, rest[i + 1]!, w ? 0 : 2);
    }
    if (left()) return null;
    const top = standings(comp).slice(0, 4);
    if (!top.includes(f.us)) { comp.over = knock(c, comp, top); if (comp.picked !== false) say(c, `${f.us} finish outside the top four of the ${comp.name}. ${comp.over} go on to win it.`); return null; }
    const i = top.indexOf(f.us);
    const them = top[3 - i] ?? top.find((t) => t !== f.us)!;
    add(c, comp, { day: f.day + (comp.format === 'test' ? 8 : 4), them, home: i < 2 ? true : false, ground: f.ground, pitch: f.pitch, stage: 'semi', land: c.me.country });
    return null;
  }
  // Somebody has to go through. A draw goes to whoever led on first innings, and failing that to whoever finished higher.
  let told: string | null = null;
  if (res === 'drawn') {
    if (comp.world && comp.format === 'test') {
      comp.over = 'shared';
      const mine = f.state === 'played' || c.diary.some((g) => g.comp === comp.id && g.state === 'played');
      if (mine) { c.honours.push({ year: c.year, what: `${comp.name}, shared`, world: true }); say(c, `The ${comp.name} is drawn, and shared.`, true); reach(c, 'title'); reach(c, 'world'); if (c.leads.country) reach(c, 'world-captain'); }
      return 'A drawn final is shared.';
    }
    const lead = how.lead ?? null;
    const through = lead ?? (standings(comp).indexOf(f.us) < standings(comp).indexOf(f.them) ? 'us' : 'them');
    const who = through === 'us' ? f.us : f.them;
    told = `${who} ${f.stage === 'final' ? 'win the title' : 'go through'} ${lead ? 'on first-innings lead' : 'because they finished higher in the table'}.`;
    say(c, told, true);
    res = through === 'us' ? 'won' : 'lost';
  }
  if (f.stage === 'semi') {
    if (res !== 'won') { comp.over = f.them; if (comp.picked !== false) say(c, `Out in the semi-final of the ${comp.name}.`); return told; }
    const them = knock(c, comp, standings(comp).slice(0, 4).filter((t) => t !== f.us && t !== f.them));
    add(c, comp, { day: f.day + (comp.format === 'test' ? 8 : 4), them, home: null, ground: f.ground, pitch: f.pitch, stage: 'final', land: c.me.country });
  } else {
    comp.over = res === 'won' ? f.us : f.them;
    const mine = f.state === 'played' || c.diary.some((g) => g.comp === comp.id && g.state === 'played');
    if (res === 'won' && mine) {
      c.honours.push({ year: c.year, what: comp.name, ...(comp.world ? { world: true } : {}) });
      say(c, `${f.us} win the ${comp.name}!`, true);
      pay(c, `${comp.name} prize money`, { club: 9000, league: 60_000, a: 0, country: comp.world ? 250_000 : 60_000 }[f.level]);
      reach(c, 'title');
      if (comp.world) { reach(c, 'world'); if (c.leads.country) reach(c, 'world-captain'); }
    } else if (mine) say(c, `Beaten in the final of the ${comp.name}.`, true);
  }
  return told;
}
const knock = (c: Career, comp: Comp, from: string[]) => from.reduce((a, b) => (draw(c) < chanceOf(comp, a, b, comp.format, null) ? a : b), from[0] ?? comp.sides[0]!);

// ---------- playing ----------

const TARGETS = {
  bat: { test: [['runs', 40, 'Score 40 or more in the match'], ['balls', 80, 'Bat for 80 balls'], ['runs', 60, 'Score 60 or more in the match']], odi: [['runs', 35, 'Score 35 or more'], ['balls', 45, 'Bat for 45 balls'], ['rate', 100, 'Score 20 or more at a run a ball']], t20: [['runs', 25, 'Score 25 or more'], ['rate', 140, 'Score 20 or more at 140 per 100 balls'], ['win', 0, 'Win the match']] },
  bowl: { test: [['wkts', 3, 'Take 3 wickets in the match'], ['econ', 3, 'Go for under 3 an over'], ['wkts', 4, 'Take 4 wickets in the match']], odi: [['wkts', 2, 'Take 2 wickets'], ['econ', 5, 'Go for under 5 an over'], ['win', 0, 'Win the match']], t20: [['wkts', 2, 'Take 2 wickets'], ['econ', 7.5, 'Go for under 7.5 an over'], ['win', 0, 'Win the match']] },
} as const;
/** The match itself, ready for the toss. `ours` and `theirs` are the squads to pick from; `eleven` is your own choice, as captain. */
/** A side grows around someone who stays: how much better the others play for having you there. Weaker sides have further to come. */
export function spirit(c: Career, f: Fixture, power: number): number {
  if (f.level !== 'club' && f.level !== 'country') return 0;
  const n = sum(c, [f.level]).m;
  const most = f.level === 'club' ? Math.min(6, n / 6) : Math.min(8, n / 14) + (c.leads.country ? 4 : 0);
  return Math.round(most * clamp((92 - power) / 26, 0.25, 1.4));
}
export function buildMatch(c: Career, f: Fixture, ours: Candidate[], theirs: Candidate[], eleven?: Eleven): { match: Match; seat: Seat } {
  const turning = f.pitch === 'turning';
  const me = player(c, f.format);
  let us = eleven;
  if (!us) {
    // They've already said yes, so make sure of the place.
    const list = ours.map((p) => (p.id === c.me.id ? { ...p, bat: p.bat + (bats(c) ? 60 : 0), bowl: p.bowl + (bowls(c) ? 60 : 0), matches: 99 } : p));
    us = pickEleven(f.us, list, f.format, turning);
    if (!us.players.some((p) => p.id === me.id)) us.players[us.players.length - 1] = me;
  }
  const captain = leading(c, f) ? me.id : us.captain === me.id ? (us.players.filter((p) => p.id !== me.id).sort((a, b) => b.bat + b.bowl - a.bat - a.bowl)[0]?.id ?? me.id) : us.captain;
  us = { ...us, name: f.us, captain, players: us.players.map((p) => (p.id === me.id ? me : p)) };
  const more = spirit(c, f, powerOf(us));
  if (more) us.players = us.players.map((p) => (p.id === me.id ? p : { ...p, bat: Math.min(97, p.bat + more * (p.bat > 35 ? 1 : 0.4)), avg: p.avg * (1 + more * 0.012), bowl: p.style ? Math.min(97, p.bowl + more) : p.bowl, bavg: p.bavg * (1 - more * 0.01), econ: p.econ * (1 - more * 0.004) }));
  const them = pickEleven(f.them, theirs.filter((p) => p.id !== c.me.id), f.format, turning);
  const rules = { day: f.day, level: f.level, comp: f.name, knockout: f.stage !== 'group', star: me.id };
  if (lawsFor({ kind: f.format, year: c.year, ...rules }).impact) { us.bench = benchOf(us, ours, 'India'); them.bench = benchOf(them, theirs, 'India'); }
  const match = newMatch({ kind: f.format, overs: { test: 90, odi: 50, t20: 20 }[f.format], days: f.days, year: c.year, teams: [us, them], ground: f.ground, pitch: f.pitch, sky: f.sky, home: f.home === null ? null : f.home ? 0 : 1, seed: Math.floor(draw(c) * 2 ** 31), ...rules });
  // Your notes on these batters come with you, and so does what their bowlers know about you.
  match.book = Object.fromEntries(them.players.flatMap((p) => (c.book?.[p.id] ? [[p.id, structuredClone(c.book[p.id]!)]] : [])));
  if (c.eye) match.eyes = { [me.id]: heardOf(structuredClone(c.eye)) };
  if (scouted(f, c)) scout(match, [...them.players].sort((a, b) => b.bat - a.bat).slice(0, 5 + Math.round(help(c, 'analyst'))).map((p) => p.id));
  const calm = help(c, 'mind') * 0.06;
  if (calm) match.sure = { [me.id]: { bat: LEVEL + calm, bowl: LEVEL + calm } };
  const list = TARGETS[bowls(c) && (!bats(c) || draw(c) < 0.5) ? 'bowl' : 'bat'][f.format];
  const [kind, n, text] = list[Math.floor(draw(c) * list.length)]!;
  c.goal = { kind, n, text };
  return { match, seat: { ...SEAT, side: 0, me: me.id, way: c.way, difficulty: c.difficulty, calls: c.calls, captain: captain === me.id, ask: captain === me.id && c.way === 'all' } };
}
/** Your side has someone watch the other lot before the matches that matter. Your own analyst does it for every one. */
export const scouted = (f: Fixture, c?: Career) => f.level === 'country' || f.stage !== 'group' || (!!c && !!who(c, 'analyst'));
export interface Report { won: boolean | null; goal: boolean | null; trust: number; fee: number; hurt: string | null; best: boolean; lines: string[] }
/** The match is over: what it did for you. */
export function finish(c: Career, f: Fixture, m: Match): Report {
  const me = c.me.id;
  const lines: string[] = [];
  f.state = 'played';
  c.day = Math.max(c.day, f.day + f.length - 1);
  const s = c.stats[f.level][f.format];
  const par = PAR[f.format];
  const bump = [0.88, 1, 1.12][c.difficulty]!;
  s.m++;
  let runs = 0; let balls = 0; let outs = 0; let wkts = 0; let cost = 0; let sent = 0;
  for (const i of m.innings) {
    const b = i.bat.find((x) => x.id === me);
    if (b) {
      s.inns++;
      if (!b.out) s.no++; else outs++;
      runs += b.runs; balls += b.balls;
      s.runs += b.runs; s.balls += b.balls; s.fours += b.fours; s.sixes += b.sixes;
      if (b.runs >= 100) { s.hundreds++; lines.push(`A hundred: ${b.runs}${b.out ? '' : ' not out'}.`); reach(c, 'hundred'); if (f.level === 'country') reach(c, 'country-hundred'); } else if (b.runs >= 50) s.fifties++;
      if (b.runs > s.top) { s.top = b.runs; s.topOut = !!b.out; }
      const speed = b.balls ? ((b.runs * 100) / b.balls / par.sr) ** { test: 0.1, odi: 0.4, t20: 0.8 }[f.format] : 1;
      if (b.balls > 5 || b.out) c.notes[f.format].bat.push({ v: (b.runs / par.avg) * clamp(speed, 0.5, 1.6) * bump, out: b.out ? 1 : 0, lift: LIFT[f.level] });
    }
    const w = i.bowl.find((x) => x.id === me);
    if (w && w.balls) {
      wkts += w.wickets; cost += w.runs; sent += w.balls;
      s.bowled += w.balls; s.cost += w.runs; s.wkts += w.wickets;
      if (w.wickets >= 5) { s.fives++; lines.push(`Five wickets: ${w.wickets} for ${w.runs}.`); reach(c, 'hundred'); if (f.level === 'country') reach(c, 'country-hundred'); }
      if (!s.best || w.wickets > s.best[0] || (w.wickets === s.best[0] && w.runs < s.best[1])) s.best = [w.wickets, w.runs];
      const mean = (par.econ / Math.max(par.econ * 0.4, (w.runs * 6) / w.balls)) ** { test: 0.25, odi: 0.5, t20: 0.8 }[f.format];
      c.notes[f.format].bowl.push({ v: w.wickets * mean * bump, out: w.runs / par.bavg, lift: LIFT[f.level] });
    }
    s.caught += i.bat.filter((b) => b.how === 'caught' && i.side === 1 && b.out?.includes(short(m, me))).length;
  }
  for (const k of ['bat', 'bowl'] as const) c.notes[f.format][k] = c.notes[f.format][k].slice(-24);
  const res = m.done!.winner === null ? 'drawn' : m.done!.winner === 0 ? 'won' : 'lost';
  f.result = res;
  f.said = m.done!.text;
  const best = m.done!.best === me;
  // What the dressing room thinks.
  const did = (balls ? runs / Math.max(outs, 0.7) / par.avg : 0) * (bats(c) ? 1 : 0.4) + (sent ? (wkts / Math.max(1, cost)) * par.bavg * (sent > 11 ? 1 : 0.5) : 0) * (bowls(c) ? 1 : 0.3);
  const want = bats(c) && bowls(c) ? 1.3 : 1;
  const goal = c.goal ? met(c.goal, { runs, balls, wkts, cost, sent, won: res === 'won' }) : null;
  let trust = clamp((did - want) * 2.4, -2.5, 4.5) + (goal ? 1.6 : 0) + (best ? 2 : 0) + (res === 'won' ? 0.8 : res === 'lost' ? -0.5 : 0);
  if (leading(c, f)) trust += res === 'won' ? 1.4 : res === 'lost' ? -1.4 : 0;
  c.trust[f.level] = clamp(c.trust[f.level] + trust, 0, 100);
  if (f.level === 'country') {
    c.caps[f.format]++;
    if (c.caps.test + c.caps.odi + c.caps.t20 === 1) { say(c, `Your first cap for ${c.me.country}.`, true); lines.push(`Your first cap for ${c.me.country}.`); reach(c, 'cap'); }
    if (c.caps.test && c.caps.odi && (c.caps.t20 || c.year < 2006)) reach(c, 'three');
  }
  const fee = { club: { test: 1500, odi: 700, t20: 500 }, league: { test: 0, odi: 0, t20: 2000 }, a: { test: 2500, odi: 1500, t20: 1500 }, country: { test: 16_000, odi: 7000, t20: 4000 } }[f.level][f.format];
  pay(c, `Match fee, ${f.us}`, fee);
  // The board pays for tours; getting to away games before that is on you.
  if (f.home === false && f.level === 'club') pay(c, `Travel to play ${f.them}`, -fee * 0.15);
  if (f.level === 'country') for (const side of ['bat', 'bowl'] as const) {
    const id = `number-one-${side}`;
    if (c.done.includes(id) || ranking(c, f.format, side)?.at !== 1) continue;
    reach(c, id);
    const what = `Number one ${side === 'bat' ? 'batter' : 'bowler'} in the world in ${SHORT[f.format]}`;
    c.honours.push({ year: c.year, what });
    say(c, `${what}.`, true);
    lines.push(`${what}.`);
  }
  if (best) { pay(c, 'Player of the match', fee * 0.6); lines.push('Player of the match.'); }
  // Playing teaches: more against better sides, and less the more you know.
  const size = { club: 1, league: 1.2, a: 1.2, country: 1.5 }[f.level];
  c.exp = clamp(c.exp + (1 - c.exp) * 0.0085 * size, 0, 1);
  const use = (list: Skill[], n: number) => { for (const k of list) { const x = c.skills[k]; x.at = Math.min(1, x.at + (1 - x.at) * n * 0.012 * size); x.last = dayNo(c); } };
  if (balls > 10) use(BATTING, Math.min(1.6, balls / 45));
  if (sent > 11) use(BOWLING, Math.min(1.6, sent / 60));
  use(['running'], 0.3);
  if (leading(c, f)) use(['captain'], 1);
  // And it takes it out of you.
  const load = balls * 0.0011 + sent * (c.me.bowls === 'fast' || c.me.bowls === 'medium' ? 0.0022 : 0.0012) + { test: 0.12, odi: 0.07, t20: 0.05 }[f.format];
  c.body.tired = clamp(c.body.tired + load * (1 - c.base.gym * 0.08 - help(c, 'fitness') * 0.05) - (f.home === false && f.level === 'club' ? life(c).car * 0.006 : 0), 0, 1);
  const hurt = injure(c, sent);
  if (hurt) lines.push(hurt);
  c.book = keepBook(c.book, m.book);
  if (m.eyes?.[me]) c.eye = m.eyes[me];
  const told = settle(c, f, res, howOf(m));
  if (told) lines.unshift(told);
  if (c.start === 'tour') { if (!nextFixture(c)) c.over = 'tour'; } else { stageUp(c); offers(c, f); }
  settleUp(c);
  c.playing = null;
  c.report = { won: res === 'drawn' ? null : res === 'won', goal, trust, fee, hurt, best, lines, title: `${f.us} v ${f.them}`, text: m.done!.text };
  return c.report;
}
const short = (m: Match, id: string) => (man(m, id)?.name ?? '').split(' ').at(-1)!;
const met = (g: NonNullable<Career['goal']>, d: { runs: number; balls: number; wkts: number; cost: number; sent: number; won: boolean }) => (g.kind === 'runs' ? d.runs >= g.n : g.kind === 'balls' ? d.balls >= g.n : g.kind === 'wkts' ? d.wkts >= g.n : g.kind === 'rate' ? d.runs >= 20 && (d.runs * 100) / Math.max(1, d.balls) >= g.n : g.kind === 'econ' ? d.sent >= 12 && (d.cost * 6) / d.sent < g.n : d.won);

// ---------- the body ----------

const HURTS = [['a tight hamstring', 9], ['a sore shoulder', 12], ['a stiff back', 16], ['a side strain', 24], ['a bruised finger', 7], ['a twisted ankle', 14]] as const;
function injure(c: Career, sent: number): string | null {
  const old = c.body.sore;
  const risk = (0.012 + c.body.tired ** 2 * 0.13 + (sent > 90 ? 0.02 : 0)) * (1 - help(c, 'physio') * 0.18) * (age(c) > 33 ? 1.4 : 1);
  if (old) {
    if (draw(c) > 0.3 + old.bad * 0.12) return null;
    old.bad = Math.min(3, old.bad + 1);
    old.days = Math.round(old.days * 1.6 + 14);
    old.playing = false;
    say(c, `Playing on has made it worse: ${old.what}, and ${old.days} days to heal.`, true);
    return `You made ${old.what} worse.`;
  }
  if (draw(c) > risk) return null;
  const [what, days] = HURTS[Math.floor(draw(c) * HURTS.length)]!;
  const bad = draw(c) < 0.65 ? 1 : 2;
  c.body.sore = { what, bad, days: Math.round(days * bad * (0.8 + draw(c) * 0.5)), playing: false };
  say(c, `You’ve picked up ${what}. About ${c.body.sore.days} days to heal.`);
  return `You’ve picked up ${what}.`;
}
/** Days go by: you recover, whatever hurts mends, and skills you never use go rusty. */
export function pass(c: Career, days: number, resting = 0.5) {
  if (days <= 0) return;
  heal(c, days, resting);
  settleUp(c);
}
function heal(c: Career, days: number, resting: number) {
  c.day += days;
  meanwhile(c);
  c.body.tired = Math.max(0, c.body.tired - days * (0.03 + resting * 0.045) * (1 + c.base.pool * 0.17 + help(c, 'food') * 0.08 + life(c).home * 0.03));
  if (c.body.sore) {
    c.body.sore.days -= days * (1 + help(c, 'physio') * 0.3 + c.base.pool * 0.1) * (resting > 0.8 ? 1.25 : 1);
    if (c.body.sore.days <= 0) { say(c, `Fit again after ${c.body.sore.what}.`); c.body.sore = null; }
  }
  const t = dayNo(c);
  for (const k of [...BATTING, ...BOWLING, ...FIELDING]) { const x = c.skills[k]; if (t - x.last > 60) x.at = Math.max(0, x.at - x.at * days * 0.0006); }
}
export const freeDays = (c: Career) => { const f = nextFixture(c); return Math.max(0, (f ? f.day : 365) - c.day - 1); };
/** Can you play the next one? A bad one keeps you out; a niggle is your choice. */
export const fit = (c: Career): 'yes' | 'choose' | 'no' => (!c.body.sore ? 'yes' : c.body.sore.bad >= 2 && c.body.sore.days > 5 ? 'no' : c.body.sore.playing ? 'yes' : 'choose');
export const TREAT = 1200;
export function treat(c: Career): boolean {
  if (!c.body.sore || c.cash < TREAT || freeDays(c) < 1) return false;
  pay(c, 'Physio treatment', -TREAT);
  c.body.sore.days -= 4 + help(c, 'physio') * 2;
  pass(c, 1, 1);
  return true;
}

// ---------- training ----------

/** How far a standard can take a skill. Beyond it, you need better nets, a better coach, or a new medal. */
export const LIMITS = [0.4, 0.72, 1] as const;
/** Your medals in one drill. A skill's first drill keeps them where they always were. */
export const medalsIn = (c: Career, t: Trial): readonly number[] => { const x = c.skills[GAMES[t].skill]; return t === GAMES[t].skill ? x.medals : x.more?.[t] ?? [0, 0, 0]; };
/** The best you've done at a standard in any of a skill's drills: that's what opens the next. */
export const bestMedal = (c: Career, skill: Skill, tier: number) => Math.max(...TRIALS(skill).map((t) => medalsIn(c, t)[tier]!));
export const standardOpen = (c: Career, skill: Skill, tier: number) => tier === 0 || (bestMedal(c, skill, tier - 1) >= 2 && (tier === 1 ? c.base.nets + grade(c, coachFor(skill)) >= 1 : c.base.nets + c.base.machine + grade(c, coachFor(skill)) >= 4));
export const TIRING = 0.07;
/** How much a session on this takes out of you. */
export const tiring = (c: Career, skill: Skill) => TIRING * (1 - help(c, 'fitness') * 0.1) * (who(c, coachFor(skill))?.trait === 'hard' ? 1.3 : 1);
/** What your coach adds to a session with this medal. */
const taught = (c: Career, skill: Skill, medal: number) => { const p = who(c, coachFor(skill)); return 1 + help(c, coachFor(skill)) * 0.12 + (p?.trait === 'hard' ? 0.1 : p?.trait === 'patient' && medal < 2 ? 0.35 : 0); };
/** What each step up in medals teaches, even past what the standard can usually give. */
const STEP = 0.012;
const gain = (c: Career, t: Trial, tier: number, medal: number): number => {
  const x = c.skills[GAMES[t].skill];
  const room = Math.max(0, LIMITS[tier]! - x.at);
  return Math.min(1 - x.at, Math.min(room, room * [0.06, 0.13, 0.19, 0.27][medal]! * taught(c, GAMES[t].skill, medal)) + STEP * Math.max(0, medal - medalsIn(c, t)[tier]!));
};
/** A session's over: medal 0 to 3 at a standard 0 to 2. Returns how much the skill grew. */
export function train(c: Career, t: Trial, tier: number, medal: number): number {
  const skill = GAMES[t].skill;
  const x = c.skills[skill];
  const grow = gain(c, t, tier, medal);
  x.at += grow;
  x.last = dayNo(c);
  if (medal > medalsIn(c, t)[tier]!) {
    const m = [...medalsIn(c, t)];
    m[tier] = medal;
    if (t === skill) x.medals = m;
    else x.more = { ...x.more, [t]: m };
  }
  const load = tiring(c, skill);
  pass(c, 1, 0);
  c.body.tired = clamp(c.body.tired + load, 0, 1);
  return grow;
}
/** What a session could do for a skill: at best, with a gold. */
export const couldGrow = (c: Career, t: Trial, tier: number): number => gain(c, t, tier, 3);
/** The drill for each way of getting out. */
export const CURE: Record<Tag, Skill> = { short: 'short', yorker: 'finish', slower: 'finish', away: 'gaps', in: 'gaps', googly: 'spin', turn: 'spin' };
/** How you've been getting out lately, most often first. */
export function trouble(c: Career): { tag: Tag; times: number; skill: Skill }[] {
  const n = new Map<Tag, number>();
  for (const t of c.eye?.outs ?? []) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].map(([tag, times]) => ({ tag, times, skill: CURE[tag] })).sort((a, b) => b.times - a.times);
}
const CRAFT: Record<Bowls, Skill> = { fast: 'yorker', medium: 'swing', offspin: 'length', orthodox: 'length', legspin: 'fool', wrist: 'fool' };
/** The one drill that would do most for you now, and why. */
export function suggest(c: Career): { skill: Skill; trial: Trial; tier: Level; why: string; against?: Tag } | null {
  const top = (s: Skill): Level => (standardOpen(c, s, 2) ? 2 : standardOpen(c, s, 1) ? 1 : 0);
  const seen = noticed(c.eye);
  if (seen && bats(c)) { const s = CURE[seen.tag]; if (couldGrow(c, s, top(s)) > 0.004) return { skill: s, trial: s, tier: top(s), against: seen.tag, why: `You’ve been out to ${TAG_SAYS[seen.tag]} ${seen.times} times lately, and bowlers have noticed.` }; }
  const next = nextFixture(c);
  const worth = (s: Skill): number => (BATTING.includes(s) ? (bats(c) ? 1 : 0.35) * (s === 'power' && next?.format === 'test' ? 0.4 : 1) * (s === 'spin' && next?.pitch === 'turning' ? 1.5 : 1) * (s === 'short' && next?.pitch === 'lively' ? 1.5 : 1)
    : BOWLING.includes(s) ? (bowls(c) ? 1.1 : 0) * (c.me.bowls && CRAFT[c.me.bowls] === s ? 1.25 : 1) : s === 'captain' ? (c.leads.club || c.leads.country || c.leads.league ? 0.7 : 0) : 0.3);
  const list = [...BATTING, ...BOWLING, ...FIELDING].flatMap((s) => TRIALS(s).map((trial) => ({ s, trial, tier: top(s), n: worth(s) * couldGrow(c, trial, top(s)) }))).sort((a, b) => b.n - a.n);
  const best = list[0]!;
  if (best.n <= 0.002) return null;
  const why = next && best.s === 'spin' && next.pitch === 'turning' ? 'Your next match is on a dusty pitch, so expect spin.' : next && best.s === 'short' && next.pitch === 'lively' ? 'Your next match is on a green pitch, so expect it short.'
    : unlocks(c).some((u) => !u.got && u.skill === best.s) ? `It gets you nearer to a new ${BATTING.includes(best.s) ? 'shot' : 'ball'}, and there’s plenty to gain.` : 'It’s where a session gains you most.';
  return { skill: best.s, trial: best.trial, tier: best.tier, why };
}
/** The shots and deliveries that have to be earned, for you. */
export function unlocks(c: Career): { skill: Skill; at: number; what: string; got: boolean }[] {
  const b = c.me.bowls;
  const style = b === 'fast' ? 'fast' : b === 'medium' ? 'swing' : b === 'offspin' || b === 'orthodox' ? 'offspin' : 'legspin';
  const list: { skill: Skill; at: number; what: string }[] = Object.entries(EARNED).map(([id, e]) => ({ skill: e.skill as Skill, at: e.at, what: `${shotOf(id as ShotId).name}: ${e.says}` }));
  if (b) for (const ball of new Set(Object.values(GRIPS[style]))) { const l = LEARNT[ball]; if (l) list.push({ skill: l.skill as Skill, at: l.at, what: BALLS[ball].name }); }
  return list.map((u) => ({ ...u, got: c.skills[u.skill].at >= u.at }));
}

// ---------- money and people ----------

/** Your manager's cut of what they bring in. */
const cut = (c: Career) => (who(c, 'agent') ? 0.03 + help(c, 'agent') * 0.04 : 0);
export const BASE = {
  nets: { name: 'Nets', levels: [['Turf nets', 8000], ['Two match-quality pitches', 60_000], ['Indoor centre', 350_000]], does: 'Opens harder training.' },
  machine: { name: 'Bowling machine', levels: [['Second-hand machine', 6000], ['Pro machine', 45_000], ['Hawk-eye lane', 240_000]], does: 'Opens the hardest training.' },
  gym: { name: 'Gym', levels: [['Weights corner', 7000], ['Full gym', 55_000], ['Performance lab', 280_000]], does: 'You tire less, and last longer.' },
  pool: { name: 'Recovery pool', levels: [['Ice bath', 4000], ['Recovery pool', 70_000], ['Recovery suite', 260_000]], does: 'You recover faster between matches.' },
} as const;
/** Paid for once, and a little every month to keep up. */
export function build(c: Career, what: keyof typeof BASE): boolean {
  const next = BASE[what].levels[c.base[what]];
  if (!next || c.cash < next[1]) return false;
  pay(c, next[0], -next[1]);
  c.base[what]++;
  return true;
}
/** 0 to 100: how well known you are. */
export function fame(c: Career): number {
  const t = sum(c, ['country']);
  return clamp(sum(c, ['club', 'a']).m * 0.12 + sum(c, ['league']).m * 0.35 + Math.max(t.m, c.caps.test + c.caps.odi + c.caps.t20) * 0.42 + t.hundreds * 1.2 + t.fives * 1.2 + c.honours.filter((h) => h.world).length * 7 + (c.leads.country ? 8 : 0) + (c.life?.crew.some((p) => p.trait === 'famous') ? 4 : 0) + (c.life?.car ?? 0) * 0.5, 0, 100);
}
const BRANDS = ['Kestrel Bats', 'Monsoon Cola', 'Ironside Gloves', 'Tigerline Shoes', 'Lotus Bank', 'Skylark Phones', 'Bluegum Energy', 'Marigold Biscuits', 'Harbour Watches', 'Comet Scooters'];
/** Puts something to you, unless there's one like it waiting. */
export const put = (c: Career, a: Omit<Ask, 'id'>) => { if (!c.asks.some((x) => x.kind === a.kind && x.data?.who === a.data?.who)) c.asks.push({ ...a, id: c.nextId++ }); };
const ask = put;
/** Things people put to you after a match. */
function offers(c: Career, f: Fixture) {
  const st = standing(c, 'test');
  const good = Math.max(bats(c) ? st.bat : 0, bowls(c) ? st.bowl : 0);
  if (f.level === 'club' && !c.leads.club && c.trust.club >= 60 && sum(c, ['club']).m >= 18 && good >= 55) ask(c, { kind: 'captain', title: `${c.club} want you as captain`, text: 'You’d pick the side, set the fields and call the bowling changes. The results would be yours too.', yes: 'Take the job', no: 'Not yet' });
  if (f.level === 'league' && !c.leads.league && c.trust.league >= 70 && sum(c, ['league']).m >= 18) { c.leads.league = true; say(c, `${c.league?.team ?? 'Your franchise'} make you captain.`, true); }
  if (f.level === 'country' && !c.leads.country && c.trust.country >= 67 && sum(c, ['country']).m >= 45 && c.done.includes('regular') && c.done.includes('club-captain') && age(c) >= 23) ask(c, { kind: 'country-captain', title: `${c.me.country} want you as captain`, text: 'Every format, home and away. It’s your side to build now.', yes: 'Lead the country', no: 'Not yet' });
  for (const w of ['club', 'country'] as const) if (c.leads[w] && f.level === w && c.trust[w] < 18) { c.leads[w] = false; c.trust[w] = 34; say(c, `${w === 'club' ? c.club : c.me.country} have replaced you as captain. Your place is safe for now.`, true); }
  if (draw(c) < 0.05 + help(c, 'agent') * 0.025 && c.sponsors.length < 1 + grade(c, 'agent')) {
    const name = BRANDS.filter((b) => !c.sponsors.some((s) => s.name === b))[Math.floor(draw(c) * 7)]!;
    const fee = Math.round((1500 + fame(c) ** 1.9 * 110) * (0.8 + draw(c) * 0.5) * (1 + help(c, 'agent') * 0.2) / 500) * 500;
    const t = hoped(c);
    const data = { name, fee, kind: t.kind, n: t.n };
    ask(c, { kind: 'sponsor', title: `${name} want to sponsor you`, text: dealSays(data), yes: 'Sign', no: 'Turn it down', more: 'Ask for more', data });
  } else if (c.sponsors.length && draw(c) < 0.07) {
    const s = c.sponsors[Math.floor(draw(c) * c.sponsors.length)]!;
    ask(c, { kind: 'shoot', title: `${s.name} need you for a day`, text: `A photo shoot. It takes one day before your next match, and they’ll pay ${money(s.fee * 0.15)} extra.`, yes: 'Do the shoot', no: 'Say no', data: { name: s.name, fee: Math.round(s.fee * 0.15) } });
  }
}
export function answer(c: Career, id: number, yes: boolean) {
  const a = c.asks.find((x) => x.id === id);
  if (!a) return;
  c.asks = c.asks.filter((x) => x !== a);
  if (settleStaff(c, a, yes)) return;
  if (a.kind === 'fix') mend(c, a, yes);
  if (a.kind === 'captain') { if (yes) { c.leads.club = true; say(c, `You’re captain of ${c.club}.`, true); reach(c, 'club-captain'); } else c.trust.club -= 8; }
  if (a.kind === 'country-captain') { if (yes) { c.leads.country = true; say(c, `You’re captain of ${c.me.country}.`, true); reach(c, 'country-captain'); } else c.trust.country -= 8; }
  if (a.kind === 'sponsor' && yes) { c.sponsors.push({ name: String(a.data!.name), fee: Number(a.data!.fee), until: c.year + 2, ...(a.data!.kind ? { goal: newTarget(c, a.data!.kind as Target['kind'], Number(a.data!.n)) } : {}) }); pay(c, `${a.data!.name} sponsorship`, Number(a.data!.fee) * (1 - cut(c))); }
  if (a.kind === 'shoot') { if (yes) { pay(c, `${a.data!.name} shoot`, Number(a.data!.fee)); if (freeDays(c) > 0) pass(c, 1, 0.3); c.body.tired = clamp(c.body.tired + 0.03, 0, 1); } else if (draw(c) < 0.4) { c.sponsors = c.sponsors.filter((s) => s.name !== a.data!.name); say(c, `${a.data!.name} have ended your deal.`); } }
  stageUp(c);
}

// ---------- moving up ----------

export interface Goal { id: string; text: string }
export const GOALS: Goal[][] = [
  [{ id: 'hundred', text: 'Make a hundred, or take five wickets' }, { id: 'title', text: 'Win a trophy' }, { id: 'club-captain', text: 'Be made captain of your side' }],
  [{ id: 'a-tour', text: 'Play for your country’s A side' }, { id: 'auction', text: 'Be bought by a franchise, or be picked for your country' }, { id: 'cap', text: 'Win your first cap' }],
  [{ id: 'country-hundred', text: 'A hundred or five wickets for your country' }, { id: 'three', text: 'Play for your country in every format' }, { id: 'away', text: 'Win a series away from home' }, { id: 'regular', text: '45 caps' }],
  [{ id: 'country-captain', text: 'Be made captain of your country' }, { id: 'series', text: 'Win a series as captain' }, { id: 'away-series', text: 'Win away as captain' }, { id: 'world-captain', text: 'Win a world title as captain' }],
  [{ id: 'caps', text: '100 caps' }, { id: 'worlds', text: 'Three world titles' }, { id: 'hall', text: 'The Hall of Fame' }],
];
export const reach = (c: Career, id: string) => { if (!c.done.includes(id)) c.done.push(id); };
/** What the Hall of Fame looks at. 1000 gets you in. */
export function legacy(c: Career): number {
  const t = sum(c, ['country']);
  return Math.round(t.runs * 0.045 + t.wkts * 1.5 + t.hundreds * 12 + t.fives * 14 + t.m * 1.2 + c.honours.filter((h) => h.world).length * 80 + (c.done.includes('country-captain') ? 40 : 0) + (c.life?.school?.pros.filter((p) => p.caps).length ?? 0) * 15);
}
function stageUp(c: Career, quiet = false) {
  const caps = c.caps.test + c.caps.odi + c.caps.t20;
  if (caps > 0) reach(c, 'auction');
  if (caps >= 45) reach(c, 'regular');
  if (caps >= 100) reach(c, 'caps');
  if (c.honours.filter((h) => h.world).length >= 3) reach(c, 'worlds');
  if (legacy(c) >= 1000 && !c.done.includes('hall')) { reach(c, 'hall'); say(c, 'You’re in the Hall of Fame.', true); }
  while (c.stage < GOALS.length && GOALS[c.stage]!.every((g) => c.done.includes(g.id))) {
    c.stage++;
    if (!quiet) say(c, c.stage >= STAGES.length ? 'Three world titles, a hundred caps and the Hall of Fame. There’s nothing left to win, but you can play on.' : `Next: ${STAGES[c.stage]!.name.toLowerCase()}. ${STAGES[c.stage]!.about}`, true);
  }
}

// ---------- the turn of the year ----------

/** Closes the year: awards, wages, contracts and birthdays. The new year's plan needs its pack, so it comes after. */
export function turnYear(c: Career) {
  meanwhile(c, 366);
  const here = (w: Where[]) => sum(c, w);
  const before = c.seasons.reduce((t, s) => ({ runs: t.runs + s.runs, wkts: t.wkts + s.wkts, m: t.m + s.m, caps: t.caps + s.caps }), { runs: 0, wkts: 0, m: 0, caps: 0 });
  const all = here(WHERE);
  const caps = here(['country']).m;
  const row = { year: c.year, club: c.club, runs: all.runs - before.runs, wkts: all.wkts - before.wkts, m: all.m - before.m, caps: caps - before.caps, titles: c.honours.filter((h) => h.year === c.year).map((h) => h.what), best: '' };
  const big = row.caps >= 10;
  if (row.runs >= (big ? 2100 : 1500) || row.wkts >= (big ? 85 : 65)) { row.best = big ? 'World cricketer of the year' : 'Domestic player of the year'; c.honours.push({ year: c.year, what: row.best }); say(c, `${row.best}!`, true); }
  c.seasons.push(row);
  closeBooks(c);
  c.central = row.caps >= 25 ? 3 : row.caps >= 12 ? 2 : row.caps > 0 ? 1 : 0;
  c.sponsors = c.sponsors.filter((s) => s.until > c.year);
  for (const s of c.sponsors) pay(c, `${s.name} sponsorship`, s.fee * (1 - cut(c)));
  const rest = 365 - c.day;
  c.asks = [];
  c.year++;
  if (rest > 0) heal(c, rest, 0.8);
  c.day = 1;
  c.body.tired = Math.min(c.body.tired, 0.2);
  if (c.start !== 'tour') openBooks(c);
  if (c.league && c.league.until < c.year) { say(c, `Your contract with ${c.league.team} is up. You’re back in the auction.`); c.league = null; c.leads.league = false; }
  if (c.year > 2027) c.over = 'time';
  else if (age(c) >= 42) c.over = 'age';
}
export const retire = (c: Career) => { c.over = 'retired'; say(c, `${c.me.name} retires.`, true); };
/** An A tour comes to someone who's scoring but can't get in. */
export const nearly = (c: Career) => { const n = FORMATS.some((f) => { const s = standing(c, f); return Math.max(bats(c) ? s.bat : 0, bowls(c) ? s.bowl : 0) >= 64; }); return n && c.stage >= 1 && c.caps.test + c.caps.odi + c.caps.t20 === 0; };
export { hash, limited, team };
