import { useEffect, useMemo, useState } from 'react';
import { FIRST_YEAR, FORMAT_NAME, FORMATS, LAST_YEAR, type Format, type GroundRow, type TeamRow } from '../../../shared/innings/library.ts';
import { cricketer, pickEleven, powerOf, type Candidate } from '../../../shared/innings/eleven.ts';
import { lawsFor, type Laws } from '../../../shared/innings/laws.ts';
import { newMatch, type Eleven, type Sky } from '../../../shared/innings/match.ts';
import type { PitchName } from '../../../shared/innings/flight.ts';
import { LEVELS, type Level } from '../../../shared/innings/nets.ts';
import { SEAT, WAYS, type Way } from '../../../shared/innings/seat.ts';
import { count, Pick } from './bits.tsx';
import { ask, useLibrary } from './load.ts';
import { newKeep, type Keep } from './match.tsx';

export const YEARS = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => LAST_YEAR - i);
const enc = encodeURIComponent;
export function TeamPick({ when, team, label = 'Team', onPick }: { when: string; team: string; label?: string; onPick: (t: string) => void }) {
  const { data } = useLibrary<{ teams: TeamRow[] }>(`teams?${when}`);
  const teams = data?.teams ?? [];
  const here = teams.some((t) => t.team === team);
  const group = (level: TeamRow['level'], name: string) => {
    const mine = teams.filter((t) => t.level === level);
    return mine.length > 0 && <optgroup label={name}>{mine.map((t) => <option key={t.team}>{t.team}</option>)}</optgroup>;
  };
  return <label>{label}<select value={team} onChange={(e) => onPick(e.target.value)}>{!here && <option>{team}</option>}{group('international', 'Countries')}{group('club', 'States, counties and clubs')}</select></label>;
}
export const YearPick = ({ year, label = 'Year', from = FIRST_YEAR, onPick }: { year: number; label?: string; from?: number; onPick: (y: number) => void }) => (
  <label>{label}<select value={year} onChange={(e) => onPick(Number(e.target.value))}>{YEARS.filter((y) => y >= from).map((y) => <option key={y}>{y}</option>)}</select></label>
);
export const WayPick = ({ way, onPick }: { way: Way; onPick: (w: Way) => void }) => <Pick label="How you play" value={way} onPick={onPick} options={(Object.keys(WAYS) as Way[]).map((id) => ({ id, name: WAYS[id].name, about: WAYS[id].about }))} />;
export const LevelPick = ({ level, onPick }: { level: Level; onPick: (l: Level) => void }) => <Pick label="Difficulty" value={level} onPick={onPick} options={LEVELS.map((l, i) => ({ id: i as Level, name: l.name, about: l.about }))} />;

