import type { Style } from './bowling.ts';
import type { Bowls, Role } from './library.ts';
import type { Cricketer, Eleven, Kind, Outs } from './match.ts';

/** What the server sends for each player who could be picked. */
export interface Candidate {
  id: string; name: string; country: string | null; role: Role; hand: 'L' | 'R' | null; arm: 'L' | 'R' | null; bowls: Bowls | null;
  bat: number; bowl: number; avg: number; sr: number; bavg: number; econ: number;
  /** balls bowled a match, matches that year, usual place in the order */
  load: number; matches: number; place: number | null;
  spin?: number | null; lefts?: number | null;
  /** how often they've really been bowled, leg before, caught and stumped */
  outs?: Outs;
}
const STYLE: Record<Bowls, Style> = { fast: 'fast', medium: 'swing', offspin: 'offspin', legspin: 'legspin', orthodox: 'offspin', wrist: 'legspin' };
/** km/h for a quick, or a spinner, of that rating. */
const PACE: Record<Bowls, (r: number) => number> = { fast: (r) => 128 + r * 0.16, medium: (r) => 118 + r * 0.12, offspin: () => 84, legspin: () => 81, orthodox: () => 85, wrist: () => 80 };
export function cricketer(c: Candidate): Cricketer {
  const arm = c.arm === 'L' ? -1 : 1;
  const style = c.bowls && (c.load >= 3 || c.bowl >= 40) ? STYLE[c.bowls] : null;
  return { id: c.id, name: c.name, bat: c.bat, bowl: c.bowl, avg: c.avg, sr: c.sr, bavg: c.bavg, econ: c.econ, hand: c.hand === 'L' ? -1 : 1, arm, style, pace: Math.round(PACE[c.bowls ?? 'medium'](c.bowl)), role: c.role, ...(c.spin ? { spin: c.spin } : {}), ...(c.lefts ? { lefts: c.lefts } : {}), ...(c.outs ? { outs: c.outs } : {}) };
}
/** How much a captain wants them, for the job: their skill, and whether they were a regular. */
const regular = (c: Candidate, most: number) => (Math.min(1, c.matches / Math.max(1, most * 0.6)) - 1) * 14;

/** The best eleven from a squad: a keeper, five who bowl, and batters to fill, in batting order. */
export function pickEleven(name: string, squad: Candidate[], kind: Kind, turning = false): Eleven {
  const most = Math.max(1, ...squad.map((c) => c.matches));
  const pool = [...squad];
  const eleven: Candidate[] = [];
  const take = (score: (c: Candidate) => number, ok: (c: Candidate) => boolean = () => true) => {
    let best: Candidate | null = null;
    let top = -Infinity;
    for (const c of pool) {
      const s = ok(c) ? score(c) : -Infinity;
      if (s > top) { top = s; best = c; }
    }
    if (best) { eleven.push(best); pool.splice(pool.indexOf(best), 1); }
    return best;
  };
  const keep = (c: Candidate) => c.role === 'keeper';
  const spins = (c: Candidate) => c.bowls === 'offspin' || c.bowls === 'legspin' || c.bowls === 'orthodox' || c.bowls === 'wrist';
  const bowls = (c: Candidate) => !!c.bowls && !keep(c) && c.load >= (kind === 't20' ? 9 : 24);
  // A side with two keepers in form plays one of them as a batter, so the gloves go to the usual one.
  const gloves = take((c) => c.bat * 0.5 + regular(c, most) * 2.5 + (c.place && c.place > 4.5 ? 6 : 0), keep) ?? take((c) => c.bat, (c) => !bowls(c));
  const want = (c: Candidate) => c.bowl + c.bat * 0.14 + regular(c, most);
  take(want, (c) => bowls(c) && !spins(c));
  take(want, (c) => bowls(c) && !spins(c));
  take((c) => want(c) + (turning ? 8 : 0), (c) => bowls(c) && spins(c));
  take((c) => want(c) + (turning && spins(c) ? 10 : 0), bowls);
  // The fifth has to be able to hold a bat.
  take((c) => c.bowl * 0.62 + c.bat * 0.62 + regular(c, most), bowls);
  while (eleven.length < 11 && pool.length) take((c) => c.bat + c.bowl * 0.08 + regular(c, most) * 0.9);
  const place = (c: Candidate) => (c.place ?? 5.5 + (60 - c.bat) / 12) - (c.bat - 50) * 0.012;
  eleven.sort((a, b) => place(a) - place(b));
  const players = eleven.map(cricketer);
  const captain = [...eleven].sort((a, b) => b.matches + b.bat * 0.1 - a.matches - a.bat * 0.1)[0]?.id ?? '';
  return { name, players, captain, keeper: gloves?.id ?? players[0]?.id ?? '' };
}

