import { BASE, bats, bowls, fame, freeDays, money, pass, pay, put, say, standing, sum, type Ask, type Career } from './career.ts';
import { hash, madeUpName, numbers, type Candidate } from './eleven.ts';
import type { Format, Role } from './library.ts';
import { draw } from './match.ts';
import { grade, help, monthOfStaff, tidy, yearOfStaff, type Job, type Person, type Talk } from './people.ts';

/** Your life off the field: what comes in, what goes out, what you own, and who you're bringing on. */
export interface Venture { id: string; paid: number; worth: number; since: number; /** how good it really is, -1 to 1, which nobody tells you */ q: number }
export interface Kid { id: string; name: string; born: number; role: Role; at: number; top: number }
export interface Pro extends Kid { club: string; caps: number }
export interface Life {
  /** the last month whose bills are settled, counting from year 0 */
  paid: number;
  /** what your side pays you, a year */
  wage: number;
  crew: Person[]; talks: Record<string, Talk>; gone: string[];
  /** your manager answers for the staff */
  hands: boolean;
  /** taxable income this year */
  made: number;
  /** months overdrawn */
  red: number;
  home: number; homeWorth: number; car: number; carWorth: number;
  saved: number; shares: number; sharesPaid: number;
  owns: Venture[];
  school: { level: number; kids: Kid[]; pros: Pro[] } | null;
}
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const monthNo = (c: Career) => c.year * 12 + new Date(Date.UTC(c.year, 0, clamp(c.day, 1, 365))).getUTCMonth();
const wageOf = (c: Career) => 8000 + Math.max(0, standing(c, 'test').bat + standing(c, 'test').bowl - 80) * 350 + (c.leads.club ? 6000 : 0);
export const CENTRAL = [0, 60_000, 200_000, 600_000] as const;

export const HOMES = [
  { name: 'Your family’s home', price: 0, month: 0 }, { name: 'A rented flat', price: 0, month: 350 }, { name: 'A flat of your own', price: 70_000, month: 200 },
  { name: 'A house with a garden', price: 280_000, month: 700 }, { name: 'A villa with a pool', price: 1_100_000, month: 2500 }, { name: 'An estate', price: 4_500_000, month: 9000 },
] as const;
export const CARS = [
  { name: 'Lifts and buses', price: 0, month: 0 }, { name: 'A scooter', price: 1500, month: 20 }, { name: 'A small hatchback', price: 14_000, month: 90 },
  { name: 'A big four-by-four', price: 48_000, month: 250 }, { name: 'A sports car', price: 170_000, month: 900 }, { name: 'A supercar', price: 480_000, month: 2500 },
] as const;
export const VENTURES = [
  { id: 'shop', name: 'Sports shop', price: 30_000, fame: 0, yields: 0.1, grows: 0.02, wild: 0.03, from: 2000, about: 'Bats, pads and your name over the door. Steady.' },
  { id: 'cafe', name: 'Restaurant', price: 110_000, fame: 8, yields: 0.14, grows: 0.02, wild: 0.07, from: 2000, about: 'Full every night, or shut within the year.' },
  { id: 'app', name: 'Start-up', price: 60_000, fame: 5, yields: -0.05, grows: 0, wild: 0.2, from: 2000, about: 'Most come to nothing. One in twenty makes a fortune.' },
  { id: 'film', name: 'Film', price: 220_000, fame: 20, yields: 0, grows: 0, wild: 0, from: 2000, about: 'You wait a year, then it’s a hit or it isn’t.' },
  { id: 'flats', name: 'Block of flats', price: 380_000, fame: 0, yields: 0.06, grows: 0.05, wild: 0.012, from: 2000, about: 'Rent every month. Dull, and safe.' },
  { id: 'team', name: 'Share in a franchise', price: 4_000_000, fame: 45, yields: 0.04, grows: 0.11, wild: 0.03, from: 2008, about: 'A seat in the owners’ box.' },
  { id: 'club', name: 'Franchise of your own', price: 45_000_000, fame: 65, yields: 0.04, grows: 0.1, wild: 0.03, from: 2008, about: 'All of it. Very few players ever get here.' },
] as const;
export const SCHOOLS = [
  { name: 'Two nets and a coach', price: 60_000, month: 800, places: 3 }, { name: 'A cricket school', price: 300_000, month: 3000, places: 5 }, { name: 'A centre of excellence', price: 1_200_000, month: 9000, places: 8 },
] as const;
/** What the nets, gym and the rest cost to keep up, a month. */
const upkeep = (c: Career) => (Object.keys(BASE) as (keyof typeof BASE)[]).reduce((n, k) => n + BASE[k].levels.slice(0, c.base[k]).reduce((t, l) => t + l[1], 0), 0) * 0.0025;

