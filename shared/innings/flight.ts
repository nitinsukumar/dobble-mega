/**
 * How a cricket ball moves. x is to the right as the keeper sees it (off side to a right-hander),
 * y runs from the striker's stumps to the bowler's, z is up. Metres and seconds.
 */
export interface V { x: number; y: number; z: number }
export interface Path {
  at: V[];
  v: V[];
  /** steps at which it touched the ground */
  bounces: number[];
}

export const HZ = 240;
export const PITCH = 20.12;
export const CREASE = 1.22;
export const STUMP = { half: 0.114, height: 0.711 };
export const RADIUS = 0.036;
const DT = 1 / HZ;
const G = 9.81;
const DRAG = 0.0066;

export interface Surface {
  /** share of its fall a ball keeps as bounce */
  bounce: number;
  /** share of its pace it keeps */
  pace: number;
  /** how much spin and seam grip */
  grip: number;
  /** how much the air helps swing: 1 is usual */
  swing?: number;
  /** 0 to 1: how much the bounce can't be trusted */
  uneven?: number;
}
export const PITCHES = {
  true: { name: 'True', about: 'Even bounce. Trust it and play your shots.', bounce: 0.56, pace: 0.88, grip: 0.8 },
  lively: { name: 'Lively', about: 'Quick, with steep bounce and movement off the seam.', bounce: 0.66, pace: 0.92, grip: 1.1 },
  turning: { name: 'Turning', about: 'Slow and dusty. Spinners love it.', bounce: 0.5, pace: 0.8, grip: 1.6 },
} satisfies Record<string, Surface & { name: string; about: string }>;
export type PitchName = keyof typeof PITCHES;

export interface Move {
  /** sideways push through the air, m/s², once the seam is steady */
  swing: number;
  /** turn off the pitch in radians, before grip */
  turn: number;
  /** extra drop from top spin, m/s² */
  dip: number;
  /** changes to bounce and pace off the pitch */
  kick: number;
  skid: number;
}

/** Flies a delivery from the hand until it is well past the stumps. */
export function deliver(from: V, v0: V, move: Move, pitch: Surface): Path {
  const at: V[] = [{ ...from }];
  const v: V[] = [{ ...v0 }];
  const bounces: number[] = [];
  let p = { ...from };
  let u = { ...v0 };
  for (let i = 1; i < HZ * 3 && p.y > -4; i++) {
    const s = Math.hypot(u.x, u.y, u.z);
    // The ball swings late: the push grows on the way down.
    const late = bounces.length ? 0 : Math.min(1, (from.y - p.y) / 11) ** 1.5;
    u.x += (move.swing * late - DRAG * s * u.x) * DT;
    u.y -= DRAG * s * u.y * DT;
    u.z -= (G + (bounces.length ? 0 : move.dip) + DRAG * s * u.z) * DT;
    p = { x: p.x + u.x * DT, y: p.y + u.y * DT, z: p.z + u.z * DT };
    if (p.z < RADIUS && u.z < 0) {
      p.z = RADIUS;
      if (!bounces.length) {
        const a = move.turn * pitch.grip;
        const keep = pitch.pace * move.skid;
        // A flatter ball loses less pace; a loopy one checks.
        const [c, n] = [Math.cos(a), Math.sin(a)];
        const [x, y] = [u.x * keep, u.y * keep];
        u = { x: x * c - y * n, y: x * n + y * c, z: -u.z * pitch.bounce * move.kick + Math.abs(u.y) * 0.022 * pitch.bounce };
      } else u = { x: u.x * 0.85, y: u.y * 0.85, z: -u.z * 0.5 };
      bounces.push(i);
    }
    at.push(p);
    v.push({ ...u });
  }
  return { at, v, bounces };
}

