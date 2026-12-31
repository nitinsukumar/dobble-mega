import { rng } from '../rng.ts';
import { bestShot, lean, meet, past, stepAt, type Out, type Side, type Swing } from './batting.ts';
import { BOWLERS, bowl, bowlAt, overstep, type Aim, type Ball, type Bowler, type Delivery, type Style } from './bowling.ts';
import type { Skill } from './career.ts';
import { SIDES, field, illegal, menAt, planField, type Fielder, type Spot } from './field.ts';
import { PITCHES, strike } from './flight.ts';
import { LEVELS, type Level, type Result } from './nets.ts';
import { askAgain, type Tag } from './notebook.ts';
import { atStumps, patch, plansFor, targetOf, type Target, type Way } from './plans.ts';
import { count, deliverTo, newSpell, type Bowled, type Spell } from './spell.ts';

/** One mini-game for each skill. Every one has three standards, and three medals at each. */
export interface Game { skill: Skill; name: string; how: string; kind: 'bat' | 'bowl' | 'slip' | 'throw' | 'puzzle'; goes: number; unit: string; teaches: string }
export const GAMES: Record<Skill, Game> = {
  gaps: { skill: 'gaps', name: 'Hit the gaps', how: 'A ring lights up in the field as each ball comes. Send the ball through it, along the ground.', kind: 'bat', goes: 6, unit: 'points', teaches: 'Drives and flicks, off a good length' },
  short: { skill: 'short', name: 'Duck or pull', how: 'Short balls only. Pull the ones at your ribs, and let the ones over your head go.', kind: 'bat', goes: 6, unit: 'points', teaches: 'Playing the short ball' },
  spin: { skill: 'spin', name: 'Read the hand', how: 'Spin, turning both ways. Watch it out of the hand and hit it cleanly.', kind: 'bat', goes: 6, unit: 'points', teaches: 'Playing spin' },
  power: { skill: 'power', name: 'Clear the rope', how: 'Hold, then flick, to hit it in the air. Only the ones that reach the rope count.', kind: 'bat', goes: 6, unit: 'points', teaches: 'Hitting sixes' },
  finish: { skill: 'finish', name: 'Last-over chase', how: 'One over, and every run counts. A wicket costs you five.', kind: 'bat', goes: 6, unit: 'runs', teaches: 'Scoring when it matters' },
  running: { skill: 'running', name: 'Quick singles', how: 'The field is in. Only the runs you run count, and being run out costs three.', kind: 'bat', goes: 6, unit: 'runs', teaches: 'Judging a run' },
  yorker: { skill: 'yorker', name: 'Knock one over', how: 'Hit the lit stump with the wicket ball from Short, then full. Aim very full.', kind: 'bowl', goes: 6, unit: 'points', teaches: 'Yorkers' },
  swing: { skill: 'swing', name: 'Round the cone', how: 'The wicket balls that move. Land it in the ring, then make it pass the cone on the side you’re told. Flick as you let go.', kind: 'bowl', goes: 6, unit: 'points', teaches: 'Swing, or drift and turn' },
  length: { skill: 'length', name: 'Land it on the coin', how: 'The balls that set a batter up, from your own plans. A new place every ball: land it in the ring, and nearer the coin is worth more.', kind: 'bowl', goes: 6, unit: 'points', teaches: 'Line and length' },
  fool: { skill: 'fool', name: 'Fool the batter', how: 'A real batter who learns. Pick a weakness, set them up for it, then bowl the wicket ball.', kind: 'bowl', goes: 8, unit: 'points', teaches: 'Slower balls and googlies' },
  slip: { skill: 'slip', name: 'Slip catches', how: 'Slide your hands to the ball and let go as it arrives.', kind: 'slip', goes: 6, unit: 'held', teaches: 'Catching' },
  throw: { skill: 'throw', name: 'Direct hits', how: 'Slide the mark onto the stumps and let go before they’re home.', kind: 'throw', goes: 6, unit: 'run out', teaches: 'Throwing' },
  captain: { skill: 'captain', name: 'Captain’s puzzle', how: 'Here’s where a batter likes to hit it. Move the field to stop them, then see how it goes.', kind: 'puzzle', goes: 2, unit: 'out of 100', teaches: 'Setting a field' },
};
export const STANDARD = ['Club', 'State', 'International'] as const;
export const MEDAL = ['No medal', 'Bronze', 'Silver', 'Gold'] as const;
/** Bronze, silver and gold, at each standard. Set by watching robots of different skill play thousands of each. */
export const MARKS: Record<Skill, readonly [readonly number[], readonly number[], readonly number[]]> = {
  gaps: [[8, 12, 15], [6, 10, 13], [5, 8, 11]], short: [[9, 13, 15], [8, 11, 14], [7, 11, 13]], spin: [[13, 15, 17], [10, 13, 15], [8, 11, 13]], power: [[5, 10, 14], [4, 10, 14], [3, 8, 13]], finish: [[13, 19, 24], [10, 16, 20], [6, 12, 18]], running: [[4, 5, 7], [2, 4, 5], [2, 3, 5]],
  yorker: [[10, 13, 15], [10, 14, 16], [9, 13, 16]], swing: [[9, 14, 17], [8, 13, 16], [7, 12, 16]], length: [[12, 15, 18], [11, 14, 17], [9, 13, 16]], fool: [[4, 7, 10], [3, 5, 8], [2, 4, 7]],
  slip: [[3, 4, 5], [3, 4, 5], [3, 4, 5]], throw: [[2, 4, 5], [2, 4, 5], [2, 4, 5]], captain: [[25, 45, 70], [30, 50, 75], [35, 55, 80]],
};
export const medalFor = (skill: Skill, tier: Level, points: number) => MARKS[skill][tier].filter((m) => points >= m).length;