/** Your life off the field, made the first time it's asked for. Careers from before it existed bring their people with them. */
export function life(c: Career): Life {
  if (c.life) return c.life;
  const l: Life = (c.life = { paid: monthNo(c), wage: 0, crew: [], talks: {}, gone: [], hands: false, made: 0, red: 0, home: 0, homeWorth: 0, car: 0, carWorth: 0, saved: 0, shares: 0, sharesPaid: 0, owns: [], school: null });
  l.wage = wageOf(c);
  if (c.start === 'tour') return l;
  const old = c.staff;
  const gone = (c.life.paid % 12) + 1;
  const add = (job: Job, level: number, pay: number) => {
    const n = hash(`${c.me.name}/${job}`);
    l.crew.push({ id: `old-${job}`, name: madeUpName(c.me.country, n), job, at: [0, 36, 62, 88][level]!, top: [0, 50, 72, 92][level]!, born: c.year - 38 - (n % 14), trait: 'loyal', pay, until: c.year + 1, mood: 66 });
  };
  const fees = { coach: [0, 9000, 40_000, 160_000], physio: [0, 6000, 30_000, 110_000], agent: [0, 3000, 12_000, 40_000] };
  if (old.coach) for (const j of ['batting', 'bowling', 'fielding'] as const) add(j, old.coach, Math.round(fees.coach[old.coach]! / 3));
  if (old.physio) add('physio', old.physio, fees.physio[old.physio]!);
  if (old.agent) add('agent', old.agent, fees.agent[old.agent]!);
  c.staff = { coach: 0, physio: 0, agent: 0 };
  // Wages used to come at the end of the year and staff were paid at the start of it, so the year is squared up here.
  const due = Math.round(((l.wage + CENTRAL[c.central]!) * (gone - 1)) / 12 + (l.crew.reduce((n, p) => n + p.pay, 0) * (12 - gone)) / 12);
  if (gone > 1 && due > 0) pay(c, 'Wages and staff, squared up', due, false);
  return l;
}

// ---------- the month ----------

export interface Budget { in: number; out: number; lines: { what: string; n: number }[] }
/** What an ordinary month looks like, before match fees and anything lucky. */
export function budget(c: Career): Budget {
  const l = life(c);
  const lines = [
    { what: `${c.club} wages`, n: l.wage / 12 }, { what: `${c.me.country} contract`, n: CENTRAL[c.central]! / 12 },
    { what: 'Your people', n: -l.crew.reduce((n, p) => n + p.pay, 0) / 12 }, { what: 'Home', n: -HOMES[l.home]!.month }, { what: 'Car', n: -CARS[l.car]!.month },
    { what: 'Nets, gym and pool', n: -upkeep(c) }, { what: 'Academy', n: l.school ? -SCHOOLS[l.school.level - 1]!.month : 0 },
  ].map((x) => ({ ...x, n: Math.round(x.n) })).filter((x) => x.n);
  return { in: lines.reduce((n, x) => n + Math.max(0, x.n), 0), out: lines.reduce((n, x) => n - Math.min(0, x.n), 0), lines };
}
const BANDS = [[20_000, 0], [100_000, 0.15], [1_000_000, 0.25], [Infinity, 0.32]] as const;
/** The tax building up on this year's earnings. */
export function owed(c: Career): number {
  let [at, tax] = [0, 0];
  for (const [to, rate] of BANDS) { tax += Math.max(0, Math.min(life(c).made, to) - at) * rate; at = to; }
  return Math.round(tax * (1 - help(c, 'accounts') * 0.12));
}
/** Months until the money's gone if nothing else comes in. Null if it won't be. */
export function runway(c: Career): number | null { const b = budget(c); return b.out > b.in ? Math.max(0, Math.floor((c.cash - owed(c)) / (b.out - b.in))) : null; }
export const wealth = (c: Career) => { const l = life(c); return Math.round(c.cash + l.homeWorth + l.carWorth + l.saved + l.shares + l.owns.reduce((n, v) => n + v.worth, 0)); };

