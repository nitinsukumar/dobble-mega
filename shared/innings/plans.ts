import { stepAt, type Side } from './batting.ts';
import { GRIPS, ballName, beyond, bowlAt, gripOf, type Aim, type Bowler, type Delivery, type Fingers, type Pace } from './bowling.ts';
import { PITCHES } from './flight.ts';
import { beyondRing, spotOf, type Spot } from './field.ts';
import type { Level } from './nets.ts';

/** How a batter gets out to a plan: an edge behind, past the bat onto the stumps or pads, or up in the air. */
export type Way = 'nick' | 'gate' | 'skied';
type Move = 'plain' | 'away' | 'in' | 'slow' | 'short' | 'stock' | 'other' | 'over';
/** `x` is how far towards the off side it should land, `y` how far from the stumps. */
interface Step { move: Move; x: number; y: number; say: string; /** the pace that makes it work best */ pace?: Pace }
/** Two balls to set a batter up and one to get them out. */
export interface Plan { id: string; name: string; way: Way; steps: readonly Step[] }

const PACE: readonly Plan[] = [
  { id: 'nick', name: 'Nick them off', way: 'nick', steps: [
    { move: 'plain', x: 0.08, y: 6.4, say: 'At the stumps, good length' }, { move: 'plain', x: 0.16, y: 6.4, say: 'Top of off stump' }, { move: 'away', x: 0.16, y: 5.6, say: 'Fuller, moving away' }] },
  { id: 'back', name: 'Bring one back', way: 'gate', steps: [
    { move: 'away', x: 0.24, y: 6, say: 'Outside off, moving away' }, { move: 'away', x: 0.28, y: 5.8, say: 'Again, a touch wider' }, { move: 'in', x: 0.3, y: 5.4, say: 'Now bring it back in' }] },
  { id: 'full', name: 'Short, then full', way: 'gate', steps: [
    { move: 'short', x: 0.05, y: 10, say: 'Bouncer: push them back' }, { move: 'plain', x: 0.1, y: 7.6, say: 'Back of a length' }, { move: 'plain', x: 0, y: 1.7, say: 'Yorker, at the stumps' }] },
  { id: 'pace', name: 'Change of pace', way: 'skied', steps: [
    { move: 'plain', x: 0.1, y: 6.6, say: 'Good length, full pace' }, { move: 'plain', x: 0.1, y: 6.2, say: 'Same again' }, { move: 'slow', x: 0.1, y: 5, say: 'Now the slower one' }] },
  { id: 'hook', name: 'Bouncer trap', way: 'skied', steps: [
    { move: 'plain', x: 0.1, y: 6, say: 'Draw them forward' }, { move: 'plain', x: 0.08, y: 7.8, say: 'A little shorter' }, { move: 'short', x: 0.02, y: 9.8, say: 'Bouncer, at the badge', pace: 1 }] },
  { id: 'hold', name: 'Hold one back', way: 'nick', steps: [
    { move: 'in', x: 0.3, y: 5.8, say: 'Bring one in' }, { move: 'in', x: 0.32, y: 5.6, say: 'And another' }, { move: 'plain', x: 0.2, y: 6, say: 'This one goes straight on', pace: 1 }] },
];
const SPIN: readonly Plan[] = [
  { id: 'wider', name: 'Draw them wider', way: 'nick', steps: [
    { move: 'stock', x: 0.05, y: 4.6, say: 'On the stumps' }, { move: 'stock', x: 0.15, y: 4.5, say: 'A little wider' }, { move: 'stock', x: 0.26, y: 4.2, say: 'Wider and fuller: make them reach' }] },
  { id: 'toss', name: 'Toss it up', way: 'skied', steps: [
    { move: 'stock', x: 0.1, y: 5, say: 'Good length' }, { move: 'stock', x: 0.1, y: 4.9, say: 'Same again' }, { move: 'slow', x: 0.12, y: 4, say: 'Slower and higher: tempt them' }] },
  { id: 'wrong', name: 'The other way', way: 'gate', steps: [
    { move: 'stock', x: 0.1, y: 4.7, say: 'Turn one' }, { move: 'stock', x: 0.1, y: 4.6, say: 'Turn another' }, { move: 'other', x: 0.08, y: 3.1, say: 'Now the one that doesn’t' }] },
  { id: 'jump', name: 'Make one jump', way: 'skied', steps: [
    { move: 'stock', x: 0.1, y: 4.7, say: 'Good length' }, { move: 'stock', x: 0.1, y: 4.5, say: 'Same again' }, { move: 'over', x: 0.04, y: 4.6, say: 'Top spin: it climbs on them' }] },
  { id: 'quick', name: 'The quicker one', way: 'gate', steps: [
    { move: 'slow', x: 0.1, y: 4.6, say: 'Give it some air' }, { move: 'slow', x: 0.1, y: 4.4, say: 'And again' }, { move: 'plain', x: 0.1, y: 2, say: 'Full and quick, at their toes', pace: 1 }] },
  { id: 'drop', name: 'Drop it shorter', way: 'nick', steps: [
    { move: 'stock', x: 0.12, y: 3.9, say: 'Full: bring them forward' }, { move: 'stock', x: 0.16, y: 4.1, say: 'Full again' }, { move: 'stock', x: 0.22, y: 5, say: 'Shorter and wider: they’ll reach' }] },
];

