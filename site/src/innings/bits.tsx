import { useRef, useState } from 'react';
import { PITCH, ROPE } from '../../../shared/innings/flight.ts';
import { why, type Side } from '../../../shared/innings/batting.ts';
import type { Fielder } from '../../../shared/innings/field.ts';
import type { Result } from '../../../shared/innings/nets.ts';
import { isMuted, setMuted } from './sound.ts';

export interface Line { x: number; y: number; runs: number; out: boolean }
export interface Call { big: string; tone: 'good' | 'bad' | 'plain'; small: string }
export const OUT = { bowled: 'Bowled!', lbw: 'LBW!', caught: 'Caught!', 'caught behind': 'Caught behind!', 'run out': 'Run out!', stumped: 'Stumped!' } as const;
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const post = (name: string) => (name === 'Bowler' ? 'the bowler' : name === 'Keeper' ? 'the keeper' : name.toLowerCase());
export function callFor(r: Result & { bye?: 'bye' | 'leg bye'; more?: number; extra?: string | null }, side: Side): Call {
  const c = r.contact;
  const reason = c && c.how !== 'middle' ? why(c.shot, r.delivery, side) : null;
  const when = !c ? '' : c.timing === 'perfect' ? '' : c.timing[0].toUpperCase() + c.timing.slice(1);
  const small = c ? [c.how === 'edge' ? 'Edged' : c.how === 'miss' ? 'Missed' : c.how === 'middle' ? 'Middled it' : '', when, reason ?? ''].filter(Boolean).join('. ') : r.out ? 'You left it alone' : 'Left alone';
  if (r.out === 'run out') return { big: OUT['run out'], tone: 'bad', small: `Short of the crease at the ${r.play!.end ? 'bowler’s' : 'keeper’s'} end${r.runs ? `. ${count(r.runs, 'run')} counted` : ''}` };
  if (r.out) return { big: OUT[r.out], tone: 'bad', small: r.play?.by && r.out === 'caught' ? `${r.play.by.name === 'Bowler' ? 'By the bowler' : `At ${r.play.by.name.toLowerCase()}`}. ${small}` : small };
  if (r.bye) return { big: r.more === 4 ? `Four ${r.bye}s` : r.bye === 'bye' ? 'A bye' : 'A leg bye', tone: 'plain', small: r.bye === 'bye' ? 'Past everyone' : 'Off the pad' };
  if (r.extra === 'wide') return { big: r.more === 4 ? 'Wide, and four more' : 'Wide', tone: 'good', small: '' };
  const name = c && c.how !== 'miss' && c.how !== 'edge' ? c.shot.name : '';
  const to = r.runs === 0 && r.play?.by && c?.how !== 'edge' && c?.shot.id !== 'defend' ? `To ${post(r.play.by.name)}` : '';
  const say = [name, small, to].filter(Boolean).join('. ');
  if (r.play?.hit.rope != null && !r.play.by) return { big: r.runs === 6 ? 'Six!' : 'Four!', tone: 'good', small: say };
  return { big: r.runs === 0 ? 'No run' : r.runs === 1 ? 'One run' : `${r.runs} runs`, tone: 'plain', small: say };
}

/** The field from above, with the last hit drawn on it. The batter is at the bottom, looking up. */
export function Radar({ men, lines, big = false, flip = false, gate }: { men: readonly Fielder[]; lines: Line[]; big?: boolean; flip?: boolean; /** somewhere to hit it */ gate?: { x: number; y: number; r: number } | null }) {
  // A bowler looks the other way down the pitch.
  const m = flip ? -1 : 1;
  const at = (x: number, y: number) => [50 + ((m * x) / ROPE.across) * 47, 50 - ((m * (y - PITCH / 2)) / ROPE.along) * 47] as const;
  const bat = at(0, 1);
  return (
    <svg className={big ? 'in-wagon' : 'in-radar'} viewBox="0 0 100 100" role="img" aria-label={big ? 'Where each ball was hit' : 'The field'}>
      <ellipse cx="50" cy="50" rx="48" ry="48" />
      <rect x="48.2" y={Math.min(at(0, PITCH)[1], at(0, 0)[1])} width="3.6" height={Math.abs(at(0, 0)[1] - at(0, PITCH)[1])} />
      {gate && <circle className="in-gate" cx={at(gate.x, gate.y)[0]} cy={at(gate.x, gate.y)[1]} r={(gate.r / ROPE.across) * 47} />}
      {lines.map((l, i) => {
        const [x, y] = at(l.x, l.y);
        return <line key={i} x1={bat[0]} y1={bat[1]} x2={x} y2={y} className={l.out ? 'in-l-out' : l.runs === 6 ? 'in-l-six' : l.runs === 4 ? 'in-l-four' : 'in-l-run'} />;
      })}
      {!big && men.map((f) => {
        const [x, y] = at(f.x, f.y);
        return <circle key={f.name} cx={x} cy={y} r="2.6" />;
      })}
    </svg>
  );
}

