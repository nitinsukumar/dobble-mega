/**
 * A tennis ball in metres, seconds and radians. x runs across the court, y along it (the near
 * player is at negative y) and z is up. Everything is fixed-step and free of chance, so the same
 * shot always flies the same way.
 */
export const HZ = 120;
const DT = 1 / HZ;

export const HALF_W = 4.115;
export const HALF_L = 11.885;
export const SERVICE = 6.4;
const POST_X = 5.03;
const NET_MID = 0.914;
const NET_POST = 1.07;

const G = 9.81;
export const R = 0.033;
const MASS = 0.0577;
const DRAG = 0.51;
/** half the air density times the ball's face, over its mass */
const K = (0.5 * 1.2 * Math.PI * R * R) / MASS;
/** a hollow ball's moment of inertia, as a share of m r^2 */
const ALPHA = 0.55;

export interface Vec {
  x: number;
  y: number;
  z: number;
}
export interface Ball {
  p: Vec;
  v: Vec;
  /** spin in rad/s about each axis */
  w: Vec;
}

export type SurfaceName = 'hard' | 'clay' | 'grass';
export interface Surface {
  name: string;
  /** how much of its falling speed the ball keeps, and how hard the court grabs it */
  bounce: number;
  grip: number;
}
/** Chosen so clay sits up and slows, grass skids and stays low, and hard is between. */
export const SURFACES: Record<SurfaceName, Surface> = {
  hard: { name: 'Hard court', bounce: 0.76, grip: 0.58 },
  clay: { name: 'Clay', bounce: 0.83, grip: 0.78 },
  grass: { name: 'Grass', bounce: 0.68, grip: 0.4 },
};

export const netHeight = (x: number) => NET_MID + (NET_POST - NET_MID) * Math.min(1, Math.abs(x) / POST_X);

/** Gravity, drag, and the push from spin (Magnus), for one step. */
export function fly(b: Ball) {
  const { p, v, w } = b;
  const speed = Math.hypot(v.x, v.y, v.z);
  let ax = -K * DRAG * speed * v.x;
  let ay = -K * DRAG * speed * v.y;
  let az = -G - K * DRAG * speed * v.z;
  const cx = w.y * v.z - w.z * v.y;
  const cy = w.z * v.x - w.x * v.z;
  const cz = w.x * v.y - w.y * v.x;
  const c = Math.hypot(cx, cy, cz);
  if (c > 1e-6 && speed > 0.1) {
    // Only spin across the line of flight lifts, and faster balls feel it less for the same spin.
    const across = c / speed;
    const lift = 1 / (2 + speed / (R * across));
    const push = (K * lift * speed * speed) / c;
    ax += push * cx;
    ay += push * cy;
    az += push * cz;
  }
  v.x += ax * DT;
  v.y += ay * DT;
  v.z += az * DT;
  p.x += v.x * DT;
  p.y += v.y * DT;
  p.z += v.z * DT;
}

/** The court pushes back, and its grip trades spin for speed: topspin leaps on, slice checks and skids. */
export function bounce(b: Ball, s: Surface) {
  const { p, v, w } = b;
  const down = -v.z;
  p.z = R;
  v.z = down * s.bounce;
  // how fast the bottom of the ball slides over the court
  const sx = v.x - R * w.y;
  const sy = v.y + R * w.x;
  const slide = Math.hypot(sx, sy);
  if (slide < 1e-6) return;
  const slip = s.grip * (1 + s.bounce) * down;
  const hold = slide / (1 + 1 / ALPHA);
  const j = Math.min(slip, hold) / slide;
  const dx = -j * sx;
  const dy = -j * sy;
  v.x += dx;
  v.y += dy;
  w.x += dy / (ALPHA * R);
  w.y -= dx / (ALPHA * R);
}

export interface Flight {
  /** the ball's place at every step */
  at: Vec[];
  bounces: number[];
  /** the step it met the net, and whether it crept over */
  net: { i: number; over: boolean } | null;
}

