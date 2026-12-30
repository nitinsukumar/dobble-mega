import { useMemo, useState } from 'react';
import { hash, type Candidate } from '../../../shared/innings/eleven.ts';
import { FIRST_YEAR, FORMATS, LAST_YEAR, type Bowls, type Player, type Role, type Row } from '../../../shared/innings/library.ts';
import { justThis, newCareer, plan, type Career, type Me } from '../../../shared/innings/career.ts';
import type { Level } from '../../../shared/innings/nets.ts';
import type { Way } from '../../../shared/innings/seat.ts';
import { isNation, NATIONS, type Nation, type SeasonPack } from '../../../shared/innings/world.ts';
import { Pick } from './bits.tsx';
import { faceOf } from './kits.ts';
import { ask, useLibrary } from './load.ts';
import { FACES, type FaceId } from './people.ts';
import { LevelPick, WayPick, YearPick } from './setup.tsx';
import type { Save } from './saves.ts';

const enc = encodeURIComponent;
const ROLES: { id: Role; name: string; about: string }[] = [
  { id: 'batter', name: 'Batter', about: 'Long innings at the top of the order.' }, { id: 'bowler', name: 'Bowler', about: 'You bowl the overs that matter, and bat late.' },
  { id: 'allrounder', name: 'All-rounder', about: 'In the game all day. The hardest to master.' }, { id: 'keeper', name: 'Wicketkeeper', about: 'Bats in the middle order. The keeping’s done for you.' },
];
const BOWL: { id: Bowls; name: string }[] = [{ id: 'fast', name: 'Fast' }, { id: 'medium', name: 'Swing' }, { id: 'offspin', name: 'Finger spin' }, { id: 'legspin', name: 'Wrist spin' }];
const TALENT: Record<Role, { bat: number; bowl: number }> = { batter: { bat: 46, bowl: 14 }, keeper: { bat: 45, bowl: 5 }, bowler: { bat: 14, bowl: 46 }, allrounder: { bat: 41, bowl: 41 } };
interface Play { difficulty: Level; way: Way; calls: 'me' | 'auto' }
const PLAY: Play = { difficulty: 0, way: 'part', calls: 'me' };
const seed = () => Math.floor(Math.random() * 2 ** 31);
const save = (c: Career, name: string): Save => ({ v: 1, kind: 'career', name: name.slice(0, 40), mins: 0, career: c });
type Props = { go: (to: string) => void; onStart: (s: Save) => void };

const Style = ({ p, set }: { p: Play; set: (x: Partial<Play>) => void }) => (
  <>
    <WayPick way={p.way} onPick={(way) => set({ way })} />
    <LevelPick level={p.difficulty} onPick={(difficulty) => set({ difficulty })} />
    <Pick label="Running" value={p.calls} onPick={(calls) => set({ calls })} options={[{ id: 'me', name: 'I call the runs' }, { id: 'auto', name: 'Automatic' }]} />
  </>
);
const NationPick = ({ country, onPick }: { country: Nation; onPick: (n: Nation) => void }) => <label>Country<select value={country} onChange={(e) => onPick(e.target.value as Nation)}>{NATIONS.map((n) => <option key={n}>{n}</option>)}</select></label>;

/** Ways to start. */
export function NewGame({ how, go, onStart }: Props & { how: string }) {
  if (how === 'player') return <Fresh go={go} onStart={onStart} />;
  if (how === 'real') return <Real go={go} onStart={onStart} />;
  if (how === 'captain') return <Lead go={go} onStart={onStart} />;
  if (how === 'tour') return <OneTour go={go} onStart={onStart} />;
  const ways: [string, string, string][] = [
    ['new/player', 'Make a player', 'Start at 19 in domestic cricket and play your way up.'], ['new/real', 'Be a real player', 'Take over anyone’s career, in any year.'], ['new/captain', 'Captain a side', 'Lead a country from the year you choose.'],
    ['new/tour', 'One tour or cup', 'A series or a World Cup, start to finish.'], ['match', 'One match', 'Any two sides from any two years.'], ['famous', 'Famous matches', 'Take over at the moment that mattered.'],
  ];
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={() => go('')}>Back</button>
      <h1 className="in-h">New game</h1>
      <ul className="in-saves in-ways">{ways.map(([to, name, about]) => <li key={to}><button type="button" onClick={() => go(to)}><strong>{name}</strong><small>{about}</small></button></li>)}</ul>
    </div>
  );
}
const Head = ({ go, title }: { go: (to: string) => void; title: string }) => <><button type="button" className="in-quiet in-back" onClick={() => go('new')}>Back</button><h1 className="in-h">{title}</h1></>;

