import { EARNED, lean, meet, past, stepAt, type Can, type Contact, type Out, type Pad, type Swing } from './batting.ts';
import { BOWLERS, EFFORT, overstep, beyond, bowl, bowlAt, between3, gripOf, type Aim, type Ball, type Bowler, type Delivery, type Style } from './bowling.ts';
import { SIDES, field, guard, illegal, menAt, planField, spotOf, type Fielder, type Play, type Side11, type Spot } from './field.ts';
import { HZ, PITCHES, type Surface } from './flight.ts';
import { ballsLeft, capOf, draw, limited, man, now, team, type Cricketer, type Match, type Outcome } from './match.ts';
import { edges, rough } from './factors.ts';
import { LEVELS, SET, type Level, type Result } from './nets.ts';
import { confidence } from './confidence.ts';
import { bouncersLeft } from './laws.ts';
import { askAgain, freshness, movedTo, noticed, timesUsed, tried, weakOf } from './notebook.ts';
import { helped, landed, strain, trapOf, weakness, type Target, type Way } from './plans.ts';
import { answer, fooledBy, readOf, RUSHED } from './robot.ts';
import { conditions, ringLimit, urgency } from './simulate.ts';
import { boost, DRILL, skill } from './skills.ts';

/** Where the match meets the middle: real players, real conditions, one ball played by hand. */
export interface Played extends Result {
  extra: 'wide' | 'no-ball' | null;
  /** how well it carried out the plan, 0 to 1 */
  landed?: number;
  /** a ball on the pad: what the umpire said, and what the replay would show */
  pad?: Pad & { given: boolean; close: boolean };
  /** a catch behind, or a noise that sounded like one: whether the bat really touched it, and what the umpire said */
  edge?: { touched: boolean; given: boolean };
  /** byes and leg byes, and how many of those or of extra wides they ran */
  bye?: 'bye' | 'leg bye'; more?: number;
  /** a run out at the other end */
  partner?: boolean;
  /** one bouncer too many */
  high?: boolean;
  /** the ball that showed you how to get this batter out */
  learnt?: Way;
}
/** Has this over had all the bouncers it's allowed? */
export const shortsGone = (m: Match) => !!m.laws && bouncersLeft(m.laws, now(m)?.short ?? 0) === 0;
/** How a batter tends to go: from their record, or for matches from before that, made up. */
export const weakIn = (m: Match, bat: Cricketer, spin: boolean): Way => (m.laws ? weakOf(bat, spin, m.setup.kind) : weakness(bat.id, spin));
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
export const spinner = (p: Cricketer | null) => p?.style === 'offspin' || p?.style === 'legspin';
/** A rating out of 99 as a level from 0 to 2, eased or toughened by the difficulty. */
export const levelOf = (rating: number, difficulty: Level) => clamp((rating - 38) / 26 + (difficulty - 1) * 0.45, 0, 2);
export { skill };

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
  const { spots, side, b } = spotsFor(m);
  return menAt(spots, side, spinner(b), b.arm);
}
/** What the captain has just done about where you score, once, and only if somebody really moved. */
export function whoMoved(m: Match): string {
  const e = m.eyes?.[now(m)?.striker ?? ''];
  if (!e?.fresh) return '';
  const g = e.fresh;
  delete e.fresh;
  const { spots, usual } = spotsFor(m);
  return spots.some((s) => typeof s !== 'string' && !usual.includes(s) && Math.abs((((Math.atan2(s.x, s.y) * 180) / Math.PI - g.a + 540) % 360) - 180) < 1) ? movedTo(g) : '';
}
function spotsFor(m: Match) {
  const i = now(m)!;
  // Between overs the last bowler's field stays where it is.
  const b = man(m, i.bowler ?? i.last)!;
  const plan = m.field[i.side ? 0 : 1];
  const limit = ringLimit(m);
  const own = plan.own[b.id];
  const side = man(m, i.striker)?.hand ?? 1;
  const usual: (string | Spot)[] = planField(plan.attack, limit, spinner(b));
  const eye = m.eyes?.[i.striker!];
  const spots: (string | Spot)[] = own && !illegal(own, limit, limited(m)) ? own : eye?.men?.length ? guard(usual, eye.men, eye.seen!, limit, limited(m)) : usual;
  return { spots, usual, side, b };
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
  const at = (k: 'legs' | 'arm' | 'react' | 'single') => between3(SIDES.map((s) => s[k]), level);
  return { legs: at('legs'), arm: at('arm'), react: at('react'), single: at('single') };
};
/** Nobody risks a sharp single with five days to bat. */
const side11 = (m: Match, difficulty: Level) => {
  const s = legsOf(0.7 + difficulty * 0.5);
  const lead = team(m, now(m)!.side ? 0 : 1).captain;
  if (m.laws && lead === m.setup.star) s.react *= 1 - boost(man(m, lead), 'captain');
  return m.setup.kind === 'test' ? { ...s, single: s.single + 0.45 } : s;
};
/** Umpires get nearly everything right that isn't close. */
function umpire(r: () => number, pad: Pad, out: boolean): Played['pad'] {
  const edge = Math.min(Math.abs(pad.hits), Math.abs(pad.high));
  const close = pad.pitched !== 'leg' && edge < 0.035;
  const wrong = r() < (close ? 0.36 : edge < 0.1 ? 0.12 : 0.03);
  return { ...pad, close, given: out !== wrong };
}

