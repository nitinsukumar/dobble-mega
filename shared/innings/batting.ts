import type { Delivery, Rng } from './bowling.ts';
import { CREASE, HZ, STUMP, RADIUS, type V } from './flight.ts';

/** From the flick to the bat arriving. */
export const LAG = Math.round(0.15 * HZ);
export type Side = 1 | -1;

export type ShotId = 'defend' | 'straight' | 'cover' | 'square' | 'late' | 'on' | 'flick' | 'pull' | 'sweep' | 'glance' | 'scoop' | More;
/** Played by the same flick as the others, when the ball asks for them. */
export type More = 'punch' | 'hook' | 'upper' | 'slog' | 'reverse' | 'paddle' | 'helicopter' | 'inside';
export interface Shot {
  id: ShotId;
  name: string;
  /** where the bat meets it, metres in front of the stumps */
  at: number;
  foot: 'front' | 'back';
  /** a horizontal bat: mistakes go up or down rather than to the slips */
  cross: boolean;
  /** best speed off the bat, m/s */
  power: number;
  /** the balls it suits: where they pitch, how far outside the middle (off side positive), how high at the bat */
  length: [number, number];
  line: [number, number];
  height: [number, number];
  /** how steeply it goes up when it's hit in the air, degrees, if not the usual */
  up?: number;
  /** how much of the ball's own pace it uses, if not the usual */
  use?: number;
  /** how much room for mistakes in timing, if less than usual */
  room?: number;
}
const SHOTS: Record<ShotId, Shot> = {
  defend: { id: 'defend', name: 'Defence', at: 1.9, foot: 'front', cross: false, power: 7, length: [1, 9], line: [-0.35, 0.5], height: [0, 1.1] },
  straight: { id: 'straight', name: 'Straight drive', at: 2.25, foot: 'front', cross: false, power: 37, length: [1.4, 6.2], line: [-0.12, 0.3], height: [0, 0.75] },
  cover: { id: 'cover', name: 'Cover drive', at: 2.15, foot: 'front', cross: false, power: 38, length: [1.6, 6.2], line: [0.12, 0.75], height: [0, 0.75] },
  square: { id: 'square', name: 'Cut', at: 1.15, foot: 'back', cross: true, power: 37, length: [6.6, 11.5], line: [0.3, 1.05], height: [0.35, 1.35] },
  late: { id: 'late', name: 'Late cut', at: 0.75, foot: 'back', cross: true, power: 22, length: [5.5, 10.5], line: [0.18, 0.8], height: [0.25, 1.15] },
  on: { id: 'on', name: 'On drive', at: 2.2, foot: 'front', cross: false, power: 35, length: [1.4, 5.8], line: [-0.3, 0.14], height: [0, 0.7] },
  flick: { id: 'flick', name: 'Flick', at: 1.75, foot: 'front', cross: false, power: 33, length: [1.2, 7.4], line: [-0.42, 0.1], height: [0, 0.95] },
  pull: { id: 'pull', name: 'Pull', at: 1.5, foot: 'back', cross: true, power: 38, length: [7.4, 13], line: [-0.4, 0.4], height: [0.65, 1.75] },
  sweep: { id: 'sweep', name: 'Sweep', at: 2.2, foot: 'front', cross: true, power: 30, length: [2, 5.6], line: [-0.45, 0.32], height: [0, 0.75] },
  glance: { id: 'glance', name: 'Leg glance', at: 1.45, foot: 'back', cross: false, power: 22, length: [3, 10], line: [-0.5, 0.02], height: [0.1, 1.15] },
  scoop: { id: 'scoop', name: 'Scoop', at: 1.8, foot: 'front', cross: true, power: 27, length: [0.8, 5.5], line: [-0.35, 0.25], height: [0, 0.75], up: 42, use: 0.32 },
  punch: { id: 'punch', name: 'Back-foot punch', at: 1.5, foot: 'back', cross: false, power: 34, length: [6.2, 9], line: [-0.2, 0.7], height: [0.2, 1.25], up: 27 },
  hook: { id: 'hook', name: 'Hook', at: 1.5, foot: 'back', cross: true, power: 38, length: [7.6, 14], line: [-0.45, 0.45], height: [1.25, 2.05], up: 34, use: 0.25, room: 0.88 },
  upper: { id: 'upper', name: 'Upper cut', at: 1.15, foot: 'back', cross: true, power: 29, length: [7, 14], line: [0.1, 1.15], height: [0.75, 2.05], up: 36, use: 0.45, room: 0.8 },
  slog: { id: 'slog', name: 'Slog sweep', at: 2.2, foot: 'front', cross: true, power: 40, length: [1.6, 5.8], line: [-0.45, 0.38], height: [0, 0.85], up: 34, room: 0.9 },
  reverse: { id: 'reverse', name: 'Reverse sweep', at: 2.1, foot: 'front', cross: true, power: 30, length: [1.6, 5.8], line: [-0.4, 0.4], height: [0, 0.8], up: 26, use: 0.25 },
  paddle: { id: 'paddle', name: 'Paddle sweep', at: 2, foot: 'front', cross: true, power: 27, length: [1.6, 5.8], line: [-0.5, 0.2], height: [0, 0.8], use: 0.5 },
  helicopter: { id: 'helicopter', name: 'Helicopter shot', at: 1.75, foot: 'front', cross: false, power: 38, length: [0, 3], line: [-0.35, 0.3], height: [0, 0.6], up: 29, room: 0.7 },
  inside: { id: 'inside', name: 'Inside-out drive', at: 2.15, foot: 'front', cross: false, power: 37, length: [1.6, 6.2], line: [-0.4, 0.14], height: [0, 0.75], up: 29 },
};
/** Which flick asks for each of the extra shots: degrees from straight with the off side positive, and whether it has to be in the air, off spin or off pace. */
const WHEN: Record<More, { from: number; to: number; loft?: boolean; spin?: boolean }> = {
  punch: { from: -30, to: 74, spin: false }, hook: { from: -160, to: -34, loft: true, spin: false }, upper: { from: 74, to: 167, loft: true, spin: false }, slog: { from: -118, to: -34, loft: true, spin: true },
  reverse: { from: 74, to: 167, spin: true }, paddle: { from: -167, to: -112, loft: false, spin: true }, helicopter: { from: -118, to: -42, loft: true, spin: false }, inside: { from: 16, to: 74, loft: true },
};
const MORE = Object.keys(WHEN) as More[];
/** The ones that have to be learnt in a career, by which mini-game, and how much of it. */
export const EARNED: Partial<Record<ShotId, { skill: string; at: number; says: string }>> = {
  scoop: { skill: 'power', at: 0.3, says: 'over the keeper' }, upper: { skill: 'short', at: 0.25, says: 'short and wide, in the air behind point' }, reverse: { skill: 'spin', at: 0.3, says: 'spin, past point' },
  helicopter: { skill: 'finish', at: 0.3, says: 'yorkers, in the air to leg' }, inside: { skill: 'gaps', at: 0.35, says: 'a ball on your legs, over cover' },
};
export type Can = (id: ShotId) => boolean;
export const EVERY: Can = () => true;
/** How hard you mean to hit it: soft drops it short of the fielders, hard goes for everything and wants better timing. */
export type Power = -1 | 0 | 1;
export const POWER: Record<Power, { name: string; speed: number; room: number }> = { [-1]: { name: 'Soft', speed: 0.55, room: 1.35 }, 0: { name: 'Normal', speed: 1, room: 1 }, 1: { name: 'Hard', speed: 1.22, room: 0.66 } };
/** Soft and in the air: over the ring and down before the rope. */
const CHIP = 0.76;
export const shotOf = (id: ShotId) => SHOTS[id];

