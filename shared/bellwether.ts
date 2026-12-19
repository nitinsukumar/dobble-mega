import { bob, dt, geometry, newGame, railX, startingState, step, type State } from './bellwether-physics.ts';

/**
 * Bellwether rules: the pack, the attempt reducer and the daily calendar.
 *
 * One attempt is one slide from the puzzle's rest state, judged as ENGINEERING.md describes:
 * only the first strike on each distinct bell counts, in order, against the goal. Travel is the
 * bob's horizontal motion over the impact tick relative to the slide's direction. A prefix match
 * wins at its last required strike; a wrong first note (or travel) misses. Solo, the hint ghost,
 * the tests and the Versus authority all run this reducer, so they agree tick for tick.
 */

export const PACK_VERSION = 1;
export const HZ = 180;
/** Six seconds of simulation per attempt, the slide included. */
export const ATTEMPT_TICKS = 6 * HZ;
/** A reversal of more than this many world units from the furthest command ends the move. */
export const REVERSAL = 4;

export const NOTES = ['C', 'E', 'G'] as const;
export const STORM_NOTES = [...NOTES, 'A', 'D'] as const;
export type Note = (typeof STORM_NOTES)[number];
export type Travel = 'out' | 'back';
export type Tier = 'Easy' | 'Medium' | 'Hard';
export const TIERS: readonly Tier[] = ['Easy', 'Medium', 'Hard'];

export interface Goal { note: Note; travel: Travel | 'either' }
export interface Recipe { endPct: number; ms: number; waitMs?: number }
/** Storm Towers v1. Wind values are horizontal accelerations in world units/s². */
export interface Conditions { angle: number; omega: number; breeze: number; gust: number }
export interface Puzzle {
  id: string;
  tier: Tier;
  title: string;
  anchors: [number, number][];
  startPct: number;
  goal: Goal[];
  conditions?: Conditions;
  solution: Recipe & { trace: { note: Note; travel: Travel; tick: number }[] };
  exampleMiss: Recipe;
}
export interface Pack { version: number; physicsHz: number; puzzles: Puzzle[] }

export function parsePack(raw: unknown): Pack {
  const p = raw as Pack;
  if (!p || p.version !== PACK_VERSION || p.physicsHz !== HZ || !Array.isArray(p.puzzles)) {
    throw new Error(`Unsupported Bellwether pack (want version ${PACK_VERSION} at ${HZ} Hz)`);
  }
  return p;
}

/** +1 when the puzzle is solved by sliding right (it starts at the left end), -1 when sliding left. */
export const outSign = (p: { startPct: number }) => (p.startPct >= 50 ? -1 : 1);

export const chooseSlideDirection = (p: Pick<Puzzle, 'conditions' | 'startPct'>) => !!p.conditions && p.startPct === 50;

export function decoyBell(p: Pick<Puzzle, 'anchors' | 'goal' | 'conditions'>): Note | undefined {
  if (p.conditions && p.anchors.length > p.goal.length) {
    return STORM_NOTES.slice(0, p.anchors.length).find((note) => !p.goal.some((step) => step.note === note));
  }
}

// ---- the attempt ----

export type Status = 'ready' | 'live' | 'won' | 'missed';
export type MissReason = 'wrong-note' | 'wrong-way' | 'time' | 'reversed';
export interface Strike { bell: number; note: Note; travel: Travel; tick: number; ok: boolean }

export interface Attempt {
  readonly goal: readonly Goal[];
  readonly sign: number;
  readonly conditions?: Conditions;
  waitTicks: number;
  sim: State;
  /** steps taken since the attempt started (strike ticks are one-based, as in the pack) */
  tick: number;
  status: Status;
  reason: MissReason | null;
  /** the slide's direction, set by its first change of target */
  dir: number;
  extreme: number;
  struck: boolean[];
  strikes: Strike[];
  solveTick: number | null;
}

type AttemptPuzzle = Pick<Puzzle, 'anchors' | 'startPct' | 'goal' | 'conditions'>;

