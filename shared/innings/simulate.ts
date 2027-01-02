import { LEVEL } from './confidence.ts';
import { edges } from './factors.ts';
import type { PitchName } from './flight.ts';
import { outside } from './laws.ts';
import { outsOf, rethink, USUAL_OUTS } from './notebook.ts';
import { bowlLine, capOf, draw, followOn, giveBall, limited, live, man, need, now, openInnings, quota, record, sendIn, settleExtra, skyNow, takeToss, team, totals, waiting, ballsLeft, canBowl, declare, wicketsIn, type Cricketer, type Kind, type Match, type Outcome } from './match.ts';

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const spins = (p: Cricketer) => p.style === 'offspin' || p.style === 'legspin';

/** What's usual between two average internationals: runs a ball off the bat, balls a wicket, and what the players' own figures average. */
const USUAL: Record<Kind, { runs: number; wicket: number; sr: number; econ: number; avg: number; bavg: number; wide: number }> = {
  test: { runs: 0.605, wicket: 1 / 60, sr: 0.52, econ: 3.34, avg: 31, bavg: 35, wide: 0.006 },
  odi: { runs: 0.885, wicket: 1 / 39.5, sr: 0.81, econ: 5.44, avg: 27, bavg: 35, wide: 0.024 },
  t20: { runs: 1.32, wicket: 1 / 22, sr: 1.21, econ: 8.34, avg: 20, bavg: 29, wide: 0.034 },
};
/** The players' own figures carry most of how scoring has changed since 2012; this is the rest. */
const era = (k: Kind, year: number) => 1 + (year - 2012) * (k === 't20' ? -0.004 : k === 'odi' ? -0.006 : 0.004);

/** The state of the ball, the pitch and the air: what a good captain is thinking about. All 0 to 1. */
export function conditions(m: Match): { swing: number; reverse: number; turn: number; bounce: number; wear: number; dew: number } {
  const i = now(m);
  const { kind, pitch } = m.setup;
  const sky = skyNow(m);
  // With a ball at each end, each is only half as old; since 2025 one of them does the last sixteen overs.
  const sent = i?.age ?? 0;
  const age = !m.laws || m.laws.balls === 'one' ? sent : m.laws.balls === 'two' || sent <= 204 ? sent / 2 : sent - 102;
  const played = m.innings.reduce((s, x) => s + x.balls, 0);
  const wear = kind === 'test' ? clamp(played / 2400, 0, 1) : clamp(played / 1500, 0, 0.4);
  const fresh = Math.exp(-age / (kind === 'test' ? 110 : 45));
  return {
    swing: clamp(fresh * (sky === 'cloud' ? 1 : sky === 'night' ? 0.75 : 0.6), 0, 1),
    reverse: kind !== 't20' && sky !== 'cloud' ? clamp((age - 210) / 150, 0, 1) * 0.8 : 0,
    turn: clamp((pitch === 'turning' ? 0.65 : pitch === 'lively' ? 0.12 : 0.25) + wear * 0.5, 0, 1),
    bounce: clamp((pitch === 'lively' ? 0.8 : pitch === 'turning' ? 0.25 : 0.5) - wear * 0.2, 0, 1),
    wear,
    dew: sky === 'night' && limited(m) && m.innings.length === 2 ? clamp((i?.balls ?? 0) / 150, 0, 0.7) : 0,
  };
}
/** Fielding limits: how many may stand outside the ring just now. */
export function ringLimit(m: Match): number {
  if (!limited(m)) return 9;
  if (m.setup.super) return 5;
  const over = Math.floor((now(m)?.balls ?? 0) / 6);
  if (m.laws) return outside(m.laws, over, capOf(m));
  const share = over / m.setup.overs;
  if (m.setup.kind === 't20') return share < 0.3 ? 2 : 5;
  return share < 0.2 ? 2 : share < 0.8 ? 4 : 5;
}
export const isPowerplay = (m: Match) => limited(m) && ringLimit(m) === 2;