/** Turn, in degrees from straight back past the bowler, with the off side positive. */
export function choose(az: number, d: Delivery, more?: { side: Side; loft: boolean; can: Can }): Shot {
  const usual = plain(az, d);
  if (!more) return usual;
  // One of the extras, if the ball suits it at least as well.
  let [best, fit] = [usual, fitOf(usual, d, more.side) - 0.02];
  for (const id of MORE) {
    const w = WHEN[id];
    if (az < w.from || az > w.to || (w.loft !== undefined && w.loft !== more.loft) || (w.spin !== undefined && w.spin !== !!d.bowler.spin) || !more.can(id)) continue;
    const f = fitOf(SHOTS[id], d, more.side);
    if (f > 0.4 && f >= fit) [best, fit] = [SHOTS[id], f];
  }
  return best;
}
function plain(az: number, d: Delivery): Shot {
  const a = Math.abs(az);
  if (a >= 168) return SHOTS.scoop;
  if (az >= 0) return a < 16 ? SHOTS.straight : a < 66 ? SHOTS.cover : a < 118 ? SHOTS.square : SHOTS.late;
  if (a > 118) return SHOTS.glance;
  if (a < 16) return SHOTS.straight;
  // The leg side depends on what the ball is doing: short is pulled, full spin can be swept.
  if (d.pitch.y > 7.4 || (a > 60 && d.pitch.y > 6.6)) return SHOTS.pull;
  if (d.bowler.spin && a > 58) return SHOTS.sweep;
  return a < 42 ? SHOTS.on : SHOTS.flick;
}

