import { rng } from '../rng.ts';
import { meet, past, stepAt, type Out, type Side } from './batting.ts';
import { BOWLERS, overstep, bowlAt, type Aim, type Delivery, type Rng, type Style } from './bowling.ts';
import { SIDES, field, setField, type Fielder, type FieldName } from './field.ts';
import { HZ, PITCHES, type PitchName } from './flight.ts';
import type { Level, Result } from './nets.ts';
import { helped, landed, squeeze, strain, trapOf, weakness, type Target, type Way } from './plans.ts';
import { answer, fooledBy, readOf, RUSHED } from './robot.ts';

/** How forgiving timing is for the computer's batters, by level. */
const EASE = [0.74, 0.8, 0.92] as const;

export interface SpellSetup { style: Style; level: Level; pitch: PitchName; field: FieldName; side: Side; mood: number; seed: number; /** which arm, if not the usual */ arm?: 1 | -1; /** how they all tend to get out, when that's what you've come to practise */ weak?: Way }
export type Extra = 'wide' | 'no-ball' | null;
export interface Bowled extends Result { extra: Extra; /** how well it carried out the plan, 0 to 1 */ landed?: number }
export interface Spell {
  setup: SpellSetup;
  random: Rng;
  men: Fielder[];
  /** ones that count */
  balls: number;
  runs: number;
  wickets: number;
  extras: number;
  dots: number;
  settled: number;
  /** dot balls in a row */
  quiet: number;
  /** how much pressure whoever's in is under, 0 to 1 */
  pressure: number;
  seen: Delivery[];
  log: { runs: number; out: boolean; extra: Extra }[];
}
export const newSpell = (setup: SpellSetup): Spell => ({
  setup, random: rng(setup.seed), men: setField(setup.field, setup.side, BOWLERS[setup.style].spin), balls: 0, runs: 0, wickets: 0, extras: 0, dots: 0, settled: 0, quiet: 0, pressure: 0, seen: [], log: [],
});

/** Who's batting, in the nets: a new face after each wicket. */
export const facingId = (s: Spell) => `${s.setup.seed}-${s.wickets}`;
export const weakIn = (s: Spell): Way => s.setup.weak ?? weakness(facingId(s), BOWLERS[s.setup.style].spin);
/** Bowls one and has the batter play it. Nothing is counted until `count`. */
export function deliverTo(s: Spell, a: Aim, plan: Target | null = null): Bowled {
  const { style, level, pitch, side, mood } = s.setup;
  const who = { ...BOWLERS[style], ...(s.setup.arm ? { arm: s.setup.arm } : {}) };
  const d = bowlAt(s.random, who, level, PITCHES[pitch], a);
  const noBall = a.error > overstep(a.steady);
  const good = plan && !noBall ? landed(plan, a, d, who, level) : 0;
  const trap = plan && trapOf(plan, good, weakIn(s), BOWLERS[style].spin, level, level, 0.4, 1, 1, helped(plan, a.pace) * strain(s.pressure));
  const swing = answer(s.random, d, { side, level, mood: noBall ? 1 : mood, settled: s.settled, pressure: Math.min(1, s.quiet / 6), seen: s.seen, trap });
  const fooled = fooledBy(s.random, trap);
  if (swing && fooled.near && trap!.way === 'skied') swing.step -= Math.round(RUSHED * HZ);
  const contact = swing && meet(s.random, d, swing, { side, settled: s.settled, ease: EASE[level], read: readOf(d, level, s.seen), ...fooled });
  s.seen.push(d);
  if (s.seen.length > 6) s.seen.shift();
  if (contact?.v) {
    const play = field(s.random, contact.at, contact.v, s.men, SIDES[level]);
    const out: Out | null = play.caught && !noBall ? (play.by!.name === 'Keeper' ? 'caught behind' : 'caught') : null;
    return { delivery: d, contact, play, runs: out || play.caught ? 0 : play.runs, out, step: contact.step, extra: noBall ? 'no-ball' : null, landed: good };
  }
  const { out, step } = past(d, side, !!swing);
  const p = d.path.at[stepAt(d, 0.6)];
  const x = p.x * side;
  const wide = !out && !noBall && (x > 0.95 || x < -0.5 || p.z > 2.05);
  return { delivery: d, contact, play: null, runs: 0, out: noBall ? null : out, step, extra: noBall ? 'no-ball' : wide ? 'wide' : null, landed: good };
}

/** A skied hit that a fielder has time to get under is yours to take. */
export const yours = (b: Bowled) => !!b.play?.chance && !!b.play.by && !['Keeper', 'Slip', 'Gully', 'Bowler'].includes(b.play.by.name) && b.play.step > 1.3 * HZ;

/** A chance that was in your hands: held or put down. */
export function takeOrDrop(b: Bowled, held: boolean): Bowled {
  if (!b.play) return b;
  // Picking up a dropped one costs a second.
  if (!held) b.play.back = Math.max(b.play.back, b.play.step + Math.round(2.6 * HZ));
  b.play.caught = held;
  b.out = held && b.extra !== 'no-ball' ? (b.play.by?.name === 'Keeper' ? 'caught behind' : 'caught') : null;
  b.runs = held ? 0 : 1;
  return b;
}

export function count(s: Spell, b: Bowled): Bowled {
  const extra = b.extra ? 1 : 0;
  s.pressure = squeeze(s.pressure, b);
  s.extras += extra;
  s.runs += b.runs + extra;
  if (b.extra === null) s.balls++;
  if (b.out) {
    s.wickets++;
    s.settled = 0;
    s.seen = [];
  } else s.settled = Math.min(1, s.settled + (b.runs ? 0.05 : 0.015));
  s.quiet = b.out || b.runs || extra ? 0 : s.quiet + 1;
  if (s.quiet) s.dots++;
  s.log.push({ runs: b.runs, out: !!b.out, extra: b.extra });
  return b;
}
/** 3.2 means three overs and two balls. */
export const overs = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;
