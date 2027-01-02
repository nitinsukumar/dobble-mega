import { bestShot, fitOf, idealStep, shotOf, stepAt, type Side, type Swing } from './batting.ts';
import { between3, type Delivery, type Rng } from './bowling.ts';
import { HZ } from './flight.ts';
import type { Trap } from './plans.ts';

export interface Mind {
  side: Side;
  /** 0 to 2, and anything between */
  level: number;
  /** 0 to 1: how much they want runs */
  mood: number;
  settled: number;
  /** 0 to 1: dot balls in a row make them restless */
  pressure: number;
  /** what they've faced, latest last */
  seen: readonly Delivery[];
  /** they've been set up for this one */
  trap?: Trap | null;
}
/** Usual spread of a batter's timing, seconds, by level. */
const SPREAD = [0.078, 0.064, 0.05] as const;

/** How much of a ball's movement they allow for. Turn is easy to read once you've seen it, and hard when it goes the other way. */
export function readOf(d: Delivery, level: number, seen: readonly Delivery[]): number {
  if (!d.bowler.spin) return between3([0.62, 0.62, 0.68], level);
  const usual = seen.slice(-4);
  const like = usual.filter((b) => Math.sign(Math.round(b.turned * 50)) === Math.sign(Math.round(d.turned * 50))).length;
  if (usual.length >= 2 && like === 0) return between3([0.42, 0.52, 0.6], level);
  // Turn back into the bat and pads is the harder one to get away from.
  return between3([0.71, 0.74, 0.77], level) + 0.025 * like - (d.bowler.id === 'offspin' ? 0.04 : -0.05);
}

/** How often a wicket ball that doesn't take one still beats them. */
const NEARLY = 0.6;
/** Seconds too soon, when they nearly fall for a slower ball. */
export const RUSHED = 0.045;
/** What being set up does to a batter's shot, if they fall for it. */
export function fooledBy(r: Rng, t: Trap | null | undefined): { fooled?: number; skied?: boolean; near?: boolean } {
  if (!t) return {};
  // Good enough to trouble them, if not to get them out: past the edge, down off the inside edge, or hit too soon.
  if (r() > t.k) return r() > NEARLY ? {} : { near: true, ...(t.way === 'nick' ? { fooled: 0.092 + 0.012 * r() } : t.way === 'gate' ? { fooled: -(0.056 + 0.02 * r()) } : {}) };
  return t.way === 'skied' ? { skied: true } : { fooled: t.way === 'nick' ? 0.064 + 0.02 * r() : -(0.1 + 0.05 * r()) };
}

/** How a computer batter plays a ball. What fools people fools them: changes of pace, late movement, the ball they haven't just seen. */
export function answer(r: Rng, d: Delivery, m: Mind): Swing | null {
  const luck = () => (r() + r() + r() + r() - 2) * 1.73;
  const last = m.seen.slice(-3);
  const usual = last.length ? last.reduce((s, b) => s + b.kmh, 0) / last.length : d.kmh;
  const prev = m.seen.at(-1);
  // The same ball again is easier, and three the same is a gift.
  const same = (b: Delivery | undefined) => !!b && b.ball === d.ball && Math.abs(b.pitch.y - d.pitch.y) < 0.8 && Math.abs(b.pitch.x - d.pitch.x) < 0.25;
  const known = last.filter(same).length;
  let spread = between3(SPREAD, m.level) * (1 - 0.3 * m.settled) * (1 - 0.09 * known);
  spread += 0.012 * m.pressure;
  spread += Math.min(0.03, Math.abs(d.swung) * 0.022) + Math.min(0.018, Math.abs(d.turned) * 0.13);
  if (!d.bowler.spin && d.pitch.y < 2.2) spread += 0.03;
  if (!d.bowler.spin && d.pitch.y > 9 && prev && prev.pitch.y < 7) spread += 0.022;
  // A half-volley or a long hop with nothing on it is a gift.
  const [full, short] = d.bowler.spin ? [3.4, 5.9] : [4.9, 8.2];
  const quiet = Math.abs(d.swung) < 0.06 && Math.abs(d.turned) < 0.03;
  const loose = (d.pitch.y < full && d.pitch.y > (d.bowler.spin ? 0 : 2.2)) || (d.pitch.y > short && (d.bowler.spin || d.pitch.y < 9.2));
  if (loose) spread *= quiet ? 0.5 : 0.72;
  const flown = stepAt(d, 2) / HZ;
  // Set for the last few balls' pace: a slower one draws an early shot.
  const fooled = Math.max(-0.09, Math.min(0.07, ((d.kmh - usual) / usual) * flown * (0.75 - 0.15 * m.level)));
  const at = (ideal: number) => Math.round(ideal + (fooled + luck() * spread) * HZ);

  const p = d.path.at[stepAt(d, 0)];
  const hits = Math.abs(p.x) < 0.2 && p.z < 0.8;
  const wide = Math.abs(p.x) > 0.42 || p.z > 1.15;
  const best = bestShot(d, m.side);
  const block = (): Swing => ({ step: at(idealStep(d, shotOf('defend'))), aim: null, force: 0, loft: false });
  if (m.trap) {
    // Set up for something else, they always play at it: groping forward, or swinging far too soon.
    return m.trap.way === 'skied' && best.shot.id !== 'defend' ? { step: at(idealStep(d, best.shot)), aim: best.aim + luck() * 9, force: 0.7, loft: true } : block();
  }
  // A tempting ball outside off is left more often by better players.
  if (!hits && wide && best.fit < 0.6) return r() < 0.5 + 0.17 * m.level ? null : block();
  if (!hits && Math.abs(p.x) > 0.26 && r() < 0.12 + 0.1 * m.level - 0.15 * m.mood) return null;
  // A good length is where neither foot is right: those get blocked, unless they're chasing runs.
  const good = d.bowler.spin ? d.pitch.y > 3.6 && d.pitch.y < 5.6 : d.pitch.y > 5.4 && d.pitch.y < 8;
  const greed = m.mood * 1.15 + 0.4 * m.pressure + (good ? -0.25 : 0.3) + (best.fit - 0.7) * 0.6 - (2 - m.level) * 0.02;
  if (best.shot.id === 'defend' || r() > greed) return block();
  const aim = best.aim + luck() * 9;
  return { step: at(idealStep(d, best.shot)), aim, force: loose ? 1 : 0.6 + 0.4 * r(), loft: r() < m.mood * 0.3 + 0.3 * m.pressure + (loose ? 0.12 : 0) && fitOf(best.shot, d, m.side) > 0.6 };
}
