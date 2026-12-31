import { BATTING, BOWLING, fame, money, pay, put, say, type Ask, type Career, type Skill } from './career.ts';
import { hash, madeUpName } from './eleven.ts';
import { draw } from './match.ts';
import { life } from './wealth.ts';
import { NATIONS } from './world.ts';

/** The people who work for you: who they are, what they cost, and how they feel about it. */
export type Job = 'batting' | 'bowling' | 'fielding' | 'physio' | 'fitness' | 'food' | 'mind' | 'analyst' | 'scout' | 'accounts' | 'agent';
export type Trait = 'steady' | 'patient' | 'hard' | 'loyal' | 'keen' | 'modest' | 'famous' | 'sunny' | 'prickly';
export interface Person { id: string; name: string; job: Job; /** how good, out of 100, and how good they could get */ at: number; top: number; born: number; trait: Trait; /** a year */ pay: number; until: number; mood: number; /** a year someone last asked about money */ asked?: number }
export interface Talk { ask: number; left: number }

export const JOBS: Record<Job, { name: string; does: string; k: number }> = {
  batting: { name: 'Batting coach', does: 'Batting sessions teach you more, and harder ones open.', k: 3.5 },
  bowling: { name: 'Bowling coach', does: 'Bowling sessions teach you more, and harder ones open.', k: 3.5 },
  fielding: { name: 'Fielding coach', does: 'Fielding and captaincy sessions teach you more, and harder ones open.', k: 2.5 },
  physio: { name: 'Physio', does: 'Fewer injuries, and they heal faster.', k: 5 },
  fitness: { name: 'Fitness trainer', does: 'Matches and training tire you less, and your legs last longer.', k: 3.5 },
  food: { name: 'Nutritionist', does: 'You recover faster between matches.', k: 2 },
  mind: { name: 'Mind coach', does: 'You start matches surer of yourself, and bad form hurts less.', k: 3 },
  analyst: { name: 'Analyst', does: 'A report on their best batters before every match.', k: 3 },
  scout: { name: 'Talent scout', does: 'Finds better people to hire, and better youngsters for an academy.', k: 2 },
  accounts: { name: 'Accountant', does: 'You pay less tax, and hear which investments look sound.', k: 2.5 },
  agent: { name: 'Manager', does: 'Better sponsors, auction prices and contracts, for a cut of them.', k: 2 },
};
export const TRAITS: Record<Trait, { name: string; about: string }> = {
  steady: { name: 'Steady', about: 'Does the job.' },
  patient: { name: 'Patient', about: 'You learn more from sessions that go badly.' },
  hard: { name: 'Hard taskmaster', about: 'You learn faster, and tire more.' },
  loyal: { name: 'Loyal', about: 'Won’t be tempted away, and minds less about money.' },
  keen: { name: 'Ambitious', about: 'Improves fast, and wants paying for it.' },
  modest: { name: 'Modest', about: 'Asks for less than they’re worth.' },
  famous: { name: 'Big name', about: 'Costs more, and gets you noticed.' },
  sunny: { name: 'Good company', about: 'Lifts everyone who works for you.' },
  prickly: { name: 'Prickly', about: 'Falls out with the others.' },
};
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
/** To two figures, the way people talk about pay. */
export const tidy = (n: number) => { const p = 10 ** Math.max(1, Math.floor(Math.log10(Math.max(10, n))) - 1); return Math.round(n / p) * p; };
/** What someone this good is paid, a year. */
export const worth = (p: Pick<Person, 'job' | 'at' | 'trait'>) => tidy(JOBS[p.job].k * 1000 * 2 ** ((p.at - 35) / 10.5) * (p.trait === 'modest' ? 0.75 : p.trait === 'famous' ? 1.3 : 1));
/** How well known you have to be before they'd work for you. */
export const wants = (p: Person) => Math.round(Math.max(0, (p.at - 58) * 1.3) + (p.trait === 'famous' ? 8 : 0));
export const crewOf = (c: Career): Person[] => life(c).crew;
export const who = (c: Career, job: Job): Person | undefined => crewOf(c).find((p) => p.job === job);
/** 0 with nobody, about 1 for a beginner, 3 for the very best. Someone unhappy gives you less. */
export const help = (c: Career, job: Job): number => { const p = who(c, job); return p ? clamp((p.at / 30) * (0.8 + Math.min(p.mood, 90) / 300), 0, 3.2) : 0; };
/** 0 to 3, in whole steps, which a bad week doesn't change. */
export const grade = (c: Career, job: Job): number => { const p = who(c, job); return p ? clamp(Math.round(p.at / 30), 1, 3) : 0; };
export const coachFor = (s: Skill): Job => (BATTING.includes(s) ? 'batting' : BOWLING.includes(s) ? 'bowling' : 'fielding');
/** Everyone you meet can be tempted by a bigger name, and a manager opens doors. */
export const pull = (c: Career) => fame(c) + help(c, 'agent') * 5;