/** How hard the batting side should be going, -1 to 1. */
export function urgency(m: Match): number {
  const i = now(m)!;
  const left = ballsLeft(m);
  const hands = wicketsIn(m) - i.wickets;
  if (m.setup.super) return i.target !== null && i.target - i.runs <= left * 0.8 ? 0.2 : 0.95;
  if (!limited(m)) {
    if (i.target !== null) {
      const want = i.target - i.runs;
      const rate = want / Math.max(1, left);
      if (rate > 1.1 || (rate > 0.7 && hands < 5)) return -0.75;
      return clamp((rate - 0.5) * 1.2, -0.3, 0.7);
    }
    if (m.innings.length === 3) {
      const lead = totals(m, i.side) - totals(m, i.side ? 0 : 1);
      if (lead > 180) return clamp((lead - 180) / 200, 0, 0.8);
    }
    return hands < 4 ? 0 : -0.1;
  }
  const all = capOf(m) * 6;
  const gone = i.balls / all;
  const free = clamp((hands - 10 * (1 - gone) * 0.85) / 5, -0.6, 0.5);
  let a = (m.setup.kind === 't20' ? 0.02 : -0.1) + free + (gone > 0.8 ? (gone - 0.8) * 3 : 0) + (isPowerplay(m) ? 0.1 : 0);
  if (i.target !== null) {
    const want = (i.target - i.runs) / Math.max(1, left);
    const par = USUAL[m.setup.kind].runs * (gone > 0.75 ? 1.25 : 1.02);
    a = clamp(Math.log(want / par) * 1.3, -0.7, 1) + free * 0.4;
  }
  return clamp(a, -0.75, 1);
}

export interface Odds { runs: number; wicket: number; wide: number }
/** How this ball is likely to go, from both players' figures and everything around them. */
export function odds(m: Match, push = urgency(m)): Odds {
  const i = now(m)!;
  const { kind, year, home } = m.setup;
  const u = USUAL[kind];
  const b = man(m, i.striker)!;
  const w = man(m, i.bowler)!;
  const line = i.bat.find((x) => x.id === b.id)!;
  const spin = spins(w);
  const c = conditions(m);
  // Each against the usual, then together.
  const bowlOut = w.econ / 6 / w.bavg / (u.econ / 6 / u.bavg);
  const batOut = b.sr / 100 / Math.max(4, b.avg) / (u.sr / u.avg);
  let runs = u.runs * era(kind, year) * (b.sr / 100 / u.sr) * (w.econ / u.econ);
  let wicket = u.wicket * batOut * Math.sqrt(bowlOut) * Math.pow(u.bavg / w.bavg, 0.5);
  if (!w.style) { runs *= 1.2; wicket *= 0.55; }
  const settled = 1 - Math.exp(-line.balls / (kind === 'test' ? 32 : kind === 'odi' ? 22 : 11));
  wicket *= 1.42 - 0.62 * settled;
  runs *= 0.8 + 0.28 * settled;
  // The nervous nineties are real, a little.
  if (line.runs >= 90 && line.runs < 100) wicket *= 1.08;
  runs *= Math.exp(0.42 * push);
  wicket *= Math.exp((push > 0 ? 0.62 : 0.5) * push);
  const lively = spin ? (c.turn - 0.3) * 0.5 : (c.swing - 0.25) * 0.45 + (c.bounce - 0.5) * 0.35 + c.reverse * 0.22;
  wicket *= 1 + lively - (spin ? c.dew * 0.3 : c.dew * 0.12);
  runs *= 1 - lively * 0.3 + c.dew * 0.08;
  // Turning away from the bat is harder than turning in.
  const away = spin ? (w.style === 'legspin' ? w.arm : -w.arm) * b.hand : 0;
  if (spin) wicket *= 1 + 0.06 * away;
  const weary = m.tired[w.id] ?? 0;
  wicket *= 1 - 0.3 * weary;
  runs *= 1 + 0.12 * weary;
  const form = (b.form ?? 0) * 0.12;
  wicket *= 1 - form - (w.form ?? 0) * -0.1;
  runs *= 1 + form * 0.5 - (w.form ?? 0) * 0.04;
  if (home !== null) { const h = home === i.side ? 1 : -1; wicket *= 1 - 0.035 * h; runs *= 1 + 0.015 * h; }
  const attack = m.field[i.side ? 0 : 1].attack;
  wicket *= 1 + 0.1 * attack;
  runs *= 1 + 0.09 * attack;
  if (limited(m)) {
    if (isPowerplay(m)) runs *= 1.04;
    if (i.balls > capOf(m) * 6 * 0.8) { runs *= 1.06; wicket *= 1.2; }
  }
  wicket *= 1 - (year - 2012) * (kind === 't20' ? 0.009 : kind === 'odi' ? 0.006 : -0.008);
  if (i.free) wicket = 0.004;
  return { runs: clamp(runs, 0.08, 2.9), wicket: clamp(wicket, 0.0025, 0.34), wide: u.wide * (1.3 - w.bowl / 160) * (1 + 0.4 * weary) };
}

