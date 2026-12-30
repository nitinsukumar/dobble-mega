import { HALF_L, HALF_W, HZ, R, SERVICE, SURFACES, flight, launch, solve, type Flight, type SurfaceName, type Vec } from './physics.ts';
import { HEROES, opponent, partner, type Character, type Person } from './people.ts';
import { KINDS, powerOf, type Power, type Stats } from './powers.ts';

/** First to this many, by two. Serve changes after the first point, then every two. */
export const TO_WIN = 7;
export const MISSES = 3;
/** Steps either side of the ideal moment in which a swing still meets the ball, and how close counts as clean. */
export const WINDOW = 20;
const PERFECT = 7;
const GOOD = 13;
/** A swipe takes this long to bring the racket through, so the best swipe comes this long before the ball. */
export const LAG = 10;
/** Hands always go early: swiping too soon costs about half as much as swiping too late. */
const EARLY = 1.9;
/** The racket never meets the ball sooner than this before its ideal moment. */
const SOONEST = 9;
/** A fast ball leaves less room for error than a slow one. */
export const windowOf = (m: Match) => (m.phase === 'toss' ? WINDOW : Math.round(WINDOW * clamp(1.25 - (m.speed - 16) * 0.032, 0.7, 1.25)));
/** How far off balance, in metres, a player can be and still get a racket on it. */
const STRETCH = 1.15;
/** With a full star called up, a player can dash to almost anything. */
const DASH = 1.7;
const BASE_Y = 12.5;
const PAUSE = Math.round(HZ * 1.5);
/** Steps from the start of the toss to its top, and where the ball is then. */
export const TOSS_TOP = Math.round(HZ * 0.62);
const TOSS_FROM = 1.5;
const TOSS_HIGH = 2.85;

/** What a gesture asks for. */
export interface Swing {
  /** sideways over forwards: 0 is straight ahead, 1 is 45 degrees right */
  aim: number;
  /** 0 just over the net, 1 deep, more than 1 risks going long */
  depth: number;
  /** 0 to 1 */
  pace: number;
  /** -1 slice to 1 heavy topspin */
  spin: number;
  /** -1 to 1: bends the ball that way in the air */
  bend: number;
  /** a place picked on the court; `shot` then sets the pace and spin, and `ready` is how long you were set for it, 0 to 1 */
  to?: { x: number; y: number };
  shot?: Shot;
  ready?: number;
}

export type Shot = 'steady' | 'topspin' | 'power' | 'slice';
/** Pace in m/s, what being ready adds to it, spin in rad/s, and how wide a circle the ball may land in. */
const SHOTS: Record<Shot, { pace: number; more: number; top: number; wide: number; serve: number; serveTop: number }> = {
  steady: { pace: 27, more: 2, top: 160, wide: 0.9, serve: 35, serveTop: 180 },
  topspin: { pace: 29, more: 3, top: 300, wide: 0.72, serve: 33, serveTop: 300 },
  power: { pace: 33, more: 6, top: 100, wide: 1.5, serve: 46, serveTop: 70 },
  slice: { pace: 19, more: 2, top: -150, wide: 0.75, serve: 31, serveTop: -110 },
};

export type Seat = 0 | 1;
export type Timing = 'perfect' | 'good' | 'early' | 'late';
export interface Player {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** where they stand between shots */
  homeX: number;
  homeY: number;
  left: boolean;
  /** steps since the last swing, and which side it was on (+1 is the player's right) */
  swung: number;
  side: 1 | -1;
}
export interface Plan {
  /** the step of the flight at which to meet the ball */
  i: number;
  x: number;
  y: number;
  side: 1 | -1;
  ball: Vec;
}
export type Why = 'out' | 'net' | 'long' | 'wide' | 'winner' | 'ace' | 'double' | 'missed';
export type Event =
  | { type: 'hit'; seat: Seat; kmh: number; shot: string; timing: Timing; stretched: boolean; serve: boolean }
  | { type: 'power'; seat: Seat }
  | { type: 'bounce'; at: Vec; first: boolean }
  | { type: 'net'; over: boolean }
  | { type: 'fault' }
  | { type: 'point'; winner: Seat; why: Why; rally: number }
  | { type: 'over'; winner: Seat };