export interface Swing {
  /** the step the flick was let go, counted from release */
  step: number;
  /** degrees from straight, right positive as you look down the pitch; null blocks it */
  aim: number | null;
  /** 0 to 1 */
  force: number;
  loft: boolean;
  power?: Power;
}
export interface Batter {
  side: Side;
  /** 0 to 1: how set they are, which widens the timing */
  settled: number;
  /** level's help with timing */
  ease: number;
  /** share of a late change of line they allow for */
  read: number;
  /** they've been set up: how far from the middle of the bat it is, metres. Above zero is the outside edge */
  fooled?: number;
  /** they only just get away with it: an edge goes down, not to hand */
  near?: boolean;
  /** they've gone much too hard, much too soon: it's in the air */
  skied?: boolean;
  /** the extra shots they have; none unless said */
  can?: Can;
  /** how much harder than usual they hit it */
  strong?: number;
}

export type Timing = 'very early' | 'early' | 'perfect' | 'late' | 'very late';
export interface Contact {
  shot: Shot;
  /** the step the bat meets the ball, or would have */
  step: number;
  at: V;
  timing: Timing;
  /** seconds: early is negative */
  error: number;
  /** 0 to 1: how well the shot suited the ball */
  fit: number;
  how: 'middle' | 'good' | 'mistimed' | 'edge' | 'miss';
  /** how far the ball was from the middle of the bat, metres */
  gap?: number;
  /** off the bat */
  v: V | null;
  loft: boolean;
}

const D = Math.PI / 180;
const outside = (n: number, [a, b]: readonly [number, number]) => (n < a ? a - n : n > b ? n - b : 0);

/** The step a delivery reaches a distance in front of the stumps. */
export function stepAt(d: Delivery, y: number): number {
  const { at } = d.path;
  for (let i = 0; i < at.length; i++) if (at[i].y <= y) return i;
  return at.length - 1;
}

export function fitOf(shot: Shot, d: Delivery, side: Side): number {
  const p = d.path.at[stepAt(d, shot.at)];
  const len = outside(d.pitch.y, shot.length) / 2.4;
  const line = outside(p.x * side, shot.line) / 0.42;
  const tall = outside(p.z, shot.height) / 0.55;
  return Math.max(0, 1 - Math.hypot(len, line, tall));
}

/** The shot a coach would play, for the closing ring and for advice. */
export function bestShot(d: Delivery, side: Side, can?: Can): { shot: Shot; aim: number; fit: number } {
  let best = { shot: SHOTS.defend, aim: 0, fit: 0.3 };
  for (const az of [4, 34, 52, 90, 128, -28, -54, -88, -140]) {
    const shot = choose(az, d, can && { side, loft: false, can });
    const fit = fitOf(shot, d, side);
    if (fit > best.fit + 0.02) best = { shot, aim: az * side, fit };
  }
  return best;
}

/** Help with choosing: turns a flick up to `by` degrees towards a shot that suits the ball, when the one asked for doesn't. */
export function lean(s: Swing, d: Delivery, side: Side, by: number, can?: Can): Swing {
  if (s.aim === null || !by) return s;
  const az = ((s.aim * side + 540) % 360) - 180;
  const more = can && { side, loft: s.loft, can };
  const now = fitOf(choose(az, d, more), d, side);
  if (now > 0.6) return s;
  let [best, fit] = [az, now + 0.15];
  for (let k = 8; k <= by; k += 8) for (const a of [az - k, az + k]) {
    const f = Math.abs(a) < 168 ? fitOf(choose(a, d, more), d, side) : 0;
    if (f > fit + 0.05) [best, fit] = [a, f];
  }
  return best === az ? s : { ...s, aim: best * side };
}

/** Why a shot didn't suit the ball, in a few words; null when it did. */
export function why(shot: Shot, d: Delivery, side: Side): string | null {
  if (shot.id === 'defend' || fitOf(shot, d, side) > 0.72) return null;
  const p = d.path.at[stepAt(d, shot.at)];
  const verb = shot.name.toLowerCase();
  const [len, line, tall] = [outside(d.pitch.y, shot.length) / 2.4, outside(p.x * side, shot.line) / 0.42, outside(p.z, shot.height) / 0.55];
  if (len >= line && len >= tall) return d.pitch.y < shot.length[0] ? `Too full to ${bare(verb)}` : `Too short to ${bare(verb)}`;
  if (line >= tall) return p.x * side > shot.line[1] ? `Too wide to ${bare(verb)}` : shot.line[0] > 0 ? `Too close to ${bare(verb)}` : `Too far down leg to ${bare(verb)}`;
  return p.z > shot.height[1] ? `Too high to ${bare(verb)}` : `Too low to ${bare(verb)}`;
}
const bare = (name: string) => (name.includes('drive') ? 'drive' : name.includes('punch') ? 'punch' : name.includes('helicopter') ? 'play the helicopter' : name === 'leg glance' ? 'glance' : name === 'late cut' ? 'late cut' : name);

