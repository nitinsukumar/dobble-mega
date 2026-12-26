import { shuffle } from './rng.ts';

/**
 * Excuse Me: cross a busy station without bumping into anyone. Every crossing you
 * finish is recorded and joins the crowd, walking back and forth for the rest of the run.
 * There is no clock: a bump costs a life, and the third one ends it.
 * Fixed 60 Hz steps, no DOM: the page draws it and tests play it.
 */
export const W = 360;
export const H = 640;
/** the platform edges; between them is the hall where people can bump */
export const TOP = 84;
export const BOT = H - 84;
export const R = 10;
export const HZ = 60;
export const SPEED = 250;
export const GATE_HALF = 30;
/** two people touch when their centres are this close */
const TOUCH = R * 2 - 3;
const CLOSE = R * 2 + 5;
/** the walkers every run starts with: friends first, then station characters */
export const STARTERS = 4;
export const LIVES = 3;

export type Pt = [number, number];
export type Prop = 'chai' | 'phone' | 'suitcase' | 'backpack' | 'bat' | 'call' | 'bags' | 'map';

export interface Walker {
  name: string;
  kind: 'character' | 'friend' | 'you';
  /** friend: whose walk it is */
  userId?: number;
  prop?: Prop;
  /** who walked it: seat 0 or 1 in a two-player game */
  seat?: number;
  /** you: which crossing it was */
  crossing?: number;
  color: string;
  path: Pt[];
  t: number;
  x: number;
  y: number;
  angle: number;
  /** last crossing this walker gave a "Phew!" on */
  near: number;
}

export type Event = { type: 'phew'; x: number; y: number } | { type: 'crossed'; score: number } | { type: 'bump'; x: number; y: number; by: string } | { type: 'over' };

export interface Run {
  two: boolean;
  seat: number;
  score: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  angle: number;
  up: boolean;
  gateX: number;
  /** lives left for each seat; solo only uses the first */
  lives: [number, number];
  /** the player has moved since this crossing began */
  going: boolean;
  rec: Pt[];
  crowd: Walker[];
  /** the last finished crossing: what friends will meet */
  lastWalk: Pt[] | null;
  over: { by: Walker } | null;
  random: () => number;
}

export const SEAT_COLORS = ['#e4352b', '#7a3cc2'];
const FRIEND_COLORS = ['#2374c6', '#2f8a4e', '#c2408f', '#a8650b'];

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const inX = (x: number) => clamp(x, R, W - R);

/** Station regulars. Each has their own way of walking; a run picks from them at random. */
export const CHARACTERS: { name: string; prop: Prop; color: string; habit: string; walk: (random: () => number) => Pt[] }[] = [
  { name: 'Chai Uncle', prop: 'chai', color: '#b4641c', habit: 'Slow and straight. Won’t spill a drop.', walk: (r) => line(r, 340, () => 0) },
  {
    name: 'Selfie Didi', prop: 'phone', color: '#c2408f', habit: 'Stops halfway for a photo.',
    walk: (r) => {
      const p = line(r, 230, (t) => Math.sin(t * 6.3) * 22);
      const stop = 80 + Math.floor(r() * 70);
      return [...p.slice(0, stop), ...Array.from({ length: 55 }, () => [...p[stop]] as Pt), ...p.slice(stop)];
    },
  },
  { name: 'Late Raju', prop: 'backpack', color: '#23705a', habit: 'Always running, never straight.', walk: (r) => line(r, 165, (t) => Math.sin(t * 15) * 26) },
  { name: 'Suitcase Aunty', prop: 'suitcase', color: '#4a4fa3', habit: 'Takes the scenic route.', walk: (r) => line(r, 330, (t) => Math.sin(t * Math.PI) * 95) },
  {
    name: 'Cricket Chintu', prop: 'bat', color: '#1f7fb8', habit: 'Runs, stops, then runs back for a second.',
    walk: (r) => {
      const p = line(r, 170, () => 0);
      const wait = (i: number) => Array.from({ length: 35 }, () => [...p[i]] as Pt);
      return [...p.slice(0, 110), ...wait(110), ...p.slice(50, 110).reverse(), ...wait(50), ...p.slice(50)];
    },
  },
  {
    name: 'Phone Call Bhaiya', prop: 'call', color: '#7b5a2e', habit: 'Wanders in loops, not looking.',
    walk: (r) => {
      const turn = r() < 0.5 ? -1 : 1;
      return line(r, 420, () => 0).map(([x, y], i) => {
        const t = i / 420;
        const wide = 34 * Math.sin(t * Math.PI);
        return [inX(x + turn * wide * Math.cos(t * 25)), clamp(y + wide * Math.sin(t * 25), TOP, BOT)];
      });
    },
  },
  { name: 'Coolie Kaka', prop: 'bags', color: '#b3261e', habit: 'Fast and dead straight. Move!', walk: (r) => line(r, 145, () => 0) },
  {
    name: 'Lost Tourist', prop: 'map', color: '#5b7d2a', habit: 'Keeps changing direction.',
    walk: (r) => {
      const stops = Array.from({ length: 6 }, () => 50 + r() * (W - 100));
      return Array.from({ length: 351 }, (_, i) => {
        const at = Math.min(4.9999, (i / 350) * 5);
        const leg = Math.floor(at);
        return [stops[leg] + (stops[leg + 1] - stops[leg]) * (at - leg), BOT + ((TOP - BOT) * i) / 350];
      });
    },
  },
];