/** The throw that lands on a spot at a given pace, found by trying and correcting. */
export function aimAt(from: V, to: { x: number; y: number }, speed: number, move: Move, pitch: Surface): Path {
  let yaw = Math.atan2(to.x - from.x, from.y - to.y);
  let tilt = -0.08;
  let path!: Path;
  for (let k = 0; k < 14; k++) {
    const c = Math.cos(tilt);
    path = deliver(from, { x: Math.sin(yaw) * c * speed, y: -Math.cos(yaw) * c * speed, z: Math.sin(tilt) * speed }, move, pitch);
    // A full toss lands behind the stumps, if at all.
    const land = path.bounces.length ? path.at[path.bounces[0]] : { x: path.at.at(-1)!.x, y: -4, z: 0 };
    const [dx, dy] = [to.x - land.x, to.y - land.y];
    if (Math.hypot(dx, dy) < 0.01) break;
    const far = from.y - to.y;
    yaw += dx / far;
    // How much further a degree sends it depends on how steeply it comes down.
    const drop = path.bounces.length ? path.v[path.bounces[0] - 1] : { x: 0, y: -speed, z: -5 };
    const slope = Math.max(0.09, Math.abs(drop.z / drop.y));
    tilt -= Math.max(-0.12, Math.min(0.12, (dy / far) * slope * 0.9));
  }
  return path;
}

/** Where a ball in the air would be after so many seconds if the ground weren't there. */
export function drift(from: V, v0: V, secs: number): V {
  const p = { ...from };
  const u = { ...v0 };
  for (let i = 0; i < Math.round(secs * HZ); i++) {
    const s = Math.hypot(u.x, u.y, u.z);
    u.x -= DRAG * s * u.x * DT;
    u.y -= DRAG * s * u.y * DT;
    u.z -= (G + DRAG * s * u.z) * DT;
    p.x += u.x * DT;
    p.y += u.y * DT;
    p.z += u.z * DT;
  }
  return p;
}

export interface Hit extends Path {
  /** the step it crossed the rope, and whether it did so without touching the ground */
  rope: number | null;
  six: boolean;
  /** furthest it carried before landing, metres */
  carry: number;
}

/** The rope is an oval round the middle of the pitch. */
export const ROPE = { across: 66, along: 70 };
export const overRope = (p: { x: number; y: number }) => (p.x / ROPE.across) ** 2 + ((p.y - PITCH / 2) / ROPE.along) ** 2 >= 1;

/** Flies, bounces and rolls a ball off the bat until it stops or reaches the rope. `backspin` holds it up and slows it on landing. */
export function strike(from: V, v0: V, outfield = 1, backspin = 0): Hit {
  const at: V[] = [{ ...from }];
  const v: V[] = [{ ...v0 }];
  const bounces: number[] = [];
  let p = { ...from };
  let u = { ...v0 };
  let rolling = false;
  let rope: number | null = null;
  let six = false;
  let carry = 0;
  for (let i = 1; i < HZ * 12; i++) {
    const s = Math.hypot(u.x, u.y, u.z);
    if (rolling) {
      const slow = Math.max(0, 1 - ((2.1 + 0.035 * s) / outfield / Math.max(s, 0.01)) * DT);
      u = { x: u.x * slow, y: u.y * slow, z: 0 };
      if (s < 0.4) break;
    } else {
      u.x -= DRAG * s * u.x * DT;
      u.y -= DRAG * s * u.y * DT;
      u.z -= (G - (bounces.length ? 0 : backspin) + DRAG * s * u.z) * DT;
    }
    p = { x: p.x + u.x * DT, y: p.y + u.y * DT, z: Math.max(RADIUS, p.z + u.z * DT) };
    if (!rolling && p.z <= RADIUS && u.z < 0) {
      if (!bounces.length) carry = Math.hypot(p.x - from.x, p.y - from.y);
      bounces.push(i);
      const flat = Math.hypot(u.x, u.y);
      const grab = Math.max(0.6, 1 - (0.32 * -u.z) / Math.max(flat, 1));
      u = { x: u.x * grab, y: u.y * grab, z: -u.z * 0.42 };
      if (u.z < 0.7) rolling = true;
    }
    at.push(p);
    v.push({ ...u });
    if (rope === null && overRope(p)) {
      rope = i;
      six = !bounces.length;
      if (six) carry = 0;
    }
    if (rope !== null && i > rope + HZ * 1.2 && (!six || bounces.length)) break;
  }
  if (six) {
    const land = bounces[0] !== undefined ? at[bounces[0]] : at.at(-1)!;
    carry = Math.hypot(land.x - from.x, land.y - from.y);
  }
  return { at, v, bounces, rope, six, carry };
}
