import { lean, meet, past, stepAt, type Contact, type Out, type Pad, type Swing } from './batting.ts';
import { BOWLERS, overstep, beyond, bowl, bowlAt, between3, gripOf, type Aim, type Bowler, type Delivery } from './bowling.ts';
import { SIDES, field, illegal, menAt, planField, spotOf, type Fielder, type Play, type Side11, type Spot } from './field.ts';
import { HZ, PITCHES, type Surface } from './flight.ts';
import { ballsLeft, draw, limited, man, now, team, type Cricketer, type Match, type Outcome } from './match.ts';
import { edges, rough } from './factors.ts';
import { LEVELS, type Level, type Result } from './nets.ts';
import { confidence } from './confidence.ts';
import { landed, trapOf, type Target } from './plans.ts';
import { answer, fooledBy, readOf } from './robot.ts';
import { conditions, ringLimit, urgency } from './simulate.ts';

/** Where the match meets the middle: real players, real conditions, one ball played by hand. */
export interface Played extends Result {
  extra: 'wide' | 'no-ball' | null;
  /** how well it carried out the plan, 0 to 1 */
  landed?: number;
  /** a ball on the pad: what the umpire said, and what the replay would show */
  pad?: Pad & { given: boolean; close: boolean };
}
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
export const spinner = (p: Cricketer | null) => p?.style === 'offspin' || p?.style === 'legspin';
/** A rating out of 99 as a level from 0 to 2, eased or toughened by the difficulty. */
export const levelOf = (rating: number, difficulty: Level) => clamp((rating - 38) / 26 + (difficulty - 1) * 0.45, 0, 2);
export const skill = (p: Cricketer, name: string) => p.skills?.[name] ?? 0;

export function surfaceOf(m: Match): Surface {
  const c = conditions(m);
  const base = PITCHES[m.setup.pitch];
  return {
    bounce: base.bounce * (1 - c.wear * 0.1), pace: base.pace * (1 - c.wear * 0.05 + c.dew * 0.03), grip: base.grip * (0.75 + c.turn * 0.9) * (1 - c.dew * 0.35),
    swing: (0.35 + c.swing * 1.1 + c.reverse * 0.8) * (now(m)?.bowler ? edges(m).swing : 1), uneven: c.wear * (m.setup.kind === 'test' ? 0.9 : 0.3),
  };
}
export function bowlerFor(m: Match, p: Cricketer): Bowler {
  const base = BOWLERS[p.style ?? 'swing'];
  const weary = m.tired[p.id] ?? 0;
  const kmh = (p.style ? p.pace : 104) * (1 - weary * 0.07) * (now(m)?.bowler === p.id ? edges(m).pace : 1);
  return { ...base, name: p.name, kmh: [kmh, kmh, kmh], arm: p.arm };
}
/** The field for this ball: one set by hand if it's still allowed, or a standard one. */
export function menFor(m: Match): Fielder[] {
  const i = now(m)!;
  // Between overs the last bowler's field stays where it is.
  const b = man(m, i.bowler ?? i.last)!;
  const plan = m.field[i.side ? 0 : 1];
  const limit = ringLimit(m);
  const own = plan.own[b.id];
  const side = man(m, i.striker)?.hand ?? 1;
  const spots: (string | Spot)[] = own && !illegal(own, limit, limited(m)) ? own : planField(plan.attack, limit, spinner(b));
  return menAt(spots, side, spinner(b), b.arm);
}
export const standardSpots = (attack: number, limit: number, spin: boolean): Spot[] => planField(attack, limit, spin).map((n) => (spin && n === 'Slip' ? { x: 2.1, y: -4.2 } : spotOf(n)));

/** Which of the side stands where: keeper and bowler as they are, the rest by their place in the list. */
export function fielderAt(m: Match, name: string | undefined, men: Fielder[] = menFor(m)): string | null {
  if (!name) return null;
  const i = now(m)!;
  const t = team(m, i.side ? 0 : 1);
  if (name === 'Keeper') return t.keeper;
  if (name === 'Bowler') return i.bowler;
  // Batters who don't bowl stand close in; bowlers go to the deep.
  const rest = t.players.filter((p) => p.id !== t.keeper && p.id !== i.bowler);
  const order = men.filter((f) => f.name !== 'Keeper' && f.name !== 'Bowler').sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
  return rest[order.findIndex((f) => f.name === name)]?.id ?? rest[0]?.id ?? null;
}
const settledOf = (m: Match) => {
  const i = now(m)!;
  const balls = i.bat.find((b) => b.id === i.striker)?.balls ?? 0;
  return 1 - Math.exp(-balls / (m.setup.kind === 't20' ? 12 : 22));
};
const legsOf = (level: number): Side11 => {
  const at = (k: keyof Side11) => between3(SIDES.map((s) => s[k]), level);
  return { legs: at('legs'), arm: at('arm'), react: at('react'), single: at('single') };
};
/** Nobody risks a sharp single with five days to bat. */
const side11 = (m: Match, difficulty: Level) => {
  const s = legsOf(0.7 + difficulty * 0.5);
  return m.setup.kind === 'test' ? { ...s, single: s.single + 0.45 } : s;
};
/** Umpires get nearly everything right that isn't close. */
function umpire(r: () => number, pad: Pad, out: boolean): Played['pad'] {
  const edge = Math.min(Math.abs(pad.hits), Math.abs(pad.high));
  const close = pad.pitched !== 'leg' && edge < 0.035;
  const wrong = r() < (close ? 0.36 : edge < 0.1 ? 0.12 : 0.03);
  return { ...pad, close, given: out !== wrong };
}

