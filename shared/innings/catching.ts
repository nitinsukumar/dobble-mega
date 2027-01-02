import { type Rng } from './bowling.ts';
import { HZ, PITCH, RADIUS, STUMP, drift, strike, type Hit, type V } from './flight.ts';

export type Task = 'slip' | 'high' | 'throw';
export const TASKS: Record<Task, { name: string; how: string }> = {
  slip: { name: 'Slip catches', how: 'Slide your hands to the ball. Let go as it arrives.' },
  high: { name: 'High catches', how: 'Get under it. Let go as it arrives.' },
  throw: { name: 'Run outs', how: 'Slide the mark onto the stumps and let go before they’re home.' },
};
/** How far off your hands may be, metres, and how far out your timing, seconds. */
export const HANDS = [{ reach: 0.42, late: 0.16 }, { reach: 0.34, late: 0.125 }, { reach: 0.27, late: 0.1 }] as const;

/** Finds the hit from one place that reaches another after so many seconds. */
export function lob(from: V, to: V, secs: number): Hit {
  const v = { x: (to.x - from.x) / secs, y: (to.y - from.y) / secs, z: (to.z - from.z) / secs + 4.905 * secs };
  for (let k = 0; k < 9; k++) {
    const p = drift(from, v, secs);
    v.x += (to.x - p.x) / secs;
    v.y += (to.y - p.y) / secs;
    v.z += (to.z - p.z) / secs;
  }
  return strike(from, v);
}

export interface Chance {
  task: 'slip' | 'high';
  /** where the fielder stands, and the way they face as a unit vector */
  man: { x: number; y: number };
  way: { x: number; y: number };
  hit: Hit;
  /** the step it reaches the hands, and where: across to the fielder's right, and up */
  step: number;
  u: number;
  z: number;
}
/** Where a point is as a fielder sees it: across to their right, and up. */
export const seenBy = (man: { x: number; y: number }, way: { x: number; y: number }, p: V) => ({ u: (p.x - man.x) * way.y - (p.y - man.y) * way.x, z: p.z });

/** `more` is 0 to 2: how much harder than usual for the level. */
export function chance(r: Rng, task: 'slip' | 'high', level: 0 | 1 | 2, more = 0): Chance {
  const from = { x: 0.35, y: 1.6, z: 0.7 };
  const man = task === 'slip' ? { x: 1.9, y: -13.5 } : [{ x: -44, y: 30 }, { x: 46, y: 28 }, { x: -20, y: 62 }, { x: 22, y: 62 }][Math.floor(r() * 4)];
  const d = Math.hypot(from.x - man.x, from.y - man.y);
  const way = { x: (from.x - man.x) / d, y: (from.y - man.y) / d };
  const wide = task === 'slip' ? [0.75, 1, 1.25][level] : [1.2, 1.8, 2.4][level];
  const u = (r() * 2 - 1) * wide * (1 + 0.12 * more);
  const z = task === 'slip' ? 0.2 + r() * (1 + 0.25 * level) : 1.35 + r() * 0.5;
  const secs = task === 'slip' ? [1.02, 0.8, 0.64][level] * (0.92 + r() * 0.16) * (1 - 0.07 * more) : 2.9 + r() * 0.9;
  // The hands meet it just in front of the body.
  const to = { x: man.x + way.x * 0.5 + way.y * u, y: man.y + way.y * 0.5 - way.x * u, z };
  return { task, man, way, hit: lob(from, to, secs), step: Math.round(secs * HZ), u, z };
}
/** Turns a skied hit in a match into a chance for you. */
export function chanceFrom(hit: Hit, step: number, from: V): Chance {
  // Wait for it to come down to where hands can be.
  while (step + 1 < hit.at.length && step + 1 < (hit.bounces[0] ?? Infinity) && hit.at[step].z > 1.7) step++;
  const p = hit.at[step];
  const d = Math.hypot(from.x - p.x, from.y - p.y) || 1;
  const way = { x: (from.x - p.x) / d, y: (from.y - p.y) / d };
  // They have run round to roughly the right place; the last metre is yours.
  const off = ((step * 7919) % 200) / 100 - 1;
  const man = { x: p.x - way.x * 0.5 - way.y * off, y: p.y - way.y * 0.5 + way.x * off };
  const s = seenBy(man, way, p);
  return { task: 'high', man, way, hit, step, ...s };
}

export type Grab = 'held' | 'dropped' | 'missed';
/** `error` is seconds from the ball arriving to the hands closing: early is negative, null if they never closed. */
export function grab(c: Pick<Chance, 'u' | 'z'>, hands: { u: number; z: number }, error: number | null, level: 0 | 1 | 2, soft = 1): Grab {
  const off = Math.hypot(hands.u - c.u, hands.z - c.z);
  const h = { reach: HANDS[level].reach * soft, late: HANDS[level].late * soft };
  if (off > h.reach * 1.7) return 'missed';
  if (error === null || Math.abs(error) > h.late || off > h.reach) return 'dropped';
  return 'held';
}

export interface Shy {
  task: 'throw';
  /** who is throwing from where, at the bowler's or striker's stumps */
  man: { x: number; y: number };
  stumps: { x: number; y: number };
  /** seconds until the batter is home */
  home: number;
  /** where the mark starts, metres across and up from the foot of the stumps, and how much it wanders */
  start: { u: number; z: number };
  sway: number;
}
/** `deep` is a throw from the boundary: further, so there's less time to spare and more wander. */
export function shy(r: Rng, level: 0 | 1 | 2, more = 0, deep = false): Shy {
  const a = (r() * 2 - 1) * 1.15 + (r() < 0.5 ? 0 : Math.PI);
  const far = (deep ? 34 : 13) + r() * (6 + 4 * level);
  const stumps = { x: 0, y: r() < 0.5 ? 0 : PITCH };
  return {
    task: 'throw', man: { x: stumps.x + Math.cos(a) * far, y: stumps.y + Math.sin(a) * far * 0.6 }, stumps, home: [3.1, 2.6, 2.2][level] * (1 - 0.08 * more) + far * 0.01 + (deep ? 0.35 : 0),
    start: { u: (r() < 0.5 ? -1 : 1) * (0.7 + r() * 0.7), z: 0.7 + r() * 0.5 }, sway: [0.05, 0.1, 0.16][level] * (deep ? 1.35 : 1),
  };
}
/** The mark wanders like an arm does. */
export const wander = (s: Shy, t: number) => ({ u: Math.sin(t * 4.1) * s.sway + Math.sin(t * 7.3) * s.sway * 0.35, z: Math.cos(t * 3.3) * s.sway * 0.6 });
export const THROW = 31;
export type Shied = 'out' | 'late' | 'wide';
export function throwAt(s: Shy, mark: { u: number; z: number }, t: number): { how: Shied; lands: number } {
  const lands = t + Math.hypot(s.man.x - s.stumps.x, s.man.y - s.stumps.y) / THROW;
  const hit = Math.abs(mark.u) < STUMP.half + RADIUS + 0.03 && mark.z < STUMP.height + 0.05 && mark.z > -0.25;
  return { how: !hit ? 'wide' : lands <= s.home ? 'out' : 'late', lands };
}