function line(random: () => number, n: number, sway: (t: number) => number): Pt[] {
  const a = 60 + random() * (W - 120);
  const b = 60 + random() * (W - 120);
  const side = random() < 0.5 ? -1 : 1;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [inX(a + (b - a) * t + side * sway(t)), BOT + (TOP - BOT) * t];
  });
}

export interface FriendWalk {
  userId: number;
  name: string;
  path: number[];
}

function walker(w: Pick<Walker, 'name' | 'kind' | 'color' | 'path' | 't'> & Partial<Walker>): Walker {
  const p = spot(w.path, w.t);
  return { x: p[0], y: p[1], angle: 0, near: 0, ...w };
}

/** Along the path and back again, so nobody ever teleports. */
function spot(path: Pt[], t: number): Pt {
  const n = path.length - 1;
  const k = t % (2 * n);
  return path[k <= n ? k : 2 * n - k];
}

export function newRun(opts: { two?: boolean; friends?: FriendWalk[]; random?: () => number } = {}): Run {
  const random = opts.random ?? Math.random;
  const crowd: Walker[] = (opts.friends ?? []).slice(0, STARTERS).map((f, i) => {
    const path = unpack(f.path);
    return walker({ name: f.name, kind: 'friend', userId: f.userId, color: FRIEND_COLORS[i], path, t: Math.floor(random() * path.length * 2) });
  });
  for (const c of shuffle(CHARACTERS, random).slice(0, STARTERS - crowd.length)) {
    const path = c.walk(random);
    crowd.push(walker({ name: c.name, kind: 'character', prop: c.prop, color: c.color, path, t: Math.floor(random() * path.length * 2) }));
  }
  const run: Run = {
    two: !!opts.two, seat: 0, score: 0, x: W / 2, y: H - 42, tx: W / 2, ty: H - 42, angle: -Math.PI / 2, up: true, gateX: 0,
    lives: [LIVES, LIVES], going: false, rec: [], crowd, lastWalk: null, over: null, random,
  };
  moveGate(run);
  return run;
}

function moveGate(run: Run) {
  do run.gateX = 45 + run.random() * (W - 90);
  while (Math.abs(run.gateX - run.x) < 70);
}

/** Where the player wants to be; they walk there at most SPEED. */
export function aim(run: Run, x: number, y: number) {
  if (run.over) return;
  run.going = true;
  run.tx = inX(x);
  run.ty = clamp(y, 30, H - 30);
}