const LENGTHS: Record<Format, { id: number; name: string }[]> = {
  test: [{ id: 5, name: '5 days' }, { id: 4, name: '4 days' }, { id: 3, name: '3 days' }], odi: [{ id: 50, name: '50 overs' }, { id: 20, name: '20' }, { id: 10, name: '10' }], t20: [{ id: 20, name: '20 overs' }, { id: 10, name: '10' }, { id: 5, name: '5' }],
};
/** Everyone who could play, with the eleven ticked. */
export function Selection({ squad, chosen, lock, onChange }: { squad: Candidate[]; chosen: string[]; lock?: string; onChange: (ids: string[]) => void }) {
  return (
    <ul className="in-rows in-squad">
      {squad.map((c) => {
        const on = chosen.includes(c.id);
        return (
          <li key={c.id}>
            <button type="button" aria-pressed={on} disabled={c.id === lock || (!on && chosen.length >= 11)} onClick={() => onChange(on ? chosen.filter((x) => x !== c.id) : [...chosen, c.id])}>
              <span><strong>{c.name}</strong><small>{{ batter: 'Batter', bowler: 'Bowler', allrounder: 'All-rounder', keeper: 'Wicketkeeper' }[c.role]}{c.id === lock ? ', you' : ''}</small></span><b>{c.bat}</b><b>{c.bowl}</b>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
/** Puts a chosen eleven in batting order, with someone behind the stumps. */
export function eleven(name: string, squad: Candidate[], ids: string[], captain?: string): Eleven {
  const side = squad.filter((c) => ids.includes(c.id));
  const place = (c: Candidate) => c.place ?? 5.5 + (60 - c.bat) / 12;
  side.sort((a, b) => place(a) - place(b));
  const keeper = side.filter((c) => c.role === 'keeper').sort((a, b) => b.matches - a.matches)[0] ?? side.filter((c) => c.role === 'batter')[0] ?? side[0]!;
  return { name, players: side.map(cricketer), captain: captain && ids.includes(captain) ? captain : [...side].sort((a, b) => b.matches - a.matches)[0]!.id, keeper: keeper.id };
}
/** Enough bowling to get through an innings, and eleven of them; or what's wrong. */
export function short(squad: Candidate[], ids: string[]): string | null {
  if (ids.length !== 11) return `Pick ${11 - ids.length} more.`;
  const bowl = squad.filter((c) => ids.includes(c.id) && c.bowls && c.load >= 3 && c.role !== 'keeper').length;
  if (bowl < 5) return `You need five who can bowl. You have ${bowl}.`;
  return squad.some((c) => ids.includes(c.id) && c.role === 'keeper') ? null : 'You need a wicketkeeper.';
}

interface Want { format: Format; years: [number, number]; teams: [string, string]; length: number; ground: string; pitch: PitchName; sky: Sky; level: Level; way: Way; calls: 'me' | 'auto' }
const WANT: Want = { format: 't20', years: [2011, 2003], teams: ['India', 'Australia'], length: 20, ground: 'Wankhede Stadium', pitch: 'true', sky: 'night', level: 0, way: 'part', calls: 'me' };
const saved = (): Want => {
  try {
    return { ...WANT, ...JSON.parse(localStorage.getItem('innings.match') ?? '{}') as Partial<Want> };
  } catch {
    return WANT;
  }
};
/** One match: any two sides, from any two years, anywhere. */
/** The rules of that year, in a line. */
const rulesOf = (l: Laws, kind: Format, year: number) => `${[`${year} rules: ${l.reviews ? `${count(l.reviews, 'review')} an innings` : 'no reviews'}`, ...(kind === 'test' ? [] : [l.free === 'none' ? 'no free hits' : 'free hits', l.tie === 'tie' ? 'a tie stays a tie' : l.tie === 'bowl-out' ? 'a tie goes to a bowl-out' : 'a tie goes to a super over'])].join(', ')}.`;
export function MatchSetup({ onStart, onLeave }: { onStart: (k: Keep, name: string) => void; onLeave: () => void }) {
  const [w, setW] = useState(saved);
  const set = (p: Partial<Want>) => setW((x) => ({ ...x, ...p }));
  const grounds = useLibrary<{ grounds: GroundRow[] }>('grounds').data?.grounds ?? [];
  const [squads, setSquads] = useState<[Candidate[], Candidate[]] | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [me, setMe] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    try {
      localStorage.setItem('innings.match', JSON.stringify(w));
    } catch {
      /* private mode */
    }
  }, [w]);
  const names = useMemo<[string, string]>(() => (w.teams[0] === w.teams[1] || w.years[0] !== w.years[1] ? [`${w.teams[0]} ${w.years[0]}`, `${w.teams[1]} ${w.years[1]}`] : w.teams), [w]);
  const turning = w.pitch === 'turning';
  const next = async () => {
    setBusy(true);
    setError('');
    try {
      const got = await Promise.all([0, 1].map((k) => ask<{ squad: Candidate[] }>(`candidates?team=${enc(w.teams[k]!)}&year=${w.years[k]}&format=${w.format}`)));
      const [a, b] = got.map((g) => g.squad) as [Candidate[], Candidate[]];
      const best = pickEleven(names[0], a, w.format, turning);
      setSquads([a, b]);
      setIds(best.players.map((p) => p.id));
      setMe(best.captain);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const start = () => {
    const [a, b] = squads!;
    const ours = eleven(names[0], a, ids, me);
    const theirs = pickEleven(names[1], b, w.format, turning);
    // The same player can turn up on both sides, years apart.
    const twice = new Set(ours.players.map((p) => p.id));
    const again = (id: string) => (twice.has(id) ? `${id}~` : id);
    theirs.players = theirs.players.map((p) => ({ ...p, id: again(p.id) }));
    theirs.captain = again(theirs.captain);
    theirs.keeper = again(theirs.keeper);
    const g = grounds.find((x) => x.name === w.ground);
    const home = g?.home === w.teams[0] ? 0 : g?.home === w.teams[1] ? 1 : null;
    const test = w.format === 'test';
    const m = newMatch({ kind: w.format, overs: test ? 90 : w.length, days: test ? w.length : 1, year: Math.max(...w.years), teams: [ours, theirs], ground: w.ground, pitch: w.pitch, sky: w.sky, home, star: me, seed: Math.floor(Math.random() * 2 ** 31) });
    onStart(newKeep(m, { ...SEAT, side: 0, me, way: w.way, difficulty: w.level, calls: w.calls, captain: true, ask: w.way === 'all' }), `${names[0]} v ${names[1]}`.slice(0, 40));
  };
  if (squads) {
    const wrong = short(squads[0], ids);
    return (
      <div className="in-card in-menu">
        <button type="button" className="in-quiet in-back" onClick={() => setSquads(null)}>Back</button>
        <h1 className="in-h">Your eleven</h1>
        <p className="in-lede">{names[1]} are rated {powerOf(pickEleven(names[1], squads[1], w.format, turning))}. {ids.length === 11 ? `You’re ${powerOf(eleven(names[0], squads[0], ids))}.` : ''}</p>
        <div className="in-shirt in-find in-one"><label>Play as<select value={me} onChange={(e) => setMe(e.target.value)}>{squads[0].filter((c) => ids.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div>
        <button type="button" className="in-go" disabled={!!wrong} onClick={start}>Go to the toss</button>
        {wrong && <p className="in-note" role="status">{wrong}</p>}
        <p className="in-rowhead" aria-hidden="true"><span>{ids.length} picked</span><span>Bat</span><span>Bowl</span></p>
        <Selection squad={squads[0]} chosen={ids} lock={me} onChange={setIds} />
      </div>
    );
  }
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={onLeave}>Back</button>
      <h1 className="in-h">One match</h1>
      <Pick label="Format" value={w.format} onPick={(format) => set({ format, length: LENGTHS[format][0]!.id })} options={FORMATS.map((id) => ({ id, name: FORMAT_NAME[id] }))} />
      {[0, 1].map((k) => (
        <div key={k} className="in-shirt in-find">
          <TeamPick label={k ? 'Against' : 'Your side'} when={`year=${w.years[k]}&format=${w.format}`} team={w.teams[k]!} onPick={(t) => set({ teams: (k ? [w.teams[0], t] : [t, w.teams[1]]) as [string, string] })} />
          <YearPick year={w.years[k]!} onPick={(y) => set({ years: (k ? [w.years[0], y] : [y, w.years[1]]) as [number, number] })} />
        </div>
      ))}
      <button type="button" className="in-go" disabled={busy} onClick={() => void next()}>{busy ? 'Finding the squads…' : 'Pick your eleven'}</button>
      {error && <p className="in-lede" role="alert">{error}</p>}
      <Pick label="Length" value={String(w.length)} onPick={(v) => set({ length: Number(v) })} options={LENGTHS[w.format].map((l) => ({ id: String(l.id), name: l.name }))} />
      <WayPick way={w.way} onPick={(way) => set({ way })} />
      <LevelPick level={w.level} onPick={(level) => set({ level })} />
      <Pick label="Running" value={w.calls} onPick={(calls) => set({ calls })} options={[{ id: 'me', name: 'I call the runs' }, { id: 'auto', name: 'Automatic' }]} />
      <div className="in-shirt in-find in-one">
        <label>Ground<select value={w.ground} onChange={(e) => { const g = grounds.find((x) => x.name === e.target.value); set({ ground: e.target.value, ...(g ? { pitch: g.pitch } : {}) }); }}>
          {!grounds.some((g) => g.name === w.ground) && <option>{w.ground}</option>}
          {grounds.map((g) => <option key={g.name} value={g.name}>{g.name}{g.city ? `, ${g.city}` : ''}</option>)}
        </select></label>
      </div>
      <Pick label="Pitch" value={w.pitch} onPick={(pitch) => set({ pitch })} options={[{ id: 'true', name: 'Flat', about: 'Good for batting.' }, { id: 'lively', name: 'Green', about: 'Bounce and movement for the quicks.' }, { id: 'turning', name: 'Dusty', about: 'Turns, and more as it wears.' }]} />
      <Pick label="Weather" value={w.sky} onPick={(sky) => set({ sky })} options={[{ id: 'sun', name: 'Sunny' }, { id: 'cloud', name: 'Cloudy', about: 'The ball swings, and it might rain.' }, { id: 'night', name: 'Under lights', about: 'Dew makes the second innings easier to bat in.' }]} />
      <p className="in-note">{rulesOf(lawsFor({ kind: w.format, year: Math.max(...w.years) }), w.format, Math.max(...w.years))}</p>
    </div>
  );
}