function Fresh({ go, onStart }: Props) {
  const [w, setW] = useState({ ...PLAY, name: '', country: 'India' as Nation, year: 2008, role: 'batter' as Role, hand: 'R' as 'L' | 'R', arm: 'R' as 'L' | 'R', bowls: 'fast' as Bowls, number: '7', club: '', face: '' as FaceId | '' });
  const set = (p: Partial<typeof w>) => setW((x) => ({ ...x, ...p }));
  const pack = useLibrary<SeasonPack>(`season?country=${enc(w.country)}&year=${w.year}`);
  const clubs = pack.data?.country === w.country && pack.data.year === w.year ? pack.data.clubs : [];
  const club = clubs.some((c) => c.name === w.club) ? w.club : clubs[0]?.name ?? '';
  const face = w.face || faceOf({ id: w.name || 'you', country: w.country }, w.country);
  const bowling = w.role === 'bowler' || w.role === 'allrounder';
  const start = () => {
    const me: Me = { id: `me-${Date.now().toString(36)}`, name: w.name.trim(), country: w.country, born: w.year - 19, hand: w.hand, arm: w.arm, bowls: bowling ? w.bowls : null, role: w.role, face, number: w.number, nat: TALENT[w.role] };
    onStart(save(newCareer({ start: 'new', me, year: w.year, club, difficulty: w.difficulty, way: w.way, calls: w.calls, seed: seed() }), me.name));
  };
  return (
    <div className="in-card in-menu">
      <Head go={go} title="Make a player" />
      <div className="in-shirt"><label>Name<input value={w.name} maxLength={24} autoComplete="off" onChange={(e) => set({ name: e.target.value })} /></label><label>Number<input value={w.number} maxLength={3} inputMode="numeric" onChange={(e) => set({ number: e.target.value.replace(/\D/g, '') })} /></label></div>
      <div className="in-shirt in-find"><NationPick country={w.country} onPick={(country) => set({ country })} /><YearPick year={w.year} label="Debut" onPick={(year) => set({ year })} /></div>
      <div className="in-shirt in-find in-one"><label>First side<select value={club} onChange={(e) => set({ club: e.target.value })}>{clubs.map((c) => <option key={c.name}>{c.name}</option>)}</select></label></div>
      <Pick label="You are" value={w.role} onPick={(role) => set({ role })} options={ROLES} />
      <Pick label="You bat" value={w.hand} onPick={(hand) => set({ hand })} options={[{ id: 'R', name: 'Right-handed' }, { id: 'L', name: 'Left-handed' }]} />
      {bowling && <Pick label="You bowl" value={w.bowls} onPick={(bowls) => set({ bowls })} options={BOWL} />}
      {bowling && <Pick label="With your" value={w.arm} onPick={(arm) => set({ arm })} options={[{ id: 'R', name: 'Right arm' }, { id: 'L', name: 'Left arm' }]} />}
      <Pick label="Face" value={face} onPick={(f) => set({ face: f })} options={(Object.keys(FACES) as FaceId[]).map((id) => ({ id, name: id[0]!.toUpperCase() + id.slice(1) }))} />
      <Style p={w} set={set} />
      {pack.error && <p className="in-lede" role="alert">{pack.error}</p>}
      <button type="button" className="in-go" disabled={!w.name.trim() || !club} onClick={start}>Start your career</button>
      {!w.name.trim() && <p className="in-note">Give your player a name first.</p>}
      {w.year > 2015 && <p className="in-note">The calendar runs to {LAST_YEAR}, so a debut in {w.year} means a career of {LAST_YEAR - w.year + 1} years at most.</p>}
    </div>
  );
}

/** Turns someone from the records into you, as they were at the start of a year. */
function become(p: Player, year: number, at: { bat: number; bowl: number }): { me: Me; caps: Career['caps']; seen: number } {
  const caps = { test: 0, odi: 0, t20: 0 };
  let games = 0;
  for (const s of p.seasons) if (s.year < year) { games += s.matches; if (s.level === 'international') caps[s.format] += s.matches; }
  const country = p.country && isNation(p.country) ? p.country : 'India';
  const born = Number(p.born?.match(/\d{4}/)?.[0]) || p.first - 21;
  return { caps, seen: Math.min(0.9, games / 220), me: { id: p.id, name: p.name, country, born, hand: p.hand ?? 'R', arm: p.arm ?? 'R', bowls: p.bowls, role: p.role, face: faceOf({ id: p.id, country }, country), number: String(1 + (hash(p.id) % 99)), nat: { ...at } } };
}
const ratingIn = (p: Player, year: number) => {
  const near = (k: 'bat' | 'bowl') => { const r = FORMATS.map((f) => p.ratings.filter((x) => x.format === f && Math.abs(x.year - year) <= 2).sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year))[0]?.[k]).filter((n): n is number => n !== undefined); return r.length ? Math.max(...r) : 40; };
  return { bat: near('bat'), bowl: near('bowl') };
};