export interface Match {
  mode: 'match' | 'rally';
  them: Person;
  you: Character;
  /** each player's star, 0 to 1, and whether it is called up for the next shot */
  star: [number, number];
  armed: [boolean, boolean];
  /** the power shot now in the air */
  power: Power | null;
  surface: SurfaceName;
  score: [number, number];
  /** rally mode: shots landed, and misses so far */
  shots: number;
  missed: number;
  server: Seat;
  second: boolean;
  phase: 'ready' | 'toss' | 'rally' | 'pause' | 'over';
  /** steps in this phase */
  t: number;
  players: [Player, Player];
  ball: Vec;
  flight: Flight | null;
  /** steps into the flight */
  i: number;
  hitter: Seat;
  serving: boolean;
  /** shots so far this point */
  rally: number;
  longest: number;
  plan: Plan | null;
  pending: Swing | null;
  /** the step your swing will meet the ball, once you have swiped, and how well timed it was (-1 to 1) */
  contact: number | null;
  off: number;
  /** the opponent's chosen moment */
  theirs: number;
  /** the pace, in m/s, of the ball now in the air */
  speed: number;
  /** its topspin (negative for slice), rad/s */
  top: number;
  random: () => number;
  events: Event[];
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const dirOf = (seat: Seat): 1 | -1 => (seat === 0 ? 1 : -1);
const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);
const player = (y: number, left = false): Player => ({ x: 0, y, vx: 0, vy: 0, homeX: 0, homeY: y, left, swung: 999, side: 1 });

export function newMatch(opts: { mode?: 'match' | 'rally'; rung?: number; seed?: number; them?: Person; you?: Character } = {}): Match {
  const mode = opts.mode ?? 'match';
  const them = opts.them ?? (mode === 'rally' ? partner(0) : opponent(opts.rung ?? 0));
  const m: Match = {
    mode, them, you: opts.you ?? HEROES[0], star: [0, 0], armed: [false, false], power: null, surface: them.surface, score: [0, 0], shots: 0, missed: 0, server: mode === 'rally' ? 1 : 0, second: false,
    phase: 'ready', t: 0, players: [player(-BASE_Y), player(BASE_Y, them.left)], ball: { x: 0, y: 0, z: 1 }, flight: null, i: 0,
    hitter: 0, serving: false, rally: 0, longest: 0, plan: null, pending: null, contact: null, off: 0, theirs: 0, speed: 0, top: 0,
    random: mulberry(opts.seed ?? Math.floor(Math.random() * 2 ** 32)), events: [],
  };
  ready(m);
  return m;
}

/** +1 when the serve goes from the near player's right-hand side. */
export const serveSide = (m: Match): 1 | -1 => ((m.score[0] + m.score[1]) % 2 === 0 ? 1 : -1);

/** The service box the next serve must land in, as its centre. */
export const serveBox = (m: Match): { x: number; y: number } => {
  const d = dirOf(m.server);
  return { x: -serveSide(m) * d * (HALF_W / 2), y: d * (SERVICE / 2) };
};

function ready(m: Match) {
  m.phase = 'ready';
  m.t = 0;
  m.flight = null;
  m.plan = null;
  m.pending = null;
  m.contact = null;
  m.power = null;
  m.rally = 0;
  if (m.mode === 'rally') m.them = partner(m.shots);
  const s = serveSide(m) * dirOf(m.server);
  const a = m.players[m.server];
  const b = m.players[other(m.server)];
  a.homeX = m.mode === 'rally' ? 0 : s * 0.9;
  a.homeY = -dirOf(m.server) * (m.mode === 'rally' ? 11.2 : HALF_L + 0.25);
  b.homeX = m.mode === 'rally' ? 0 : -s * 2.9;
  b.homeY = dirOf(m.server) * (m.mode === 'rally' ? BASE_Y : BASE_Y + 0.5);
  hold(m);
}

function hold(m: Match) {
  const p = m.players[m.server];
  m.ball = { x: p.x + 0.35 * dirOf(m.server), y: p.y + 0.35 * dirOf(m.server), z: 1.1 };
}

/** Throw the ball up. The best moment to hit it is the top. */
export function toss(m: Match): boolean {
  if (m.phase !== 'ready' || m.t < HZ * 0.5) return false;
  m.phase = 'toss';
  m.t = 0;
  return true;
}

/** What to call a shot. */
function named(top: number, target: { y: number }, climb: number, volley: boolean, z: number): string {
  if (climb > 0.5) return 'Lob';
  if (volley && z > 1.9) return 'Smash';
  if (Math.abs(target.y) < 5) return 'Drop shot';
  if (volley) return 'Volley';
  if (top < -60) return 'Slice';
  if (top > 200) return 'Topspin';
  return 'Flat';
}

const statsOf = (m: Match): Stats => KINDS[m.you.kind];
const legsOf = (m: Match, seat: Seat): number =>
  (seat === 0 ? statsOf(m).legs : m.them.legs) * (m.armed[seat] ? DASH : 1) * (m.phase === 'rally' && m.hitter !== seat ? (m.power ? (m.power.legs ?? 0.82) : 1) : 1);