function fingersFor(b: Bowler, move: Move, side: Side): Fingers {
  // A flick to the left always moves it towards a right-hander's slips.
  const [away, inn]: Fingers[] = side === 1 ? ['left', 'right'] : ['right', 'left'];
  const usual: Fingers = gripOf(b, 'left') === GRIPS[b.id].none ? 'left' : 'right';
  return { plain: null, away, in: inn, slow: 'down' as const, short: 'up' as const, over: 'up' as const, stock: usual, other: usual === 'left' ? ('right' as const) : ('left' as const) }[move];
}
const lines = new Map<string, number>();
/** Where to land a ball for it to go on and hit the stumps, whichever arm it comes from. */
export function atStumps(b: Bowler, fingers: Fingers, y: number): number {
  const key = `${b.id} ${b.arm ?? 1} ${fingers} ${y}`;
  let x = lines.get(key);
  if (x === undefined) {
    x = 0;
    for (let k = 0; k < 3; k++) {
      const d = bowlAt(() => 0.5, b, 1, PITCHES.true, { x, y, fingers, force: 0.8, error: 0 });
      x -= d.path.at[stepAt(d, 0)]!.x;
    }
    lines.set(key, x);
  }
  return x;
}
/** What to bowl next, as places on the pitch and a flick. */
export interface Target { plan: string; x: number; y: number; fingers: Fingers; ball: string; say: string; last: boolean; way: Way; pace?: Pace }
/** `spent` when there are no more bouncers to be had this over: something short of a length does the job instead. */
export function targetOf(p: Plan, step: number, b: Bowler, side: Side, spent = false): Target {
  const s: Step = spent && p.steps[step]!.move === 'short' ? { move: 'plain', x: 0.05, y: 8.3, say: 'No bouncers left: into the ribs' } : p.steps[step]!;
  const fingers = fingersFor(b, s.move, side);
  // What turns in starts wider of off stump; what goes away starts at the stumps.
  const towards = (fingers === 'left' ? 1 : -1) * side;
  const x = s.x + (b.spin && towards < 0 && (s.move === 'stock' || s.move === 'other') ? 0.16 : s.move === 'other' ? -0.1 : 0);
  const last = step === p.steps.length - 1;
  return { plan: p.id, x: last && p.way === 'gate' ? atStumps(b, fingers, s.y) : x * side, y: s.y, fingers, ball: b.spin && fingers === 'down' ? 'Slower, higher' : ballName(gripOf(b, fingers), b, side), say: s.say, last, way: p.way, ...(s.pace ? { pace: s.pace } : {}) };
}
const WAYS: readonly Way[] = ['nick', 'gate', 'skied'];
/** Someone made up, in the nets, has one way they tend to get out. Real batters' come from their records: see weakOf. */
export function weakness(id: string, spin: boolean): Way {
  let h = spin ? 77 : 5;
  for (const c of id) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return WAYS[((h ^ (h >>> 9)) >>> 0) % 3]!;
}
export const WEAK_SAYS: Record<Way, string> = { nick: 'Pokes at balls outside off', gate: 'Leaves a gap between bat and pad', skied: 'Goes hard, too early' };
/** The plans this bowler can carry out. The one that suits the batter comes first, once you know which that is. */
export function plansFor(b: Bowler, side: Side, weak: Way | null = null, skills?: Record<string, number>): Plan[] {
  const can = (b.spin ? SPIN : PACE).filter((p) => p.steps.every((s) => !beyond(gripOf(b, fingersFor(b, s.move, side)), skills)));
  return can.sort((x, y) => Number(y.way === weak) - Number(x.way === weak));
}

