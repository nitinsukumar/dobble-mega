import type { Task } from './catching.ts';
import { confidence } from './confidence.ts';
import { draw, limited, live, now, type Match, type Outcome } from './match.ts';
import type { Seat } from './seat.ts';

/** A ball that comes to you in the field: what you have to do, and how it goes in the book either way. */
export interface Moment { task: Task; good: Outcome; bad: Outcome }
/** How often, a ball, there's a half-chance for you that isn't already a wicket. */
const HALF = { test: 0.0035, odi: 0.009, t20: 0.014 } as const;
const COMES = 1 / 11;
/** Does this ball give you something to do? Call it only while you're watching, before the ball goes in the book. */
export function comesToYou(whole: Match, seat: Seat, o: Outcome): Moment | null {
  const m = live(whole);
  const i = now(m);
  if (!i || i.side === seat.side || seat.way === 'key' || i.bowler === seat.me || i.free || o.extra) return null;
  const keeps = m.setup.teams[seat.side]!.keeper === seat.me;
  if (o.out === 'caught' && o.fielder === seat.me) {
    // Close in or out in the deep, whichever it was.
    return { task: keeps || draw(m) < 0.4 ? 'slip' : 'high', good: o, bad: { runs: 1 } };
  }
  if (!m.laws) return null;
  if (o.out === 'run out') return draw(m) < COMES * 3 ? { task: 'throw', good: { ...o, fielder: seat.me }, bad: { runs: Math.max(1, o.runs) } } : null;
  if (o.out || o.boundary || draw(m) >= HALF[m.setup.kind]) return null;
  // A push for one that isn't there, or an edge that flies.
  if (!keeps && (o.runs > 0 || draw(m) < 0.3)) return { task: 'throw', good: { runs: 0, out: 'run out', fielder: seat.me }, bad: { runs: Math.max(1, o.runs) } };
  return { task: 'slip', good: { runs: 0, out: 'caught', fielder: seat.me }, bad: { runs: limited(m) ? 1 : 0 } };
}
/** Taking one lifts you with the ball and the bat; putting one down doesn't help. */
export function afterFielding(m: Match, me: string, good: boolean) {
  const c = confidence(m, me);
  const by = good ? 0.1 : -0.05;
  c.bat = Math.max(0.05, Math.min(1, c.bat + by));
  c.bowl = Math.max(0.05, Math.min(1, c.bowl + by));
}