/** Call up a full star: until your next shot you dash, and that shot is your power shot. */
export function arm(m: Match): boolean {
  if (m.mode !== 'match' || m.star[0] < 1 || m.armed[0] || m.phase === 'over') return false;
  m.armed[0] = true;
  return true;
}

interface Strike {
  target: { x: number; y: number };
  pace: number;
  top: number;
  bend: number;
  /** -1 as early as possible, 0 perfect, 1 as late as possible */
  off: number;
  /** 0 balanced, 1 at full stretch */
  reach: number;
  stray?: { x: number; y: number };
  /** aimed at a target: ease off until it lands there, with `stray` holding all of the error */
  fit?: boolean;
}

/** The ball as it leaves the strings. */
function struck(m: Match, seat: Seat, s: Strike, contact: Vec, volley: boolean, serve: boolean) {
  const p = m.players[seat];
  // Strings can't get under a ball that is on the ground.
  const from = { ...contact, z: Math.max(0.12, contact.z) };
  const d = dirOf(seat);
  // Pace comes easiest between the knee and the shoulder, standing still.
  const awkward = serve ? Math.max(0, TOSS_HIGH - from.z) * 0.4 : Math.max(0, 0.55 - from.z) * 0.5 + (volley ? 0 : Math.max(0, from.z - 1.65) * 0.22);
  const late = Math.abs(s.off);
  let pace = s.pace * (1 - Math.min(0.35, awkward)) * (1 - 0.3 * s.reach) * (1 - 0.15 * late);
  // Some of the pace that came in goes back out.
  if (!serve && m.mode === 'match') pace += Math.max(0, m.speed - 22) * 0.12 * (1 - s.reach);
  const top = s.top * (1 - 0.35 * s.reach);
  pace *= 1 - 0.14 * Math.min(1, Math.abs(top) / 380);
  const target = { x: s.target.x + (s.stray?.x ?? 0), y: s.target.y + (s.stray?.y ?? 0) * d };
  let r = solve(from, target, pace, top);
  if (s.fit) {
    const far = Math.hypot(target.x - from.x, target.y - from.y);
    for (let n = 0; n < 14 && r.far > far + 0.3; n++) r = solve(from, target, (pace *= 0.93), top);
  }
  // Early drags the ball across the body, late pushes it out the other way. Both, and stretching, spoil the racket face.
  const right = p.side * d;
  const miss = s.fit ? 0 : Math.sign(s.off) * Math.max(0, late - PERFECT / WINDOW);
  const turn = right * miss * 0.15;
  const c = Math.cos(turn);
  const n = Math.sin(turn);
  // Turning towards the player's right (+x for the near player) is clockwise.
  const heading = { x: r.heading.x * c + r.heading.y * n, y: r.heading.y * c - r.heading.x * n };
  const climb = r.climb + (serve ? -0.022 * miss : 0.018 * miss) + (s.fit ? 0 : 0.035 * s.reach * s.reach);
  return { ball: launch(from, r.speed, climb, heading, top, s.bend * 170 * d), speed: r.speed, top, shot: serve ? 'Serve' : named(top, target, climb, volley, from.z) };
}

/** A power shot always lands where it was aimed, however much it swerves on the way. */
function unleash(m: Match, seat: Seat, s: Strike, p: Power, volley: boolean) {
  const base = SHOTS.power.pace + SHOTS.power.more;
  const deep = Math.abs(s.target.y) < 5 ? 7 : Math.abs(s.target.y);
  const want = { x: clamp(s.target.x, 0.5 - HALF_W, HALF_W - 0.5), y: dirOf(seat) * clamp(deep, 5, HALF_L - 0.9) };
  const curl = ((p.curl ?? 0) / 170) * (s.target.x < 0 ? -1 : 1);
  const shot: Strike = { ...s, target: { ...want }, pace: base * p.pace, top: p.top, bend: curl, off: 0, reach: 0, stray: undefined, fit: true };
  let hit = struck(m, seat, shot, m.ball, volley, false);
  for (let n = 0; n < 6; n++) {
    const f = flight(hit.ball, SURFACES[m.surface], 1);
    const at = f.at[f.bounces[0] ?? f.at.length - 1];
    if (Math.hypot(want.x - at.x, want.y - at.y) < 0.2 && !f.net) break;
    shot.target = { x: shot.target.x + (want.x - at.x) * 0.9, y: shot.target.y + (want.y - at.y) * 0.9 };
    if (f.net) shot.pace *= 0.9;
    hit = struck(m, seat, shot, m.ball, volley, false);
  }
  return { ...hit, shot: p.name };
}