/** When to flick for a shot, in steps from release. */
export const idealStep = (d: Delivery, shot: Shot) => stepAt(d, shot.at) - LAG;

export function meet(r: Rng, d: Delivery, s: Swing, b: Batter): Contact {
  const { side } = b;
  const off = s.aim === null ? 0 : ((s.aim * side + 540) % 360) - 180;
  const shot = s.aim === null ? SHOTS.defend : choose(off, d, b.can && { side, loft: s.loft, can: b.can });
  const hit = POWER[s.power ?? 0];
  const loft = s.loft && shot.id !== 'defend';
  const step = stepAt(d, shot.at);
  const at = d.path.at[step];
  const ball = d.path.v[step];
  const fit = fitOf(shot, d, side);
  const error = (s.step - (step - LAG)) / HZ;
  // Timing gets tighter for a shot the ball doesn't suit, and wider once you're in.
  const wide = b.ease * (0.85 + 0.45 * b.settled) * (0.6 + 0.4 * fit) * (shot.id === 'defend' ? 1.7 : 1) * (d.bowler.spin ? 1.2 : 1) * (shot.id === 'defend' ? 1 : hit.room * (shot.room ?? 1));
  const e = error / wide;
  const m = Math.abs(e);
  const timing: Timing = m < 0.022 ? 'perfect' : e < 0 ? (m < 0.07 ? 'early' : 'very early') : m < 0.07 ? 'late' : 'very late';
  const base = { shot, step, at, timing, error, fit, loft };

  // How far the ball is from the middle of the bat. Hitting with the turn forgives it; across the line does not.
  // Getting to the pitch of it smothers the turn: only what it does after landing can beat you.
  const turned = (d.turned * Math.max(0, Math.min(2.6, d.pitch.y - shot.at)) + d.swung * 0.22) * side;
  const against = shot.id !== 'defend' && Math.abs(turned) > 0.05 && Math.sign(turned) !== Math.sign(off || turned) && Math.abs(off) > 20;
  const read = b.read + (shot.id === 'defend' ? 0.05 : 0) + 0.05 * b.settled;
  const luck = (r() + r() + r() - 1.5) / 1.5;
  let miss = b.fooled ? b.fooled : turned * (1 - read) * (against ? 1.5 : 1) + luck * (0.012 + 0.075 * (1 - fit)) + Math.sign(e || 1) * Math.max(0, m - 0.04) * 0.9;
  if (!b.fooled && fit <= 0.02 && shot.id !== 'defend') miss += Math.sign(luck || 1) * 0.06;
  // Nobody reaches a ball two metres away.
  const reach = Math.abs(at.x) > 1.35 || at.z > 2.1;
  const gap = Math.abs(miss);
  if (!b.skied && (reach || m > 0.17 || gap > 0.088)) return { ...base, how: 'miss', v: null, gap: reach ? 9 : gap };

  const pace = Math.hypot(ball.x, ball.y);
  if (b.skied) {
    const a = (off + (r() - 0.5) * 60) * side * D;
    const up = (50 + 14 * r()) * D;
    const go = 18 + 7 * r();
    return { ...base, how: 'mistimed', v: { x: Math.sin(a) * Math.cos(up) * go, y: Math.cos(a) * Math.cos(up) * go, z: Math.sin(up) * go } };
  }
  if (gap > 0.05) {
    // An edge keeps most of the ball's pace and goes behind, or in the air off a cross bat.
    const thin = (gap - 0.05) / 0.038;
    if (shot.cross) {
      const up = miss > 0 ? 38 + 30 * r() : -8;
      const go = pace * (0.35 + 0.3 * r());
      const a = (off + (r() - 0.5) * 70) * side * D;
      return { ...base, how: 'edge', gap, v: { x: Math.sin(a) * Math.cos(up * D) * go, y: Math.cos(a) * Math.cos(up * D) * go, z: Math.sin(up * D) * go } };
    }
    const outer = miss > 0 ? 1 : -1;
    // Someone who's been set up is reaching for it, so it carries to the keeper or slip.
    const a = outer * side * (b.fooled ? 166 + 11 * r() : 178 - (1 - thin) * 36 - r() * 6) * D;
    const go = pace * (0.55 + 0.3 * thin) * (shot.id === 'defend' && !b.fooled ? 0.7 : 1);
    const far = (d.bowler.spin ? 4 : 15) / go;
    const up = b.near ? -14 * D : b.fooled ? Math.atan((0.75 + 0.5 * r() - at.z + 5.1 * far * far) / (far * go)) : (r() * 16 - 5 + (loft ? 6 : 0)) * D;
    return { ...base, how: 'edge', gap, v: { x: Math.sin(a) * Math.cos(up) * go, y: Math.cos(a) * Math.cos(up) * go, z: Math.sin(up) * go } };
  }

  // Clean: early drags it to leg and lifts it, late squares it up on the off side.
  const clean = Math.max(0, 1 - (m / 0.1) ** 1.4) * (1 - (gap / 0.05) * 0.35);
  const how = m < 0.022 && fit > 0.7 && gap < 0.03 ? 'middle' : m < 0.05 && fit > 0.35 ? 'good' : 'mistimed';
  if (shot.id === 'defend') {
    const a = (luck * 35 + e * 200) * side * D;
    const go = 3 + pace * 0.08 + 2 * r();
    return { ...base, how: how === 'middle' ? 'middle' : 'good', v: { x: Math.sin(a) * go, y: Math.cos(a) * go, z: -at.z * 2.2 } };
  }
  const drift = Math.max(-34, Math.min(34, e * 330));
  const a = (off + drift) * side * D;
  const use = shot.use ?? (shot.id === 'late' || shot.id === 'glance' ? 0.32 : 0.12);
  const speed = (shot.power * (0.72 + 0.28 * s.force) * (loft ? 1 : 0.74) + pace * use) * (0.3 + 0.7 * clean) * (0.55 + 0.45 * fit) * (loft && s.power === -1 ? CHIP : hit.speed) * (b.strong ?? 1);
  let up: number;
  if (loft) up = (shot.up ?? 31) + (e < 0 ? -e * 260 : -e * 210) + (1 - fit) * 14 * luck;
  else {
    const press = at.z > 0.5 ? -7 : -1.5;
    // Reaching for it early, or a shot it doesn't suit, lifts it.
    up = press + ((e < -0.022 ? (-e - 0.022) * 420 : 0) + (1 - fit) * 20 * Math.max(0, 0.35 + luck)) * (s.power === -1 ? 0.35 : 1);
  }
  up = Math.max(-28, Math.min(72, up));
  const c = Math.cos(up * D) * speed;
  return { ...base, how, v: { x: Math.sin(a) * c, y: Math.cos(a) * c, z: Math.sin(up * D) * speed } };
}

