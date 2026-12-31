import type { Rng } from './bowling.ts';
import { HZ, PITCH, ROPE, strike, type Hit, type V } from './flight.ts';
import type { Side } from './batting.ts';

export interface Fielder { name: string; x: number; y: number }
/** Places for a right-hander; they swap sides for a left-hander. */
const P: Record<string, [number, number]> = {
  Keeper: [0.35, -13], Slip: [1.9, -13.5], Gully: [8, -9], Point: [27, 2], Cover: [24, 17], 'Mid-off': [9, 42], 'Mid-on': [-9, 42],
  Midwicket: [-25, 15], 'Square leg': [-26, 1], 'Fine leg': [-32, -42], 'Third man': [27, -45], 'Deep cover': [54, 30], 'Deep midwicket': [-52, 32],
  'Second slip': [3.3, -13], 'Third slip': [4.7, -12.3], 'Leg slip': [-3, -11], 'Short leg': [-3.4, 2.2], 'Silly point': [3.2, 2.4], 'Short midwicket': [-12, 11], 'Extra cover': [18, 26], 'Backward point': [26, -6], 'Short fine leg': [-19, -15], 'Short third': [18, -20],
  'Deep point': [58, 2], 'Cow corner': [-40, 54], 'Deep extra cover': [42, 52], 'Long leg': [-46, -28],
  'Long-on': [-22, 72], 'Long-off': [22, 72], 'Deep square': [-60, 2], Bowler: [-0.9, PITCH - 3.5],
};
export const FIELDS = {
  attacking: { name: 'Attacking', about: 'Slips in, gaps in front.', at: ['Slip', 'Gully', 'Point', 'Cover', 'Mid-off', 'Mid-on', 'Midwicket', 'Fine leg', 'Square leg'] },
  balanced: { name: 'Balanced', about: 'One slip, singles on offer.', at: ['Slip', 'Point', 'Cover', 'Mid-off', 'Mid-on', 'Midwicket', 'Fine leg', 'Third man', 'Deep square'] },
  defensive: { name: 'Spread', about: 'Ones and twos, few boundaries.', at: ['Point', 'Deep cover', 'Long-off', 'Long-on', 'Deep midwicket', 'Fine leg', 'Third man', 'Cover', 'Midwicket'] },
} as const;
export type FieldName = keyof typeof FIELDS;

export function setField(name: FieldName, side: Side, spin: boolean): Fielder[] {
  return ['Keeper', ...FIELDS[name].at, 'Bowler'].map((n) => {
    const [x, y] = P[n];
    // The keeper and slip come up for spin, just outside off stump.
    if (spin && n === 'Keeper') return { name: n, x: 0.9 * side, y: -1.6 };
    if (spin && n === 'Slip') return { name: n, x: 2.1 * side, y: -4.2 };
    return { name: n, x: n === 'Bowler' ? x : x * side, y };
  });
}

export interface Play {
  hit: Hit;
  runs: number;
  caught: boolean;
  /** it reached them in the air: held or put down */
  chance: boolean;
  /** who gets to it, and the step they do */
  by: Fielder | null;
  step: number;
  at: V;
  /** the step a throw reaches the stumps, and which end it goes to: 0 the striker's, 1 the bowler's */
  back: number;
  end: 0 | 1;
}