function strike(m: Match, seat: Seat, s: Strike) {
  const p = m.players[seat];
  const serve = m.phase === 'toss';
  const volley = !serve && !!m.flight && (m.flight.bounces[0] ?? Infinity) > m.i;
  const late = Math.abs(s.off);
  const power = !serve && m.armed[seat] ? powerOf(seat === 0 ? m.you.power : m.them.power) : null;
  const off = Math.abs(s.off) * WINDOW;
  let hit: ReturnType<typeof struck>;
  if (power) {
    m.armed[seat] = false;
    m.star[seat] = 0;
    m.power = power;
    hit = unleash(m, seat, s, power, volley);
    m.events.push({ type: 'power', seat });
  } else {
    m.power = null;
    hit = struck(m, seat, s, m.ball, volley, serve);
    if (m.mode === 'match') {
      const fill = seat === 0 ? (off <= PERFECT ? 0.24 : off <= GOOD ? 0.15 : 0.08) * statsOf(m).fill : 0.13 * KINDS[m.them.kind].fill;
      m.star[seat] = Math.min(1, m.star[seat] + fill);
    }
  }
  const { ball, speed, top, shot } = hit;
  m.flight = flight(ball, SURFACES[m.surface], 3, undefined, power?.bounce);
  m.i = 0;
  m.hitter = seat;
  m.serving = serve;
  m.speed = speed;
  m.top = top;
  m.rally++;
  m.phase = 'rally';
  m.t = 0;
  m.pending = null;
  m.contact = null;
  p.swung = 0;
  const steps = late * WINDOW;
  const timing: Timing = steps <= PERFECT ? 'perfect' : steps <= GOOD ? 'good' : s.off < 0 ? 'early' : 'late';
  m.events.push({ type: 'hit', seat, kmh: Math.round(speed * 3.6), shot, timing, stretched: s.reach > 0.45, serve });
  // Between shots: back to the middle, but keep any ground gained at the net.
  const d = dirOf(seat);
  p.homeX = 0;
  if (serve) p.homeY = -d * BASE_Y;
  if (Math.abs(p.homeY) > 8) p.homeY = -d * BASE_Y;
  if (seat === 1) approach(m);
  // They call theirs up as soon as it is full.
  else if (m.mode === 'match' && m.star[1] >= 1) m.armed[1] = true;
  m.plan = planFor(m, other(seat));
  if (m.plan && seat === 0) m.theirs = m.plan.i + Math.round((m.random() - 0.5) * 8);
}

/** Where and when a player should meet the ball now in the air. Null if it isn't theirs to hit. */
function planFor(m: Match, seat: Seat): Plan | null {
  const f = m.flight!;
  const d = dirOf(seat);
  const p = m.players[seat];
  const [b1 = Infinity, b2 = f.at.length] = f.bounces;
  const legs = legsOf(m, seat);
  const react = seat === 0 ? 0.15 : m.them.react;
  let best: Plan | null = null;
  let bestCost = Infinity;
  for (let i = 12; i < b2 && i < f.at.length; i += 2) {
    const b = f.at[i];
    if (b.y * d > -0.25) continue;
    const volley = i < b1;
    if (volley && (m.serving || Math.abs(b.y) > 7.5 || b.z > 2.55)) continue;
    if (b.z < 0.12 || b.z > 2.6) continue;
    for (const side of [1, -1] as const) {
      const x = b.x - side * d * (side === (p.left ? -1 : 1) ? 0.95 : 0.84);
      const y = b.y - d * 0.38;
      const need = Math.hypot(x - p.x, y - p.y);
      const can = Math.max(0, i / HZ - react - 0.12) * legs;
      const short = Math.max(0, need - can);
      const backhand = side !== (p.left ? -1 : 1);
      const cost = short * 14 + Math.abs(b.z - (volley ? 1.3 : 1)) * 1.6 + need * 0.12 + (backhand ? 0.25 : 0) + (i / HZ) * 0.35 + Math.max(0, Math.abs(y) - 15) * 0.4;
      if (cost < bestCost) {
        bestCost = cost;
        best = { i, x, y, side, ball: b };
      }
    }
  }
  return best;
}

/** How far out of position a player is for the ball, 0 to 1, or more if it is out of reach. */
function reachOf(m: Match, seat: Seat): number {
  const p = m.players[seat];
  const plan = m.plan!;
  return Math.max(0, Math.hypot(plan.x - p.x, plan.y - p.y) - 0.25) / STRETCH;
}