export function Pick<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: { id: T; name: string; about?: string }[]; onPick: (v: T) => void }) {
  const about = options.find((o) => o.id === value)?.about;
  return (
    <fieldset className="in-pick">
      <legend>{label}</legend>
      <div>
        {options.map((o) => (
          <label key={String(o.id)} className={o.id === value ? 'in-on' : ''}>
            <input type="radio" name={label} checked={o.id === value} onChange={() => onPick(o.id)} />
            {o.name}
          </label>
        ))}
      </div>
      {about && <p>{about}</p>}
    </fieldset>
  );
}

export function CallOut({ call }: { call: Call | null }) {
  return call && (
    <div className={`in-call in-${call.tone}`} role="status">
      <strong>{call.big}</strong>
      {call.small && <span>{call.small}</span>}
    </div>
  );
}

export function Timing({ error, wide = 0.14 }: { error: number | null; wide?: number }) {
  const off = error === null ? null : Math.max(-1, Math.min(1, error / wide));
  return (
    <div className="in-timing" role="img" aria-label={off === null ? 'Timing' : `Timing: ${Math.round(error! * 1000)} thousandths of a second`}>
      <span>Early</span><i>{off !== null && <b style={{ left: `${50 + off * 48}%` }} />}</i><span>Late</span>
    </div>
  );
}

export function Paused({ finish, onResume, onFinish, children }: { finish: string; onResume: () => void; onFinish: () => void; children: React.ReactNode }) {
  const [quiet, setQuiet] = useState(isMuted);
  return (
    <div className="in-card" role="dialog" aria-label="Paused">
      <h2 className="in-title">Paused</h2>
      <button type="button" className="in-go" onClick={onResume}>Carry on</button>
      <button type="button" className="in-second" onClick={onFinish}>{finish}</button>
      <button type="button" className="in-quiet" onClick={() => { setMuted(!quiet); setQuiet(!quiet); }}>{quiet ? 'Turn sound on' : 'Turn sound off'}</button>
      {children}
    </div>
  );
}

export function How({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return <dl className="in-how">{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>;
}

/** Calls back every frame with the time since the last one; `still` stops the clock but not the drawing. */
export function useCallbackRef<T extends (...a: never[]) => unknown>(f: T) {
  const r = useRef(f);
  r.current = f;
  return r;
}

/** The last six balls. `bowling` colours a wicket as the good news. */
export function Last({ balls, bowling = false }: { balls: { runs: number; out: boolean; extra?: string | null }[]; bowling?: boolean }) {
  const six = balls.slice(-6);
  return (
    <ol aria-label="Last balls">
      {six.map((b, i) => <li key={balls.length - six.length + i} className={b.out ? (bowling ? 'in-b-big' : 'in-b-out') : b.runs >= 4 ? (bowling ? 'in-b-out' : 'in-b-big') : ''}>{b.out ? 'W' : b.extra === 'wide' ? 'wd' : b.extra === 'no-ball' ? 'nb' : b.runs}</li>)}
    </ol>
  );
}

/** One for each standard a famous match has been won at. */
export const Stars = ({ n }: { n: number }) => <span className="in-stars" role="img" aria-label={n ? count(n, 'star') : 'No stars yet'}>{[1, 2, 3].map((k) => <svg key={k} viewBox="0 0 24 24" className={k <= n ? 'in-on' : ''} aria-hidden><path d="m12 2.6 2.9 6.2 6.7.8-5 4.6 1.4 6.7L12 17.5 6 20.9l1.4-6.7-5-4.6 6.7-.8z" /></svg>)}</span>;