function Real({ go, onStart }: Props) {
  const [q, setQ] = useState('');
  const [who, setWho] = useState<Row | null>(null);
  const [year, setYear] = useState(0);
  const [play, setPlay] = useState(PLAY);
  const [error, setError] = useState('');
  const rows = useLibrary<{ rows: Row[] }>(who ? null : `players?year=2011&format=odi&q=${enc(q)}`).data?.rows ?? [];
  const p = useLibrary<Player>(who ? `players/${enc(who.id)}` : null).data;
  const ok = p?.id === who?.id ? p : null;
  const first = ok ? Math.max(FIRST_YEAR, Math.min(ok.first, LAST_YEAR)) : FIRST_YEAR;
  const at = ok ? Math.max(first, Math.min(year || first, Math.min(ok.last, LAST_YEAR))) : 0;
  const start = async () => {
    if (!ok) return;
    try {
      const rated = ratingIn(ok, at);
      const { me, caps, seen } = become(ok, at, rated);
      const pack = await ask<SeasonPack>(`season?country=${enc(me.country)}&year=${at}`);
      const theirs = ok.teams.find((t) => t.level === 'club' && t.from <= at && t.to >= at && pack.clubs.some((c) => c.name === t.team))?.team;
      onStart(save(newCareer({ start: 'real', me, year: at, club: theirs ?? pack.clubs[hash(me.id) % pack.clubs.length]!.name, seed: seed(), rated: { ...rated, caps, seen }, ...play }), me.name));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  if (!who) {
    return (
      <div className="in-card in-menu">
        <Head go={go} title="Be a real player" />
        <div className="in-shirt in-find in-one"><label>Find a player<input type="search" value={q} placeholder="A name" autoComplete="off" onChange={(e) => setQ(e.target.value)} /></label></div>
        <ul className="in-rows">{rows.map((r) => <li key={r.id}><button type="button" disabled={!r.country || !isNation(r.country)} onClick={() => setWho(r)}><span><strong>{r.name}</strong><small>{r.country ?? ''}{r.country && !isNation(r.country) ? ', no career for this country yet' : ''}</small></span><b>{r.bat ?? ''}</b><b>{r.bowl ?? ''}</b></button></li>)}</ul>
      </div>
    );
  }
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={() => setWho(null)}>Someone else</button>
      <h1 className="in-h">{who.name}</h1>
      {!ok ? <p className="in-lede" role="status">Looking them up…</p> : (
        <>
          <p className="in-lede">Rated {ratingIn(ok, at).bat} with the bat and {ratingIn(ok, at).bowl} with the ball in {at}. What really happened after that is up to you.</p>
          <div className="in-shirt in-find in-one"><label>Take over at the start of<select value={at} onChange={(e) => setYear(Number(e.target.value))}>{Array.from({ length: Math.max(1, Math.min(ok.last, LAST_YEAR) - first + 1) }, (_, i) => first + i).map((y) => <option key={y}>{y}</option>)}</select></label></div>
          <Style p={play} set={(x) => setPlay((s) => ({ ...s, ...x }))} />
          {error && <p className="in-lede" role="alert">{error}</p>}
          <button type="button" className="in-go" onClick={() => void start()}>Start as {who.name}</button>
        </>
      )}
    </div>
  );
}

function Lead({ go, onStart }: Props) {
  const [country, setCountry] = useState<Nation>('India');
  const [year, setYear] = useState(2007);
  const [who, setWho] = useState('');
  const [play, setPlay] = useState(PLAY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const got = useLibrary<{ squad: Candidate[] }>(`candidates?team=${enc(country)}&year=${year}&format=odi`);
  const squad = useMemo(() => [...(got.data?.squad ?? [])].filter((s) => !s.id.startsWith('x-')).sort((a, b) => Math.max(b.bat, b.bowl) - Math.max(a.bat, a.bowl)), [got.data]);
  const me = squad.some((s) => s.id === who) ? who : squad[0]?.id ?? '';
  const start = async () => {
    setBusy(true);
    try {
      const { person, club, rated, caps, seen } = await captainOf(me, country, year);
      onStart(save(newCareer({ start: 'captain', me: person, year, club, seed: seed(), rated: { ...rated, caps, seen }, leads: { country: true }, ...play }), `${country} ${year}`));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="in-card in-menu">
      <Head go={go} title="Captain a side" />
      <p className="in-lede">You pick the eleven, win or lose the toss, and set the fields. The results are yours.</p>
      <div className="in-shirt in-find"><NationPick country={country} onPick={setCountry} /><YearPick year={year} label="From" onPick={setYear} /></div>
      <div className="in-shirt in-find in-one"><label>You are<select value={me} onChange={(e) => setWho(e.target.value)}>{squad.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.bat}, {s.bowl})</option>)}</select></label></div>
      <Style p={play} set={(x) => setPlay((s) => ({ ...s, ...x }))} />
      {(error || got.error) && <p className="in-lede" role="alert">{error || got.error}</p>}
      <button type="button" className="in-go" disabled={!me || busy} onClick={() => void start()}>{busy ? 'Handing you the armband…' : `Captain ${country}`}</button>
    </div>
  );
}
async function captainOf(id: string, country: Nation, year: number) {
  const [p, pack] = await Promise.all([ask<Player>(`players/${enc(id)}`), ask<SeasonPack>(`season?country=${enc(country)}&year=${year}`)]);
  const rated = ratingIn(p, year);
  const { me, caps, seen } = become(p, year, rated);
  const theirs = p.teams.find((t) => t.level === 'club' && t.from <= year && t.to >= year && pack.clubs.some((c) => c.name === t.team))?.team;
  return { pack, rated, caps, seen, person: { ...me, country }, club: theirs ?? pack.clubs[hash(id) % pack.clubs.length]!.name };
}