/** Pays every month that has gone by and hasn't been settled. Safe to call as often as you like. */
export function settleUp(c: Career, upto = monthNo(c)) {
  const l = life(c);
  if (c.start === 'tour' || c.over) return;
  while (l.paid < upto) { l.paid++; month(c, l); }
}
const bell = (c: Career) => draw(c) + draw(c) + draw(c) - 1.5;
function month(c: Career, l: Life) {
  const b = budget(c);
  pay(c, 'Wages', b.in);
  pay(c, 'Staff and running costs', -b.out);
  l.saved *= 1 + 0.04 / 12;
  l.shares *= draw(c) < 0.008 ? 0.74 : 1 + 0.009 + bell(c) * 0.075;
  l.carWorth *= 0.985;
  l.homeWorth *= 1 + 0.0032 + bell(c) * 0.008;
  for (const v of [...l.owns]) trade(c, l, v);
  if (l.school) for (const k of l.school.kids) k.at = Math.min(k.top, k.at + (k.top - k.at) * 0.016 * (1 + l.school.level * 0.3 + (help(c, 'batting') + help(c, 'bowling')) * 0.06));
  if (c.cash < 0) {
    l.red++;
    pay(c, 'Overdraft interest', c.cash * 0.015);
    if (l.red === 1) say(c, 'You’re overdrawn. Cut your costs or bring something in, or the bank will start selling things next month.', true);
    else rescue(c, l);
  } else l.red = 0;
  monthOfStaff(c);
}
/** The bank wants its money: the easiest thing to sell goes first, and one thing a month. */
function rescue(c: Career, l: Life) {
  if (l.saved >= 1) { say(c, 'The bank has emptied your savings.', true); pay(c, 'Savings', l.saved, false); l.saved = 0; return; }
  if (l.shares >= 1) { say(c, 'The bank has sold your shares.', true); sharesIn(c, -l.shares); return; }
  const v = l.owns.at(-1);
  if (v) { say(c, `The bank has sold your ${kind(v.id).name.toLowerCase()}, cheaply.`, true); v.worth *= 0.8; sellOut(c, v.id); return; }
  if (l.car > 1) { say(c, 'The car has gone to pay the bank.', true); pay(c, 'Sold the car', l.carWorth * 0.85, false); l.car = 0; l.carWorth = 0; return; }
  const p = [...l.crew].sort((a, b) => b.pay - a.pay)[0];
  if (p) { l.crew = l.crew.filter((x) => x !== p); c.asks = c.asks.filter((a) => a.data?.who !== p.id && a.data?.other !== p.id); say(c, `You couldn’t pay ${p.name}, so they’ve left.`, true); return; }
  if (l.school && l.red > 3) { say(c, 'Your academy has had to close.', true); l.school = null; return; }
  if (l.home > 0) { say(c, 'You’ve had to give up your home, and you’re back with your family.', true); pay(c, 'Sold your home', l.homeWorth * 0.9, false); l.home = 0; l.homeWorth = 0; }
}

// ---------- things to own ----------