/** Your swing: the racket comes through and meets the ball a moment later. */
export function swing(m: Match, s: Swing): boolean {
  if (m.phase === 'toss' && m.server === 0) {
    if (m.contact !== null) return false;
    m.pending = s;
    m.off = timed(m.t + LAG - TOSS_TOP, WINDOW);
    m.contact = m.t + LAG;
    return true;
  }
  if (m.phase !== 'rally' || m.hitter === 0 || !m.plan || m.contact !== null) return false;
  const w = windowOf(m);
  const late = m.i + LAG - m.plan.i;
  if (late > w + 4) return false;
  m.pending = s;
  m.off = timed(late, w);
  // A late swing is hurried; an early one waits for the ball.
  m.contact = late > SOONEST ? m.i + Math.max(3, LAG - (late - SOONEST)) : Math.max(m.i + LAG, m.plan.i - SOONEST);
  return true;
}

const timed = (steps: number, w: number) => clamp(steps < 0 ? steps / (w * EARLY) : steps / w, -1, 1);

function yourServe(m: Match, s: Swing) {
  strike(m, 0, serveOf(m, s));
}

function serveOf(m: Match, s: Swing): Strike {
  if (s.to) {
    const kind = SHOTS[s.shot ?? 'steady'];
    return { target: s.to, pace: kind.serve, top: kind.serveTop, bend: 0, off: m.off, reach: 0, fit: true, stray: strayOf(m.off, circle(m, s.to, s), 1, s.shot) };
  }
  const box = serveBox(m);
  return {
    target: { x: box.x + s.aim * 4.2, y: clamp(3.3 + 2.55 * s.depth, 3, 6.9) },
    pace: 23 + 27 * clamp(s.pace, 0, 1), top: serveSpin(s.spin), bend: s.bend, off: m.off, reach: 0,
  };
}

/** Short of this is a drop shot, cut so that it dies. */
const DROP = 4.6;
const placed = (m: Match, s: Swing & { to: { x: number; y: number } }, off: number, reach: number): Strike => {
  const { to } = s;
  const kind = SHOTS[s.shot ?? 'steady'];
  const them = m.players[1];
  const rest = { target: to, bend: 0, off, reach, fit: true, stray: strayOf(off, circle(m, to, s, reach), m.players[0].side, s.shot) };
  // Aimed over the head of someone at the net, it goes up as a lob.
  if (them.y < 6.5 && to.y > 7.5 && Math.abs(to.x - them.x) < 1.7) return { ...rest, pace: 14, top: 60 };
  if (to.y < DROP && s.shot !== 'power') return { ...rest, pace: 13, top: -130 };
  return { ...rest, pace: (kind.pace + kind.more * (s.ready ?? 1)) * statsOf(m).pace, top: kind.top };
};

/** Clean timing hits the middle of the circle. Early drags the ball across you, late pushes it the other way, and both float it long. */
function strayOf(off: number, wide: number, side: 1 | -1, shot?: Shot) {
  // Swinging hard asks for better timing.
  const clean = (shot === 'power' ? 4 : PERFECT) / WINDOW;
  const e = Math.max(0, Math.abs(off) - clean) / (1 - clean);
  return { x: Math.sign(off) * side * e * wide * 0.8, y: e * wide * 0.6 };
}

/** How far out of position you will be when the ball arrives, if you keep running. */
function reachSoon(m: Match): number {
  const p = m.players[0];
  const plan = m.plan!;
  const run = Math.max(0, (plan.i - m.i) / HZ - 0.12) * legsOf(m, 0);
  return clamp((Math.hypot(plan.x - p.x, plan.y - p.y) - run - 0.25) / STRETCH, 0, 1);
}

/** Radius of the circle a shot at this target will land in, whatever your timing. Hard shots, fast or awkward balls and stretching widen it; being ready early narrows it. */
export function circle(m: Match, to: { x: number; y: number }, s: { shot?: Shot; ready?: number }, reach?: number): number {
  const wide = SHOTS[s.shot ?? 'steady'].wide * statsOf(m).wide * (m.phase === 'rally' ? (m.power?.shake ?? 1) : 1);
  if (m.phase !== 'rally') return wide * 0.85;
  const near = to.y < DROP ? 0.85 : 1;
  const z = m.plan?.ball.z ?? 1;
  const awkward = Math.max(0, Math.abs(z - 1) - 0.4) * 0.35;
  return wide * near * (1.2 - 0.2 * (s.ready ?? 1)) * (1 + 1.1 * (reach ?? (m.plan ? reachSoon(m) : 0))) * (1 + Math.max(0, m.speed - 22) * 0.025 + awkward);
}