/** The whole flight to the third bounce: the match simply plays it back. */
export function flight(from: Ball, s: Surface, bounces = 3, limit = HZ * 9, trick?: { on?: number; up?: number; kick?: number }): Flight {
  const b: Ball = { p: { ...from.p }, v: { ...from.v }, w: { ...from.w } };
  const out: Flight = { at: [{ ...b.p }], bounces: [], net: null };
  for (let i = 1; i < limit; i++) {
    const y = b.p.y;
    fly(b);
    if (y < 0 !== b.p.y < 0 && !out.net && Math.abs(b.p.x) < POST_X) {
      const gap = b.p.z - netHeight(b.p.x);
      if (gap < R) {
        const over = gap > -R;
        out.net = { i, over };
        if (over) {
          // Net cord: it pops up, loses its pace and drops just over.
          b.v = { x: b.v.x * 0.45, y: b.v.y * 0.35, z: 1.4 + Math.abs(b.v.z) * 0.2 };
        } else {
          b.p.y = y < 0 ? -0.05 : 0.05;
          b.v = { x: b.v.x * 0.1, y: b.v.y * -0.06, z: Math.min(0, b.v.z * 0.2) };
        }
        b.w = { x: 0, y: 0, z: 0 };
      }
    }
    if (b.p.z <= R && b.v.z < 0) {
      bounce(b, s);
      if (trick && !out.bounces.length) {
        b.v = { x: b.v.x * (trick.on ?? 1) + (trick.kick ?? 0), y: b.v.y * (trick.on ?? 1), z: b.v.z * (trick.up ?? 1) };
        b.w = { x: 0, y: 0, z: 0 };
      }
      out.bounces.push(i);
    }
    out.at.push({ ...b.p });
    if (out.bounces.length >= bounces) break;
  }
  return out;
}

/** Launch at a speed, a climb and a heading. `top` is topspin (negative for slice) and `side` bends it, both rad/s. */
export function launch(p: Vec, speed: number, climb: number, heading: { x: number; y: number }, top: number, side: number): Ball {
  const flat = speed * Math.cos(climb);
  return {
    p: { ...p },
    v: { x: heading.x * flat, y: heading.y * flat, z: speed * Math.sin(climb) },
    w: { x: -heading.y * top, y: heading.x * top, z: -side },
  };
}

const LOW = -0.35;
const HIGH = 0.78;

/**
 * The racket face a player would choose: the lowest climb that lands at the target and clears the net.
 * Hit harder than the spin can bring down and clearing the net means landing long. That is the whole game.
 */
export function solve(p: Vec, target: { x: number; y: number }, pace: number, top: number): { speed: number; climb: number; heading: { x: number; y: number }; far: number } {
  const dx = target.x - p.x;
  const dy = target.y - p.y;
  const far = Math.hypot(dx, dy);
  const heading = { x: dx / far, y: dy / far };
  const carry = (speed: number, climb: number) => {
    const b = launch(p, speed, climb, heading, top, 0);
    let gap = Infinity;
    for (let i = 0; i < HZ * 5 && b.p.z > R; i++) {
      const y = b.p.y;
      fly(b);
      if (y < 0 !== b.p.y < 0) gap = b.p.z - netHeight(b.p.x) - R;
    }
    // short of the net is under it
    if (gap === Infinity) gap = -1;
    return { far: Math.hypot(b.p.x - p.x, b.p.y - p.y), gap };
  };
  let speed = pace;
  for (let n = 0; n < 24 && carry(speed, HIGH).far < far; n++) speed *= 1.06;
  const lowest = (ok: (r: { far: number; gap: number }) => boolean) => {
    let lo = LOW;
    let hi = HIGH;
    for (let n = 0; n < 13; n++) {
      const mid = (lo + hi) / 2;
      if (ok(carry(speed, mid))) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  const climb = lowest((r) => r.far >= far && r.gap >= 0.12);
  return { speed, climb, heading, far: carry(speed, climb).far };
}
