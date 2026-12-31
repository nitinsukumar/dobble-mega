import { limited, man, now, skyNow, type Cricketer, type Match } from './match.ts';

/** Everything else that tips a ball one way or the other, on top of the pitch, the ball and how good they are. */
export interface Edges {
  /** the batter's timing: 1 is even, more is easier */
  ease: number;
  /** the bowler's control when letting go: 1 is even, less is better */
  loose: number;
  /** extra pace and extra swing from the breeze */
  pace: number; swing: number;
  /** what's worth telling the batter, and the bowler, most important first */
  bat: string[]; bowl: string[];
}
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const spins = (p: Cricketer) => p.style === 'offspin' || p.style === 'legspin';
/** A breezy day helps from one end and gets in the way at the other. */
export function windAt(m: Match): number {
  const day = (m.setup.seed >>> 5) + m.day * 7;
  if (day % 3 === 0) return 0;
  return Math.floor((now(m)?.balls ?? 0) / 6) % 2 ? 1 : -1;
}
export function edges(m: Match): Edges {
  const i = now(m)!;
  const e: Edges = { ease: 1, loose: 1, pace: 1, swing: 1, bat: [], bowl: [] };
  const p = man(m, i.striker);
  const w = man(m, i.bowler);
  if (!p || !w) return e;
  const { kind } = m.setup;
  const sky = skyNow(m);
  const b = i.bat.find((x) => x.id === p.id)!;
  const last = i.over;
  const say = (bat: string, bowl = bat) => { e.bat.push(bat); e.bowl.push(bowl); };

  // Getting your eye in is worked out elsewhere; this only says so.
  const eye = { test: 30, odi: 22, t20: 12 }[kind];
  if (b.balls < eye * 0.35) say('New to the crease', 'New batter');
  // Everyone would rather face one kind of bowling than the other.
  const likes = (p.spin ?? 0) * (spins(w) ? 1 : -1);
  e.ease *= 1 + likes * 0.07;
  if (Math.abs(likes) > 0.35) say(`${likes > 0 ? 'Good' : 'Weaker'} against ${spins(w) ? 'spin' : 'pace'}`, `${likes > 0 ? 'Likes' : 'Doesn’t like'} ${spins(w) ? 'spin' : 'pace'}`);
  const suits = (w.lefts ?? 0) * (p.hand === -1 ? 1 : -1);
  e.ease *= 1 - suits * 0.04;
  if (suits > 0.4) e.bowl.push(`You’re good to ${p.hand === -1 ? 'left' : 'right'}-handers`);
  // Nerves near a landmark, for anyone who hasn't been there often.
  const near = b.runs % 100;
  if (b.runs >= 90 && near >= 90) {
    e.ease *= 0.97 - 0.05 * clamp((80 - p.bat) / 40, 0, 1);
    say('Nervous nineties');
  }
  // A long stay in the sun.
  const long = clamp((b.balls - { test: 160, odi: 90, t20: 48 }[kind]) / { test: 200, odi: 70, t20: 36 }[kind], 0, 1);
  e.ease *= 1 - long * (sky === 'sun' ? 0.07 : 0.045);
  if (long > 0.35) say('Tiring', 'Batter’s tiring');
  // The over so far: a bowler who's been hit starts to spray it, one who's on a roll doesn't.
  const hit = last.filter((x) => x.runs >= 4).length;
  const quiet = last.length >= 3 && last.every((x) => !x.runs || x.out);
  if (hit >= 2) { e.loose *= 1.25; e.ease *= 1.03; say('Bowler’s rattled', 'Rattled: keep it simple'); }
  else if (quiet) { e.loose *= 0.85; say('Bowler’s on top', 'In rhythm'); }
  if (i.wickets && i.stand.balls < 6) { e.ease *= 0.97; e.bowl.unshift('Fresh wicket: attack'); }
  // The breeze: with it you're quicker, into it the ball swings more.
  const wind = windAt(m);
  if (wind && !spins(w)) {
    if (wind > 0) e.pace = 1.02; else e.swing = 1.3;
    if (!limited(m) || i.balls < 90) say(wind > 0 ? 'Wind behind the bowler' : 'Swinging into the wind', wind > 0 ? 'Wind behind you: quicker' : 'Into the wind: more swing');
  }
  const weary = m.tired[w.id] ?? 0;
  if (weary > 0.45) say('Tired bowler', 'You’re tired');
  return e;
}
/** Footmarks: from the third day there's rough outside a right-hander's leg stump, and a left-hander's off. */
export const rough = (m: Match, wear: number, x: number): number => (m.setup.kind === 'test' && wear > 0.3 && x < -0.16 && x > -0.75 ? 1 + wear * 0.9 : 1);