const SHAPE: Record<Kind, readonly [number, number, number, number, number, number]> = {
  // 0, 1, 2, 3, 4, 6
  test: [0.735, 0.165, 0.032, 0.007, 0.056, 0.005], odi: [0.5, 0.345, 0.052, 0.005, 0.08, 0.018], t20: [0.36, 0.39, 0.065, 0.003, 0.118, 0.064],
};
const RUNS = [0, 1, 2, 3, 4, 6] as const;
/** Picks a scoring shot so that over many balls the mean comes out right. */
function score(roll: number, mean: number, kind: Kind): number {
  const base = SHAPE[kind];
  let t = 0;
  for (let n = 0; n < 7; n++) {
    let s = 0, a = 0, b = 0;
    RUNS.forEach((r, j) => { const p = base[j] * Math.exp(t * Math.min(r, 4.5)); s += p; a += p * r; b += p * r * Math.min(r, 4.5); });
    const got = a / s;
    const slope = b / s - got * got * 0.8;
    t += clamp((mean - got) / Math.max(0.2, slope), -0.7, 0.7);
  }
  const p = RUNS.map((r, j) => base[j] * Math.exp(t * Math.min(r, 4.5)));
  let n = roll * p.reduce((s, x) => s + x, 0);
  for (let j = 0; j < 6; j++) if ((n -= p[j]) <= 0) return RUNS[j];
  return 0;
}

/** Bowled, leg before, stumped and run out, as shares, off a quick and off a spinner. What's left is caught. */
const WAYS: Record<Kind, readonly [readonly number[], readonly number[]]> = {
  test: [[0.192, 0.165, 0.0005, 0.019], [0.165, 0.225, 0.045, 0.019]], odi: [[0.21, 0.097, 0.002, 0.066], [0.15, 0.135, 0.068, 0.066]], t20: [[0.215, 0.062, 0.002, 0.074], [0.15, 0.085, 0.072, 0.074]],
};
/** The same, tipped towards the ways this batter really gets out. */
function shares(m: Match, spin: boolean): number[] {
  const { kind } = m.setup;
  const usual = WAYS[kind][spin ? 1 : 0];
  const theirs = outsOf(man(m, now(m)!.striker)!, kind);
  const lean = (k: number) => theirs[k]! / USUAL_OUTS[kind][k]!;
  const w = [usual[0]! * lean(0), usual[1]! * lean(1), usual[2]! * lean(3), usual[3]!, (1 - usual.reduce((s, x) => s + x, 0)) * lean(2)];
  const all = w.reduce((s, x) => s + x, 0);
  return w.map((x) => x / all);
}
/** What the one you play as brings to a ball you didn't play: the skills you've trained, how sure of yourself you are, and the pressure you've built. */
function yourself(m: Match, o: Odds) {
  const i = now(m)!;
  const you = m.setup.star;
  if (!m.laws || !you || (i.striker !== you && i.bowler !== you)) return;
  const bat = i.striker === you;
  const s = man(m, you)?.skills;
  const mean = (list: string[]) => (s ? list.reduce((n, k) => n + (s[k] ?? 0), 0) / list.length : 0);
  const sure = (m.sure?.[you]?.[bat ? 'bat' : 'bowl'] ?? LEVEL) - LEVEL;
  if (bat) { o.wicket *= 1 - 0.15 * mean(['gaps', 'short', 'spin']) - 0.3 * sure; o.runs *= 1 + 0.12 * mean(['power', 'finish', 'running']) + 0.15 * sure; }
  else { o.wicket *= 1 + 0.15 * mean(['swing', 'yorker', 'fool']) + 0.4 * sure + 0.25 * (m.squeeze?.[i.striker!] ?? 0); o.runs *= 1 - 0.08 * mean(['length']) - 0.12 * sure; }
}
/** One ball without anyone watching. `bowlHard` is how much your side is going for wickets, -1 to 1. */
export function simulate(m: Match, push?: number, bowlHard = 0): Outcome {
  const i = now(m)!;
  const { kind } = m.setup;
  const o = odds(m, push);
  const tilt = edges(m).ease - 1;
  o.wicket *= 1 - tilt * 2.2;
  o.runs *= 1 + tilt * 1.2;
  yourself(m, o);
  o.wicket *= 1 + 0.22 * bowlHard;
  o.runs *= 1 + 0.18 * bowlHard;
  const r = () => draw(m);
  if (r() < o.wide) return { runs: 0, extra: 'wide', extras: r() < 0.06 ? 4 : 0 };
  const noBall = r() < (kind === 'test' ? 0.006 : 0.003);
  const field = team(m, i.side ? 0 : 1);
  const w = man(m, i.bowler)!;
  if (!noBall && r() < o.wicket) {
    const spin = spins(w);
    const x = r();
    const [b, l, s, ro] = m.laws ? shares(m, spin) : spin ? [0.17, 0.17, 0.07, 0.04] : [0.2, 0.15, 0.002, 0.045];
    const anyone = () => field.players[Math.floor(r() * field.players.length)].id;
    if (x < b) return { runs: 0, out: 'bowled' };
    if (x < b + l) return { runs: 0, out: 'lbw' };
    if (x < b + l + s) return { runs: 0, out: 'stumped', fielder: field.keeper };
    if (x < b + l + s + ro) return { runs: r() < 0.3 ? 1 : 0, out: 'run out', fielder: anyone(), partner: r() < 0.5 };
    return { runs: 0, out: 'caught', fielder: r() < (spin ? 0.12 : 0.34) ? field.keeper : anyone() };
  }
  if (!noBall && r() < 0.012) return { runs: 0, extra: r() < 0.7 ? 'leg bye' : 'bye', extras: r() < 0.12 ? 4 : 1 };
  const runs = score(r(), o.runs, kind);
  return { runs, boundary: runs >= 4, extra: noBall ? 'no-ball' : null };
}