/** Five named substitutes, home players only: two or three who bowl and the best of the rest with the bat. */
export function benchOf(e: Eleven, squad: Candidate[], land: string): Cricketer[] {
  const left = squad.filter((c) => c.country === land && !e.players.some((p) => p.id === c.id));
  const bowls = left.filter((c) => c.bowls && c.role !== 'keeper').sort((a, b) => b.bowl - a.bowl).slice(0, 3);
  return [...bowls, ...left.filter((c) => !bowls.includes(c)).sort((a, b) => b.bat - a.bat)].slice(0, 5).map(cricketer);
}

const FIRST: Record<string, string[]> = {
  India: ['Aakash', 'Rohan', 'Vivek', 'Sandeep', 'Karan', 'Nikhil', 'Deepak', 'Manish', 'Arun', 'Prakash', 'Tarun', 'Harsh', 'Siddharth', 'Gopal', 'Naveen', 'Rakesh'], Pakistan: ['Bilal', 'Usman', 'Hamza', 'Kashif', 'Faisal', 'Zeeshan', 'Adnan', 'Tariq', 'Waqar', 'Saad', 'Junaid', 'Naeem'],
  'Sri Lanka': ['Dinesh', 'Chamara', 'Ruwan', 'Lahiru', 'Nuwan', 'Ashan', 'Sachith', 'Thilina', 'Isuru', 'Kasun'], Bangladesh: ['Rakib', 'Nasir', 'Sohel', 'Imrul', 'Tanvir', 'Shafiul', 'Arif', 'Mehedi', 'Rubel', 'Jahid'],
  'West Indies': ['Andre', 'Kemar', 'Shaquille', 'Jermaine', 'Devon', 'Ricardo', 'Omari', 'Tyrone', 'Marlon', 'Rohan'], 'South Africa': ['Pieter', 'Johan', 'Themba', 'Riaan', 'Sipho', 'Werner', 'Lungelo', 'Jaco', 'Keagan', 'Andile'],
  Zimbabwe: ['Tendai', 'Brian', 'Tafadzwa', 'Craig', 'Farai', 'Blessing', 'Sean', 'Takudzwa'], Afghanistan: ['Rahmat', 'Najib', 'Samiullah', 'Hamid', 'Zahir', 'Javed', 'Asghar', 'Karim'],
  default: ['Jack', 'Tom', 'Ben', 'Sam', 'Luke', 'Matt', 'Josh', 'Harry', 'Will', 'Ryan', 'Nathan', 'Callum', 'Liam', 'Alex', 'Jake', 'Dan'],
};
const LAST: Record<string, string[]> = {
  India: ['Kulkarni', 'Nair', 'Reddy', 'Verma', 'Chauhan', 'Iyer', 'Bhatt', 'Menon', 'Joshi', 'Rao', 'Saxena', 'Pillai', 'Thakur', 'Desai', 'Mishra', 'Shetty'], Pakistan: ['Butt', 'Qureshi', 'Mirza', 'Chaudhry', 'Rana', 'Siddiqui', 'Baig', 'Abbasi', 'Sheikh', 'Dar', 'Niazi', 'Lodhi'],
  'Sri Lanka': ['Fernando', 'Perera', 'Silva', 'Bandara', 'Jayasuriya', 'Ranasinghe', 'Wickrama', 'Gunaratne', 'Kumara', 'Rathnayake'], Bangladesh: ['Hossain', 'Islam', 'Rahman', 'Ahmed', 'Chowdhury', 'Miah', 'Sarkar', 'Haque', 'Uddin', 'Karim'],
  'West Indies': ['Joseph', 'Baptiste', 'Charles', 'Pierre', 'Thomas', 'Edwards', 'Morris', 'Phillip', 'Bramble', 'Alexander'], 'South Africa': ['Botha', 'van Wyk', 'Nkosi', 'Pretorius', 'Dlamini', 'Steyn', 'Mokoena', 'Coetzee', 'Naidoo', 'Fourie'],
  Zimbabwe: ['Moyo', 'Ncube', 'Sibanda', 'Marumo', 'Evans', 'Chikomo', 'Dube', 'Whittall'], Afghanistan: ['Zazai', 'Stanikzai', 'Ahmadzai', 'Wardak', 'Noori', 'Safi', 'Shah', 'Popal'],
  default: ['Harding', 'Whitaker', 'Barnes', 'Coleman', 'Fletcher', 'Marsden', 'Pearce', 'Holloway', 'Dawson', 'Kerr', 'Lambert', 'Sutton', 'Bryant', 'Ellison', 'Garner', 'Rowe'],
};
/** Small, steady numbers from a name, so the same invented player turns up again next year. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export const madeUpName = (country: string, n: number) => {
  const [f, l] = [FIRST[country] ?? FIRST.default!, LAST[country] ?? LAST.default!];
  return `${f[n % f.length]} ${l[Math.floor(n / f.length) % l.length]}`;
};
/** The averages that go with a rating, for anyone who hasn't got real ones. */
export function numbers(kind: Kind, bat: number, bowl: number) {
  const usual = { test: { a: 0.6, s: 50, b: 58, e: 3.4 }, odi: { a: 0.52, s: 78, b: 54, e: 5.5 }, t20: { a: 0.36, s: 122, b: 43, e: 8.5 } }[kind];
  return { avg: Math.max(6, bat * usual.a), sr: usual.s * (0.75 + bat / 220), bavg: Math.max(20, usual.b - bowl * 0.36), econ: usual.e + (45 - bowl) * 0.012 };
}
/** Where the records run out, a side is made up to sixteen with invented players of about its own standard. */
export function fill(team: string, country: string, year: number, kind: Kind, squad: Candidate[]): Candidate[] {
  const out = [...squad];
  const usable = (c: Candidate) => c.load >= (kind === 't20' ? 9 : 24) && !!c.bowls && c.role !== 'keeper';
  const names = new Set(squad.map((c) => c.name));
  const mid = (get: (c: Candidate) => number, ok: (c: Candidate) => boolean, or: number) => {
    const v = squad.filter(ok).map(get).sort((a, b) => a - b);
    return v.length > 2 ? v[Math.floor(v.length * 0.35)]! : or;
  };
  const bat = Math.min(58, mid((c) => c.bat, (c) => c.role === 'batter', 44));
  const bowl = Math.min(58, mid((c) => c.bowl, usable, 44));
  const add = (role: Role, i: number) => {
    const span = Math.floor(year / 6);
    let h = hash(`${team}/${role}/${i}/${span}`);
    let name = madeUpName(country, h);
    while (names.has(name)) name = madeUpName(country, ++h);
    names.add(name);
    const wobble = ((h >>> 9) % 13) - 6;
    const bats = role === 'bowler' ? 16 + (h % 14) : role === 'allrounder' ? bat - 8 + wobble : bat + wobble;
    const skill = role === 'bowler' ? bowl + wobble : role === 'allrounder' ? bowl - 6 : 15;
    const kinds: Bowls[] = ['fast', 'medium', 'offspin', 'medium', 'orthodox', 'legspin'];
    out.push({
      id: `made-${hash(`${team}/${role}/${i}/${span}`).toString(36)}`, name, country, role, hand: h % 4 === 0 ? 'L' : 'R', arm: kinds[i % 6] === 'orthodox' || h % 5 === 0 ? 'L' : 'R', bowls: role === 'bowler' || role === 'allrounder' ? kinds[i % 6]! : null,
      bat: Math.round(bats), bowl: Math.round(skill), ...numbers(kind, bats, skill),
      load: role === 'bowler' ? (kind === 't20' ? 20 : kind === 'odi' ? 48 : 150) : role === 'allrounder' ? (kind === 't20' ? 14 : 36) : 0, matches: 1, place: role === 'bowler' ? 9.5 : role === 'keeper' ? 7 : role === 'allrounder' ? 6.8 : 3 + (i % 4),
    });
  };
  if (!squad.some((c) => c.role === 'keeper')) add('keeper', 0);
  const quick = (c: Candidate) => usable(c) && (c.bowls === 'fast' || c.bowls === 'medium');
  for (let i = 0; squad.filter(usable).length + i < 5 || out.filter(quick).length < 2; i++) add('bowler', i);
  for (let i = 0; out.filter((c) => !usable(c)).length < 7; i++) add('batter', i);
  for (let i = 0; out.length < 14; i++) add(i % 2 ? 'batter' : 'allrounder', i + 10);
  return out;
}
export const powerOf = (e: Eleven) => {
  const bat = [...e.players].map((p) => p.bat).sort((a, b) => b - a).slice(0, 7).reduce((s, n) => s + n, 0) / 7;
  const bowl = e.players.filter((p) => p.style).map((p) => p.bowl).sort((a, b) => b - a).slice(0, 5).reduce((s, n) => s + n, 0) / 5;
  return Math.round((bat + bowl) / 2);
};
