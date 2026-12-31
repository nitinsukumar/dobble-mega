import { rng } from '../rng.ts';
import { EVERY, LAG, idealStep, lean, meet, past, stepAt, type Contact, type Out, type Side, type Swing } from './batting.ts';
import { BOWLERS, bowl, type Ball, type Delivery, type Rng, type Style } from './bowling.ts';
import { SIDES, field, setField, type Fielder, type FieldName, type Play } from './field.ts';
import { PITCHES, type PitchName } from './flight.ts';

export type Level = 0 | 1 | 2;
/** How much harder you hit it once you're set. */
export const SET = 0.1;
export const LEVELS = [
  { name: 'Club', about: 'Gentle pace, generous timing, and a ring to show when.', ease: 1.95, read: 0.92, ring: true, lean: 48 },
  { name: 'State', about: 'Quicker, with variations. The ring helps.', ease: 1.28, read: 0.845, ring: true, lean: 24 },
  { name: 'International', about: 'Full pace, every trick, and no ring.', ease: 0.98, read: 0.8, ring: false, lean: 0 },
] as const;

export interface Setup { style: Style; level: Level; pitch: PitchName; field: FieldName; side: Side; seed: number }
export interface Result {
  delivery: Delivery;
  contact: Contact | null;
  play: Play | null;
  runs: number;
  out: Out | null;
  /** when a miss is over: on the stumps, the pad, or past */
  step: number;
}
export interface Nets {
  setup: Setup;
  random: Rng;
  men: Fielder[];
  balls: number;
  runs: number;
  outs: number;
  fours: number;
  sixes: number;
  /** 0 to 1, built by time at the crease and lost on getting out */
  settled: number;
  streak: number;
  log: { runs: number; out: boolean }[];
}

export function newNets(setup: Setup): Nets {
  return { setup, random: rng(setup.seed), men: setField(setup.field, setup.side, BOWLERS[setup.style].spin), balls: 0, runs: 0, outs: 0, fours: 0, sixes: 0, settled: 0, streak: 0, log: [] };
}

export const next = (n: Nets, only?: Ball): Delivery => bowl(n.random, BOWLERS[n.setup.style], n.setup.level, PITCHES[n.setup.pitch], n.setup.side, only);

/** The bat's part of a ball, before anyone runs. A null swing leaves it alone. */
export function face(n: Nets, d: Delivery, s: Swing | null): Result {
  const { side, level } = n.setup;
  const contact = s && meet(n.random, d, lean(s, d, side, LEVELS[level].lean, EVERY), { side, can: EVERY, strong: 1 + SET * n.settled, settled: n.settled, ease: LEVELS[level].ease, read: LEVELS[level].read });
  if (!contact?.v) {
    const { out, step } = past(d, side, !!s);
    return { delivery: d, contact, play: null, runs: 0, out, step };
  }
  const done = field(n.random, contact.at, contact.v, n.men, SIDES[level]);
  const out: Out | null = done.caught ? (done.by!.name === 'Keeper' ? 'caught behind' : 'caught') : null;
  return { delivery: d, contact, play: done, runs: out ? 0 : done.runs, out, step: contact.step };
}

/** Puts a finished ball in the book. */
export function book(n: Nets, r: Result): Result {
  const { runs, out, contact } = r;
  n.balls++;
  n.runs += runs;
  n.log.push({ runs, out: !!out });
  if (r.play?.hit.rope != null && !out) {
    if (runs === 4) n.fours++;
    if (runs === 6) n.sixes++;
  }
  if (out) {
    n.outs++;
    n.settled = 0;
    n.streak = 0;
  } else {
    const clean = contact && (contact.how === 'middle' || contact.how === 'good');
    n.streak = clean ? n.streak + 1 : 0;
    n.settled = Math.min(1, n.settled + (clean ? 0.06 : 0.02));
  }
  return r;
}

/** Plays a ball right through, with the running done sensibly. */
export const play = (n: Nets, d: Delivery, s: Swing | null): Result => book(n, face(n, d, s));

export { LAG, idealStep, stepAt };
