import type { Side } from './batting.ts';
import type { Ball, Bowler, Delivery } from './bowling.ts';
import type { Cricketer, Kind, Match, Outs } from './match.ts';
import type { Way } from './plans.ts';

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
/** What everyone's wickets come to: bowled, leg before, caught, stumped. From every match in the library. */
export const USUAL_OUTS: Record<Kind, Outs> = { test: [0.187, 0.183, 0.616, 0.014], odi: [0.203, 0.118, 0.652, 0.027], t20: [0.208, 0.075, 0.687, 0.03] };
const USUAL_SR: Record<Kind, number> = { test: 50, odi: 80, t20: 125 };
/** How many of their own dismissals it takes to outweigh what's usual. */
const THIN = 25;
function mix(id: string, n: number) {
  let h = n;
  for (const c of id) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
type Who = Pick<Cricketer, 'id' | 'outs' | 'sr'>;
/** How someone gets out, as shares: their own record, filled in with an estimate where it's thin. */
export function outsOf(p: Who, kind: Kind): Outs {
  const usual = USUAL_OUTS[kind];
  const n = p.outs?.reduce((s, x) => s + x, 0) ?? 0;
  // With nothing to go on, everyone still leans one way.
  const lean = Math.floor(mix(p.id, 3) * 3);
  const guess = usual.map((u, k) => u * (k === lean ? 1.35 : 1));
  const all = guess.reduce((s, x) => s + x, 0);
  return usual.map((_, k) => ((p.outs?.[k] ?? 0) + (THIN * guess[k]!) / all) / (n + THIN)) as Outs;
}
/** The way a batter is likeliest to go, set against everyone else, to pace and to spin. */
export function weakOf(p: Who, spin: boolean, kind: Kind): Way {
  const usual = USUAL_OUTS[kind];
  const [b, l, c, s] = outsOf(p, kind);
  // Records say "caught" for an edge and for a skier. People who score quickly hole out more.
  const air = clamp(0.5 + (p.sr / USUAL_SR[kind] - 1) * 0.7 + (mix(p.id, spin ? 77 : 5) - 0.5) * 0.3, 0.2, 0.8);
  const list: [Way, number][] = [
    ['gate', (b + l) / (usual[0] + usual[1])],
    ['nick', (c * (1 - air)) / (usual[2] * 0.5)],
    ['skied', spin ? (c * air + s * 1.5) / (usual[2] * 0.5 + usual[3] * 1.5) : (c * air) / (usual[2] * 0.5)],
  ];
  return list.reduce((x, y) => (y[1] > x[1] ? y : x))[0];
}

// ---------- what you know about them ----------

/** One batter's page: the ways you've tried, with pace and with spin, and how often they've seen each plan today. */
export interface Page { pace?: Way[]; spin?: Way[]; used?: Record<string, number> }
export type Book = Record<string, Page>;
const ALL: Way[] = ['nick', 'gate', 'skied'];
const page = (m: { book?: Book }, id: string): Page => ((m.book ??= {})[id] ??= {});
/** Do you know how to get them out yet? You do once you've tried the right way, or ruled the other two out. */
export function knows(book: Book | undefined, id: string, spin: boolean, weak: Way): boolean {
  const tried = book?.[id]?.[spin ? 'spin' : 'pace'] ?? [];
  return tried.includes(weak) || tried.length >= 2;
}
export const triedBefore = (book: Book | undefined, id: string, spin: boolean): Way[] => book?.[id]?.[spin ? 'spin' : 'pace'] ?? [];
export const timesUsed = (book: Book | undefined, id: string, plan: string): number => book?.[id]?.used?.[plan] ?? 0;
/** The last ball of a plan landed: write down how they took it. True if that's when you worked them out. */
export function tried(m: { book?: Book }, id: string, spin: boolean, plan: { id: string; way: Way }, weak: Way): boolean {
  const p = page(m, id);
  const before = knows(m.book, id, spin, weak);
  const list = (p[spin ? 'spin' : 'pace'] ??= []);
  if (!list.includes(plan.way)) list.push(plan.way);
  (p.used ??= {})[plan.id] = (p.used[plan.id] ?? 0) + 1;
  return !before && knows(m.book, id, spin, weak);
}
/** The first time is as strong as ever. After that they've seen it coming, a little more each time. */
export const freshness = (times: number) => [1, 0.75, 0.58, 0.48][Math.min(3, times)]!;
/** Someone's done the homework: everything there is to know about these batters. */
export function scout(m: { book?: Book }, ids: readonly string[]) {
  for (const id of ids) Object.assign(page(m, id), { pace: [...ALL], spin: [...ALL] });
}
/** What's worth keeping when the match is over. Today's plans are forgotten. */
export function keepBook(old: Book | undefined, book: Book | undefined, most = 400): Book {
  const all = Object.entries({ ...old, ...book }).filter(([, p]) => p.pace || p.spin).map(([id, p]) => [id, { ...(p.pace ? { pace: p.pace } : {}), ...(p.spin ? { spin: p.spin } : {}) }] as const);
  return Object.fromEntries(all.slice(-most));
}

// ---------- what they know about you ----------

export type Tag = 'short' | 'yorker' | 'slower' | 'away' | 'in' | 'googly' | 'turn';
export const TAG_SAYS: Record<Tag, string> = { short: 'the short ball', yorker: 'the yorker', slower: 'the slower ball', away: 'the ball moving away', in: 'the ball coming in', googly: 'the one that goes the other way', turn: 'spin' };
/** What sort of ball that was, to this batter. */
export function tagOf(d: Delivery, side: Side): Tag {
  if (d.bowler.spin) return d.ball === 'googly' || d.ball === 'arm' || d.ball === 'topspin' ? 'googly' : 'turn';
  if (d.ball === 'bouncer' || d.pitch.y > 8.6) return 'short';
  if (d.pitch.y < 2.2) return 'yorker';
  if (d.ball === 'slower') return 'slower';
  return (d.swung * 0.5 + d.turned * 4) * side >= 0 ? 'away' : 'in';
}
/** The ball of theirs that asks the same question again, or null if this bowler hasn't got one. */
export function askAgain(tag: Tag, b: Bowler, side: Side): Ball | null {
  if (b.spin) return tag === 'googly' ? (b.id === 'legspin' ? 'googly' : 'arm') : tag === 'turn' ? (b.id === 'legspin' ? 'legbreak' : 'offbreak') : null;
  const away = side * (b.arm ?? 1) === 1;
  return tag === 'short' ? 'bouncer' : tag === 'yorker' ? 'yorker' : tag === 'slower' ? 'slower' : tag === 'away' ? (away ? 'outswing' : 'inswing') : tag === 'in' ? (away ? 'inswing' : 'outswing') : null;
}
/** By player: how they've got out lately, latest last, and the runs they've since made off each. */
export interface Eye {
  outs: Tag[]; got?: Partial<Record<Tag, number>>;
  /** runs lately in each twelfth of the ground, from straight back past the bowler round by the off side, and how many of those went to the rope or in the air */
  where?: number[]; far?: number[];
  /** where the captain has put someone because of it */
  men?: Guard[];
  /** what they'd seen when they decided that: it stands for the over */
  seen?: number[];
  /** the one that's new, until you've been told */
  fresh?: Guard;
}
/** A place being guarded: degrees from straight, off side positive, and whether it's out on the rope. */
export interface Guard { a: number; deep: boolean }
export type Eyes = Record<string, Eye>;
/** Runs off a ball that's been getting you out before the bowlers think again. */
export const ENOUGH = 8;
/** What the bowlers have noticed: something that's got you out twice in your last six, and that you haven't since scored off. */
export function noticed(e: Eye | undefined): { tag: Tag; times: number } | null {
  if (!e) return null;
  const last = e.outs.slice(-6);
  let best: { tag: Tag; times: number } | null = null;
  for (const tag of new Set(last)) { const times = last.filter((x) => x === tag).length; if (times >= 2 && times >= (best?.times ?? 0)) best = { tag, times }; }
  return best;
}
/** Every ball you face teaches them something. Returns what to tell you, if anything has changed. */
export function watchYou(m: Pick<Match, 'eyes'>, id: string, d: Delivery, side: Side, runs: number, out: boolean): string | null {
  const e = ((m.eyes ??= {})[id] ??= { outs: [] });
  const tag = tagOf(d, side);
  const before = noticed(e);
  if (out) {
    e.outs = [...e.outs, tag].slice(-8);
    delete e.got?.[tag];
    const now = noticed(e);
    return now && now.tag !== before?.tag ? `That’s ${now.times} times out to ${TAG_SAYS[now.tag]} lately. Bowlers will have noticed.` : null;
  }
  if (!runs || before?.tag !== tag) return null;
  const got = ((e.got ??= {})[tag] = (e.got[tag] ?? 0) + runs);
  if (got < ENOUGH) return null;
  e.outs = e.outs.filter((x) => x !== tag);
  delete e.got[tag];
  return `You’ve scored off ${TAG_SAYS[tag]}. They’ll try something else.`;
}

/** Every run you score tells the captain where you like to hit it. Older ones fade. */
export function sawHit(m: Pick<Match, 'eyes'>, id: string, to: { x: number; y: number }, side: Side, runs: number, far: boolean) {
  if (runs <= 0) return;
  const e = ((m.eyes ??= {})[id] ??= { outs: [] });
  const k = Math.round(((Math.atan2(to.x * side, to.y) * 180) / Math.PI + 360) / 30) % 12;
  const fade = (list: number[] | undefined) => (list ?? Array(12).fill(0)).map((n: number) => Math.round(n * 92) / 100);
  e.where = fade(e.where);
  e.far = fade(e.far);
  e.where[k]! += runs;
  if (far) e.far[k]! += runs;
}
/** Between overs, the captain looks at where the runs are coming from and guards up to `n` of those places. */
export function rethink(e: Eye, n: number) {
  const where = e.where;
  if (!where) return;
  const all = where.reduce((s, x) => s + x, 0);
  const now: Guard[] = all < 16 ? [] : where.map((runs, k) => ({ runs, k })).filter((x) => x.runs > all * 0.24).sort((a, b) => b.runs - a.runs).slice(0, n)
    .map(({ runs, k }) => ({ a: k > 6 ? k * 30 - 360 : k * 30, deep: e.far![k]! > runs * 0.5 }));
  const fresh = now.find((g) => !e.men?.some((h) => h.a === g.a && h.deep === g.deep));
  e.men = now;
  e.seen = [...where];
  if (fresh) e.fresh = fresh;
  else delete e.fresh;
}
export const movedTo = (g: Guard) => `${g.deep ? 'A fielder goes back' : 'A fielder moves'} to ${AREA[((g.a + 360) % 360) / 30]}. You’ve been scoring there.`;
const AREA = ['straight behind the bowler', 'mid-off', 'cover', 'point', 'backward point', 'third man', 'long stop', 'fine leg', 'backward square leg', 'square leg', 'midwicket', 'mid-on'];
/** A new match, a new captain: they've heard about you, but it's not what they've seen. */
export function heardOf(e: Eye): Eye {
  const { men: _, seen: __, fresh: ___, ...rest } = e;
  return { ...rest, ...(e.where ? { where: e.where.map((n) => n * 0.4), far: e.far!.map((n) => n * 0.4) } : {}) };
}