export type Out = 'bowled' | 'lbw' | 'caught' | 'caught behind' | 'run out' | 'stumped';

/** A ball that hit the pad, for the umpire and the replay. Margins are metres: above zero is hitting. */
export interface Pad { hits: number; high: number; pitched: 'leg' | 'line' | 'off'; }
/** What becomes of a ball the bat didn't touch. `played` is false when it was left alone; `room` is how much of the way the front leg covers. */
export function past(d: Delivery, side: Side, played: boolean, room = played ? 0.092 : 0.14): { out: Out | null; step: number; pad?: Pad } {
  const { at, bounces } = d.path;
  const end = stepAt(d, 0);
  const p = at[end];
  const hits = Math.abs(p.x) < STUMP.half + RADIUS && p.z < STUMP.height + RADIUS;
  const pad = stepAt(d, CREASE + 0.35);
  const q = at[pad];
  // The front leg stands about on leg and middle, further across when playing.
  const leg = -0.06 * side + (played ? 0.05 * side : 0);
  // Playing at it leaves a gap between bat and pad.
  const struck = Math.abs(q.x - leg) < room && q.z < 0.72;
  if (struck) {
    const pitchedLeg = bounces.length > 0 && bounces[0] < pad && at[bounces[0]].x * side < -STUMP.half;
    const land = bounces.length > 0 && bounces[0] < pad ? at[bounces[0]].x * side : 0;
    const room = STUMP.half + RADIUS;
    return { out: hits && !pitchedLeg ? 'lbw' : null, step: pad, pad: { hits: room - Math.abs(p.x), high: STUMP.height + RADIUS - p.z, pitched: pitchedLeg ? 'leg' : land > STUMP.half ? 'off' : 'line' } };
  }
  return { out: hits ? 'bowled' : null, step: end };
}
