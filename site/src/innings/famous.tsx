import { useEffect, useState } from 'react';
import { getSession } from '../../../web/src/api.ts';
import { job, scene, takeOver, verdict, type FamousGame, type FamousRow } from '../../../shared/innings/famous.ts';
import type { Level } from '../../../shared/innings/nets.ts';
import { Pick, Stars } from './bits.tsx';
import { ask, useLibrary } from './load.ts';
import { MatchPlay, newKeep, type Keep } from './match.tsx';
import { LevelPick } from './setup.tsx';
import type { View } from './view.ts';

/** The one you're in the middle of, on this phone only: it's short, and it doesn't use up a save. */
const spot = () => `innings.famous.${getSession()?.user.id ?? 0}`;
const held = (): Keep | null => { try { return JSON.parse(localStorage.getItem(spot()) ?? 'null') as Keep | null; } catch { return null; } };
const hold = (k: Keep | null) => { try { if (k) localStorage.setItem(spot(), JSON.stringify(k)); else localStorage.removeItem(spot()); } catch { /* private mode */ } };
const KINDS = { all: 'All', test: 'Tests', odi: 'One-day', t20: 'T20' };

export function FamousMatches({ id, stage, go }: { id: string; stage: () => Promise<View>; go: (to: string) => void }) {
  const [keep, setKeep] = useState<Keep | null>(null);
  const [error, setError] = useState('');
  if (keep) {
    return <MatchPlay key={keep.match.setup.seed} stage={stage} keep={keep} onSave={hold} onLeave={() => setKeep(null)} onEnd={(k) => {
      const f = k.famous!;
      const back = () => { hold(null); setKeep(null); go('famous'); };
      if (!verdict(k.match, k.seat, f.goal)) return back();
      ask(`famous/${f.id}/stars`, { method: 'POST', body: { stars: k.seat.difficulty + 1 } }).then(back, (e: Error) => { setError(`Your stars weren’t saved. ${e.message}`); setKeep(null); });
    }} />;
  }
  return id ? <One id={id} go={go} onStart={setKeep} /> : <All go={go} error={error} onStart={setKeep} />;
}

function All({ go, error, onStart }: { go: (to: string) => void; error: string; onStart: (k: Keep) => void }) {
  const got = useLibrary<{ rows: FamousRow[] }>('famous');
  const [kind, setKind] = useState<keyof typeof KINDS>('all');
  const mid = held();
  const rows = got.data?.rows ?? [];
  const show = rows.filter((r) => kind === 'all' || r.kind === kind).sort((a, b) => a.year - b.year);
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={() => go('')}>Back</button>
      <h1 className="in-h">Famous matches</h1>
      <p className="in-lede">Real matches, stopped at the moment that mattered. Change what happened, or do it again.</p>
      {mid && <button type="button" className="in-go" onClick={() => onStart(mid)}>Carry on: {mid.title}</button>}
      {(error || got.error) && <p className="in-lede" role="alert">{error || got.error}</p>}
      {rows.length > 0 && <p className="in-note">{rows.reduce((n, r) => n + r.stars, 0)} of {rows.length * 3} stars</p>}
      <Pick label="Show" value={kind} onPick={setKind} options={(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => ({ id: k, name: KINDS[k] }))} />
      <ul className="in-saves in-ways in-famous">
        {show.map((r) => (
          <li key={r.id}><button type="button" onClick={() => go(`famous/${r.id}`)}><strong>{r.title}</strong><Stars n={r.stars} /><small>{r.sides[0]} v {r.sides[1]}, {r.year}. {r.job}.</small></button></li>
        ))}
      </ul>
    </div>
  );
}

function One({ id, go, onStart }: { id: string; go: (to: string) => void; onStart: (k: Keep) => void }) {
  const { data, error } = useLibrary<FamousGame>(`famous/${encodeURIComponent(id)}`);
  const [difficulty, setDifficulty] = useState<Level>(0);
  const [calls, setCalls] = useState<'me' | 'auto'>('me');
  useEffect(() => { scrollTo(0, 0); }, [id]);
  const f = data?.match;
  const who = f && data.squads[f.side].find((c) => c.id === f.me);
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={() => go('famous')}>Back</button>
      {error && <p className="in-lede" role="alert">{error}</p>}
      {f && who && (
        <>
          <h1 className="in-h">{f.title}</h1>
          <p className="in-lede">{f.teams[f.side].name} v {f.teams[f.side ? 0 : 1].name}, {f.ground}, {f.year}. {scene(f)}</p>
          <p className="in-lede">You’re <strong>{who.name}</strong>. {job(f)}.</p>
          <LevelPick level={difficulty} onPick={setDifficulty} />
          <Pick label="Running" value={calls} onPick={setCalls} options={[{ id: 'me', name: 'I call the runs' }, { id: 'auto', name: 'Automatic' }]} />
          <p className="in-note">One star for doing it at Club, two at State, three at International.</p>
          <button type="button" className="in-go" onClick={() => {
            const { match, seat } = takeOver(data, difficulty, calls, Math.floor(Math.random() * 2 ** 31));
            const k = newKeep(match, seat, { title: f.title, famous: { id: f.id, goal: f.goal, job: job(f), real: f.real, who: who.name, did: f.did } });
            hold(k);
            onStart(k);
          }}>Take over</button>
        </>
      )}
      {!f && !error && <p className="in-lede" role="status">Finding the scorebook…</p>}
    </div>
  );
}