// ---------- the computer's captain ----------

export function bestBowler(m: Match): string {
  const i = now(m)!;
  const side = team(m, i.side ? 0 : 1);
  const c = conditions(m);
  const over = Math.floor(i.balls / 6);
  const all = capOf(m);
  const left = all - over;
  const u = USUAL[m.setup.kind];
  const can = side.players.filter((p) => canBowl(m, p.id));
  const front = [...side.players].filter((p) => p.style && p.id !== side.keeper).sort((a, b) => b.bowl - a.bowl).slice(0, limited(m) ? 6 : 5);
  let best = can[0];
  let top = -Infinity;
  for (const p of can) {
    if (!p.style) continue;
    const spin = spins(p);
    const line = i.bowl.find((b) => b.id === p.id);
    const done = (line?.balls ?? 0) / 6;
    let s = p.bowl;
    s += spin ? (c.turn - 0.35) * 45 - (over < 10 && !limited(m) ? 35 : 0) - (limited(m) && isPowerplay(m) ? 18 : 0) - c.dew * 14 : (c.swing - 0.2) * 35 + c.reverse * 12;
    s -= (m.tired[p.id] ?? 0) * (limited(m) ? 45 : 150);
    if (limited(m)) {
      // Keep the best quick back for the end, and don't run out of bowlers.
      const spare = quota(m) - done;
      if (!spin && left > all * 0.2 && spare <= Math.ceil(all * 0.08) && p.bowl > 70) s -= 30;
      if (!spin && left <= all * 0.2) s += 10;
      s -= done * (m.setup.kind === 't20' ? 5 : 2.2);
    }
    if (!front.includes(p)) s -= 45;
    if (line && done >= 2) s += clamp((u.econ - (line.runs * 6) / line.balls) * 1.5, -9, 9) + line.wickets * 1.5;
    // In a super over it's whoever is best at the end, and you if that could be you.
    if (m.setup.super && p.id === m.setup.star && p.bowl >= 45) s += 200;
    s += draw(m) * 9;
    if (s > top) { top = s; best = p; }
  }
  return best.id;
}
/** Can the front-line bowlers still get through the overs? If not, someone else has to bowl. */
/** `sharp` is how many places a captain can guard against someone they've been watching. */
export function computerField(m: Match, sharp = 2) {
  const i = now(m)!;
  const c = conditions(m);
  const f = m.field[i.side ? 0 : 1];
  let a = 0;
  if (limited(m)) a = isPowerplay(m) ? 0.6 : i.balls > capOf(m) * 6 * 0.8 ? -0.9 : i.wickets >= 7 ? 0.4 : -0.3;
  else {
    a = 0.1 + (c.swing - 0.2) * 0.9 + (i.wickets >= 7 ? 0.4 : 0);
    const set = [i.striker, i.partner].some((id) => (i.bat.find((b) => b.id === id)?.runs ?? 0) > 60);
    if (set) a -= 0.5;
    if (i.target !== null && i.target - i.runs < 60) a -= 0.4;
  }
  f.attack = clamp(a, -1, 1);
  if (m.laws) for (const id of [i.striker, i.partner]) if (id && m.eyes?.[id]) rethink(m.eyes[id]!, sharp);
}
export function wantsToDeclare(m: Match): boolean {
  const i = now(m)!;
  if (limited(m) || i.target !== null || i.why || i.balls % 6 || i.balls < 60) return false;
  const lead = totals(m, i.side) - totals(m, i.side ? 0 : 1);
  const left = ballsLeft(m) / 6;
  const whole = (m.setup.overs * m.setup.days) / 450;
  if (m.innings.length === 1) return i.runs > 520 * whole && left < 300 * whole;
  if (m.innings.length === 2) return lead > 260 * whole && left < 220 * whole;
  return lead > Math.max(120, left * 3.7 + 20) && left < 130 * whole;
}

