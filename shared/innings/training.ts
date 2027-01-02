import { rng } from '../rng.ts';
import { EVERY, bestShot, lean, type ShotId, meet, past, stepAt, type Out, type Side, type Swing } from './batting.ts';
import { BOWLERS, EFFORT, bowl, bowlAt, overstep, type Pace, type Aim, type Ball, type Bowler, type Delivery, type Style } from './bowling.ts';
import { CHASE, GAMES, LONG, RUN, roundOf, type Trial } from './trials.ts';
import { SIDES, field, illegal, menAt, planField, toRope, type Fielder, type Spot } from './field.ts';
import { PITCHES, strike } from './flight.ts';
import { LEVELS, type Level, type Result } from './nets.ts';
import { askAgain, type Tag } from './notebook.ts';
import { atStumps, patch, plansFor, targetOf, type Target, type Way } from './plans.ts';
import { count, deliverTo, newSpell, type Bowled, type Spell } from './spell.ts';

export * from './trials.ts';

export interface Mark { x: number; y: number; r: number; /** half its length down the pitch, if it isn't round */ long?: number; kind: 'ring' | 'cone' }
interface Common { skill: Trial; tier: Level; side: Side; random: () => number; men: Fielder[]; go: number; points: number; log: { runs: number; out: boolean }[]; said: string; marks: Mark[]; /** good ones in a row */ streak: number; /** the marks go after a second */ brief?: boolean }
export interface BatGame extends Common { bowler: Bowler; gate: { x: number; y: number; r: number } | null; /** what the ring wants: stopped inside it, or sent to the rope */ want?: 'near' | 'far'; /** runs still needed in this round's chase */ need?: number; /** what's been getting you out, bowled at you on purpose */ against?: Tag }
export interface BowlGame extends Common { bowler: Bowler; spell: Spell; target: { x: number; y: number }; way: 1 | -1; /** where on the stumps, for a yorker */ stump: number; /** the pace that's been asked for, and the pace it was bowled at */ pace?: Pace; sent?: Pace; /** the session's over */ left?: boolean }
const D = Math.PI / 180;

/** Which drills play alike. */
const PACY: Trial[] = ['short', 'back', 'gaps', 'soft', 'dig'];
const SPUN: Trial[] = ['spin', 'sweep'];
const HIT: Trial[] = ['power', 'straight'];
const LENGTHS: Trial[] = ['length', 'same', 'ladder', 'wide', 'change'];
const BENDS: Trial[] = ['swing', 'both'];
/** A batter at the other end, rather than a mark to hit. */
const DUELS: Trial[] = ['fool', 'last'];
export const isDuel = (t: Trial) => DUELS.includes(t);
const SWEEPS: ShotId[] = ['sweep', 'slog', 'reverse', 'paddle'];

