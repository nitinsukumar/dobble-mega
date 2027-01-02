import { useState } from 'react';
import { now, oversOf, team, type Match } from '../../../shared/innings/match.ts';
import type { Seat } from '../../../shared/innings/seat.ts';
import { FAR, MOOD, type Far, type Missed, type Mood } from '../../../shared/innings/skip.ts';
import { state, total } from '../../../shared/innings/words.ts';
import { count, Pick } from './bits.tsx';

/** Stays as you left it for the rest of the visit. */
let last: Mood = 0;

/** How much to let go by, and how your side should go about it while you're away. */
export function SkipAhead({ m, seat, onGo, onBack }: { m: Match; seat: Seat; onGo: (far: Far, mood: Mood) => void; onBack: () => void }) {
  const i = now(m)!;
  const doing = i.side === seat.side ? 'bat' : 'bowl';
  const [mood, setMood] = useState<Mood>(last);
  const left = (i.cap ?? m.setup.overs) * 6 - i.balls;
  const list = (Object.keys(FAR) as Far[]).filter((f) => f !== 'five' || m.setup.kind === 'test' || left > 30);
  return (
    <div className="in-card in-menu" role="dialog" aria-label="Skip ahead">
      <button type="button" className="in-quiet in-back" onClick={onBack}>Keep playing</button>
      <h1 className="in-h">Skip ahead</h1>
      <p className="in-lede">{team(m, i.side).name} are {total(i)} after {oversOf(i.balls)} overs. {state(m)}</p>
      <Pick label={doing === 'bat' ? 'How should you bat?' : 'How should you bowl?'} value={mood} onPick={(v) => { last = v; setMood(v); }} options={([-1, 0, 1] as Mood[]).map((id) => ({ id, name: MOOD[id][doing] }))} />
      <section className="in-far">
        {list.map((f) => <button key={f} type="button" className="in-second" onClick={() => onGo(f, mood)}>{FAR[f]}</button>)}
      </section>
      <p className="in-note">Your skills and your confidence still count while you’re away.</p>
    </div>
  );
}
/** What happened while you were away. */
export function WhileAway({ m, missed, onGo }: { m: Match; missed: Missed; onGo: () => void }) {
  const i = now(m);
  return (
    <div className="in-card in-menu" role="dialog" aria-label="What you missed">
      <h1 className="in-h">{count(missed.runs, 'run')}, {count(missed.wickets, 'wicket')}</h1>
      <p className="in-lede">That was {missed.balls % 6 ? count(missed.balls, 'ball') : count(missed.balls / 6, 'over')}.{i ? ` ${team(m, i.side).name} are ${total(i)}. ${state(m)}` : ''}</p>
      {missed.lines.length > 0 && <ul className="in-book">{missed.lines.slice(0, 12).map((l) => <li key={l}>{l}.</li>)}</ul>}
      <button type="button" className="in-go" onClick={onGo}>Carry on</button>
    </div>
  );
}