/** Settles whatever has to be decided the way a sound captain would. */
export function decide(m: Match, sharp = 2) {
  const n = need(m);
  switch (n.what) {
    case 'toss': {
      const c = m.setup;
      const bowl = limited(m) ? (c.sky === 'night' ? 0.68 : 0.52) : c.sky === 'cloud' || c.pitch === 'lively' ? 0.55 : 0.1;
      return takeToss(m, draw(m) < bowl ? 'bowl' : 'bat');
    }
    case 'follow-on': return followOn(m, ballsLeft(m) / 6 < m.setup.overs * 3.4 && (now(m)!.balls < 600 || draw(m) < 0.4));
    case 'openers':
      if (!now(m) || now(m)!.why) openInnings(m);
      while (now(m)!.bat.length < 2) sendIn(m, waiting(m)[0].id);
      return;
    case 'batter': {
      const i = now(m)!;
      const w = waiting(m);
      let who = w[0];
      if (i.next && w.some((p) => p.id === i.next)) who = w.find((p) => p.id === i.next)!;
      else if (limited(m) && ballsLeft(m) < capOf(m) * 6 * 0.25 && i.wickets < 6) who = w.slice(0, 3).reduce((a, b) => (b.sr > a.sr + 12 ? b : a));
      i.next = null;
      return sendIn(m, who.id);
    }
    case 'bowler': computerField(m, sharp); return giveBall(m, bestBowler(m));
  }
}
/** One step on: a decision, or a ball. */
export function step(whole: Match) {
  const m = live(whole);
  if (m !== whole) { step(m); return settleExtra(whole); }
  const n = need(m);
  if (n.what === 'done') return;
  if (n.what !== 'ball') return decide(m);
  if (wantsToDeclare(m)) return declare(m);
  record(m, simulate(m));
}
export function playOut(m: Match): Match {
  for (let n = 0; n < 20000 && !m.done; n++) step(m);
  return m;
}
export const PITCH_FOR: Record<string, PitchName[]> = {
  India: ['turning', 'turning', 'true'], 'Sri Lanka': ['turning', 'turning', 'true'], Bangladesh: ['turning', 'turning', 'true'], Pakistan: ['true', 'true', 'turning'], Afghanistan: ['turning', 'true'],
  Australia: ['lively', 'true', 'true'], 'South Africa': ['lively', 'lively', 'true'], England: ['lively', 'true', 'lively'], 'New Zealand': ['lively', 'lively', 'true'], 'West Indies': ['true', 'turning', 'lively'], Zimbabwe: ['true', 'turning'], Ireland: ['lively', 'true'],
};
export { bowlLine };