export function newBat(skill: Trial, tier: Level, side: Side, seed: number, against?: Tag): BatGame {
  const random = rng(seed);
  const style: Style = against === 'googly' ? 'legspin' : SPUN.includes(skill) ? (random() < 0.5 ? 'legspin' : 'offspin') : PACY.includes(skill) ? 'fast' : HIT.includes(skill) && random() < 0.4 ? 'offspin' : 'swing';
  const spin = BOWLERS[style].spin;
  const men = menAt(planField(skill === 'running' ? 0.2 : HIT.includes(skill) || skill === 'finish' || skill === 'long' ? -0.5 : skill === 'twos' ? -0.6 : 0, skill === 'running' ? 1 : 4, spin), side, spin);
  return { skill, tier, side, random, men, go: 0, points: 0, log: [], said: '', marks: [], streak: 0, bowler: BOWLERS[style], gate: null, ...(against ? { against } : {}) };
}
/** Sets the field for the round that's starting. */
function setRound(g: BatGame, n: number) {
  const spin = g.bowler.spin;
  const put = (attack: number, limit: number) => { g.men = menAt(planField(attack, limit, spin), g.side, spin); };
  if (HIT.includes(g.skill) && n === 2) put(-1, 5);
  if (g.skill === 'tick') put([0, 0.5, -0.9][n]!, [4, 1, 5][n]!);
  if (g.skill === 'twos') put(-0.6, 5);
  if (g.skill === 'long' && n === 0) { g.need = LONG; put(-0.6, 5); }
  if (g.skill === 'finish') { g.need = CHASE[n]; put([-0.3, -0.5, -0.9][n]!, 4 + (n ? 1 : 0)); }
  if (g.skill === 'running' && n === 2) put(-0.6, 5);
  if ((g.skill === 'short' || g.skill === 'back') && n === 2) g.men = menAt(['Deep square', 'Fine leg', 'Deep midwicket', 'Point', 'Cover', 'Mid-off', 'Mid-on', 'Slip', 'Midwicket'], g.side, spin);
}
export function nextBall(g: BatGame): Delivery {
  const r = g.random;
  const round = roundOf(g.skill, g.go);
  if (g.go % 3 === 0) setRound(g, round);
  const ground = g.skill === 'spin' && round === 2 ? PITCHES.turning : PITCHES.true;
  let only: Ball | undefined;
  if (g.skill === 'short') only = round === 1 && r() < 0.4 ? 'stock' : 'bouncer';
  if (g.skill === 'spin') only = r() < (round ? 0.5 : 0.75) ? (g.bowler.id === 'legspin' ? 'legbreak' : 'offbreak') : g.bowler.id === 'legspin' ? 'googly' : 'arm';
  if (g.skill === 'dig') only = round && r() < 0.35 ? 'slower' : 'yorker';
  if (g.skill === 'gaps' || g.skill === 'soft' || HIT.includes(g.skill)) only = g.bowler.spin ? 'offbreak' : r() < 0.7 ? 'stock' : 'outswing';
  // Two in three are the one you came for; the rest keep you honest.
  if (g.against && r() < 0.67) only = askAgain(g.against, g.bowler, g.side) ?? only;
  let d = bowl(r, g.bowler, g.tier, ground, g.side, only);
  // A ball nobody could hit through a gap isn't a fair question.
  const stumps = g.skill === 'leave' && r() < 0.5;
  const fair = () => {
    const best = bestShot(d, g.side, EVERY);
    if (g.skill === 'gaps' || g.skill === 'soft') return best.fit >= 0.7;
    if (g.skill === 'back') return d.pitch.y > 6.6 && d.pitch.y < 10 && best.fit >= 0.6;
    if (g.skill === 'sweep') return d.pitch.y > 2 && d.pitch.y < 5.2;
    if (g.skill === 'straight') return best.fit >= 0.7 && Math.abs(best.aim) < 40 && d.pitch.y < 6.4;
    if (g.skill !== 'leave') return true;
    // Plainly one or the other, though less plainly as it goes on.
    return stumps ? !!past(d, g.side, false).out : d.path.at[stepAt(d, 0)].x * g.side > [0.42, 0.34, 0.27][round]!;
  };
  for (let k = 0; k < (g.skill === 'leave' ? 60 : 16) && !fair(); k++) d = bowl(r, g.bowler, g.tier, ground, g.side, only);
  g.marks = [];
  g.gate = null;
  if (g.skill === 'gaps' || g.skill === 'soft') {
    const best = bestShot(d, g.side, EVERY);
    const want = best.aim + (r() - 0.5) * (round === 1 ? 70 : 44);
    g.want = g.skill === 'soft' ? 'near' : round < 2 ? undefined : r() < 0.5 ? 'near' : 'far';
    const size = g.want === 'near' ? [8, 7, 6][g.tier]! + (g.skill === 'soft' ? 1.5 - round : 0) : g.want === 'far' ? [11, 9.5, 8][g.tier]! : [7.5, 6, 5][g.tier]! - (round === 1 ? 1 : 0);
    const far = (a: number) => (g.want === 'near' ? NEAR_RING : g.want === 'far' ? toRope(a * g.side) - 1 : 30);
    // The nearest place to that with nobody in the way.
    let gate = { x: 0, y: 0, r: size };
    for (const off of [0, 9, -9, 18, -18, 27, -27, 36, -36]) {
      const a = (want + off) * D;
      gate = { x: Math.sin(a) * far(want + off), y: Math.cos(a) * far(want + off), r: size };
      const clear = (m: Fielder) => g.want ? Math.hypot(m.x, m.y) > far(want + off) + size || Math.abs(((Math.atan2(m.x, m.y) / D - want - off + 540) % 360) - 180) > 8 : Math.hypot(m.x - gate.x, m.y - gate.y) > size + 1.5;
      if (g.men.every(clear)) break;
    }
    g.gate = gate;
    g.marks = [{ ...gate, kind: 'ring' }];
  }
  if (g.skill === 'power' && round > 0) {
    // Somewhere this ball can be hit: straight, or to either side.
    const a = bestShot(d, g.side, EVERY).aim + (r() - 0.5) * 30;
    const far = toRope(a * g.side) - 1;
    g.gate = { x: Math.sin(a * D) * far, y: Math.cos(a * D) * far, r: [20, 17, 14][g.tier]! };
    g.marks = [{ ...g.gate, kind: 'ring' }];
  }
  if (g.skill === 'straight') {
    g.gate = { x: 0, y: toRope(0) - 1, r: [26, 22, 18][g.tier]! - (round ? 4 : 0) };
    g.marks = [{ ...g.gate, kind: 'ring' }];
  }
  return d;
}
/** Balls left in the chase you're in. */
const toCome = (g: BatGame) => (g.skill === 'long' ? GAMES.long.goes - g.go : 3 - (g.go % 3));
/** How far out the near rings are: about where a soft shot stops. */
const NEAR_RING = 38;
/** What this ball asks for, in a few words. */
export const asks = (g: BatGame): string => (g.want === 'near' ? 'Soft: stop it in the ring.' : g.want === 'far' ? 'Hard: all the way to the ring.' : g.need !== undefined ? (g.need > 0 ? `${g.need} to win off ${toCome(g)}.` : 'That’s the game won. Keep going.') : '');
export function playBall(g: BatGame, d: Delivery, s: Swing | null): Result {
  const contact = s && meet(g.random, d, g.gate ? s : lean(s, d, g.side, LEVELS[g.tier].lean, EVERY), { side: g.side, can: EVERY, settled: Math.min(1, g.go / 12), ease: LEVELS[g.tier].ease, read: LEVELS[g.tier].read });
  if (!contact?.v) {
    const { out, step } = past(d, g.side, !!s);
    return { delivery: d, contact, play: null, runs: 0, out, step };
  }
  // Quicker fielders in the middle round of the singles; slow ones to begin with when you're after twos.
  const quick = g.skill === 'running' && roundOf(g.skill, g.go) === 1 ? 1.1 : g.skill === 'twos' ? [0.62, 0.7, 0.78][roundOf(g.skill, g.go)]! : 1;
  const play = field(g.random, contact.at, contact.v, g.men, quick === 1 ? SIDES[g.tier] : { ...SIDES[g.tier], legs: SIDES[g.tier].legs * quick, react: SIDES[g.tier].react * (quick > 1 ? 0.88 : 1.3) });
  const out: Out | null = play.caught ? (play.by!.name === 'Keeper' ? 'caught behind' : 'caught') : null;
  return { delivery: d, contact, play, runs: out ? 0 : play.runs, out, step: contact.step };
}
/** Over the rope: double where the ring is. */
function over(g: BatGame, r: Result): [number, string] {
  const [n, said] = r.runs === 6 ? [3, 'Six'] : [r.contact!.loft ? 2 : 1, 'Four'];
  if (!g.gate) return [n, said];
  const at = r.play!.hit.at[r.play!.hit.rope!]!;
  return Math.hypot(at.x - g.gate.x, at.y - g.gate.y) < g.gate.r ? [n * 2, `${said}, right over the ring`] : [1, `${said}, but not over the ring`];
}
/** Adds it up, with one more for each good one in a row. */
function tot(g: Common, n: number, good: boolean): number {
  g.streak = good ? g.streak + 1 : 0;
  const all = n + (g.streak >= RUN ? 1 : 0);
  g.points = Math.max(0, g.points + all);
  if (g.streak >= RUN) g.said = `${g.said}. ${g.streak} in a row!`;
  return all;
}
/** What that was worth, and why, in a few words. */
function worth(g: BatGame, r: Result): [number, string] {
  const clean = r.contact?.how === 'middle' || r.contact?.how === 'good';
  const four = r.play?.hit.rope != null && !r.play.by && !r.out;
  if (g.skill === 'gaps' || g.skill === 'soft') {
    if (r.out) return [-1, 'Out'];
    if (!r.play || !g.gate) return [0, 'Nowhere near it'];
    const { hit, step } = r.play;
    if (g.want === 'near') {
      // Where it would come to rest.
      const p = hit.at.at(-1)!;
      const off = Math.hypot(p.x - g.gate.x, p.y - g.gate.y);
      return hit.rope !== null ? [0, 'Far too hard'] : off < g.gate.r ? [3, 'Perfectly weighted'] : off < g.gate.r * 1.7 ? [1, 'Close'] : [0, Math.hypot(p.x, p.y) > NEAR_RING ? 'Too hard' : 'Not there'];
    }
    const at = hit.at.slice(0, Math.max(step, 1) + 1).reduce((m, p) => Math.min(m, Math.hypot(p.x - g.gate!.x, p.y - g.gate!.y) + (p.z > 1.8 ? 5 : 0)), Infinity);
    return at < g.gate.r * 0.4 ? [3, 'Right through the middle'] : at < g.gate.r ? [2, 'Through the gap'] : at < g.gate.r * 1.7 ? [1, 'Close'] : [0, 'Missed the gap'];
  }
  const round = roundOf(g.skill, g.go);
  if (g.skill === 'tick') return r.out ? [-2, 'Out'] : four ? [3, 'Boundary'] : r.runs ? [2, r.runs > 1 ? 'Well run' : 'That keeps it moving'] : [-1, 'A dot'];
  if (g.skill === 'leave') {
    const wide = !past(r.delivery, g.side, false).out;
    if (!r.contact) return wide ? [2, 'Well left'] : [-1, 'That was hitting the stumps'];
    if (r.out) return [-1, 'Out'];
    return wide ? [0, 'You could have left that'] : clean ? [r.runs >= 2 ? 3 : 2, 'The right one to play'] : r.contact.v ? [1, 'Kept out'] : [0, 'Beaten'];
  }
  if (g.skill === 'back') {
    if (r.out) return [-1, 'Out'];
    if (!r.contact?.v || !clean) return [0, r.contact?.v ? 'Mistimed' : 'Nothing on it'];
    if (r.contact.shot.foot !== 'back' || r.contact.shot.id === 'defend') return [0, 'Go back to those'];
    return four ? [4, 'Punished'] : r.runs ? [r.runs >= 2 ? 3 : 2, 'Good shot'] : round ? [0, 'Straight to them'] : [2, 'Good shot'];
  }
  if (g.skill === 'sweep') {
    if (r.out) return [-1, 'Out'];
    if (!r.contact || !SWEEPS.includes(r.contact.shot.id)) return [0, 'That wasn’t a sweep'];
    if (!clean) return [0, 'Mistimed'];
    if (round === 1 && r.contact.loft) return [0, 'Keep it on the ground'];
    return r.runs >= 2 ? [3, 'Swept away'] : round === 2 && !r.runs ? [0, 'Straight to them'] : [2, 'Good sweep'];
  }
  if (g.skill === 'dig') return r.out ? [-2, 'Out'] : !r.contact?.v ? [0, 'Missed it'] : four ? [4, 'What a shot'] : r.runs ? [2, 'Dug out, and a run'] : round === 2 ? [0, 'Kept out, but no run'] : [1, 'Kept out'];
  if (g.skill === 'twos') return r.out === 'run out' ? [-3, 'Run out'] : r.out ? [-1, 'Out'] : four ? [0, 'Boundaries don’t count'] : r.runs >= 2 ? [r.runs * 2, 'Well run'] : [r.runs, r.runs ? 'Only one' : 'No run'];
  if (g.skill === 'short') {
    if (r.delivery.pitch.y < 6.6) return r.out ? [-1, 'Out'] : r.contact?.shot.foot === 'front' && clean ? [2, 'Forward to the full one'] : r.contact?.v && clean ? [1, 'Kept out'] : [0, 'That one was full'];
    const over = r.delivery.path.at[stepAt(r.delivery, 1.5)].z > 1.75;
    if (r.out) return [-1, 'Out'];
    if (!r.contact) return over ? [2, 'Well left'] : [0, 'You could have hit that'];
    if (over) return clean ? [2, 'Brave'] : [-1, 'That was over your head'];
    return four ? [3, 'Pulled away'] : clean ? [2, 'Good shot'] : [0, 'Mistimed'];
  }
  if (g.skill === 'spin') return r.out ? [-1, 'Out'] : !r.contact || r.contact.how === 'miss' ? [0, 'Beaten'] : r.contact.how === 'edge' ? [0, 'Off the edge'] : r.contact.shot.id === 'defend' ? [1, 'Safely blocked'] : clean ? [r.runs >= 2 ? 3 : 2, 'Read it'] : [1, 'Mistimed'];
  if (HIT.includes(g.skill)) return r.out ? [-1, 'Caught'] : four ? over(g, r) : [0, 'Short of the rope'];
  if (g.skill === 'running') return r.out === 'run out' ? [-3, 'Run out'] : r.out ? [-1, 'Out'] : four ? [0, 'Boundaries don’t count'] : round === 2 && r.runs === 1 ? [0, 'Only twos count now'] : [r.runs, r.runs ? 'Good running' : 'No run'];
  return r.out ? [r.runs - 5, 'Out'] : [r.runs, ''];
}
export function scoreBat(g: BatGame, r: Result) {
  let [n, said] = worth(g, r);
  if (g.need !== undefined) {
    const before = g.need;
    g.need -= r.out ? 0 : r.runs;
    if (before > 0 && g.need <= 0) [n, said] = [n + (g.skill === 'long' ? 6 : 4), 'Won it!'];
    else if (toCome(g) === 1 && g.need > 0) said = `${g.need} short`;
  }
  g.said = said;
  n = tot(g, n, n >= (g.skill === 'running' ? 1 : 2));
  g.go++;
  g.log.push({ runs: Math.max(0, n), out: !!r.out });
}