/** How good a fielding side is: running speed, how far they reach, how long they take to react, and the time a quick single needs. */
export interface Side11 { legs: number; arm: number; react: number; single: number; /** how much harder a catch is for a keeper standing up to the stumps */ up?: number }
export const SIDES: readonly [Side11, Side11, Side11] = [
  { legs: 5, arm: 0.68, react: 0.58, single: 3.05 },
  { legs: 5.8, arm: 0.84, react: 0.5, single: 3.2 },
  { legs: 6.5, arm: 1, react: 0.43, single: 3.25 },
];
/** Finds who reaches a hit ball first, whether they hold it, and how many can be run. */
export function field(r: Rng, from: V, v: V, men: Fielder[], skill: Side11 = SIDES[1], outfield = 1): Play {
  const hit = strike(from, v, outfield);
  const land = hit.bounces[0] ?? Infinity;
  const end = hit.rope ?? hit.at.length - 1;
  let by: Fielder | null = null;
  let step = end;
  let caught = false;
  let chance = false;
  for (let i = 4; i <= end && !by; i++) {
    const p = hit.at[i];
    if (p.z > 2.7) continue;
    const t = i / HZ;
    for (const f of men) {
      const far = Math.hypot(p.x - f.x, p.y - f.y);
      // The bowler is still following through.
      const own = f.name === 'Bowler';
      const run = Math.max(0, t - (own ? 0.95 : skill.react)) * skill.legs;
      const close = f.name === 'Keeper' || f.name === 'Slip' || f.name === 'Gully';
      const arm = own ? 0.5 : close ? 1.2 : skill.arm;
      if (far > arm + run) continue;
      if (i < land && p.z > 0.06) {
        // One chance at it: harder at full stretch and off a fast ball close in.
        const s = Math.hypot(hit.v[i].x, hit.v[i].y, hit.v[i].z);
        const stretch = Math.max(0, far - 0.4 - run * 0.85) / arm;
        const hold = 0.97 - 0.35 * stretch - (t < 0.7 ? Math.max(0, s - 20) * 0.022 : 0) - (f.name === 'Keeper' && f.y > -3 ? skill.up ?? 0.27 : 0);
        caught = r() < hold;
        chance = true;
      } else if (Math.hypot(hit.v[i].x, hit.v[i].y) > 24 && far > 0.7) continue; // too quick to stop at a stretch
      by = f;
      step = i;
      break;
    }
  }
  if (!by && hit.rope === null) {
    // It has stopped before anyone got there: whoever is quickest goes and picks it up.
    const rest = hit.at[end];
    // The bowler's follow-through has already brought them down the pitch.
    const secs = (f: Fielder) => (f.name === 'Bowler' ? 0.5 + Math.max(0, Math.hypot(rest.x, rest.y - 11.5) - 0.5) / 7 : skill.react + Math.max(0, Math.hypot(rest.x - f.x, rest.y - f.y) - 0.5) / skill.legs);
    by = men.reduce((a, b) => (secs(b) < secs(a) ? b : a));
    step = Math.max(end, Math.round(secs(by) * HZ));
    while (hit.at.length <= step) {
      hit.at.push(rest);
      hit.v.push({ x: 0, y: 0, z: 0 });
    }
  }
  const at = hit.at[step];
  if (!by && hit.rope !== null) return { hit, runs: hit.six ? 6 : 4, caught: false, chance, by: null, step, at, back: step, end: 0 };
  const [near, far] = [Math.hypot(at.x, at.y), Math.hypot(at.x, at.y - PITCH)];
  const home = Math.min(near, far);
  const to: 0 | 1 = near <= far ? 0 : 1;
  // A dropped catch costs a second before the throw.
  const back = step / HZ + 0.95 + home / 27 + (chance && !caught ? 0.8 : 0);
  if (caught) return { hit, runs: 0, caught, chance, by, step, at, back: Math.round(back * HZ), end: to };
  const runs = Math.max(0, Math.min(3, Math.floor((back - skill.single) / 3.05) + 1));
  return { hit, runs, caught: false, chance, by, step, at, back: Math.round(back * HZ), end: to };
}
export { ROPE };