/** One 1/60 s step. */
export function step(run: Run): Event[] {
  if (run.over) return [];
  const events: Event[] = [];
  for (const w of run.crowd) {
    const ox = w.x;
    const oy = w.y;
    w.t++;
    [w.x, w.y] = spot(w.path, w.t);
    if (w.x !== ox || w.y !== oy) w.angle = Math.atan2(w.y - oy, w.x - ox);
  }
  const [px, py] = [run.x, run.y];
  const dx = run.tx - run.x;
  const dy = run.ty - run.y;
  const d = Math.hypot(dx, dy);
  if (d > 0.5) {
    run.angle = Math.atan2(dy, dx);
    const k = Math.min(1, SPEED / HZ / d);
    run.x += dx * k;
    run.y += dy * k;
  }
  // The far platform is closed except at the open gate.
  if (Math.abs(run.x - run.gateX) >= GATE_HALF) run.y = run.up ? Math.max(TOP + R, run.y) : Math.min(BOT - R, run.y);
  if (run.y > TOP && run.y < BOT) {
    // Waiting isn't recorded, so nobody in the crowd ever stands still.
    if (Math.hypot(run.x - px, run.y - py) > 0.3) run.rec.push([run.x, run.y]);
    for (const w of run.crowd) {
      const gap = Math.hypot(w.x - run.x, w.y - run.y);
      if (gap < TOUCH) {
        if (--run.lives[run.seat] <= 0) {
          run.over = { by: w };
          return [{ type: 'over' }];
        }
        events.push({ type: 'bump', x: (w.x + run.x) / 2, y: (w.y + run.y) / 2, by: w.name });
        toPlatform(run);
        return events;
      }
      if (gap < CLOSE && w.near <= run.score) {
        w.near = run.score + 1;
        events.push({ type: 'phew', x: run.x, y: run.y });
      }
    }
  } else if (run.up ? run.y <= TOP : run.y >= BOT) {
    crossed(run);
    events.push({ type: 'crossed', score: run.score });
  }
  return events;
}

/** Back to the platform this crossing starts from. */
function toPlatform(run: Run) {
  run.y = run.up ? H - 42 : 42;
  run.tx = run.x;
  run.ty = run.y;
  run.rec = [];
  run.going = false;
}

function crossed(run: Run) {
  run.score++;
  if (run.rec.length > 5) {
    run.lastWalk = run.rec;
    run.crowd.push(
      walker({
        name: run.two ? `Player ${run.seat + 1}` : 'You', kind: 'you', seat: run.seat, crossing: run.score, color: SEAT_COLORS[run.seat],
        path: run.rec, t: run.rec.length - 1,
      }),
    );
  }
  run.up = !run.up;
  toPlatform(run);
  if (run.two) run.seat ^= 1;
  moveGate(run);
}

// ---------- walks shared with friends ----------

/** Saved walks keep every third step, in whole units: x, y, x, y… */
const EVERY = 3;
/** Longer walks still count, but aren't shared. */
const MAX_POINTS = (30 * HZ) / EVERY + 3;

export function pack(path: Pt[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < path.length; i += EVERY) out.push(Math.round(path[i][0]), Math.round(path[i][1]));
  const last = path[path.length - 1];
  if ((path.length - 1) % EVERY) out.push(Math.round(last[0]), Math.round(last[1]));
  return out;
}

export function unpack(flat: number[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 3 < flat.length; i += 2)
    for (let k = 0; k < EVERY; k++) {
      const t = k / EVERY;
      out.push([flat[i] + (flat[i + 2] - flat[i]) * t, flat[i + 1] + (flat[i + 3] - flat[i + 1]) * t]);
    }
  out.push([flat[flat.length - 2], flat[flat.length - 1]]);
  return out;
}

/** A walk someone could really have made: across the hall, edge to edge, at walking speed. */
export function validWalk(raw: unknown): raw is number[] {
  if (!Array.isArray(raw) || raw.length % 2 || raw.length < 40 || raw.length > MAX_POINTS * 2) return false;
  if (!raw.every((n) => Number.isInteger(n))) return false;
  const far = (SPEED / HZ) * EVERY + 2;
  for (let i = 0; i < raw.length; i += 2) {
    if (raw[i] < R - 1 || raw[i] > W - R + 1 || raw[i + 1] < TOP - 1 || raw[i + 1] > BOT + 1) return false;
    if (i && Math.hypot(raw[i] - raw[i - 2], raw[i + 1] - raw[i - 1]) > far) return false;
  }
  const a = raw[1];
  const b = raw[raw.length - 1];
  return Math.min(a, b) < TOP + 15 && Math.max(a, b) > BOT - 15;
}

/** What /excuse/api/station answers. */
export interface Station {
  friends: FriendWalk[];
  best: { userId: number; name: string; score: number }[];
  /** how many times your saved walks have stopped someone */
  stopped: number;
}