export interface Mark { x: number; y: number; r: number; /** half its length down the pitch, if it isn't round */ long?: number; kind: 'ring' | 'cone' }
interface Common { skill: Skill; tier: Level; side: Side; random: () => number; men: Fielder[]; go: number; points: number; log: { runs: number; out: boolean }[]; said: string; marks: Mark[] }
export interface BatGame extends Common { bowler: Bowler; gate: { x: number; y: number; r: number } | null; /** what's been getting you out, bowled at you on purpose */ against?: Tag }
export interface BowlGame extends Common { bowler: Bowler; spell: Spell; target: { x: number; y: number }; way: 1 | -1; /** where on the stumps, for a yorker */ stump: number }
const D = Math.PI / 180;

export function newBat(skill: Skill, tier: Level, side: Side, seed: number, against?: Tag): BatGame {
  const random = rng(seed);
  const style: Style = against === 'googly' ? 'legspin' : skill === 'spin' ? (random() < 0.5 ? 'legspin' : 'offspin') : skill === 'short' || skill === 'gaps' ? 'fast' : skill === 'power' && random() < 0.4 ? 'offspin' : 'swing';
  const spin = BOWLERS[style].spin;
  const men = menAt(planField(skill === 'running' ? 0.2 : skill === 'power' || skill === 'finish' ? -0.5 : 0, skill === 'running' ? 1 : 4, spin), side, spin);
  return { skill, tier, side, random, men, go: 0, points: 0, log: [], said: '', marks: [], bowler: BOWLERS[style], gate: null, ...(against ? { against } : {}) };
}
export function nextBall(g: BatGame): Delivery {
  const r = g.random;
  let only: Ball | undefined;
  if (g.skill === 'short') only = 'bouncer';
  if (g.skill === 'spin') only = r() < 0.5 ? (g.bowler.id === 'legspin' ? 'legbreak' : 'offbreak') : g.bowler.id === 'legspin' ? 'googly' : 'arm';
  if (g.skill === 'gaps' || g.skill === 'power') only = g.bowler.spin ? 'offbreak' : r() < 0.7 ? 'stock' : 'outswing';
  // Two in three are the one you came for; the rest keep you honest.
  if (g.against && r() < 0.67) only = askAgain(g.against, g.bowler, g.side) ?? only;
  let d = bowl(r, g.bowler, g.tier, PITCHES.true, g.side, only);
  // A ball nobody could hit through a gap isn't a fair question.
  for (let k = 0; k < 12 && g.skill === 'gaps' && bestShot(d, g.side).fit < 0.7; k++) d = bowl(r, g.bowler, g.tier, PITCHES.true, g.side, only);
  g.marks = [];
  g.gate = null;
  if (g.skill === 'gaps') {
    const best = bestShot(d, g.side);
    const want = best.aim + (r() - 0.5) * 44;
    const size = [7.5, 6, 5][g.tier];
    // The nearest place to that with nobody in the way.
    let gate = { x: 0, y: 0, r: size };
    for (const off of [0, 9, -9, 18, -18, 27, -27, 36, -36]) {
      const a = (want + off) * D;
      gate = { x: Math.sin(a) * 30, y: Math.cos(a) * 30, r: size };
      if (g.men.every((m) => Math.hypot(m.x - gate.x, m.y - gate.y) > size + 1.5)) break;
    }
    g.gate = gate;
    g.marks = [{ ...gate, kind: 'ring' }];
  }
  return d;
}
export function playBall(g: BatGame, d: Delivery, s: Swing | null): Result {
  const contact = s && meet(g.random, d, g.gate ? s : lean(s, d, g.side, LEVELS[g.tier].lean), { side: g.side, settled: Math.min(1, g.go / 12), ease: LEVELS[g.tier].ease, read: LEVELS[g.tier].read });
  if (!contact?.v) {
    const { out, step } = past(d, g.side, !!s);
    return { delivery: d, contact, play: null, runs: 0, out, step };
  }
  const play = field(g.random, contact.at, contact.v, g.men, SIDES[g.tier]);
  const out: Out | null = play.caught ? (play.by!.name === 'Keeper' ? 'caught behind' : 'caught') : null;
  return { delivery: d, contact, play, runs: out ? 0 : play.runs, out, step: contact.step };
}
/** What that was worth, and why, in a few words. */
function worth(g: BatGame, r: Result): [number, string] {
  const clean = r.contact?.how === 'middle' || r.contact?.how === 'good';
  const four = r.play?.hit.rope != null && !r.play.by && !r.out;
  if (g.skill === 'gaps') {
    if (r.out) return [-1, 'Out'];
    if (!r.play || !g.gate) return [0, 'Nowhere near it'];
    const { hit, step } = r.play;
    const at = hit.at.slice(0, Math.max(step, 1) + 1).reduce((m, p) => Math.min(m, Math.hypot(p.x - g.gate!.x, p.y - g.gate!.y) + (p.z > 1.8 ? 5 : 0)), Infinity);
    return at < g.gate.r * 0.4 ? [3, 'Right through the middle'] : at < g.gate.r ? [2, 'Through the gap'] : at < g.gate.r * 1.7 ? [1, 'Close'] : [0, 'Missed the gap'];
  }
  if (g.skill === 'short') {
    const over = r.delivery.path.at[stepAt(r.delivery, 1.5)].z > 1.75;
    if (r.out) return [-1, 'Out'];
    if (!r.contact) return over ? [2, 'Well left'] : [0, 'You could have hit that'];
    if (over) return clean ? [2, 'Brave'] : [-1, 'That was over your head'];
    return four ? [3, 'Pulled away'] : clean ? [2, 'Good shot'] : [0, 'Mistimed'];
  }
  if (g.skill === 'spin') return r.out ? [-1, 'Out'] : !r.contact || r.contact.how === 'miss' ? [0, 'Beaten'] : r.contact.how === 'edge' ? [0, 'Off the edge'] : r.contact.shot.id === 'defend' ? [1, 'Safely blocked'] : clean ? [r.runs >= 2 ? 3 : 2, 'Read it'] : [1, 'Mistimed'];
  if (g.skill === 'power') return r.out ? [-1, 'Caught'] : four ? (r.runs === 6 ? [3, 'Six'] : [r.contact!.loft ? 2 : 1, 'Four']) : [0, 'Short of the rope'];
  if (g.skill === 'running') return r.out === 'run out' ? [-3, 'Run out'] : r.out ? [-1, 'Out'] : four ? [0, 'Boundaries don’t count'] : [r.runs, r.runs ? 'Good running' : 'No run'];
  return r.out ? [r.runs - 5, 'Out'] : [r.runs, ''];
}
export function scoreBat(g: BatGame, r: Result) {
  const [n, said] = worth(g, r);
  g.points = Math.max(0, g.points + n);
  g.said = said;
  g.go++;
  g.log.push({ runs: Math.max(0, n), out: !!r.out });
}