/** The computer's bowler runs in at you. */
export function sendDown(m: Match, difficulty: Level): Delivery {
  const i = now(m)!;
  const p = man(m, i.bowler)!;
  const side = man(m, i.striker)!.hand;
  const c = conditions(m);
  const own = bowlerFor(m, p);
  // Everyone's a yard slower at the easier levels, so there's time to see it.
  const slack = [0.88, 0.95, 1][difficulty]!;
  const b = { ...own, kmh: own.kmh.map((k) => k * slack) as [number, number, number] };
  const level = p.style ? clamp(levelOf(p.bowl, difficulty) - (m.tired[p.id] ?? 0) * 0.4 - (edges(m).loose - 1) * 0.6, 0, 2) : 0;
  // With an old ball that's going the other way, quicks go full; at the end of a limited innings everyone does.
  const death = limited(m) && ballsLeft(m) < m.setup.overs * 6 * 0.2;
  const only = !b.spin && level > 0.7 && draw(m) < (death ? 0.3 : c.reverse * 0.25) ? 'yorker' : !b.spin && death && level > 1 && draw(m) < 0.25 ? 'slower' : undefined;
  return bowl(() => draw(m), b, level, surfaceOf(m), side, only);
}
/** In a career the scoop has to be learnt. Until then, the nearest shot you do have. */
export const SCOOP = 0.3;
function learnt(p: Cricketer, s: Swing): Swing {
  if (s.aim === null || !p.skills) return s;
  const az = ((s.aim * p.hand + 540) % 360) - 180;
  if (Math.abs(az) >= 168 && skill(p, 'power') < SCOOP) return { ...s, aim: -150 * p.hand };
  return s;
}
/** You bat. A null swing leaves it. */
export function faceUp(m: Match, d: Delivery, s: Swing | null, difficulty: Level, men = menFor(m)): Played {
  const i = now(m)!;
  const p = man(m, i.striker)!;
  const r = () => draw(m);
  const help = LEVELS[difficulty];
  const good = clamp((p.bat - 20) / 75, 0, 1.05);
  const kind = d.bowler.spin ? skill(p, 'spin') : d.pitch.y > 8.2 ? skill(p, 'short') : skill(p, 'gaps');
  const settled = settledOf(m);
  const ease = edges(m).ease * help.ease * (0.92 + 0.2 * confidence(m, p.id).bat) * (0.74 + 0.3 * good) * (1 + (p.form ?? 0) * 0.05 + kind * 0.12);
  const known = s && learnt(p, lean(s, d, p.hand, help.lean));
  const contact = known && meet(r, d, known.loft ? { ...known, force: known.force * (1 + skill(p, 'power') * 0.12) } : known, { side: p.hand, settled, ease, read: help.read * (0.93 + 0.08 * good) + 0.04 * kind });
  return finish(m, d, contact, !!s, p, difficulty, men, false);
}
/** You bowl. `seen` is what this batter has faced lately. */
export function runIn(m: Match, a: Aim, difficulty: Level, seen: Delivery[], quiet: number, men = menFor(m), plan: Target | null = null): Played {
  const i = now(m)!;
  const p = man(m, i.bowler)!;
  const bat = man(m, i.striker)!;
  const r = () => draw(m);
  const craft = { fast: 'yorker', swing: 'swing', offspin: 'length', legspin: 'fool' }[p.style ?? 'swing'];
  const neat = 0.45 * clamp((p.bowl - 40) / 55, 0, 1) + 0.25 * Math.max(skill(p, craft), skill(p, 'length'));
  const who = bowlerFor(m, p);
  const e = edges(m);
  const sure = confidence(m, p.id).bowl;
  const ground = surfaceOf(m);
  if (who.spin) ground.grip *= rough(m, conditions(m).wear, a.x);
  const d = bowlAt(r, who, 1, ground, { ...a, fingers: beyond(gripOf(who, a.fingers), p.skills) ? null : a.fingers, error: a.error * (1 - neat * 0.35) * e.loose * (1.12 - 0.3 * sure) });
  const noBall = a.error > overstep(a.steady);
  const level = levelOf(bat.bat, difficulty);
  const good = plan && !noBall && !i.free ? landed(plan, a, d, who, difficulty) : 0;
  const trap = plan && trapOf(plan, good, bat.id, who.spin, difficulty, level, sure, m.setup.kind === 'test' ? 0.75 : 1);
  const settled = settledOf(m);
  const push = urgency(m);
  const mood = clamp({ test: 0.3, odi: 0.5, t20: 0.66 }[m.setup.kind] + push * 0.38 + (noBall || i.free ? 0.4 : 0), 0.05, 1);
  const swing = answer(r, d, { side: bat.hand, level, mood, settled, pressure: Math.min(1, quiet / 6) * (limited(m) ? 1 : 0.4), seen, trap });
  const contact = swing && meet(r, d, swing, { side: bat.hand, settled, ease: between3([0.7, 0.8, 0.94], level) * e.ease, read: readOf(d, level, seen), ...fooledBy(r, trap) });
  return { ...finish(m, d, contact, !!swing, bat, difficulty, men, noBall), landed: good };
}
function finish(m: Match, d: Delivery, contact: Contact | null, played: boolean, bat: Cricketer, difficulty: Level, men: Fielder[], noBall: boolean): Played {
  const r = () => draw(m);
  const extra = noBall ? ('no-ball' as const) : null;
  if (contact?.v) {
    const play = field(r, contact.at, contact.v, men, side11(m, difficulty), 1);
    const out: Out | null = play.caught && !noBall ? (play.by!.name === 'Keeper' ? 'caught behind' : 'caught') : null;
    return { delivery: d, contact, play, runs: play.caught ? 0 : play.runs, out, step: contact.step, extra };
  }
  const { out, step, pad } = past(d, bat.hand, played);
  const p = d.path.at[stepAt(d, 0.6)];
  const x = p.x * bat.hand;
  const tight = m.setup.kind === 'test' ? 0.35 : 0;
  const wide = !out && !noBall && !contact && !pad && (x > 0.95 + tight || x < -0.42 - tight * 1.4 || p.z > 2.05);
  const call = pad && umpire(r, pad, out === 'lbw');
  // The umpire's word is final until someone asks for a replay.
  const said = pad ? (call!.given && !noBall ? 'lbw' : null) : noBall ? null : out;
  return { delivery: d, contact, play: null, runs: 0, out: said, step, extra: noBall ? 'no-ball' : wide ? 'wide' : null, pad: call };
}
/** What the replay shows. A close one stays with the umpire, and keeps the review. */
export function review(p: Played): { out: boolean; kept: boolean; lines: string[] } {
  const pad = p.pad!;
  const hitting = pad.hits > 0 && pad.high > 0;
  const lines = [`Pitched ${pad.pitched === 'leg' ? 'outside leg' : pad.pitched === 'off' ? 'outside off' : 'in line'}`, 'Hit the pad in line', pad.close ? 'Umpire’s call on the stumps' : hitting ? 'Hitting the stumps' : pad.high <= 0 ? 'Going over the top' : 'Missing the stumps'];
  const out = pad.pitched === 'leg' ? false : pad.close ? pad.given : hitting;
  return { out, kept: out !== pad.given || pad.close, lines };
}
/** The ball as the scorer writes it. */
export function outcomeOf(m: Match, p: Played, men?: Fielder[]): Outcome {
  const by = fielderAt(m, p.play?.by?.name, men);
  const how = p.out === 'caught behind' ? 'caught' : p.out;
  // Every completed run changes who is on strike, so a run out needs nothing more said.
  return { runs: p.out && p.out !== 'run out' ? 0 : p.runs, boundary: p.play?.hit.rope != null && !p.play.by, extra: p.extra, out: how, fielder: how === 'caught' || how === 'run out' ? by : null };
}

/** Is this ball worth playing yourself, when you only want the big moments? */
export function matters(m: Match, me: string): boolean {
  const i = now(m)!;
  const late = limited(m) && ballsLeft(m) <= Math.max(12, m.setup.overs * 6 * 0.12);
  const want = i.target !== null ? i.target - i.runs : Infinity;
  if (i.striker === me) {
    const b = i.bat.find((x) => x.id === me)!;
    return b.balls < 6 || (b.runs >= 44 && b.runs < 50) || (b.runs >= 92 && b.runs < 100) || (b.runs >= 194 && b.runs < 200) || late || want <= 30 || i.wickets === 9;
  }
  if (i.bowler === me) {
    const w = i.bowl.find((x) => x.id === me)!;
    const facing = i.bat.find((x) => x.id === i.striker)!;
    return w.balls < 6 || facing.balls < 4 || late || want <= 30 || w.wickets % 5 === 4 || (i.over.length > 0 && i.over.at(-1)!.out);
  }
  return false;
}
export { HZ };