export function newBowl(skill: Trial, tier: Level, style: Style, arm: 1 | -1, side: Side, seed: number, weak?: Way): BowlGame {
  const random = rng(seed);
  const spell = newSpell({ style, arm, level: tier, pitch: 'true', field: skill === 'last' ? 'defensive' : 'balanced', side, mood: skill === 'last' ? 0.95 : 0.4, seed: seed + 1, ...(weak ? { weak } : {}) });
  const g: BowlGame = { skill, tier, side, random, men: spell.men, go: 0, points: 0, log: [], said: '', marks: [], streak: 0, bowler: { ...BOWLERS[style], arm }, spell, target: { x: 0, y: 6 }, way: 1, stump: 0 };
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
  const round = roundOf(g.skill, g.go);
  g.brief = round === 2 && g.skill !== 'yorker' && !isDuel(g.skill);
  if (g.skill === 'same' || g.skill === 'ladder' || g.skill === 'wide') {
    const [full, good, short] = spin ? [3, 4.4, 5.8] : [3, 5.8, 8.4];
    if (g.skill === 'wide') g.target = { x: (round ? 0.7 : 0.6) * g.side, y: 1.8 };
    else if (g.skill === 'same') { if (g.go % 3 === 0) g.target = { x: 0.1 + (r() - 0.5) * 0.4, y: full + (short - full) * (0.15 + 0.7 * r()) }; }
    else {
      const order = [full, good, short];
      const other = order.filter((y) => y !== g.target.y);
      g.target = { x: 0.1 * g.side, y: round ? other[Math.floor(r() * other.length)]! : order[g.go % 3]! };
    }
    g.marks = g.skill === 'wide' && round === 2 ? [] : [ringAt(g)];
    if (g.skill === 'wide') g.brief = false;
  } else if (g.skill === 'length' || g.skill === 'change') {
    if (g.skill === 'change') g.pace = round ? ([-1, 0, 1] as const)[Math.floor(r() * 3)]! : g.go % 2 ? -1 : 1;
    // The first two balls of each plan, moved about a little, and more so at the higher standards.
    const first = plansFor(g.bowler, g.side).flatMap((p) => [0, 1].map((k) => targetOf(p, k, g.bowler, g.side))).filter((t) => t.y < 8.5);
    // In the second round, the fuller half and the shorter half take turns.
    if (round === 1) { first.sort((a, b) => a.y - b.y); first.splice(...((g.go % 2 ? [first.length >> 1] : [0, first.length >> 1]) as [number, number?] as [number])); }
    const t = first[Math.floor(r() * first.length)]!;
    const off = [0.3, 0.6, 0.9][g.tier];
    g.target = { x: t.x + (r() - 0.5) * off * 0.6, y: t.y + (r() - 0.5) * off * 2 };
    g.marks = [ringAt(g)];
  } else if (g.skill === 'yorker') {
    g.target = { x: [-0.11, 0, 0.11][Math.floor(r() * 3)], y: 1.7 };
    // From where the arm comes over, a ball for off stump doesn't land on it.
    g.target.x += atStumps(g.bowler, null, 1.7);
    g.stump = g.target.x - atStumps(g.bowler, null, 1.7);
    g.marks = round ? [] : [{ ...g.target, r: 0.16, long: 0.68, kind: 'ring' }];
  } else if (BENDS.includes(g.skill)) {
    if (g.skill === 'both' && g.go) g.way = g.way === 1 ? -1 : 1;
    else if (round || g.go === 0) g.way = r() < 0.5 ? 1 : -1;
    g.target = { x: (r() - 0.5) * 0.2, y: spin ? 4.3 : g.way * g.side === 1 ? 5.6 : 5.4 };
    const from = g.bowler.release.x * (g.bowler.arm ?? 1);
    // Just in front of the bat, right where a straight one would go: the ball has moved most by then.
    const y = 1.6;
    const k = (g.bowler.release.y - y) / (g.bowler.release.y - g.target.y);
    g.marks = [ringAt(g), { x: from + (g.target.x - from) * k, y, r: 0.05, kind: 'cone' }];
  } else {
    g.marks = [];
    if (isDuel(g.skill) && g.go && g.go % 3 === 0) {
      const before = g.spell.setup;
      g.spell = newSpell({ ...before, seed: before.seed + 7919 });
      if (round === 2) g.spell.settled = 0.6;
    }
  }
}
export function send(g: BowlGame, a: Aim, plan: Target | null = null): Bowled {
  g.sent = a.pace ?? 0;
  if (isDuel(g.skill)) return deliverTo(g.spell, a, plan);
  const d = bowlAt(g.random, g.bowler, g.tier, PITCHES.true, a);
  const end = stepAt(d, 0);
  const p = d.path.at[end];
  const hit = Math.abs(p.x) < 0.15 && p.z < 0.75;
  return { delivery: d, contact: null, play: null, runs: 0, out: hit ? 'bowled' : null, step: end, extra: a.error > overstep(a.steady) ? 'no-ball' : null };
}
export function scoreBowl(g: BowlGame, b: Bowled) {
  const d = b.delivery;
  const round = roundOf(g.skill, g.go);
  let n = 0;
  let said = '';
  if (b.extra === 'no-ball') [n, said] = [g.skill === 'yorker' && round === 2 ? -1 : 0, 'No-ball'];
  else if (g.skill === 'change' && g.sent !== g.pace) [n, said] = [0, `That one was meant to be ${EFFORT[g.pace ?? 0].name.toLowerCase()}`];
  else if (LENGTHS.includes(g.skill)) {
    const off = offBy(g, d);
    [n, said] = off < 0.4 ? [3, 'On the coin'] : off < 1 ? [2, 'In the ring'] : off < 1.7 ? [1, 'Not far off'] : [0, d.pitch.y > g.target.y ? 'Too short' : 'Too full'];
  } else if (g.skill === 'yorker') {
    const x = d.path.at[stepAt(d, 0)].x;
    const full = d.pitch.y < 2.4;
    [n, said] = b.out && full ? (Math.abs(x - g.stump) < 0.06 ? [3, 'That’s the one'] : [2, 'Wrong stump, right length']) : b.out ? [1, 'Hit them, but not full enough'] : full ? [1, 'Full enough, but wide'] : [0, 'Too short'];
    if (round === 2 && !b.out) [n, said] = [-1, `${said}, and that costs one`];
  } else if (BENDS.includes(g.skill)) {
    const cone = g.marks[1];
    const x = d.path.at[stepAt(d, cone.y)].x;
    // Past it on the side that was asked for, by more the higher the standard.
    const bent = (x - cone.x) * g.way > [0.03, 0.045, 0.06][g.tier];
    const near = offBy(g, d);
    [n, said] = !bent ? [0, 'Not round the cone'] : near < 1 ? [3, 'Round it and on the spot'] : near < 1.8 ? [2, 'Round it, just off the spot'] : [1, 'Round it, but it landed wide'];
  } else if (g.skill === 'last') {
    [n, said] = b.out ? [4, 'Got them'] : b.extra ? [-1, 'A wide'] : b.runs >= 4 ? [-2, b.runs === 6 ? 'Six' : 'Four'] : b.runs ? [1, 'Only a run'] : [2, 'A dot'];
    count(g.spell, b);
  } else {
    const how = b.contact?.how;
    [n, said] = b.out ? [4, 'Got them'] : how === 'miss' ? [2, 'Beat the bat'] : how === 'edge' ? [2, 'Found the edge'] : how === 'mistimed' ? [1, 'Mistimed it'] : b.runs >= 4 ? [-1, 'They read that'] : [0, b.contact ? 'Played comfortably' : 'Left alone'];
    count(g.spell, b);
  }
  g.said = said;
  n = tot(g, n, n >= 2);
  g.go++;
  g.log.push({ runs: Math.max(0, n), out: isDuel(g.skill) && !!b.out });
  aimNext(g);
}