export function newBowl(skill: Skill, tier: Level, style: Style, arm: 1 | -1, side: Side, seed: number, weak?: Way): BowlGame {
  const random = rng(seed);
  const spell = newSpell({ style, level: tier, pitch: 'true', field: 'balanced', side, mood: 0.4, seed: seed + 1, ...(weak ? { weak } : {}) });
  const g: BowlGame = { skill, tier, side, random, men: spell.men, go: 0, points: 0, log: [], said: '', marks: [], bowler: { ...BOWLERS[style], arm }, spell, target: { x: 0, y: 6 }, way: 1, stump: 0 };
  aimNext(g);
  return g;
}
/** Drawn the size that counts, the same as in a match. */
const ringAt = (g: BowlGame): Mark => { const p = patch(g.tier); return { ...g.target, r: p.x, long: p.y, kind: 'ring' }; };
/** How far from the middle of the ring it landed: 1 is on the line. */
const offBy = (g: BowlGame, d: Delivery) => { const p = patch(g.tier); return Math.hypot((d.pitch.x - g.target.x) / p.x, (d.pitch.y - g.target.y) / p.y); };
/** Sets out whatever there is to aim at for the next ball. */
function aimNext(g: BowlGame) {
  const r = g.random;
  const spin = g.bowler.spin;
  if (g.skill === 'length') {
    // The first two balls of each plan, moved about a little, and more so at the higher standards.
    const first = plansFor(g.bowler, g.side).flatMap((p) => [0, 1].map((k) => targetOf(p, k, g.bowler, g.side))).filter((t) => t.y < 8.5);
    const t = first[Math.floor(r() * first.length)]!;
    const off = [0.3, 0.6, 0.9][g.tier];
    g.target = { x: t.x + (r() - 0.5) * off * 0.6, y: t.y + (r() - 0.5) * off * 2 };
    g.marks = [ringAt(g)];
  } else if (g.skill === 'yorker') {
    g.target = { x: [-0.11, 0, 0.11][Math.floor(r() * 3)], y: 1.7 };
    // From where the arm comes over, a ball for off stump doesn't land on it.
    g.target.x += atStumps(g.bowler, null, 1.7);
    g.stump = g.target.x - atStumps(g.bowler, null, 1.7);
    g.marks = [{ ...g.target, r: 0.16, long: 0.68, kind: 'ring' }];
  } else if (g.skill === 'swing') {
    g.way = r() < 0.5 ? 1 : -1;
    g.target = { x: (r() - 0.5) * 0.2, y: spin ? 4.3 : g.way * g.side === 1 ? 5.6 : 5.4 };
    const from = g.bowler.release.x * (g.bowler.arm ?? 1);
    // Just in front of the bat, right where a straight one would go: the ball has moved most by then.
    const y = 1.6;
    const k = (g.bowler.release.y - y) / (g.bowler.release.y - g.target.y);
    g.marks = [ringAt(g), { x: from + (g.target.x - from) * k, y, r: 0.05, kind: 'cone' }];
  } else g.marks = [];
}
export function send(g: BowlGame, a: Aim, plan: Target | null = null): Bowled {
  if (g.skill === 'fool') return deliverTo(g.spell, a, plan);
  const d = bowlAt(g.random, g.bowler, g.tier, PITCHES.true, a);
  const end = stepAt(d, 0);
  const p = d.path.at[end];
  const hit = Math.abs(p.x) < 0.15 && p.z < 0.75;
  return { delivery: d, contact: null, play: null, runs: 0, out: hit ? 'bowled' : null, step: end, extra: a.error > overstep(a.steady) ? 'no-ball' : null };
}
export function scoreBowl(g: BowlGame, b: Bowled) {
  const d = b.delivery;
  let n = 0;
  let said = '';
  if (b.extra === 'no-ball') said = 'No-ball';
  else if (g.skill === 'length') {
    const off = offBy(g, d);
    [n, said] = off < 0.4 ? [3, 'On the coin'] : off < 1 ? [2, 'In the ring'] : off < 1.7 ? [1, 'Not far off'] : [0, d.pitch.y > g.target.y ? 'Too short' : 'Too full'];
  } else if (g.skill === 'yorker') {
    const x = d.path.at[stepAt(d, 0)].x;
    const full = d.pitch.y < 2.4;
    [n, said] = b.out && full ? (Math.abs(x - g.stump) < 0.06 ? [3, 'That’s the one'] : [2, 'Wrong stump, right length']) : b.out ? [1, 'Hit them, but not full enough'] : full ? [1, 'Full enough, but wide'] : [0, 'Too short'];
  } else if (g.skill === 'swing') {
    const cone = g.marks[1];
    const x = d.path.at[stepAt(d, cone.y)].x;
    // Past it on the side that was asked for, by more the higher the standard.
    const bent = (x - cone.x) * g.way > [0.03, 0.045, 0.06][g.tier];
    const near = offBy(g, d);
    [n, said] = !bent ? [0, 'Not round the cone'] : near < 1 ? [3, 'Round it and on the spot'] : near < 1.8 ? [2, 'Round it, just off the spot'] : [1, 'Round it, but it landed wide'];
  } else {
    const how = b.contact?.how;
    [n, said] = b.out ? [4, 'Got them'] : how === 'miss' ? [2, 'Beat the bat'] : how === 'edge' ? [2, 'Found the edge'] : how === 'mistimed' ? [1, 'Mistimed it'] : b.runs >= 4 ? [-1, 'They read that'] : [0, b.contact ? 'Played comfortably' : 'Left alone'];
    count(g.spell, b);
  }
  g.points = Math.max(0, g.points + n);
  g.said = said;
  g.go++;
  g.log.push({ runs: Math.max(0, n), out: g.skill === 'fool' && !!b.out });
  aimNext(g);
}

