import { PITCH, aimAt, type Move, type Path, type Surface, type V } from './flight.ts';

export type Rng = () => number;

export type Style = 'fast' | 'swing' | 'offspin' | 'legspin';
export type Ball = 'stock' | 'outswing' | 'inswing' | 'cutter' | 'slower' | 'bouncer' | 'yorker' | 'offbreak' | 'legbreak' | 'googly' | 'topspin' | 'arm';

/** For a right-arm bowler to a right-hander: swing and turn above zero go towards the slips. */
interface Recipe { name: string; pace: number; move: Partial<Move>; length?: [number, number]; line?: [number, number] }
export const BALLS: Record<Ball, Recipe> = {
  stock: { name: 'Seam up', pace: 1, move: { turn: 0.008 } },
  outswing: { name: 'Outswinger', pace: 0.96, move: { swing: 4.2 }, length: [4.5, 7], line: [-0.02, 0.24] },
  inswing: { name: 'Inswinger', pace: 0.96, move: { swing: -4.2 }, length: [3.5, 6.5], line: [0.16, 0.5] },
  cutter: { name: 'Off cutter', pace: 0.92, move: { turn: -0.045 }, length: [5.5, 7.5], line: [0.15, 0.45] },
  slower: { name: 'Slower ball', pace: 0.78, move: { turn: -0.03, dip: 1.6 }, length: [3.5, 7] },
  bouncer: { name: 'Bouncer', pace: 1.02, move: { kick: 1.06 }, length: [9.5, 11.5], line: [-0.15, 0.2] },
  yorker: { name: 'Yorker', pace: 1.02, move: {}, length: [1, 1.9], line: [-0.1, 0.12] },
  offbreak: { name: 'Off break', pace: 1, move: { turn: -0.075, swing: 0.8, dip: 1.4, kick: 1.08 }, line: [0.15, 0.5] },
  legbreak: { name: 'Leg break', pace: 0.96, move: { turn: 0.085, swing: -1, dip: 1.6, kick: 1.05 }, line: [-0.2, 0.15] },
  googly: { name: 'Googly', pace: 0.95, move: { turn: -0.07, dip: 1.6, kick: 1.1 }, line: [0.15, 0.5] },
  topspin: { name: 'Top spinner', pace: 0.98, move: { dip: 3, kick: 1.3 }, line: [-0.05, 0.2] },
  arm: { name: 'Arm ball', pace: 1.08, move: { swing: 1.6, skid: 1.06, kick: 0.9 }, line: [-0.05, 0.2] },
};

export interface Bowler {
  id: Style;
  name: string;
  about: string;
  spin: boolean;
  /** km/h at each level */
  kmh: [number, number, number];
  length: [number, number];
  release: V;
  /** -1 bowls with the left arm: everything below is given for the right, and mirrored */
  arm?: 1 | -1;
  /** what he bowls, and how often, at each level */
  mix: [Partial<Record<Ball, number>>, Partial<Record<Ball, number>>, Partial<Record<Ball, number>>];
}
const hand = (x: number, z: number, y = PITCH - 1.35): V => ({ x, y, z });
export const BOWLERS: Record<Style, Bowler> = {
  fast: {
    id: 'fast', name: 'Fast', about: 'Quick and straight, with a bouncer waiting.', spin: false, kmh: [118, 134, 147], length: [5.5, 8.5], release: hand(0.55, 2.2),
    mix: [{ stock: 1 }, { stock: 5, bouncer: 1.5, cutter: 1, yorker: 0.7 }, { stock: 4, bouncer: 2, cutter: 2, yorker: 1.6, slower: 1 }],
  },
  swing: {
    id: 'swing', name: 'Swing', about: 'Full and curling, both ways.', spin: false, kmh: [108, 122, 134], length: [4, 7], release: hand(0.5, 2.12),
    mix: [{ outswing: 1, stock: 1 }, { outswing: 4, inswing: 2, stock: 1 }, { outswing: 4, inswing: 3.5, slower: 0.8, yorker: 0.7 }],
  },
  offspin: {
    id: 'offspin', name: 'Off spin', about: 'Loops up and turns in to a right-hander.', spin: true, kmh: [72, 80, 87], length: [3.4, 5.6], release: hand(0.45, 2.1),
    mix: [{ offbreak: 1 }, { offbreak: 5, arm: 1.2 }, { offbreak: 4, arm: 2, topspin: 1.4 }],
  },
  legspin: {
    id: 'legspin', name: 'Leg spin', about: 'Turns away. Watch the wrist for the googly.', spin: true, kmh: [70, 78, 85], length: [3.4, 5.6], release: hand(0.5, 2.1),
    mix: [{ legbreak: 1 }, { legbreak: 5, googly: 1.2 }, { legbreak: 4, googly: 2.4, topspin: 1.4 }],
  },
};

export interface Delivery {
  ball: Ball;
  bowler: Bowler;
  kmh: number;
  path: Path;
  /** where it was meant to pitch, and does */
  pitch: { x: number; y: number };
  /** how sharply it changed line off the pitch: metres across for each metre on */
  turned: number;
  /** how far the air moved it sideways before it landed, metres */
  swung: number;
}

