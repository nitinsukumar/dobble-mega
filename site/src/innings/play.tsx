import { useCallback, useEffect, useRef, useState } from 'react';
import { getSession } from '../../../web/src/api.ts';
import { state } from '../../../shared/innings/words.ts';
import { saves, sync, useSaves, type Save } from './saves.ts';
import { finish } from '../../../shared/innings/career.ts';
import { CareerHub } from './career.tsx';
import { MatchPlay, newKeep } from './match.tsx';
import type { FaceId } from './people.ts';
import type { View } from './view.ts';

const aboutOf = (s: Save) => {
  const h = s.mins >= 60 ? `${(s.mins / 60).toFixed(1)} h` : `${Math.round(s.mins)} min`;
  const c = s.career;
  const where = c ? `${c.year}, ${c.over ? 'finished' : c.leads.country ? `captain of ${c.me.country}` : c.caps.test + c.caps.odi + c.caps.t20 ? c.me.country : c.club}. ` : '';
  return `${where}${s.keep ? `${state(s.keep.match)}. ` : ''}${h} played`;
};
/** Opens a saved game and keeps it saved while it's played. */
export function Play({ slot, stage, go }: { slot: number; stage: () => Promise<View>; go: (to: string) => void }) {
  const [save, setSave] = useState<Save | null>(null);
  const [clash, setClash] = useState(false);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  const tick = useRef(Date.now());
  const gone = useRef(false);
  const { book } = useSaves();
  const clashed = book.clashed(slot);
  const [elsewhere, setElsewhere] = useState(false);
  const [warned, setWarned] = useState(false);
  // The last tab to open a game has it. Any other lets go, so they can't write over each other.
  useEffect(() => {
    if (!navigator.locks) return;
    let done = () => {};
    let on = true;
    navigator.locks.request(`innings.play.${getSession()?.user.id ?? 0}.${slot}`, { steal: true }, () => new Promise<void>((ok) => { done = ok; if (!on) ok(); })).catch(() => { if (on) setElsewhere(true); });
    return () => { on = false; done(); };
  }, [slot]);
  useEffect(() => {
    let on = true;
    setSave(null);
    setError('');
    book.open(slot).then((r) => { if (on) { tick.current = Date.now(); setSave(r.save); setClash(r.clash); } }, (e: Error) => on && setError(e.message));
    return () => { on = false; book.close(slot); void book.flush().then(sync).catch(() => {}); };
  }, [slot, book]);
  useEffect(() => { if (clashed && save) setClash(true); }, [clashed]);
  /** Saved on the phone after every ball. */
  const put = useCallback((s: Save, soon = false) => {
    if (gone.current) return;
    const t = Date.now();
    // Time spent looking away doesn't count as playing.
    s.mins += Math.min(1, (t - tick.current) / 60000);
    tick.current = t;
    saves().store(slot, s, aboutOf(s), soon);
  }, [slot]);
  const leave = () => go('');
  if (error) return <div className="in-card in-mid"><p className="in-lede" role="alert">{error}</p><button type="button" className="in-go" onClick={() => go('')}>Back</button></div>;
  gone.current = elsewhere;
  if (elsewhere) return <div className="in-card in-mid"><h1 className="in-h">Open in another tab</h1><p className="in-lede">You’ve opened this game somewhere else on this device, so it carries on there.</p><button type="button" className="in-go" onClick={() => go('')}>Back</button></div>;
  if (save && !warned && !book.safe()) return <div className="in-card in-mid" role="dialog" aria-label="Not being saved"><h1 className="in-h">This isn’t being saved</h1><p className="in-lede">You’re offline and this phone has no room to save the game. Free up some space or get back online, or what you play now could be lost.</p><button type="button" className="in-go" onClick={() => setWarned(true)}>Carry on</button><button type="button" className="in-second" onClick={() => go('')}>Back</button></div>;
  if (!save) return <div className="in-card in-mid"><p className="in-lede" role="status">Opening your game…</p></div>;
  if (clash) {
    const keep = (mine: boolean) => book.settle(slot, mine).then((s) => { setSave(s); setRound((n) => n + 1); setClash(false); }, (e: Error) => setError(e.message));
    return (
      <div className="in-card in-mid" role="dialog" aria-label="Two versions">
        <h1 className="in-h">Played in two places</h1>
        <p className="in-lede">This game has moved on both here and on another device. Which one do you want to keep? The other can be brought back for 30 days.</p>
        <button type="button" className="in-go" onClick={() => void keep(true)}>Keep this phone’s</button>
        <button type="button" className="in-second" onClick={() => void keep(false)}>Keep the other one</button>
      </div>
    );
  }
  if (save.keep) {
    return (
      <MatchPlay key={`${round}/${save.keep.match.setup.seed}`} stage={stage} keep={save.keep} onLeave={leave} onSave={() => put(save)} onEnd={() => {
        const c = save.career;
        const f = c?.diary.find((x) => x.id === c.playing);
        if (!c || !f) { put(save, true); return leave(); }
        finish(c, f, save.keep!.match);
        delete save.keep;
        put(save, true);
        setRound((n) => n + 1);
      }} />
    );
  }
  const c = save.career;
  if (!c) return null;
  return (
    <CareerHub key={round} c={c} stage={stage} onLeave={leave} onSave={(soon) => put(save, soon)} onPlay={(match, seat) => {
      save.keep = newKeep(match, seat, { face: c.me.face as FaceId, number: c.me.number });
      put(save, true);
      setRound((n) => n + 1);
    }} />
  );
}