/** What a change would cost, with the old one sold towards it. */
export const homeCost = (c: Career, i: number) => Math.round(HOMES[i]!.price - life(c).homeWorth);
export const carCost = (c: Career, i: number) => Math.round(CARS[i]!.price - life(c).carWorth);
export function buyHome(c: Career, i: number): boolean {
  const l = life(c);
  const cost = homeCost(c, i);
  if (!HOMES[i] || i === l.home || c.cash < cost) return false;
  pay(c, cost < 0 ? 'Moved somewhere smaller' : HOMES[i]!.name, -cost, false);
  l.home = i;
  l.homeWorth = HOMES[i]!.price;
  say(c, i ? `You’ve moved: ${HOMES[i]!.name.toLowerCase()}.` : 'You’ve moved back in with your family.');
  return true;
}
export function buyCar(c: Career, i: number): boolean {
  const l = life(c);
  const cost = carCost(c, i);
  if (!CARS[i] || i === l.car || c.cash < cost) return false;
  pay(c, i ? CARS[i]!.name : 'Sold the car', -cost, false);
  l.car = i;
  l.carWorth = CARS[i]!.price * 0.92;
  return true;
}
/** Into savings, or out of them with a minus. */
export function saveUp(c: Career, n: number): boolean {
  const l = life(c);
  n = Math.round(n);
  if (!n || n > c.cash || -n > Math.ceil(l.saved)) return false;
  l.saved = Math.max(0, l.saved + n);
  pay(c, n > 0 ? 'Into savings' : 'Out of savings', -n, false);
  return true;
}
/** Into shares, or out of them with a minus. Only the profit is taxed. */
export function sharesIn(c: Career, n: number): boolean {
  const l = life(c);
  n = Math.round(n);
  if (!n || n > c.cash || -n > Math.ceil(l.shares)) return false;
  if (n < 0) {
    const cost = l.sharesPaid * Math.min(1, -n / Math.max(1, l.shares));
    l.made += Math.max(0, -n - cost);
    l.sharesPaid -= cost;
  } else l.sharesPaid += n;
  l.shares = Math.max(0, l.shares + n);
  pay(c, n > 0 ? 'Bought shares' : 'Sold shares', -n, false);
  return true;
}
const kind = (id: string) => VENTURES.find((v) => v.id === id)!;
const truth = (c: Career, id: string) => (hash(`${c.me.name}/${c.since}/${id}/${c.year}`) % 2001) / 1000 - 1;
/** What your accountant makes of this year's. A better one is right more often. */
export function hint(c: Career, id: string): string | null {
  const g = grade(c, 'accounts');
  if (!g) return null;
  const q = truth(c, id) * (hash(`hint/${id}/${c.year}/${c.me.name}`) % 100 < [0, 28, 12, 3][g]! ? -1 : 1);
  return q > 0.3 ? 'Your accountant likes the look of it.' : q < -0.3 ? 'Your accountant would stay away.' : 'Your accountant says it could go either way.';
}
export const canBuy = (c: Career, id: string) => { const v = kind(id); return c.year >= v.from && !life(c).owns.some((o) => o.id === id) && fame(c) >= v.fame; };
export function buyInto(c: Career, id: string): boolean {
  const v = kind(id);
  if (!canBuy(c, id) || c.cash < v.price) return false;
  pay(c, v.name, -v.price, false);
  life(c).owns.push({ id, paid: v.price, worth: v.price, since: life(c).paid, q: truth(c, id) });
  return true;
}
export function sellOut(c: Career, id: string): boolean {
  const l = life(c);
  const v = l.owns.find((o) => o.id === id);
  if (!v || (id === 'film' && l.paid - v.since < 12 && c.cash >= 0)) return false;
  l.owns = l.owns.filter((o) => o !== v);
  pay(c, `Sold: ${kind(id).name}`, v.worth * 0.95, false);
  l.made += Math.max(0, v.worth * 0.95 - v.paid);
  return true;
}
/** A month in the life of something you own. */
function trade(c: Career, l: Life, v: Venture) {
  const k = kind(v.id);
  const end = (got: number, text: string) => { l.owns = l.owns.filter((o) => o !== v); if (got > 0) { pay(c, k.name, got, false); l.made += Math.max(0, got - v.paid); } say(c, text, true); };
  const months = l.paid - v.since;
  if (v.id === 'film') {
    if (months < 12) return;
    const x = Math.max(0, 0.98 + v.q * 0.9 + bell(c) * 0.8);
    return end(v.paid * x, x > 1.8 ? `Your film is a hit. You get ${money(v.paid * x)} back.` : x > 0.95 ? `Your film does all right. You get ${money(v.paid * x)} back.` : `Your film flops. You get ${money(v.paid * x)} back.`);
  }
  if (v.id === 'app' && months >= 24) {
    const x = v.q > 0.9 ? 10 : v.q > 0.5 ? 2.2 : 0;
    return end(v.paid * x, x ? `Somebody big buys your start-up. Your share is ${money(v.paid * x)}.` : 'Your start-up has run out of money, and that’s the end of it.');
  }
  v.worth = Math.max(0, v.worth * (1 + (k.grows + v.q * 0.07) / 12 + bell(c) * k.wild));
  const net = (v.worth * (k.yields + v.q * 0.07)) / 12;
  pay(c, k.name, net);
  if (v.id !== 'app' && v.worth < v.paid * 0.45) return end(v.worth * 0.5, `Your ${k.name.toLowerCase()} has closed. You get ${money(v.worth * 0.5)} back.`);
  if (['shop', 'cafe', 'flats'].includes(v.id) && draw(c) < 0.022) {
    const n = tidy(v.paid * 0.12);
    const what = { shop: 'The shop needs new stock before the season.', cafe: 'The kitchen needs replacing.', flats: 'The roof is letting in water.' }[v.id as 'shop'];
    put(c, { kind: 'fix', title: `Your ${k.name.toLowerCase()} needs ${money(n)}`, text: `${what} It’ll earn more if you pay, and less if you don’t.`, yes: `Pay ${money(n)}`, no: 'Leave it', data: { id: v.id, n } });
  }
}
export function mend(c: Career, a: Ask, yes: boolean) {
  const v = life(c).owns.find((o) => o.id === a.data!.id);
  if (!v) return;
  if (yes) { pay(c, `Repairs: ${kind(v.id).name}`, -Number(a.data!.n)); v.worth *= 1.08; }
  v.q = clamp(v.q + (yes ? 0.25 : -0.3), -1, 1);
}