const between = (r: Rng, [a, b]: readonly [number, number]) => a + (b - a) * r();

function choose(r: Rng, mix: Partial<Record<Ball, number>>): Ball {
  const all = Object.entries(mix) as [Ball, number][];
  let n = r() * all.reduce((s, [, w]) => s + w, 0);
  for (const [b, w] of all) if ((n -= w) <= 0) return b;
  return all[0][0];
}

/** Between the values for each level: 1.5 is halfway from the second to the third. */
export const between3 = (v: readonly number[], level: number): number => {
  const k = Math.max(0, Math.min(2, level));
  const i = Math.min(1, Math.floor(k));
  return v[i] + (v[i + 1] - v[i]) * (k - i);
};
/** One ball from a bowler. `level` 0 to 2, and anything between; `side` is -1 for a left-handed batter. */
export function bowl(r: Rng, bowler: Bowler, level: number, surface: Surface, facing: 1 | -1, only?: Ball): Delivery {
  // A left-armer to a right-hander is a right-armer to a left-hander in a mirror.
  const side = (facing * (bowler.arm ?? 1)) as 1 | -1;
  let ball = only ?? choose(r, bowler.mix[Math.round(Math.max(0, Math.min(2, level)))]);
  // A swing bowler's usual ball is the one that leaves the bat, whichever hand that is.
  if (!only && side === -1) ball = ball === 'outswing' ? 'inswing' : ball === 'inswing' ? 'outswing' : ball;
  const b = BALLS[ball];
  // Lines are given from a right-hander's off stump side; to a left-hander the bowler shifts across.
  const loose = between3([1, 0.6, 0.35], level);
  const wild = () => (r() + r() + r() - 1.5) * 0.36 * loose;
  // What leaves a right-hander comes in to a left-hander, so the line swaps too: balls going away start at the stumps.
  const moves = !!(b.move.turn || b.move.swing) && ball !== 'stock';
  const usual = b.line ?? [-0.05, 0.35];
  const line = between(r, side === -1 && moves ? [0.3 - usual[1], 0.3 - usual[0]] : usual) * side;
  const to = { x: line + wild() * 0.8, y: Math.max(0.6, between(r, b.length ?? bowler.length) + wild() * 3) };
  const kmh = (between3(bowler.kmh, level) * b.pace + (r() - 0.5) * 5);
  const move: Move = { swing: 0, turn: 0, dip: 0, kick: 1, skid: 1, ...b.move };
  const vary = 0.75 + r() * 0.5;
  move.swing *= vary;
  move.turn *= vary;
  if (ball === 'stock') move.turn *= r() < 0.5 ? -1 : 1;
  return send(r, bowler, ball, to, kmh, move, surface);
}

function send(r: Rng, bowler: Bowler, ball: Ball, to: { x: number; y: number }, kmh: number, move: Move, surface: Surface): Delivery {
  const arm = bowler.arm ?? 1;
  move.swing *= arm * (bowler.spin ? 1 : surface.swing ?? 1);
  move.turn *= arm;
  to = { x: to.x * arm, y: to.y };
  if (surface.uneven) move.kick *= 1 + (r() + r() - 1) * 0.3 * surface.uneven;
  const release = { ...bowler.release, x: bowler.release.x * arm };
  const path = aimAt(release, to, kmh / 3.6, move, surface);
  const i = path.bounces[0];
  let turned = 0;
  let swung = 0;
  if (i !== undefined && i > 1) {
    const v0 = path.v[0];
    swung = path.at[i].x - (release.x + (v0.x / -v0.y) * (release.y - path.at[i].y));
    const [a, c] = [path.v[i - 1], path.v[Math.min(i + 1, path.v.length - 1)]];
    turned = c.x / -c.y - a.x / -a.y;
  }
  return { ball, bowler, kmh, path, pitch: i === undefined ? to : { x: path.at[i].x, y: path.at[i].y }, turned, swung };
}