export function newAttempt(p: AttemptPuzzle): Attempt {
  const { conditions } = p;
  const sim = conditions ? newGame() : startingState(p);
  if (conditions) {
    sim.x = sim.target = railX(p.startPct);
    sim.angle = conditions.angle;
    sim.omega = conditions.omega;
    sim.bells = p.anchors.map(([x, y]) => ({ x, y, a: 0, w: 0, touching: false, last: -10 }));
  }
  return { goal: p.goal, sign: outSign(p), conditions, waitTicks: 0, sim, tick: 0, status: 'ready', reason: null, dir: 0, extreme: sim.target, struck: sim.bells.map(() => false), strikes: [], solveTick: null };
}

/** A repeating gust superimposed on the steady breeze. The indicator uses this same value. */
export const windAt = (c: Conditions, time: number) => c.breeze + c.gust * Math.sin(time * Math.PI);

function stepTower(a: Attempt, onHit: (bell: number) => void) {
  const { conditions, sim } = a;
  if (conditions) {
    // Project the horizontal force onto the pendulum's tangent, then apply its velocity impulse.
    sim.omega += (windAt(conditions, sim.time) * Math.cos(sim.angle) / geometry.length) * dt;
  }
  step(sim, onHit);
}

/** Holding the handle runs the tower from its initial state without starting the score clock. */
export function waitTick(a: Attempt) {
  if (!a.conditions || a.status !== 'ready') return;
  stepTower(a, () => {});
  a.waitTicks++;
}

export const ticksForMs = (ms: number) => Math.round((ms * HZ) / 1000);

/**
 * Command the trolley before the next step. The first command starts the attempt (tick 0).
 * A reversal of more than REVERSAL units ends the slide, and with it a live attempt.
 */
export function command(a: Attempt, target: number) {
  if (a.status === 'ready') a.status = 'live';
  const s = a.sim;
  if (Math.abs(target - s.target) >= 0.01) {
    if (a.dir && (target - a.extreme) * a.dir < -REVERSAL && a.status === 'live') {
      a.status = 'missed';
      a.reason = 'reversed';
    }
    if (!a.dir) a.dir = Math.sign(target - s.target);
  }
  if (a.dir) a.extreme = a.dir > 0 ? Math.max(a.extreme, target) : Math.min(a.extreme, target);
  s.target = target;
}

/** One physics step. onRing hears every ringing contact; `scored` is set on a strike that counted. */
export function advance(a: Attempt, onRing?: (bell: number, scored: Strike | null) => void) {
  const before = bob(a.sim).x;
  const swipe = a.dir || a.sign;
  const tick = a.tick + 1;
  stepTower(a, (i) => {
    let scored: Strike | null = null;
    if (a.status === 'live' && !a.struck[i]) {
      a.struck[i] = true;
      const travel: Travel = (bob(a.sim).x - before) * swipe >= 0 ? 'out' : 'back';
      const want = a.goal[a.strikes.length];
      const ok = !!want && want.note === STORM_NOTES[i] && (want.travel === 'either' || want.travel === travel);
      scored = { bell: i, note: STORM_NOTES[i], travel, tick, ok };
      a.strikes.push(scored);
      if (!ok) {
        a.status = 'missed';
        a.reason = want && want.note === STORM_NOTES[i] ? 'wrong-way' : 'wrong-note';
      } else if (a.strikes.length === a.goal.length) {
        a.status = 'won';
        a.solveTick = tick;
      }
    }
    onRing?.(i, scored);
  });
  a.tick = tick;
  if (a.status === 'live' && a.tick >= ATTEMPT_TICKS) {
    a.status = 'missed';
    a.reason = 'time';
  }
}

export const done = (a: Attempt) => a.status === 'won' || a.status === 'missed';

/** A tick-indexed input: the target commanded before step `tick` of the attempt. */
export type Input = [tick: number, target: number];

/** Replays tick-indexed inputs from the rest state until the attempt is decided or `untilTick` steps have run. */
export function playInputs(p: AttemptPuzzle, inputs: readonly Input[], untilTick = ATTEMPT_TICKS, wait = 0): Attempt {
  const a = newAttempt(p);
  for (let t = 0; t < wait; t++) waitTick(a);
  let k = 0;
  while (!done(a) && a.tick < untilTick) {
    while (k < inputs.length && inputs[k][0] === a.tick) command(a, inputs[k++][1]);
    if (a.status === 'ready') break;
    advance(a);
  }
  return a;
}