// ---------- sponsors ----------

export interface Target { kind: 'runs' | 'wkts' | 'm'; n: number; /** where you stood when it was set */ from: number; /** the year it's judged */ due: number }
const COUNT = { runs: 'runs', wkts: 'wickets', m: 'matches' } as const;
export const targetSays = (t: { kind: string; n: number }) => `${t.n} ${COUNT[t.kind as 'runs']}`;
/** Something within reach in a year, for a sponsor to hope for. */
export function hoped(c: Career): { kind: Target['kind']; n: number } {
  const last = c.seasons.at(-1);
  const r = 0.75 + draw(c) * 0.4;
  if (bowls(c) && (!bats(c) || draw(c) < 0.5)) return { kind: 'wkts', n: Math.max(12, Math.round((last?.wkts ?? 22) * r)) };
  return bats(c) ? { kind: 'runs', n: Math.max(200, Math.round(((last?.runs ?? 450) * r) / 50) * 50) } : { kind: 'm', n: 12 };
}
export const newTarget = (c: Career, kind: Target['kind'], n: number): Target => ({ kind, n, from: sum(c)[kind], due: c.day < 130 ? c.year : c.year + 1 });
/** Asks a sponsor for more. They might pay it, refuse, or walk away. */
export function haggle(c: Career, id: number): string {
  const a = c.asks.find((x) => x.id === id);
  if (!a?.more || !a.data) return '';
  const good = 0.42 + help(c, 'agent') * 0.12 - Number(a.data.tries ?? 0) * 0.16;
  const x = draw(c);
  a.data.tries = Number(a.data.tries ?? 0) + 1;
  if (x < good) { a.data.fee = tidy(Number(a.data.fee) * 1.22); a.text = dealSays(a.data); if (a.data.tries >= 3) delete a.more; return `They’ll go to ${money(a.data.fee)}.`; }
  if (x > good + (1 - good) * 0.55) { c.asks = c.asks.filter((y) => y !== a); say(c, `${a.data.name} have gone elsewhere.`); return `${a.data.name} have gone elsewhere.`; }
  delete a.more;
  return 'That’s as high as they’ll go.';
}
export const dealSays = (d: NonNullable<Ask['data']>) => `${money(Number(d.fee))} a year for two years, and ${money(Number(d.fee) * 0.4)} more in any year you get ${targetSays({ kind: String(d.kind), n: Number(d.n) })}. They’ll want a day of your time now and then.`;

// ---------- the academy ----------

