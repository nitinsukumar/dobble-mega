import { useCallback, useEffect, useState } from 'react';
import { GameHubLink } from '../GameHubLink.tsx';
import type { About } from '../../../shared/innings/library.ts';
import { ask } from './load.ts';
import { getReady, useReady } from './ready.ts';
import { SLOTS, sync, useSaves, type SlotRow } from './saves.ts';

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
/** The front door: five saved games, and everything else there is to do. */
export function Home({ go }: { go: (to: string) => void }) {
  const { book, trouble } = useSaves();
  const ready = useReady();
  const [looked, setLooked] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const [name, setName] = useState('');
  // What's on the phone shows at once; the account catches up behind it.
  const look = useCallback(async () => {
    try {
      setOffline(!(await sync()));
    } catch (e) {
      setError((e as Error).message);
    }
    setLooked(true);
  }, []);
  useEffect(() => {
    void look();
    addEventListener('online', look);
    addEventListener('offline', look);
    return () => { removeEventListener('online', look); removeEventListener('offline', look); };
  }, [look]);
  const seen: SlotRow[] = book.view();
  const rows = looked || seen.some((r) => !r.deleted) ? seen : null;
  const live = (rows ?? []).filter((r) => !r.deleted);
  const gone = (rows ?? []).filter((r) => r.deleted);
  const free = Array.from({ length: SLOTS }, (_, i) => i + 1).filter((n) => !live.some((r) => r.slot === n));
  const act = async (what: () => Promise<unknown>) => {
    setError('');
    try {
      await what();
      setOpen(null);
      setSure(false);
      void look();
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
      {offline && <p className="in-note" role="status">{ready.is === 'ready' ? 'You’re offline. Everything still works, and your games go to your account when you’re back online.' : 'You’re offline, and this phone didn’t finish getting ready for that, so some things won’t open until you’re back online.'}</p>}
      {trouble === 'disk' && <p className="in-note" role="alert">This phone won’t let the game save anything. Free up some space, or your games are only kept while you’re online.</p>}
      {trouble === 'clash' && <p className="in-note" role="status">One of your games has been played further on another device. Open it to choose which to keep.</p>}
      {live.length > 0 && (
        <section>
          <h2>Saved games</h2>
          <ul className="in-saves">
            {[...live].sort((a, b) => a.slot - b.slot).map((r) => (
              <li key={r.slot}>
                <button type="button" onClick={() => go(`play/${r.slot}`)}><strong>{r.name}</strong><small>{r.about}</small><small>{r.spare ? 'Only on this phone. Delete another game to make room for it.' : `Saved ${ago(r.at)}`}</small></button>
                <button type="button" className="in-quiet" aria-expanded={open === r.slot} onClick={() => { setOpen(open === r.slot ? null : r.slot); setSure(false); setName(r.name); }}>Manage</button>
                {manage?.slot === r.slot && (
                  <div className="in-manage">
                    <div className="in-shirt"><label>Name<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label><button type="button" className="in-second" disabled={!name.trim()} onClick={() => void act(() => book.rename(r.slot, name.trim()))}>Rename</button></div>
                    <button type="button" className="in-second" disabled={!free.length} onClick={() => void act(() => book.copy(r.slot, free[0]!))}>{free.length ? 'Make a copy' : 'No free slot to copy to'}</button>
                    {sure
                      ? <><p className="in-note">You can bring it back for 30 days.</p><button type="button" className="in-go" onClick={() => void act(() => book.remove(r.slot))}>Yes, delete {r.name}</button></>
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
      {!offline && ready.is === 'getting' && <p className="in-note" role="status">Getting ready to play offline: {Math.floor(ready.part * 100)}%</p>}
      {!offline && ready.is === 'ready' && <p className="in-note">Ready to play offline.</p>}
      {!offline && ready.is === 'full' && <p className="in-note">This phone doesn’t have room to keep the game for playing offline.</p>}
      {!offline && ready.is === 'ask' && <button type="button" className="in-second" onClick={() => void ask<About>('about').then((a) => getReady(a, true), (e: Error) => setError(e.message))}>Get ready to play offline ({ready.mb} MB)</button>}
      {gone.length > 0 && (
        <section>
          <h2>Deleted</h2>
          <ul className="in-saves">
            {gone.map((r) => <li key={r.id}><div><strong>{r.name}</strong><small>{r.about}</small><small>Gone for good on {new Date(r.deleted! + 30 * 86_400_000).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</small></div><button type="button" className="in-quiet" disabled={!free.length} onClick={() => void act(() => book.restore(r.id, free[0]!))}>Bring back</button></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
