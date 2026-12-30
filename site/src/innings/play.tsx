import { useCallback, useEffect, useRef, useState } from 'react';
import { state } from '../../../shared/innings/words.ts';
import { flush, open, settle, store, useTrouble, type Save } from './saves.ts';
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
  const trouble = useTrouble();
  useEffect(() => {
    let on = true;
    setSave(null);
    setError('');
    open(slot).then((r) => { if (on) { tick.current = Date.now(); setSave(r.save); setClash(r.clash); } }, (e: Error) => on && setError(e.message));
    return () => { on = false; void flush(); };
  }, [slot]);
  useEffect(() => { if (trouble === 'clash' && save) setClash(true); }, [trouble]);
  /** Saved on the phone after every ball. */
  const put = useCallback((s: Save, soon = false) => {
    const t = Date.now();
    // Time spent looking away doesn't count as playing.
    s.mins += Math.min(1, (t - tick.current) / 60000);
    tick.current = t;
    store(slot, s, aboutOf(s), soon);
  }, [slot]);
  const leave = () => { void flush(); go(''); };
  if (error) return <div className="in-card in-mid"><p className="in-lede" role="alert">{error}</p><button type="button" className="in-go" onClick={() => go('')}>Back</button></div>;
  if (!save) return <div className="in-card in-mid"><p className="in-lede" role="status">Opening your game…</p></div>;
  if (clash) {
    const keep = (mine: boolean) => settle(slot, mine).then((s) => { setSave(s); setRound((n) => n + 1); setClash(false); }, (e: Error) => setError(e.message));
    return (
      <div className="in-card in-mid" role="dialog" aria-label="Two versions">
        <h1 className="in-h">Played in two places</h1>
        <p className="in-lede">This game has moved on both here and on another device. Which one do you want to keep?</p>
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
