import { HZ } from './flight.ts';

/** Seconds to run one: from standing, and turning for another. */
export const FIRST = 2.75;
export const AGAIN = 2.85;

/** Two batters between the wickets. Times are seconds from the ball leaving the bat. */
export interface Runners {
  /** finished */
  runs: number;
  leg: { start: number; secs: number; from: number; to: 0 | 1 } | null;
  /** another has been called for */
  more: boolean;
  out: boolean;
}
export const newRunners = (): Runners => ({ runs: 0, leg: null, more: false, out: false });

/** How far along the run they are, 0 to 1. */
export const along = (r: Runners, t: number) => (r.leg ? r.leg.from + (r.leg.to - r.leg.from) * Math.max(0, Math.min(1, (t - r.leg.start) / r.leg.secs)) : 0);

/** One tap: go, or if they're going, come back for another. */
export function call(r: Runners, t: number) {
  if (r.out) return;
  if (!r.leg) r.leg = { start: t, secs: r.runs ? AGAIN : FIRST, from: 0, to: 1 };
  else if (r.leg.to === 1) r.more = true;
}

/** Sent back: only worth it, and only allowed, in the first half. */
export function sendBack(r: Runners, t: number): boolean {
  const k = along(r, t);
  if (!r.leg || r.leg.to === 0) return false;
  if (r.more) {
    r.more = false;
    return true;
  }
  if (k > 0.55) return false;
  r.leg = { start: t, secs: k * AGAIN + 0.4, from: k, to: 0 };
  return true;
}

/** Moves them on to `t`. `back` is when the throw reaches the stumps. Returns true once the ball is dead. */
export function advance(r: Runners, t: number, back: number): boolean {
  while (r.leg && r.leg.start + r.leg.secs <= Math.min(t, back)) {
    const end = r.leg.start + r.leg.secs;
    if (r.leg.to === 1) r.runs++;
    r.leg = r.leg.to === 1 && r.more ? { start: end, secs: AGAIN, from: 0, to: 1 } : null;
    r.more = false;
  }
  if (t < back) return false;
  if (r.leg) r.out = true;
  return true;
}

export type Risk = 'safe' | 'tight' | 'no';
/** Is there one more in it, if they went at `t`? */
export function risk(r: Runners, t: number, back: number): Risk {
  const from = r.leg ? r.leg.start + r.leg.secs : t;
  const spare = back - from - (r.leg || r.runs ? AGAIN : FIRST);
  return spare > 0.3 ? 'safe' : spare > -0.05 ? 'tight' : 'no';
}
export const seconds = (steps: number) => steps / HZ;

/** Runs a set number without being asked, for the computer's batters and for automatic running. */
export function runFor(r: Runners, t: number, want: number) {
  if (t < 0.15 || r.out) return;
  if (!r.leg && r.runs < want) call(r, t);
  else if (r.leg && r.leg.to === 1 && r.runs + 1 < want) r.more = true;
}