/** Inputs well formed for playInputs: integer ticks from 0, strictly increasing, finite targets on the rail. */
export function validInputs(inputs: unknown): inputs is Input[] {
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > ATTEMPT_TICKS) return false;
  let last = -1;
  for (const e of inputs) {
    if (!Array.isArray(e) || e.length !== 2) return false;
    const [t, x] = e;
    if (!Number.isInteger(t) || t <= last || t >= ATTEMPT_TICKS || typeof x !== 'number' || !Number.isFinite(x) || x < 86 || x > 236) return false;
    if (last === -1 && t !== 0) return false;
    last = t;
  }
  return true;
}

// ---- recipes: an even (or eased) slide sampled at an input rate, as the kit's replay tool does ----

export interface Sampling { hz?: number; curve?: 'linear' | 'smooth' }

/** The commanded rail x at a tick of a recipe (tick 0 is the first input sample). */
export function recipeTarget(p: { startPct: number }, r: Recipe, tick: number, { hz = 60, curve = 'linear' }: Sampling = {}) {
  const sampleTime = Math.floor(tick * hz / 180 + 1e-9) / hz;
  let u = Math.min(1, sampleTime * 1000 / r.ms);
  if (curve === 'smooth') u = u * u * (3 - 2 * u);
  return railX(p.startPct + (r.endPct - p.startPct) * u);
}

/** The recipe as tick-indexed inputs: one entry per tick on which the command changes, plus tick 0. */
export function recipeInputs(p: { startPct: number }, r: Recipe, sampling: Sampling = {}): Input[] {
  const out: Input[] = [];
  const last = Math.ceil(r.ms * HZ / 1000) + 2 * HZ;
  for (let t = 0; t <= last && t < ATTEMPT_TICKS; t++) {
    const x = recipeTarget(p, r, t, sampling);
    if (t === 0 || x !== out[out.length - 1][1]) out.push([t, x]);
  }
  return out;
}

export const playRecipe = (p: Puzzle, r: Recipe, sampling: Sampling = {}) =>
  playInputs(p, recipeInputs(p, r, sampling), ATTEMPT_TICKS, ticksForMs(r.waitMs ?? 0));

/** The kit's nine timing-tolerance variants (replay.mjs, `variants`). */
export function variants(p: Puzzle): [Recipe, Sampling][] {
  const { endPct, ms } = p.solution, list: [Recipe, Sampling][] = [];
  for (const offset of [-2, 2]) for (const scale of [0.93, 1.07]) for (const hz of [30, 120]) {
    list.push([{ endPct: Math.max(0, Math.min(100, endPct + offset)), ms: Math.round(ms * scale) }, { hz }]);
  }
  list.push([{ endPct, ms }, { hz: 60, curve: 'smooth' }]);
  return list;
}

export const seconds = (ticks: number) => ticks * dt;

// ---- the daily calendar (frozen with pack version 1: never change these) ----

export const DAILY_EPOCH = '2026-12-19';
const DAILY_SEED = 20261219;
const DAILY_SKIP = new Set(['E001', 'M001']);

/** Days since the epoch for a UTC date (YYYY-MM-DD). */
export function dayNumber(date: string) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${DAILY_EPOCH}T00:00:00Z`)) / 86_400_000);
}
export const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

let order: { ids: string[]; of: Pack } | null = null;
/** The fixed daily order: the pack minus the two tutorial towers, shuffled with a fixed seed. */
export function dailyOrder(pack: Pack): string[] {
  if (order?.of === pack) return order.ids;
  const ids = pack.puzzles.map((p) => p.id).filter((id) => !DAILY_SKIP.has(id));
  let seed = DAILY_SEED;
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0), seed / 4294967296);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  order = { ids, of: pack };
  return ids;
}

/** The puzzle everyone gets on a UTC date. Dates before the epoch get day 0's puzzle. */
export function dailyPuzzle(pack: Pack, date: string): { day: number; puzzle: Puzzle } {
  const ids = dailyOrder(pack);
  const day = Math.max(0, dayNumber(date));
  const id = ids[day % ids.length];
  return { day, puzzle: pack.puzzles.find((p) => p.id === id)! };
}