function OneTour({ go, onStart }: Props) {
  const [country, setCountry] = useState<Nation>('India');
  const [year, setYear] = useState(2011);
  const [id, setId] = useState(0);
  const [who, setWho] = useState('');
  const [play, setPlay] = useState(PLAY);
  const [error, setError] = useState('');
  const pack = useLibrary<SeasonPack>(`season?country=${enc(country)}&year=${year}`).data;
  const right = pack?.country === country && pack.year === year ? pack : null;
  /** The same year every time, so what's listed is what you get. */
  const draft = useMemo(() => {
    if (!right) return null;
    const me: Me = { id: 'nobody', name: '', country, born: year - 27, hand: 'R', arm: 'R', bowls: null, role: 'batter', face: 'arjun', number: '1', nat: { bat: 50, bowl: 10 } };
    const c = newCareer({ start: 'tour', me, year, club: '', seed: year * 13 + country.length, ...PLAY });
    plan(c, right);
    return c;
  }, [right]);
  const comps = draft?.comps ?? [];
  const comp = comps.find((x) => x.id === id) ?? comps[0];
  const got = useLibrary<{ squad: Candidate[] }>(comp ? `candidates?team=${enc(country)}&year=${year}&format=${comp.format}` : null);
  const squad = [...(got.data?.squad ?? [])].filter((s) => !s.id.startsWith('x-')).sort((a, b) => b.bat - a.bat);
  const me = squad.some((s) => s.id === who) ? who : squad[0]?.id ?? '';
  const start = async () => {
    try {
      const { pack: p, person, rated, caps, seen } = await captainOf(me, country, year);
      const c = newCareer({ start: 'tour', me: person, year, club: country, seed: year * 13 + country.length, rated: { ...rated, caps, seen }, leads: { country: true }, ...play });
      // The same dice as the list, so it comes out the same.
      c.dice = year * 13 + country.length;
      plan(c, p);
      const mine = c.comps[comps.indexOf(comp!)]!;
      justThis(c, mine.id);
      onStart(save(c, `${mine.name} ${year}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const long = { test: 'Tests', odi: 'one-dayers', t20: 'T20s' };
  return (
    <div className="in-card in-menu">
      <Head go={go} title="One tour or cup" />
      <div className="in-shirt in-find"><NationPick country={country} onPick={setCountry} /><YearPick year={year} onPick={setYear} /></div>
      <div className="in-shirt in-find in-one">
        <label>Play in<select value={comp?.id ?? 0} onChange={(e) => setId(Number(e.target.value))}>{comps.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.kind === 'table' ? long[x.format] : `${draft!.diary.filter((f) => f.comp === x.id).length} ${long[x.format]}`}</option>)}</select></label>
        <label>You are<select value={me} onChange={(e) => setWho(e.target.value)}>{squad.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.bat}, {s.bowl})</option>)}</select></label>
      </div>
      <Style p={play} set={(x) => setPlay((s) => ({ ...s, ...x }))} />
      {error && <p className="in-lede" role="alert">{error}</p>}
      {draft && !comps.length && <p className="in-lede">{country} played nobody in {year}. Try another year.</p>}
      <button type="button" className="in-go" disabled={!comp || !me} onClick={() => void start()}>Start</button>
    </div>
  );
}