// ---------- finding and hiring ----------

const season = (c: Career) => Math.floor(life(c).paid / 3);
const roll = (key: string) => { let s = hash(key) || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return ((s ^ (s >>> 15)) >>> 0) / 2 ** 32; }; };
const list = Object.keys(TRAITS) as Trait[];
/** Who's looking for work this quarter. The same people however often you look. */
export function market(c: Career, job: Job): Person[] {
  const l = life(c);
  const eye = help(c, 'scout');
  const bands: [number, number][] = [[28, 46], [46, 66], [64, 95], ...(eye >= 0.9 ? [[50, 80] as [number, number]] : []), ...(eye >= 2 ? [[70, 97] as [number, number]] : [])];
  return bands.map(([a, b], i): Person => {
    const id = `${job}-${season(c)}-${i}`;
    const r = roll(`${c.me.name}/${c.since}/${id}`);
    r();
    const at = Math.round(a + r() * (b - a));
    const age = Math.round(27 + r() * 22 + at * 0.12);
    // The cheapest is always somebody without airs.
    const trait = list[Math.floor(r() * list.length)]!;
    const p: Person = { id, name: madeUpName(NATIONS[Math.floor(r() * NATIONS.length)]!, Math.floor(r() * 1e6)), job, at, top: Math.round(clamp(at + r() * (60 - age * 0.7), at, 99)), born: c.year - age, trait: i === 0 && trait === 'famous' ? 'steady' : trait, pay: 0, until: 0, mood: 60 };
    if (r() < 0.6) p.name = madeUpName(c.me.country, Math.floor(r() * 1e6));
    p.pay = worth(p);
    return p;
  }).filter((p) => !l.gone.includes(p.id) && !l.crew.some((x) => x.id === p.id));
}
/** Where the talking has got to. */
export const haggleOver = (c: Career, p: Person): Talk => (life(c).talks[p.id] ??= { ask: worth(p), left: 3 });
/** The least they'd take, which they don't tell you. Longer contracts and a good manager bring it down. */
const least = (c: Career, p: Person, years: number) => worth(p) * (0.74 + (hash(`least/${p.id}/${c.me.name}`) % 20) / 100 - (years - 1) * 0.04 - help(c, 'agent') * 0.02);
export interface Answer { how: 'yes' | 'no' | 'gone' | 'cannot'; said: string }
export function offer(c: Career, p: Person, n: number, years: number): Answer {
  const l = life(c);
  if (l.gone.includes(p.id)) return { how: 'gone', said: `${p.name} isn’t interested any more.` };
  if (wants(p) > pull(c)) return { how: 'cannot', said: `${p.name} wants to work with a bigger name.` };
  if (c.cash < n / 4) return { how: 'cannot', said: 'You’d need three months’ pay in the bank.' };
  const t = haggleOver(c, p);
  const low = least(c, p, years);
  if (n >= low) {
    const old = who(c, p.job);
    if (old) letGo(c, old);
    l.crew.push({ ...p, pay: Math.round(n), until: c.year + years - 1, mood: clamp(62 + (n / worth(p) - 1) * 90, 30, 90) });
    delete l.talks[p.id];
    say(c, `${p.name} joins you as ${JOBS[p.job].name.toLowerCase()}, for ${money(n)} a year.`, true);
    return { how: 'yes', said: `${p.name} shakes your hand.` };
  }
  t.left -= n < low * 0.7 ? 2 : 1;
  if (t.left <= 0) { l.gone.push(p.id); if (l.gone.length > 60) l.gone.shift(); delete l.talks[p.id]; return { how: 'gone', said: `${p.name} thanks you for your time, and leaves.` }; }
  t.ask = tidy(Math.max(low, t.ask - (t.ask - Math.max(n, low)) * 0.45));
  return { how: 'no', said: n < low * 0.7 ? `${p.name} looks insulted. It’s ${money(t.ask)} or nothing.` : `Not enough. ${p.name} would come for ${money(t.ask)}.` };
}
/** Three months' pay, unless the contract has run out. */
export const payOff = (c: Career, p: Person) => (p.until < c.year ? 0 : Math.round(p.pay / 4));
export function letGo(c: Career, p: Person) {
  const l = life(c);
  pay(c, `Pay-off for ${p.name}`, -payOff(c, p));
  l.crew = l.crew.filter((x) => x !== p);
  c.asks = c.asks.filter((a) => a.data?.who !== p.id && a.data?.other !== p.id);
  say(c, `${p.name} no longer works for you.`);
}
const leaves = (c: Career, p: Person, why: string) => { p.until = 0; life(c).crew = crewOf(c).filter((x) => x !== p); c.asks = c.asks.filter((a) => a.data?.who !== p.id && a.data?.other !== p.id); say(c, why, true); };
export const feels = (p: Person) => (p.mood >= 72 ? 'Loves it here' : p.mood >= 50 ? 'Happy' : p.mood >= 34 ? 'Restless' : 'Wants out');