/** Where you may aim: just inside the lines, or inside the box you are serving to. */
export function aimAt(m: Match, x: number, y: number): { x: number; y: number } {
  if (m.server === 0 && m.phase !== 'rally') {
    const side = Math.sign(serveBox(m).x);
    return { x: side * clamp(x * side, 0.25, HALF_W - 0.25), y: clamp(y, 3.4, SERVICE - 0.3) };
  }
  return { x: clamp(x, 0.25 - HALF_W, HALF_W - 0.25), y: clamp(y, 2.4, HALF_L - 0.4) };
}

/** Where your shot is about to land, and whether that is out. */
export function landing(m: Match): { at: Vec; out: boolean; left: number } | null {
  const f = m.flight;
  if (!f || m.hitter !== 0 || f.bounces[0] === undefined || m.i > f.bounces[0] || (f.net && !f.net.over)) return null;
  const at = f.at[f.bounces[0]];
  let out = Math.abs(at.x) > HALF_W + R || at.y > HALF_L + R || at.y < 0;
  if (m.serving) out ||= at.y > SERVICE + R || at.x * Math.sign(serveBox(m).x) < -R;
  return { at, out, left: f.bounces[0] - m.i };
}

/** The path the ball will take if you hit it cleanly at this target. */
export function preview(m: Match, to: { x: number; y: number }, shot: Shot = 'steady'): Vec[] {
  const serve = m.server === 0 && m.phase !== 'rally';
  if (!serve && !m.plan) return [];
  const p = m.players[0];
  const contact = serve ? { x: p.x + 0.35, y: p.y + 0.35, z: TOSS_HIGH } : m.plan!.ball;
  const volley = !serve && m.plan!.i < (m.flight?.bounces[0] ?? Infinity);
  const want = { aim: 0, depth: 0, pace: 0, spin: 0, bend: 0, to, shot };
  const s = serve ? { ...serveOf(m, want), off: 0, stray: undefined } : placed(m, want, 0, 0);
  const f = flight(struck(m, 0, s, contact, volley, serve).ball, SURFACES[m.surface], 1);
  return f.at.slice(0, (f.bounces[0] ?? f.at.length - 1) + 1);
}

const serveSpin = (spin: number) => (spin > 0 ? 60 + 320 * Math.min(1, spin) : 60 + 220 * Math.max(-1, spin));
/** Any ordinary swing brushes up a little, as real ones do. */
const rallySpin = (spin: number) => (spin >= 0 ? 90 + 290 * Math.min(1, spin) : 240 * Math.max(-1, spin));

function yourShot(m: Match, s: Swing) {
  const plan = m.plan!;
  const reach = reachOf(m, 0);
  m.pending = null;
  m.contact = null;
  if (reach > 1) return;
  if (s.to) {
    m.players[0].side = plan.side;
    return strike(m, 0, placed(m, { ...s, to: s.to }, m.off, reach));
  }
  const raw = m.ball.x * 0.5 + s.aim * 5.2;
  // The last metre to the line is easier to hit than to hit past.
  const x = Math.abs(raw) > 3 ? Math.sign(raw) * (3 + (Math.abs(raw) - 3) * 0.45) : raw;
  m.players[0].side = plan.side;
  strike(m, 0, {
    target: { x, y: clamp(2.2 + 8.3 * s.depth, 1.8, 11.2) },
    pace: 17 + 25 * clamp(s.pace, 0, 1),
    top: rallySpin(s.spin), bend: s.bend, off: m.off, reach,
  });
}

/** Between shots you choose where to stand. */
export function stand(m: Match, dx: number, dy: number) {
  const p = m.players[0];
  p.homeX = clamp(p.homeX + dx, -5.5, 5.5);
  p.homeY = clamp(p.homeY + dy, -14.5, -2.4);
}

/** True while the ball is on its way to you: a swipe is a shot. Otherwise a drag moves you. */
export const yours = (m: Match): boolean => (m.phase === 'rally' && m.hitter === 1) || (m.server === 0 && (m.phase === 'ready' || m.phase === 'toss'));

const gauss = (r: () => number) => (r() + r() + r() + r() - 2) * 1.73;

function approach(m: Match) {
  const p = m.players[1];
  if (m.them.net && m.random() < m.them.net && !(m.serving && m.them.serve < 30)) p.homeY = 3.6;
}