// ---------- the captain's puzzle ----------

export interface Puzzle { tier: Level; limit: number; name: string; shots: { v: { x: number; y: number; z: number }; at: { x: number; y: number; z: number } }[]; usual: number; best: number }
/** A batter with favourite shots, and the thirty balls they'd hit from this bowler. */
export function newPuzzle(tier: Level, seed: number): Puzzle {
  const r = rng(seed);
  const zones = Array.from({ length: 2 + tier }, () => ({ a: -150 + r() * 300, loft: r() < 0.45, pace: 17 + r() * 15, w: 0.6 + r() }));
  const all = zones.reduce((n, z) => n + z.w, 0);
  const shots = Array.from({ length: 30 }, () => {
    let k = r() * all;
    const z = zones.find((x) => (k -= x.w) <= 0) ?? zones[0];
    const a = (z.a + (r() + r() - 1) * (16 + 7 * tier)) * D;
    const go = z.pace * (0.75 + r() * 0.5);
    const up = (z.loft && r() < 0.7 ? 24 + r() * 22 : r() * 5 - 4) * D;
    return { v: { x: Math.sin(a) * Math.cos(up) * go, y: Math.cos(a) * Math.cos(up) * go, z: Math.sin(up) * go }, at: { x: 0.1, y: 1.6, z: 0.6 } };
  });
  const p: Puzzle = { tier, limit: 5, name: ['Good through two areas', 'Has shots in three areas', 'Hits it everywhere'][tier], shots, usual: 0, best: 0 };
  p.usual = tally(p, menAt(planField(0, 4, false), 1, false)).score;
  // How good can it get? Put each fielder where they'd do most, over and over.
  let spots: Spot[] = menAt(planField(0, 4, false), 1, false).slice(1, 10).map((f) => ({ x: f.x, y: f.y }));
  let top = p.usual;
  const places = shots.flatMap((s) => { const h = strike(s.at, s.v); const land = h.at[h.bounces[0] ?? 0]; const far = h.at[Math.min(h.at.length - 1, Math.round(240 * 1.6))]; return [land, far].map((q) => ({ x: q.x, y: q.y })); }).filter((q) => Math.hypot(q.x, q.y) > 9 && Math.hypot(q.x / 62, (q.y - 10) / 66) < 0.95);
  for (let k = 0; k < 130; k++) {
    const i = k % 9;
    const next = spots.map((s, j) => (j === i ? places[Math.floor(r() * places.length)] ?? s : s));
    if (illegal(next, p.limit, true)) continue;
    const score = tally(p, menAt(next, 1, false)).score;
    if (score > top) { top = score; spots = next; }
  }
  p.best = top;
  return p;
}
export interface Tally { score: number; runs: number; caught: number; dots: number; lines: { x: number; y: number; runs: number; out: boolean }[] }
export function tally(p: Puzzle, men: Fielder[]): Tally {
  const r = rng(7);
  const t: Tally = { score: 0, runs: 0, caught: 0, dots: 0, lines: [] };
  for (const s of p.shots) {
    const play = field(r, s.at, s.v, men, SIDES[1]);
    if (play.caught) t.caught++;
    else if (!play.runs) t.dots++;
    t.runs += play.caught ? 0 : play.runs;
    t.lines.push({ x: play.at.x, y: play.at.y, runs: play.runs, out: play.caught });
  }
  t.score = t.caught * 8 + t.dots - t.runs * 0.7;
  return t;
}
/** 0 to 100: from no better than the usual field to about as good as it gets. */
export const mark = (p: Puzzle, t: Tally) => Math.round(Math.max(0, Math.min(100, ((t.score - p.usual) / Math.max(4, p.best - p.usual)) * 100)));