/** Who each way of getting out needs, most important first. Places are for a right-hander. */
const MEN: Record<Way, { pace: readonly string[]; spin: readonly string[] }> = {
  nick: { pace: ['Slip', 'Second slip', 'Gully', 'Point', 'Cover', 'Mid-off', 'Mid-on', 'Midwicket', 'Fine leg'], spin: ['Slip', 'Silly point', 'Point', 'Cover', 'Mid-off', 'Mid-on', 'Midwicket', 'Square leg', 'Deep midwicket', 'Extra cover'] },
  gate: { pace: ['Slip', 'Short midwicket', 'Mid-on', 'Mid-off', 'Midwicket', 'Cover', 'Point', 'Square leg', 'Fine leg', 'Extra cover'], spin: ['Slip', 'Short leg', 'Mid-on', 'Midwicket', 'Mid-off', 'Cover', 'Point', 'Square leg', 'Deep midwicket', 'Extra cover'] },
  skied: { pace: ['Deep midwicket', 'Long-off', 'Long-on', 'Deep cover', 'Deep square', 'Mid-on', 'Mid-off', 'Cover', 'Midwicket', 'Point', 'Square leg', 'Extra cover', 'Slip'], spin: ['Long-on', 'Deep midwicket', 'Long-off', 'Slip', 'Mid-on', 'Mid-off', 'Cover', 'Midwicket', 'Point', 'Square leg', 'Extra cover', 'Short leg'] },
};
export const FIELD_SAYS: Record<Way, string> = { nick: 'slips in for the edge', gate: 'straight, for a mistake', skied: 'deep, for the catch' };
/** The nine places a plan wants, with no more than `limit` outside the circle. */
export function fieldFor(way: Way, limit: number, spin: boolean): Spot[] {
  const out: Spot[] = [];
  let deep = 0;
  for (const name of MEN[way][spin ? 'spin' : 'pace']) {
    const at = spin && name === 'Slip' ? { x: 2.1, y: -4.2 } : spotOf(name);
    if (beyondRing(at) > 0.5 && ++deep > limit) continue;
    if (out.length < 9) out.push(at);
  }
  return out;
}

/** How far off the spot still counts, metres, at each level. */
export const NEAR = [1, 0.85, 0.7] as const;
/** The patch that counts, in metres each way from the middle. It's drawn on the pitch at exactly this size. */
export const patch = (level: Level) => ({ x: NEAR[level] / 1.8, y: NEAR[level] });
/** How near the mark has to be before it settles on the target by itself, so a thumb that wanders a little doesn't matter. */
const PULL = [{ x: 0.22, y: 0.8 }, { x: 0.12, y: 0.4 }, { x: 0, y: 0 }] as const;
export function settle(t: Target | null, at: { x: number; y: number }, level: Level): { x: number; y: number } {
  const p = PULL[level];
  return t && Math.abs(at.x - t.x) <= p.x && Math.abs(at.y - t.y) <= p.y ? { x: t.x, y: t.y } : at;
}
/** What went wrong with a ball that wasn't the one asked for. */
export function amiss(t: Target, a: Aim, d: Delivery, b: Bowler, level: Level): string {
  const near = patch(level);
  const [x, y] = [(d.pitch.x - t.x) / near.x, (d.pitch.y - t.y) / near.y];
  if (Math.hypot(x, y) <= 1) return t.fingers ? `Right spot, but it needed a flick ${t.fingers}.` : 'Right spot, but no flick this time.';
  if (Math.abs(y) >= Math.abs(x)) {
    const timing = Math.abs(a.error) > 0.04 && Math.sign(a.error) === Math.sign(y);
    return y < 0 ? `Too full.${timing ? ' Let go a touch later.' : ' Aim nearer to you.'}` : `Too short.${timing ? ' Let go a touch sooner.' : ' Aim nearer the batter.'}`;
  }
  return `Too far ${x > 0 ? 'left' : 'right'} of the ring.`;
}
/** 0 if it wasn't the ball asked for, up to 1 for right on the spot. */
export function landed(t: Target, a: Aim, d: Delivery, b: Bowler, level: Level): number {
  if (gripOf(b, a.fingers) !== gripOf(b, t.fingers) || (b.spin && (a.fingers === 'down') !== (t.fingers === 'down'))) return 0;
  const off = Math.hypot((d.pitch.x - t.x) * 1.8, d.pitch.y - t.y) / NEAR[level];
  return off > 1 ? 0 : 1 - off * 0.5;
}
/** The last ball of a plan, landed: how strongly the batter is fooled, and how they'll get out if they are. */
export interface Trap { way: Way; k: number }
/** `weak` is how this batter tends to go. `patience` is below 1 when batters have all day and take fewer risks, and `fresh` when they've seen this plan before. */
export function trapOf(t: Target, good: number, weak: Way, spin: boolean, level: Level, batter: number, sure = 0.4, patience = 1, fresh = 1, /** see `helped`, and the pressure they're under */ more = 1): Trap | null {
  if (!t.last || !good) return null;
  return { way: t.way, k: Math.min(0.9, good * (spin ? [0.24, 0.26, 0.26] : [0.17, 0.2, 0.22])[level]! * (weak === t.way ? 1.25 : 0.75) * (1.12 - 0.14 * batter) * (0.75 + 0.65 * sure) * patience * fresh * more) };
}
/** The right change of pace on the wicket ball makes it harder to play. */
export const helped = (t: Target, pace: Pace = 0): number => (t.pace ? (pace === t.pace ? 1.25 : 1) : pace && (pace === -1) === (t.way === 'skied') ? 1.06 : 1);

