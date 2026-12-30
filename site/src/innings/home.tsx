import { useCallback, useEffect, useState } from 'react';
import { GameHubLink } from '../GameHubLink.tsx';
import { copy, remove, rename, restore, slots, SLOTS, useTrouble, type SlotRow } from './saves.ts';

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
/** The front door: five saved games, and everything else there is to do. */
export function Home({ go }: { go: (to: string) => void }) {
  const [rows, setRows] = useState<SlotRow[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const [name, setName] = useState('');
  const trouble = useTrouble();
  const look = useCallback(() => slots().then((s) => { setRows(s.rows); setOffline(s.offline); }, (e: Error) => { setRows([]); setError(e.message); }), []);
  useEffect(() => void look(), [look]);
  const live = (rows ?? []).filter((r) => !r.deleted);
  const gone = (rows ?? []).filter((r) => r.deleted);
  const free = Array.from({ length: SLOTS }, (_, i) => i + 1).filter((n) => !live.some((r) => r.slot === n));
  const act = async (what: () => Promise<unknown>) => {
    setError('');
    try {
      await what();
      setOpen(null);
      setSure(false);
      await look();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const manage = live.find((r) => r.slot === open);
  const latest = [...live].sort((a, b) => b.at - a.at)[0];
  return (
    <div className="in-card in-menu in-front">
      <div className="in-top"><GameHubLink /></div>
      <h1>The Long Innings</h1>
      {rows && latest && <button type="button" className="in-go" onClick={() => go(`play/${latest.slot}`)}>Carry on: {latest.name}</button>}
      {rows && !latest && <button type="button" className="in-go" onClick={() => go('new')}>Start a career</button>}
      {!rows && <p className="in-lede" role="status">Finding your games…</p>}
      {error && <p className="in-lede" role="alert">{error}</p>}
      {offline && <p className="in-note" role="status">You’re offline. Games on this phone still open, and will be sent to your account later.</p>}
      {trouble === 'clash' && <p className="in-note" role="status">One of your games has been played further on another device. Open it to choose which to keep.</p>}
      {live.length > 0 && (
        <section>
          <h2>Saved games</h2>
          <ul className="in-saves">
            {[...live].sort((a, b) => a.slot - b.slot).map((r) => (
              <li key={r.slot}>
                <button type="button" onClick={() => go(`play/${r.slot}`)}><strong>{r.name}</strong><small>{r.about}</small><small>Saved {ago(r.at)}</small></button>
                <button type="button" className="in-quiet" aria-expanded={open === r.slot} onClick={() => { setOpen(open === r.slot ? null : r.slot); setSure(false); setName(r.name); }}>Manage</button>
                {manage?.slot === r.slot && (
                  <div className="in-manage">
                    <div className="in-shirt"><label>Name<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label><button type="button" className="in-second" disabled={!name.trim()} onClick={() => void act(() => rename(r.slot, name.trim()))}>Rename</button></div>
                    <button type="button" className="in-second" disabled={!free.length} onClick={() => void act(() => copy(r.slot, free[0]!))}>{free.length ? 'Make a copy' : 'No free slot to copy to'}</button>
                    {sure
                      ? <><p className="in-note">You can bring it back for 30 days.</p><button type="button" className="in-go" onClick={() => void act(() => remove(r.slot))}>Yes, delete {r.name}</button></>
                      : <button type="button" className="in-second" onClick={() => setSure(true)}>Delete</button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {rows && (free.length ? <button type="button" className="in-second" onClick={() => go('new')}>New game ({free.length} of {SLOTS} slots free)</button> : <p className="in-note">All five slots are full. Delete one to start something new.</p>)}
      <button type="button" className="in-second" onClick={() => go('famous')}>Famous matches</button>
      <button type="button" className="in-second" onClick={() => go('nets')}>The nets</button>
      <button type="button" className="in-second" onClick={() => go('players')}>Players and teams</button>
      {gone.length > 0 && (
        <section>
          <h2>Deleted</h2>
          <ul className="in-saves">
            {gone.map((r) => <li key={r.id}><div><strong>{r.name}</strong><small>{r.about}</small><small>Gone for good on {new Date(r.deleted! + 30 * 86_400_000).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</small></div><button type="button" className="in-quiet" disabled={!free.length} onClick={() => void act(() => restore(r.id, free[0]!))}>Bring back</button></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
