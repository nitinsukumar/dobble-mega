import { useState } from 'react';
import { man, oversOf, surname, team, type Innings, type Match } from '../../../shared/innings/match.ts';
import { total } from '../../../shared/innings/words.ts';

const rate = (runs: number, balls: number, per: number) => (balls ? ((runs * per) / balls).toFixed(per === 6 ? 2 : 0) : '–');

/** Runs by the over, one line for each innings. */
function Worm({ m }: { m: Match }) {
  const all = m.innings.filter((i) => i.overs.length > 1);
  if (!all.length) return null;
  const most = Math.max(...all.map((i) => i.runs), 1);
  const long = m.setup.kind === 'test' ? Math.max(...all.map((i) => i.overs.length)) : Math.max(...all.map((i) => i.cap ?? m.setup.overs));
  const at = (o: number, r: number) => `${(o / long) * 300 + 30},${120 - (r / most) * 105}`;
  return (
    <figure className="in-worm">
      <figcaption>Runs by the over</figcaption>
      <svg viewBox="0 0 336 142" role="img" aria-label={all.map((i) => `${team(m, i.side).name} ${total(i)}`).join(', ')}>
        <line x1="30" y1="120" x2="330" y2="120" className="in-grid" />
        <text x="26" y="20" textAnchor="end">{most}</text><text x="330" y="138" textAnchor="end">{long} overs</text>
        {all.map((i, k) => {
          let r = 0;
          const pts = [at(0, 0), ...i.overs.map((n, o) => at(o + 1, (r += n)))];
          return <polyline key={k} points={pts.join(' ')} className={`in-worm-${i.side}${k > 1 ? ' in-worm-second' : ''}`} />;
        })}
      </svg>
      <p className="in-keys">{all.map((i, k) => <span key={k} className={`in-key-${i.side}`}>{team(m, i.side).name}{all.length > 2 ? `, ${k < 2 ? '1st' : '2nd'}` : ''}</span>)}</p>
    </figure>
  );
}
function Card({ m, i, me }: { m: Match; i: Innings; me: string | null }) {
  const yet = team(m, i.side).players.filter((p) => !i.bat.some((b) => b.id === p.id));
  const extras = Object.values(i.extras).reduce((a, b) => a + b, 0);
  return (
    <div className="in-sheet">
      <table className="in-figs">
        <caption className="in-hide">Batting</caption>
        <thead><tr><th scope="col">Batting</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th><th scope="col">SR</th></tr></thead>
        <tbody>
          {i.bat.map((b) => (
            <tr key={b.id} className={b.id === me ? 'in-me' : undefined}>
              <th scope="row">{man(m, b.id)!.name}<small>{b.out ?? 'not out'}</small></th><td><strong>{b.runs}</strong></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{rate(b.runs, b.balls, 100)}</td>
            </tr>
          ))}
          <tr><th scope="row">Extras</th><td>{extras}</td><td colSpan={4} /></tr>
          <tr><th scope="row">Total</th><td><strong>{total(i)}</strong></td><td colSpan={4}>{oversOf(i.balls)} overs</td></tr>
        </tbody>
      </table>
      {yet.length > 0 && <p className="in-note">{i.why ? 'Did not bat' : 'Still to bat'}: {yet.map((p) => p.name).join(', ')}</p>}
      <table className="in-figs">
        <caption className="in-hide">Bowling</caption>
        <thead><tr><th scope="col">Bowling</th><th scope="col">O</th><th scope="col">M</th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th></tr></thead>
        <tbody>
          {i.bowl.map((b) => (
            <tr key={b.id} className={b.id === me ? 'in-me' : undefined}><th scope="row">{man(m, b.id)!.name}</th><td>{oversOf(b.balls)}</td><td>{b.maidens}</td><td>{b.runs}</td><td><strong>{b.wickets}</strong></td><td>{rate(b.runs, b.balls, 6)}</td></tr>
          ))}
        </tbody>
      </table>
      {i.falls.length > 0 && <p className="in-note">Wickets fell at {i.falls.map((f) => `${f.runs} (${surname(man(m, f.id)!.name)}, ${oversOf(f.balls)})`).join(', ')}</p>}
    </div>
  );
}
export function Scorecard({ m, me }: { m: Match; me: string | null }) {
  const all = [m, ...(m.extra ?? [])].flatMap((g) => g.innings.map((i) => ({ g, i })));
  const [at, setAt] = useState(Math.max(0, all.length - 1));
  const on = all[Math.min(at, all.length - 1)];
  if (!on) return null;
  return (
    <section className="in-score-sheet" aria-label="Scorecard">
      <div className="in-tabs in-tabs-n" role="tablist">
        {all.map(({ g, i: x }, k) => <button key={k} type="button" role="tab" aria-selected={k === at} onClick={() => setAt(k)}>{team(m, x.side).name}<small>{g === m ? '' : 'Super over, '}{total(x)}</small></button>)}
      </div>
      <Card m={on.g} i={on.i} me={me} />
      <Worm m={m} />
    </section>
  );
}