/** How much pressure a batter's under, 0 to 1, after one more ball of yours. Good balls build it even when they take nothing; runs let it go. */
export function squeeze(was: number, b: { runs: number; out?: unknown; extra?: string | null; landed?: number; contact?: { how: string } | null }): number {
  if (b.out) return 0;
  const how = b.contact?.how;
  const by = b.extra ? -0.1 : b.runs >= 4 ? -0.35 : (b.landed ? 0.12 : 0) + (how === 'miss' || how === 'edge' ? 0.14 : 0) + (b.runs ? -0.06 : 0.04);
  return Math.max(0, Math.min(1, was + by));
}
/** What a batter feeling it all adds to the next wicket ball. */
export const strain = (pressure: number) => 1 + 0.25 * pressure;
/** What to say when a wicket ball lands and they're still there. */
export const survived = (how: string | undefined): string => (how === 'miss' ? 'Beaten! They’re feeling it. One more to set it up.' : how === 'edge' ? 'Off the edge! They’re feeling it. One more to set it up.' : 'They kept it out, but the pressure’s building. One more to set it up.');

/** Where you are with the batter in front of you. */
export interface Work { who: string; id: string | null; step: number; others: Record<string, { id: string | null; step: number }>; /** how often each plan has been seen through */ tried?: Record<string, number> }
export const newWork = (): Work => ({ who: '', id: null, step: 0, others: {} });
/** Moves the plan along after a ball. A miss costs nothing but the ball; a trap they survive needs one more ball to set again. */
export function moveOn(w: Work, t: Target | null, good: number) {
  if (!t || !good) return;
  // Stays with this plan even if another would now be suggested.
  w.id = t.plan;
  if (t.last) w.tried = { ...w.tried, [t.plan]: (w.tried?.[t.plan] ?? 0) + 1 };
  w.step = t.last ? 1 : w.step + 1;
}
/** Four to choose from: the one you're on, a way to try each kind of wicket, and then whatever they've seen least. */
export function offer(list: readonly Plan[], on: string | null, used: (id: string) => number = () => 0): Plan[] {
  const order = [...list].sort((a, b) => Number(b.id === on) - Number(a.id === on) || used(a.id) - used(b.id));
  const got = new Set(WAYS.flatMap((w) => order.find((p) => p.way === w) ?? []));
  const now = order.find((p) => p.id === on);
  if (now) got.add(now);
  for (const p of order) if (got.size < 4) got.add(p);
  return list.filter((p) => got.has(p));
}
/** The plan being bowled: the suggested one, unless another has been chosen. A new batter starts it again; one you've bowled to picks up where you left off. */
export function planNow(w: Work, list: readonly Plan[], who: string): Plan | null {
  if (w.who !== who) {
    w.others[w.who] = { id: w.id, step: w.step };
    Object.assign(w, { who, ...(w.others[who] ?? { id: null, step: 0 }) });
  }
  return list.find((p) => p.id === w.id) ?? list[0] ?? null;
}