// ---------- as time goes by ----------

const STAFF_ASKS = ['raise', 'poach', 'row', 'renew'];
/** Asks you, or your manager if you've left the staff to them. */
function bring(c: Career, a: Omit<Ask, 'id'>) {
  if (!life(c).hands || !who(c, 'agent')) return put(c, a);
  const p = crewOf(c).find((x) => x.id === a.data!.who)!;
  const extra = Number(a.data!.pay ?? p.pay) - p.pay;
  // They'll agree to anything you can afford, and back whoever's better at their job.
  const other = crewOf(c).find((x) => x.id === a.data!.other);
  settleStaff(c, { ...a, id: 0 }, a.kind === 'row' ? p.at >= (other?.at ?? 0) : c.cash > 0 && extra < Math.max(2000, c.cash * 0.12));
}
/** What a month does to them. At most one of them brings you something. */
export function monthOfStaff(c: Career) {
  const l = life(c);
  const crew = [...l.crew];
  for (const p of crew) {
    p.at = Math.min(p.top, p.at + (p.top - p.at) * (p.trait === 'keen' ? 0.028 : 0.013));
    const rest = crew.filter((x) => x !== p);
    const aim = 58 + clamp((p.pay / worth(p) - 1) * 90, -45, 25) * (p.trait === 'loyal' ? 0.3 : 1) + (rest.some((x) => x.trait === 'sunny') ? 8 : 0) - (rest.some((x) => x.trait === 'prickly') ? 8 : 0) - l.red * 14;
    p.mood = clamp(p.mood + (aim - p.mood) * 0.16, 0, 100);
    if (p.mood < 14) leaves(c, p, `${p.name} has had enough, and walks out.`);
    else if (p.until < c.year && c.day > 85) leaves(c, p, `${p.name}’s contract ran out, and they’ve moved on.`);
  }
  if (c.asks.some((a) => STAFF_ASKS.includes(a.kind))) return;
  const job = (p: Person) => JOBS[p.job].name.toLowerCase();
  const now = l.paid;
  const cross = l.crew.find((p) => p.mood < 40 && p.pay < worth(p) * 0.95 && now - (p.asked ?? 0) >= 4 && p.until >= c.year);
  if (cross) {
    cross.asked = now;
    return bring(c, { kind: 'raise', title: `${cross.name} wants a rise`, text: `Your ${job(cross)} is on ${money(cross.pay)} a year, and others would pay ${money(worth(cross))}.`, yes: `Pay ${money(worth(cross))}`, no: 'Say no', data: { who: cross.id, pay: worth(cross) } });
  }
  const x = draw(c);
  const good = l.crew.filter((p) => p.at > 52 && p.trait !== 'loyal' && p.mood < 80 && p.until >= c.year);
  if (good.length && x < 0.02 + good.length * 0.008) {
    const p = good[Math.floor(draw(c) * good.length)]!;
    const n = tidy(Math.max(p.pay, worth(p)) * (1.15 + draw(c) * 0.3));
    return bring(c, { kind: 'poach', title: `Someone wants ${p.name}`, text: `Another player has offered your ${job(p)} ${money(n)} a year. They’re on ${money(p.pay)} with you.`, yes: `Match it`, no: 'Let them go', data: { who: p.id, pay: n } });
  }
  const sore = l.crew.find((p) => p.trait === 'prickly');
  if (sore && l.crew.length > 1 && draw(c) < 0.05) {
    const rest = l.crew.filter((p) => p !== sore);
    const other = rest[Math.floor(draw(c) * rest.length)]!;
    return bring(c, { kind: 'row', title: `${sore.name} and ${other.name} have fallen out`, text: `Your ${job(sore)} and your ${job(other)} aren’t speaking. Whoever you back will remember it, and so will the other.`, yes: `Back ${sore.name}`, no: `Back ${other.name}`, data: { who: sore.id, other: other.id } });
  }
}
/** Your answer. False if it wasn't about the staff. */
export function settleStaff(c: Career, a: Ask, yes: boolean): boolean {
  if (!STAFF_ASKS.includes(a.kind)) return false;
  const p = crewOf(c).find((x) => x.id === a.data!.who);
  if (!p) return true;
  const up = (n: number) => { p.pay = n; p.mood = clamp(p.mood + 22, 0, 100); };
  if (a.kind === 'raise') { if (yes) { up(Number(a.data!.pay)); say(c, `${p.name} is now on ${money(p.pay)} a year.`); } else { p.mood = clamp(p.mood - 14, 0, 100); say(c, `${p.name} takes no for an answer, for now.`); } }
  if (a.kind === 'poach') { if (yes) { up(Number(a.data!.pay)); say(c, `${p.name} stays, on ${money(p.pay)} a year.`); } else leaves(c, p, `${p.name} leaves to work for someone else.`); }
  if (a.kind === 'renew') { if (yes) { p.pay = Number(a.data!.pay); p.until = c.year + 1; p.mood = clamp(p.mood + 10, 0, 100); say(c, `${p.name} signs for two more years.`); } else leaves(c, p, `${p.name}’s contract is up, and you part ways.`); }
  if (a.kind === 'row') {
    const other = crewOf(c).find((x) => x.id === a.data!.other);
    if (other) { const [won, lost] = yes ? [p, other] : [other, p]; won.mood = clamp(won.mood + 10, 0, 100); lost.mood = clamp(lost.mood - 24, 0, 100); say(c, `You back ${won.name}. ${lost.name} won’t forget it.`); }
  }
  return true;
}
/** New Year: people retire, and contracts come up. */
export function yearOfStaff(c: Career) {
  for (const p of [...crewOf(c)]) {
    if (c.year - p.born >= 66) { leaves(c, p, `${p.name} retires. You’ll need a new ${JOBS[p.job].name.toLowerCase()}.`); continue; }
    if (p.until >= c.year) continue;
    const n = tidy(Math.max(p.pay * 0.9, worth(p) * (p.trait === 'loyal' ? 0.92 : 1)));
    bring(c, { kind: 'renew', title: `${p.name}’s contract is up`, text: `Your ${JOBS[p.job].name.toLowerCase()} would stay two more years for ${money(n)} a year. They’re on ${money(p.pay)}.`, yes: 'Sign them', no: 'Let them go', data: { who: p.id, pay: n } });
  }
}