function theirShot(m: Match) {
  const { them, random } = m;
  const p = m.players[1];
  const you = m.players[0];
  const reach = reachOf(m, 1);
  if (reach > 1) return;
  p.side = m.plan!.side;
  const spread = HALF_W * them.wide;
  let x = (random() * 2 - 1) * spread;
  // A soft ball to a balanced player is an invitation: they step in and go for the open court.
  const gift = m.mode === 'match' && !m.serving && reach < 0.15 && m.speed < 32 && m.top > -60 && Math.abs(m.ball.x) < 2.2;
  // Hunters aim away from you.
  if (random() < them.hunt * (gift ? 1.6 : 1)) x = (you.x > 0.3 ? -1 : you.x < -0.3 ? 1 : random() < 0.5 ? 1 : -1) * spread * (0.8 + random() * 0.2);
  let y = 5.5 + 5.4 * them.deep * (0.8 + random() * 0.3);
  let pace = them.pace * (0.92 + random() * 0.16) * (gift ? 1 + 0.16 * them.hunt : 1);
  let top = them.spin * (0.85 + random() * 0.3);
  const roll = random();
  const atNet = you.y > -7;
  if (roll < (them.drop ?? 0) && you.y < -11 && reach < 0.4 && p.y < 13.5) {
    y = 2.6;
    pace = 11;
    top = -150;
  } else if (random() < (atNet ? 0.45 : (them.lob ?? 0)) || (reach > 0.6 && random() < 0.6)) {
    y = 9.8;
    pace = 13;
    top = 60;
  }
  if (reach > 0.4) {
    pace *= 0.85;
    x *= 0.6;
  }
  // Pace, spin, awkward heights and stretching make them miss, just as they do you.
  const trouble = m.mode === 'rally' ? 0 : 2.6 * reach + Math.max(0, m.speed - 25) * 0.09 + Math.abs(m.ball.z - 1) * 0.5 + clamp(m.rally - 6, 0, 40) * 0.08;
  const stray = them.stray * (1 + trouble) * (m.power?.shake ?? 1);
  if (m.mode === 'match' && m.star[1] >= 1) m.armed[1] = true;
  strike(m, 1, { target: { x, y: -y }, pace, top, bend: 0, off: 0, reach, stray: { x: gauss(random) * stray * 0.8, y: gauss(random) * stray } });
}

function theirServe(m: Match) {
  const { them, random } = m;
  const box = serveBox(m);
  if (m.mode === 'rally') {
    m.players[1].side = 1;
    return strike(m, 1, { target: { x: (random() - 0.5) * 2, y: -7.5 }, pace: 16, top: 80, bend: 0, off: 0, reach: 0 });
  }
  const pace = them.serve * (m.second ? 0.8 : 1);
  const stray = them.stray * (m.second ? 0.45 : 0.9);
  strike(m, 1, {
    target: { x: box.x + (random() * 2 - 1) * 1.5 * them.wide, y: -5.3 }, pace, top: them.spin < 0 ? -80 : m.second ? 230 : 110, bend: 0, off: 0, reach: 0,
    stray: { x: gauss(random) * stray * 0.6, y: gauss(random) * stray * 0.7 },
  });
}

function run(m: Match, seat: Seat) {
  const p = m.players[seat];
  const chasing = m.phase === 'rally' && m.hitter !== seat && m.plan;
  const them = seat === 1;
  let [tx, ty] = [p.homeX, p.homeY];
  if (chasing && m.i > (them ? m.them.react : 0.15) * HZ) [tx, ty] = [m.plan!.x, m.plan!.y];
  // Follow through before moving off.
  const top = legsOf(m, seat) * (p.swung < HZ * 0.18 ? 0.25 : 1) * (chasing ? 1 : 0.85);
  const dx = tx - p.x;
  const dy = ty - p.y;
  const far = Math.hypot(dx, dy);
  const want = Math.min(top, far * 9);
  const wx = far > 0.01 ? (dx / far) * want : 0;
  const wy = far > 0.01 ? (dy / far) * want : 0;
  const ax = wx - p.vx;
  const ay = wy - p.vy;
  const a = Math.hypot(ax, ay);
  const grip = 34 / HZ;
  const k = a > grip ? grip / a : 1;
  p.vx += ax * k;
  p.vy += ay * k;
  p.x += p.vx / HZ;
  p.y += p.vy / HZ;
  p.swung++;
}

function point(m: Match, winner: Seat, why: Why) {
  m.longest = Math.max(m.longest, m.rally);
  m.phase = 'pause';
  m.t = 0;
  m.second = false;
  m.pending = null;
  m.contact = null;
  m.score[winner]++;
  if (m.mode === 'rally' && winner === 1) m.missed++;
  m.events.push({ type: 'point', winner, why, rally: m.rally });
}