/** What the fingers do as the ball leaves: a flick to one side as the bowler sees it, up or down, or nothing. */
export type Fingers = 'left' | 'right' | 'up' | 'down' | null;
/** What each flick bowls. Seen from behind the bowler, left is towards a right-hander's slips. */
export const GRIPS: Record<Style, Record<'left' | 'right' | 'up' | 'down' | 'none', Ball>> = {
  fast: { none: 'stock', left: 'outswing', right: 'cutter', up: 'bouncer', down: 'slower' },
  swing: { none: 'stock', left: 'outswing', right: 'inswing', up: 'bouncer', down: 'slower' },
  offspin: { none: 'offbreak', right: 'offbreak', left: 'arm', up: 'topspin', down: 'offbreak' },
  legspin: { none: 'legbreak', left: 'legbreak', right: 'googly', up: 'topspin', down: 'legbreak' },
};
/** Balls that have to be learnt, in a career: the skill, and how much of it. */
export const LEARNT: Partial<Record<Ball, { skill: string; at: number }>> = {
  topspin: { skill: 'length', at: 0.1 }, cutter: { skill: 'swing', at: 0.1 }, googly: { skill: 'fool', at: 0.12 },
};
/** Is this one still beyond someone with these skills? People outside a career can bowl everything. */
export const beyond = (ball: Ball, skills?: Record<string, number>): boolean => { const l = LEARNT[ball]; return !!l && !!skills && skills[l.skill] !== undefined && skills[l.skill]! < l.at; };
/** A flick goes the way it goes on the screen, whichever arm it is. */
export function gripOf(bowler: Bowler, fingers: Fingers): Ball {
  const f = bowler.arm === -1 && (fingers === 'left' || fingers === 'right') ? (fingers === 'left' ? 'right' : 'left') : fingers;
  return GRIPS[bowler.id][f ?? 'none'];
}
/** What a commentator would call it, to this batter. */
export function ballName(ball: Ball, bowler: Bowler, side: 1 | -1): string {
  const flip = (bowler.arm ?? 1) * side === -1;
  if (ball === 'outswing' || ball === 'inswing') return BALLS[(ball === 'outswing') !== flip ? 'outswing' : 'inswing'].name;
  if (bowler.arm === -1) {
    if (ball === 'offbreak') return 'Left-arm spinner';
    if (ball === 'legbreak') return 'Left-arm wrist spin';
    if (ball === 'cutter') return 'Cutter';
  }
  return BALLS[ball].name;
}
export interface Aim {
  x: number;
  y: number;
  fingers: Fingers;
  /** 0 to 1: how hard they flicked */
  force: number;
  /** seconds from the perfect moment to let go: early is negative */
  error: number;
  /** how forgiving the timing is, when bowling to a plan: 0 is the most */
  steady?: 0 | 1 | 2;
  /** pace taken off, the usual, or everything you've got */
  pace?: Pace;
}
export type Pace = -1 | 0 | 1;
/** What changing your pace does: how fast it goes for a quick and for a spinner, how much a bad moment to let go costs, and how much more tiring it is. */
export const EFFORT: Record<Pace, { name: string; pace: number; spin: number; room: number; tires: number }> = {
  [-1]: { name: 'Pace off', pace: 0.86, spin: 0.9, room: 0.9, tires: -0.1 }, 0: { name: 'Normal', pace: 1, spin: 1, room: 1, tires: 0 }, 1: { name: 'Extra pace', pace: 1.04, spin: 1.1, room: 1.35, tires: 0.7 },
};
/** Seconds either side of perfect that still land on the mark, and the metres each second beyond that costs. */
const STEADY = [{ free: 0.25, slope: 8 }, { free: 0.035, slope: 10 }, { free: 0.02, slope: 12 }] as const;
/** Let go later than this and the front foot is over the line. */
export const OVERSTEP = 0.17;
/** The easiest level gives half a second in all, so its line is further off. */
export const overstep = (steady?: 0 | 1 | 2) => (steady === 0 ? 0.27 : OVERSTEP);
export const REACH = { x: 1.1, short: 12, full: 0.5 };

/** A ball bowled by hand. Letting go early sends it full, late drags it short, and either sprays it. */
export function bowlAt(r: Rng, bowler: Bowler, level: number, surface: Surface, a: Aim): Delivery {
  const arm = bowler.arm ?? 1;
  const effort = EFFORT[a.pace ?? 0];
  const ball = gripOf(bowler, a.fingers);
  const b = BALLS[ball];
  const help = a.steady === undefined ? null : STEADY[a.steady];
  const most = help ? help.free + 0.2 : 0.25;
  const off = Math.max(-most, Math.min(most, a.error));
  const missed = Math.max(0, Math.abs(off) - (help?.free ?? 0.02)) * effort.room;
  const loose = 0.05 + missed * 2.6;
  const long = help ? Math.sign(off) * missed * help.slope : Math.abs(off) > 0.02 ? off * 13 : 0;
  const to = {
    x: Math.max(-1.6, Math.min(1.6, a.x * arm + (r() + r() - 1) * loose)),
    y: Math.max(0.5, Math.min(13, a.y + long + (r() + r() - 1) * loose * 2)),
  };
  // Let go badly and the seam wobbles: less swing, less turn, and nothing to trouble anyone.
  const pure = Math.max(0.2, 1 - (help ? missed : Math.max(0, Math.abs(off) - 0.025)) * 7);
  const work = (a.fingers ? 0.65 + 0.55 * a.force : 0.55) * pure;
  // A flighted ball is a slower one with more dip.
  const flight = bowler.spin && a.fingers === 'down';
  const crisp = Math.abs(off) < 0.025 ? 1.025 : 1 - (help ? missed : Math.abs(off)) * 0.5;
  const move: Move = { swing: 0, turn: 0, dip: 0, kick: 1, skid: 1, ...b.move };
  move.swing *= work;
  move.turn *= work;
  if (flight) move.dip += 1.2;
  if (ball === 'stock') move.turn *= r() < 0.5 ? -1 : 1;
  return send(r, bowler, ball, to, between3(bowler.kmh, level) * b.pace * crisp * (flight ? 0.88 : 1) * (bowler.spin ? effort.spin : effort.pace), move, surface);
}