/** What each kind of bowler tries after being hit. */
const CHANGES: Record<Style, Ball[]> = { fast: ['bouncer', 'slower', 'cutter', 'yorker'], swing: ['slower', 'bouncer', 'inswing', 'yorker'], offspin: ['arm', 'topspin'], legspin: ['googly', 'topspin'] };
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
  const death = limited(m) && ballsLeft(m) < capOf(m) * 6 * 0.2;
  const short = !m.laws || bouncersLeft(m.laws, i.short ?? 0) > 0;
  // Word gets round about how you've been getting out.
  const known = m.laws ? noticed(m.eyes?.[i.striker!]) : null;
  const again = known && draw(m) < 0.4 ? askAgain(known.tag, b, side) : null;
  // Hit them for four, and they think again.
  const stung = m.laws && (i.over.at(-1)?.runs ?? 0) >= 4 && draw(m) < 0.45;
  const change = stung ? CHANGES[b.id].filter((x) => x !== 'bouncer' || short) : [];
  const only = change.length ? change[Math.floor(draw(m) * change.length)] : again && (again !== 'bouncer' || short) ? again : !b.spin && level > 0.7 && draw(m) < (death ? 0.3 : c.reverse * 0.25) ? 'yorker' : !b.spin && death && level > 1 && draw(m) < 0.25 ? 'slower' : undefined;
  let d = bowl(() => draw(m), b, level, surfaceOf(m), side, only);
  for (let k = 0; !short && d.ball === 'bouncer' && k < 9; k++) d = bowl(() => draw(m), b, level, surfaceOf(m), side, k > 5 ? 'stock' : undefined);
  return d;
}
/** In a career some shots have to be learnt. */
export const canPlay = (p: Pick<Cricketer, 'skills'> | null | undefined): Can => (id) => !p?.skills || !EARNED[id] || skill(p, EARNED[id].skill) >= EARNED[id].at;
/** Until you have the scoop, the nearest shot you do. */
function learnt(p: Cricketer, s: Swing): Swing {
  if (s.aim === null || !p.skills) return s;
  const az = ((s.aim * p.hand + 540) % 360) - 180;
  if (Math.abs(az) >= 168 && !canPlay(p)('scoop')) return { ...s, aim: -150 * p.hand };
  return s;
}
/** Batting a little harder than it first was, once it had been played for a while. */
const CHALLENGE = 0.975;
/** You bat. A null swing leaves it. */
export function faceUp(m: Match, d: Delivery, s: Swing | null, difficulty: Level, men = menFor(m)): Played {
  const i = now(m)!;
  const p = man(m, i.striker)!;
  const r = () => draw(m);
  const help = LEVELS[difficulty];
  const good = clamp((p.bat - 20) / 75, 0, 1.05);
  const kind = d.bowler.spin ? skill(p, 'spin') : d.pitch.y > 8.2 ? skill(p, 'short') : skill(p, 'gaps');
  const settled = settledOf(m);
  const sure = confidence(m, p.id).bat;
  const ease = edges(m).ease * help.ease * CHALLENGE * (0.92 + 0.2 * sure) * (s?.loft ? 0.8 + 0.24 * sure : 1) * (0.74 + 0.3 * good) * (1 + (p.form ?? 0) * 0.05 + kind * 0.12 + (m.laws && limited(m) && ballsLeft(m) <= capOf(m) * 6 * 0.2 ? boost(p, 'finish') : 0));
  const known = s && learnt(p, lean(s, d, p.hand, help.lean, canPlay(p)));
  const contact = known && meet(r, d, known.loft ? { ...known, force: known.force * (1 + skill(p, 'power') * 0.12) } : known, { side: p.hand, can: canPlay(p), strong: 1 + SET * settled, settled, ease, read: help.read * (0.93 + 0.08 * good) + 0.04 * kind });
  const b = finish(m, d, contact, !!s, p, difficulty, men, false, false);
  if (m.laws && b.play && !b.play.caught) b.play.back = Math.round(b.play.back * (1 + boost(p, 'running')));
  return b;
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
  // The surer you are, the more there is when you reach for it. It takes it out of you, though.
  if (a.pace === 1) who.kmh = who.kmh.map((k) => k * (1 + 0.05 * sure)) as [number, number, number];
  if (a.pace && m.laws) m.tired[p.id] = clamp((m.tired[p.id] ?? 0) + EFFORT[a.pace].tires * (who.spin ? 0.0045 : 0.0085), 0, 1);
  const ground = surfaceOf(m);
  if (who.spin) ground.grip *= rough(m, conditions(m).wear, a.x);
  const d = bowlAt(r, who, 1, ground, { ...a, fingers: beyond(gripOf(who, a.fingers), p.skills) ? null : a.fingers, error: a.error * (1 - neat * 0.35) * e.loose * (1.12 - 0.3 * sure) });
  const high = !!m.laws && d.ball === 'bouncer' && !bouncersLeft(m.laws, i.short ?? 0);
  const noBall = high || a.error > overstep(a.steady);
  const level = levelOf(bat.bat, difficulty);
  const good = plan && !noBall && !i.free ? landed(plan, a, d, who, difficulty) : 0;
  const weak = weakIn(m, bat, who.spin);
  const fresh = m.laws && plan ? freshness(timesUsed(m.book, bat.id, plan.plan)) : 1;
  const trap = plan && trapOf(plan, good, weak, who.spin, difficulty, level, sure, m.setup.kind === 'test' ? 0.8 : 1, fresh * (m.laws && plan ? 1 + boost(p, DRILL[plan.plan] ?? 'fool') : 1), helped(plan, a.pace) * strain(m.squeeze?.[bat.id] ?? 0));
  const learnt = m.laws && plan?.last && good && tried(m, bat.id, who.spin, { id: plan.plan, way: plan.way }, weak);
  const settled = settledOf(m);
  const push = urgency(m);
  const mood = clamp({ test: 0.3, odi: 0.5, t20: 0.66 }[m.setup.kind] + push * 0.38 + (noBall || i.free ? 0.4 : 0), 0.05, 1);
  const swing = answer(r, d, { side: bat.hand, level, mood, settled, pressure: Math.min(1, quiet / 6) * (limited(m) ? 1 : 0.4), seen, trap });
  const drawn = trap?.way === 'nick';
  const fooled = fooledBy(r, trap);
  // Drawn wider by a spinner, they sometimes miss it altogether, and they're out of their ground.
  if (swing && fooled.near && trap!.way === 'skied') swing.step -= Math.round(RUSHED * HZ);
  if (m.laws && who.spin && drawn && fooled.fooled && !fooled.near && r() < 0.2) fooled.fooled = 0.12;
  const contact = swing && meet(r, d, swing, { side: bat.hand, settled, ease: between3([0.7, 0.8, 0.94], level) * e.ease, read: readOf(d, level, seen) + (m.laws && who.spin ? 0.07 : 0), ...fooled });
  const b: Played = { ...finish(m, d, contact, !!swing, bat, difficulty, men, noBall, true, drawn && !!fooled.fooled && !fooled.near), landed: good, ...(learnt ? { learnt: weak } : {}), ...(high ? { high } : {}) };
  // They push for one more than there is: sometimes the throw's wide, and sometimes it isn't.
  if (m.laws && b.play?.by && !b.play.caught && !b.out && !b.edge && b.runs < 3 && r() < 0.007 + 0.014 * Math.max(0, push)) {
    if (r() < 0.5 - boost(p, 'throw')) { b.runs++; b.play.back += Math.round(1.6 * HZ); }
    else { b.out = 'run out'; b.partner = r() < 0.5; }
  }
  return b;
}
/** How much harder edges are to hold standing up to the stumps: any old one, and one the keeper was waiting for. */
const UP = 0.4;
const DRAWN = 0.3;
function finish(m: Match, d: Delivery, contact: Contact | null, played: boolean, bat: Cricketer, difficulty: Level, men: Fielder[], noBall: boolean, bowling: boolean, /** the bowler set them up to edge it, so the keeper is waiting for it */ drawn = false): Played {
  const r = () => draw(m);
  const extra = noBall ? ('no-ball' as const) : null;
  if (contact?.v) {
    const play = field(r, contact.at, contact.v, men, { ...side11(m, difficulty), ...(m.laws && { up: drawn ? DRAWN : UP }) }, 1);
    const behind = play.caught && play.by!.name === 'Keeper';
    let out: Out | null = play.caught && !noBall ? (behind ? 'caught behind' : 'caught') : null;
    // The faintest of touches is easy to miss from the other end.
    const edge = m.laws && out && behind && contact.how === 'edge' ? { touched: true, given: r() > ((contact.gap ?? 0) > 0.08 ? 0.16 : 0.03) } : undefined;
    if (edge && !edge.given) out = null;
    return { delivery: d, contact, play, runs: play.caught ? 0 : play.runs, out, step: contact.step, extra, ...(edge ? { edge } : {}) };
  }
  // Lured into a gap between bat and pad, there's less leg in the way.
  const { out, step, pad } = past(d, bat.hand, played, m.laws && bowling && played ? ((contact?.gap ?? 0) > 0.098 ? 0.03 : 0.06) : undefined);
  const p = d.path.at[stepAt(d, 0.6)];
  const x = p.x * bat.hand;
  const tight = m.setup.kind === 'test' ? 0.35 : 0;
  const wide = !out && !noBall && !contact && !pad && (x > 0.95 + tight || x < -0.42 - tight * 1.4 || p.z > 2.05);
  const call = pad && umpire(r, pad, out === 'lbw');
  // The umpire's word is final until someone asks for a replay.
  const said = pad ? (call!.given && !noBall ? 'lbw' : null) : noBall ? null : out;
  const b: Played = { delivery: d, contact, play: null, runs: 0, out: said, step, extra: noBall ? 'no-ball' : wide ? 'wide' : null, pad: call };
  if (!m.laws || noBall) return b;
  if (wide) return r() < 0.05 ? { ...b, more: 4 } : b;
  if (out || said) return b;
  if (pad) return played && r() < 0.5 ? { ...b, bye: 'leg bye', more: r() < 0.08 ? 4 : 1 } : b;
  const spin = d.bowler.spin;
  const shot = contact?.shot;
  if (contact && spin && shot!.foot === 'front' && r() < (drawn ? 0.6 : contact.loft ? 0.4 : shot!.id === 'defend' ? 0.04 : 0.13)) return { ...b, out: 'stumped' };
  // A noise as it goes past: every so often it wasn't the bat.
  if (contact && m.laws.reviews && (contact.gap ?? 9) < 0.115 && r() < 0.05) return { ...b, out: 'caught behind', edge: { touched: false, given: true } };
  // And some that go past just as close make no noise at all, so asking is never a sure thing.
  if (contact && m.laws.reviews && (contact.gap ?? 9) < 0.115 && r() < 0.12) b.edge = { touched: false, given: false };
  if (r() < (spin ? 0.036 : 0.028)) return { ...b, bye: 'bye', more: r() < (spin ? 0.15 : 0.35) ? 4 : 1 };
  return b;
}
/** What the replay shows. A close one stays with the umpire; whether you keep the review then depends on the year. */
export function review(p: Played, keep = true): { out: boolean; kept: boolean; lines: string[] } {
  if (p.edge) {
    const { touched, given } = p.edge;
    return { out: touched, kept: touched !== given, lines: ['Clean catch', touched ? 'A spike as it passes the bat' : 'Daylight between bat and ball', touched ? 'It’s an edge' : 'No edge'] };
  }
  const pad = p.pad!;
  const hitting = pad.hits > 0 && pad.high > 0;
  const lines = [`Pitched ${pad.pitched === 'leg' ? 'outside leg' : pad.pitched === 'off' ? 'outside off' : 'in line'}`, 'Hit the pad in line', pad.close ? 'Umpire’s call on the stumps' : hitting ? 'Hitting the stumps' : pad.high <= 0 ? 'Going over the top' : 'Missing the stumps'];
  const out = pad.pitched === 'leg' ? false : pad.close ? pad.given : hitting;
  return { out, kept: out !== pad.given || (pad.close && keep), lines };
}
/** Changes a decision after a replay, and pays for it if it was a bad call. */
export function overturn(m: Match, p: Played, side: 0 | 1) {
  const r = review(p, m.laws?.keep);
  p.out = r.out ? (p.edge ? 'caught behind' : 'lbw') : null;
  if (r.out) { delete p.bye; delete p.more; }
  if (!r.kept) m.reviews[side]--;
  return r;
}
/** Would the computer's side send this one upstairs? They're usually right, but not always. */
export function theyReview(m: Match, p: Played, side: 0 | 1): boolean {
  if (!m.laws || !m.reviews[side] || (!p.pad && !p.edge) || p.extra === 'no-ball' || now(m)!.free) return false;
  const given = (p.edge ?? p.pad)!.given;
  // Batters ask about being given out, fielders about not.
  if (given !== (now(m)!.side === side)) return false;
  const wrong = review(p).out !== given;
  if (p.edge) return draw(m) < (wrong ? 0.8 : 0.06);
  const near = p.pad!.pitched !== 'leg' && p.pad!.hits > -0.07 && p.pad!.high > -0.07;
  return draw(m) < (wrong ? 0.6 : given ? 0.14 : near ? 0.12 : 0);
}
/** The ball as the scorer writes it. */
export function outcomeOf(m: Match, p: Played, men?: Fielder[]): Outcome {
  const by = fielderAt(m, p.play?.by?.name, men);
  const how = p.out === 'caught behind' ? 'caught' : p.out;
  // Every completed run changes who is on strike, so a run out needs nothing more said.
  const keeper = team(m, now(m)!.side ? 0 : 1).keeper;
  return {
    runs: p.out && p.out !== 'run out' ? 0 : p.runs, boundary: p.play?.hit.rope != null && !p.play.by, extra: p.extra ?? (p.out ? null : p.bye ?? null), out: how, fielder: p.out === 'stumped' || p.out === 'caught behind' ? keeper : how === 'caught' || how === 'run out' ? by : null,
    ...(p.more && !p.out ? { extras: p.more } : {}), ...(p.partner ? { partner: true } : {}), ...(p.high ? { high: true } : {}), ...(m.laws && p.delivery.ball === 'bouncer' ? { short: true } : {}),
  };
}

/** Is this ball worth playing yourself, when you only want the big moments? */
export function matters(m: Match, me: string): boolean {
  const i = now(m)!;
  const late = limited(m) && ballsLeft(m) <= Math.max(12, capOf(m) * 6 * 0.12);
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