const ROLES: Role[] = ['batter', 'bowler', 'batter', 'allrounder', 'bowler', 'keeper'];
export const SCHOOL_FAME = 10;
export function openSchool(c: Career): boolean {
  const l = life(c);
  const next = SCHOOLS[l.school?.level ?? 0];
  if (!next || c.cash < next.price) return false;
  pay(c, next.name, -next.price);
  if (l.school) l.school.level++; else { l.school = { level: 1, kids: [], pros: [] }; say(c, 'Your academy opens its doors.', true); }
  intake(c, l);
  return true;
}
function intake(c: Career, l: Life) {
  const s = l.school!;
  while (s.kids.length < SCHOOLS[s.level - 1]!.places) {
    const id = `kid-${c.nextId++}`;
    const at = 16 + draw(c) * 16 + s.level * 2;
    s.kids.push({ id, name: madeUpName(c.me.country, Math.floor(draw(c) * 1e6)), born: c.year - 14 - Math.floor(draw(c) * 3), role: ROLES[Math.floor(draw(c) * ROLES.length)]!, at, top: Math.min(94, 40 + draw(c) * 32 + draw(c) * 14 + s.level * 2 + help(c, 'scout') * 3) });
  }
}
/** A day of your own time with one of them. */
export function mentor(c: Career, id: string): boolean {
  const k = life(c).school?.kids.find((x) => x.id === id);
  if (!k || freeDays(c) < 1) return false;
  k.at = Math.min(k.top, k.at + Math.max(0.4, (k.top - k.at) * 0.06));
  pass(c, 1, 0.4);
  return true;
}
/** How far they might go, as well as anyone can tell. */
export const promise = (k: Kid) => (k.top >= 80 ? 'Could play for the country' : k.top >= 66 ? 'Could be a regular' : k.top >= 54 ? 'Might make it' : 'Loves the game');
function yearOfSchool(c: Career, l: Life) {
  const s = l.school!;
  for (const k of [...s.kids]) {
    const age = c.year - k.born;
    if (age < 18 || (k.at < 46 && age < 21)) continue;
    s.kids = s.kids.filter((x) => x !== k);
    if (k.at < 46) { say(c, `${k.name} leaves your academy to do something else.`); continue; }
    const sides = [...new Set(c.comps.filter((x) => x.level === 'club').flatMap((x) => x.sides))];
    const club = draw(c) < 0.5 || !sides.length ? c.club : sides[Math.floor(draw(c) * sides.length)]!;
    s.pros.push({ ...k, club, caps: 0 });
    if (s.pros.length > 14) s.pros.shift();
    pay(c, `${club} sign ${k.name}`, tidy((k.at - 38) ** 2 * 90));
    say(c, `${k.name}, from your academy, turns professional with ${club}.`, true);
  }
  for (const p of s.pros) {
    const age = c.year - p.born;
    p.at = age > 33 ? p.at - 2 : Math.min(p.top, p.at + (p.top - p.at) * 0.3);
    if (p.at >= 71 && age < 36) { if (!p.caps) say(c, `${p.name}, who started at your academy, is picked for ${c.me.country}.`, true); p.caps += 8; }
  }
  intake(c, l);
}
const PLACE: Record<Role, number> = { batter: 3.5, keeper: 6.5, allrounder: 6, bowler: 9 };
/** Your old pupils who'd be in this side's squad. */
export function grads(c: Career, team: string, f: Format): Candidate[] {
  return (c.life?.school?.pros ?? []).filter((p) => p.club === team || (p.caps > 0 && team === c.me.country && p.at >= 71)).map((p) => {
    const n = hash(p.id + p.name);
    const [bat, bowl] = (p.role === 'bowler' ? [p.at - 38, p.at] : p.role === 'allrounder' ? [p.at - 5, p.at - 5] : [p.at, 12]).map((x) => Math.round(clamp(x, 5, 99))) as [number, number];
    const styles = ['fast', 'medium', 'offspin', 'legspin'] as const;
    return { id: p.id, name: p.name, country: c.me.country, role: p.role, hand: n % 4 ? 'R' : 'L', arm: n % 5 ? 'R' : 'L', bowls: bowl > 30 ? styles[n % 4]! : null, bat, bowl, ...numbers(f, bat, bowl), load: bowl > 30 ? { test: 140, odi: 54, t20: 22 }[f] : 0, matches: 8, place: PLACE[p.role] };
  });
}

// ---------- the turn of the year ----------

/** December's books: sponsors' targets, then the taxman. */
export function closeBooks(c: Career) {
  const l = life(c);
  settleUp(c, c.year * 12 + 11);
  for (const s of c.sponsors) {
    if (!s.goal || s.goal.due > c.year) continue;
    const got = sum(c)[s.goal.kind] - s.goal.from;
    if (got >= s.goal.n) { pay(c, `${s.name} bonus`, s.fee * 0.4); s.fee = tidy(s.fee * 1.1); say(c, `You hit ${s.name}’s target of ${targetSays(s.goal)}, and earn the bonus.`, true); }
    else { s.fee = tidy(s.fee * 0.8); say(c, `${s.name} hoped for ${targetSays(s.goal)} and got ${got}. They’re paying less next year.`); }
    s.goal = { ...s.goal, from: sum(c)[s.goal.kind], due: c.year + 1 };
  }
  const tax = owed(c);
  if (tax) say(c, `Your tax for ${c.year} comes to ${money(tax)}.`);
  pay(c, 'Tax', -tax);
  l.made = 0;
}
/** And January's: this year's wage, contracts, and a new class. */
export function openBooks(c: Career) {
  const l = life(c);
  l.wage = wageOf(c);
  l.talks = {};
  settleUp(c);
  yearOfStaff(c);
  if (l.school) yearOfSchool(c, l);
}