/** How far a fielder is outside the inner circle, metres; below zero is inside it. */
export const beyondRing = (p: { x: number; y: number }) => Math.hypot(p.x, p.y < 0 ? p.y : p.y > PITCH ? p.y - PITCH : 0) - 27.43;
export interface Spot { x: number; y: number }
const DEEP = {
  pace: ['Fine leg', 'Deep square', 'Third man', 'Deep cover', 'Long-on', 'Deep midwicket', 'Long-off'],
  spin: ['Long-on', 'Deep midwicket', 'Long-off', 'Deep cover', 'Deep square', 'Fine leg', 'Third man'],
};
const INNER = ['Cover', 'Mid-on', 'Mid-off', 'Midwicket', 'Point', 'Square leg', 'Short fine leg', 'Extra cover', 'Backward point'];
const HIDES: Record<string, string> = { 'Deep square': 'Square leg', 'Deep midwicket': 'Midwicket', 'Deep cover': 'Extra cover', 'Long-on': 'Mid-on', 'Long-off': 'Mid-off', 'Fine leg': 'Short fine leg', 'Third man': 'Backward point' };
/** Nine places for the outfielders, from all-out attack (1) to damage limitation (-1), with no more than `limit` outside the circle. */
export function planField(attack: number, limit: number, spin: boolean): string[] {
  const close = attack > 0.7 ? (spin ? ['Slip', 'Short leg', 'Silly point'] : ['Slip', 'Second slip', 'Gully']) : attack > 0.3 ? (spin ? ['Slip', 'Short leg'] : ['Slip', 'Second slip']) : attack > -0.4 ? ['Slip'] : [];
  const deep = DEEP[spin ? 'spin' : 'pace'].slice(0, Math.min(limit, attack > 0.7 ? 1 : attack > 0.3 ? 2 : attack > -0.4 ? 4 : attack > -0.75 ? 5 : 7));
  const hidden = new Set(deep.map((d) => HIDES[d]));
  const inner = INNER.filter((n) => !hidden.has(n));
  return [...close, ...deep, ...inner].slice(0, 9);
}
/** The nearest name anyone has for a place on the field, for a right-hander, leaving out those already used. */
export function placeName(p: Spot, used: Set<string> = new Set()): string {
  let best = 'Cover';
  let far = Infinity;
  for (const [name, [x, y]] of Object.entries(P)) {
    if (name === 'Keeper' || name === 'Bowler' || used.has(name)) continue;
    const d = Math.hypot(p.x - x, p.y - y) / (6 + Math.hypot(x, y) * 0.3);
    if (d < far) { far = d; best = name; }
  }
  return best;
}
/** All eleven: keeper, nine as asked for, and the bowler. Places are given for a right-hander. */
export function menAt(spots: readonly (string | Spot)[], side: Side, spin: boolean, arm: 1 | -1 = 1): Fielder[] {
  const used = new Set<string>();
  const men: Fielder[] = [spin ? { name: 'Keeper', x: 0.9 * side, y: -1.6 } : { name: 'Keeper', x: P.Keeper[0] * side, y: P.Keeper[1] }];
  for (const s of spots) {
    const name = typeof s === 'string' ? s : placeName(s, used);
    used.add(name);
    let [x, y] = typeof s === 'string' ? P[s] : [s.x, s.y];
    if (typeof s === 'string' && spin && name === 'Slip') [x, y] = [2.1, -4.2];
    men.push({ name, x: x * side, y });
  }
  men.push({ name: 'Bowler', x: P.Bowler[0] * arm, y: P.Bowler[1] });
  return men;
}
export const spotOf = (name: string): Spot => ({ x: P[name][0], y: P[name][1] });
/** Why a field isn't allowed, or null. Places are for a right-hander. */
export function illegal(spots: readonly Spot[], limit: number, limited: boolean): string | null {
  const out = spots.filter((s) => beyondRing(s) > 0.5).length;
  if (out > limit) return `Only ${limit} may stand outside the circle now. You have ${out}.`;
  if (spots.filter((s) => s.x < -1 && s.y < -0.5).length > 2) return 'Only two may stand behind square on the leg side.';
  if (limited && spots.filter((s) => s.x < 0).length > 5) return 'Only five may stand on the leg side.';
  if (spots.some((s) => Math.abs(s.x) < 1.7 && s.y > -1 && s.y < PITCH + 1)) return 'Nobody may stand on the pitch.';
  return null;
}

/** How far it is to the rope from the batter, going this many degrees from straight. */
export function toRope(a: number): number {
  const [x, y] = [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
  const [p, q, c] = [(x / ROPE.across) ** 2 + (y / ROPE.along) ** 2, (-2 * y * (PITCH / 2)) / ROPE.along ** 2, (PITCH / 2 / ROPE.along) ** 2 - 1];
  return (-q + Math.sqrt(q * q - 4 * p * c)) / (2 * p);
}
const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** Moves people from where the batter isn't scoring to where they are, and never outside the rules. */
export function guard(spots: readonly (string | Spot)[], places: readonly { a: number; deep: boolean }[], where: readonly number[], limit: number, limited: boolean): (string | Spot)[] {
  let men = [...spots];
  const at = (s: string | Spot) => (typeof s === 'string' ? spotOf(s) : s);
  const kept = new Set<string | Spot>();
  for (const g of places) {
    const far = (s: Spot) => beyondRing(s) > 0.5;
    const angle = (s: Spot) => (Math.atan2(s.x, s.y) * 180) / Math.PI;
    const there = men.find((s) => turn(angle(at(s)), g.a) < 16 && (!g.deep || far(at(s))) && Math.hypot(at(s).x, at(s).y) > 15);
    if (there) { kept.add(there); continue; }
    const r = g.deep ? toRope(g.a) - 5 : 26;
    const to = { x: Math.sin((g.a * Math.PI) / 180) * r, y: Math.cos((g.a * Math.PI) / 180) * r };
    const quiet = (s: string | Spot) => { const a = (angle(at(s)) + 360) % 360; const k = Math.round(a / 30) % 12; return where[k]! + (where[(k + 1) % 12]! + where[(k + 11) % 12]!) * 0.4; };
    // The slips stay as long as they're wanted; the quietest of the rest makes way.
    const order = men.filter((s) => !kept.has(s) && !(typeof s === 'string' && /lip|Gully|Short leg|Silly/.test(s))).sort((a, b) => quiet(a) - quiet(b));
    for (const who of order) {
      const next = men.map((s) => (s === who ? to : s));
      if (illegal(next.map(at), limit, limited)) continue;
      men = next;
      kept.add(to);
      break;
    }
  }
  return men;
}