// ---------- the captain's puzzle ----------

export interface Puzzle { tier: Level; limit: number; name: string; shots: { v: { x: number; y: number; z: number }; at: { x: number; y: number; z: number } }[]; usual: number; best: number }
/** A batter with favourite shots, and the thirty balls they'd hit from this bowler. */
export function newPuzzle(tier: Level, seed: number, round = 0, /** everyone's hitting in the air */ late = false): Puzzle {
  const r = rng(seed);
  const many = 2 + tier + (round === 2 ? 1 : 0);
  const zones = Array.from({ length: many }, () => ({ a: -150 + r() * 300, loft: r() < (late ? 0.85 : 0.45), pace: 17 + r() * 15, w: 0.6 + r() }));
  const all = zones.reduce((n, z) => n + z.w, 0);
  const shots = Array.from({ length: 30 }, () => {
    let k = r() * all;
    const z = zones.find((x) => (k -= x.w) <= 0) ?? zones[0];
    const a = (z.a + (r() + r() - 1) * (16 + 7 * tier)) * D;
    const go = z.pace * (0.75 + r() * 0.5);
    const up = (z.loft && r() < 0.7 ? 24 + r() * 22 : r() * 5 - 4) * D;
    return { v: { x: Math.sin(a) * Math.cos(up) * go, y: Math.cos(a) * Math.cos(up) * go, z: Math.sin(up) * go }, at: { x: 0.1, y: 1.6, z: 0.6 } };
  });
  const p: Puzzle = { tier, limit: round === 1 ? 4 : 5, name: ['Good through two areas', 'Has shots in three areas', 'Hits it everywhere'][Math.min(2, many - 2)]!, shots, usual: 0, best: 0 };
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