function done(m: Match): boolean {
  if (m.mode === 'rally') return m.missed >= MISSES;
  const [a, b] = m.score;
  return Math.max(a, b) >= TO_WIN && Math.abs(a - b) >= 2;
}

const within = (p: Vec) => Math.abs(p.x) <= HALF_W + R && Math.abs(p.y) <= HALF_L + R;

/** One step of 1/120 s. Returns what happened. */
export function step(m: Match): Event[] {
  m.events = [];
  m.t++;
  if (m.phase === 'over') return m.events;
  run(m, 0);
  run(m, 1);

  if (m.phase === 'ready') {
    hold(m);
    if (m.server === 1 && m.t > HZ * 1.1) toss(m);
  } else if (m.phase === 'toss') {
    const s = m.t / TOSS_TOP;
    const p = m.players[m.server];
    const d = dirOf(m.server);
    if (m.mode === 'rally') {
      m.ball = { x: p.x + 0.7 * d, y: p.y + 0.4 * d, z: 1.1 };
      if (m.t > 20) theirServe(m);
    } else {
      m.ball = { x: p.x + 0.35 * d, y: p.y + 0.35 * d, z: TOSS_HIGH - (TOSS_HIGH - TOSS_FROM) * (s - 1) ** 2 };
      if (m.server === 0 && m.pending && m.contact !== null && m.t >= m.contact) yourServe(m, m.pending);
      else if (m.server === 1 && m.t >= TOSS_TOP) theirServe(m);
      // Let it drop and you may throw it again.
      else if (m.t > TOSS_TOP * 1.95) {
        m.phase = 'ready';
        m.t = Math.round(HZ * 0.4);
      }
    }
  } else if (m.phase === 'pause') {
    if (m.flight && m.i < m.flight.at.length - 1) m.ball = m.flight.at[++m.i];
    if (m.t > PAUSE) {
      if (done(m)) {
        m.phase = 'over';
        const winner: Seat = m.mode === 'rally' ? 0 : m.score[0] > m.score[1] ? 0 : 1;
        m.events.push({ type: 'over', winner });
      } else {
        if (m.mode === 'match') m.server = Math.floor((m.score[0] + m.score[1] + 1) / 2) % 2 === 0 ? 0 : 1;
        ready(m);
      }
    }
  } else if (m.phase === 'rally') {
    const f = m.flight!;
    m.i++;
    if (m.i >= f.at.length) {
      point(m, m.hitter, 'winner');
      return m.events;
    }
    m.ball = f.at[m.i];
    if (f.net?.i === m.i) m.events.push({ type: 'net', over: f.net.over });
    if (m.i === f.bounces[0]) {
      m.events.push({ type: 'bounce', at: m.ball, first: true });
      judge(m);
      if (m.phase !== 'rally') return m.events;
    } else if (m.i === f.bounces[1]) {
      m.events.push({ type: 'bounce', at: m.ball, first: false });
      point(m, m.hitter, m.serving && m.mode === 'match' ? 'ace' : m.hitter === 1 && m.plan && reachOf(m, 0) <= 1 ? 'missed' : 'winner');
      return m.events;
    }
    if (m.plan) {
      if (m.hitter === 1) {
        if (m.pending && m.contact !== null && m.i >= m.contact) yourShot(m, m.pending);
      } else if (m.i === m.theirs && !letGo(m)) theirShot(m);
    }
  }
  return m.events;
}

/** They leave a ball that is clearly going out. */
function letGo(m: Match): boolean {
  const f = m.flight!;
  const b = f.bounces[0];
  if (b === undefined || b < m.i) return false;
  const p = f.at[b];
  return Math.abs(p.x) > HALF_W + 0.3 || Math.abs(p.y) > HALF_L + 0.4;
}

function judge(m: Match) {
  const p = m.ball;
  const d = dirOf(m.hitter);
  const lost = other(m.hitter);
  const mine = p.y * d < 0;
  if (m.serving && m.mode === 'match') {
    const box = serveBox(m);
    const good = !mine && Math.abs(p.y) <= SERVICE + R && Math.abs(p.x) <= HALF_W + R && p.x * Math.sign(box.x) >= -R;
    if (good) return;
    if (m.second) return point(m, lost, 'double');
    m.second = true;
    m.events.push({ type: 'fault' });
    ready(m);
    return;
  }
  if (mine) return point(m, lost, 'net');
  if (!within(p)) return point(m, lost, Math.abs(p.x) > HALF_W + R ? 'wide' : 'long');
  if (m.mode === 'rally' && m.hitter === 0) {
    m.shots++;
    m.them = partner(m.shots);
  }
}
