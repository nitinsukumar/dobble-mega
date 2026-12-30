import { useEffect, useRef, useState } from 'react';
import { useSession } from '../../../web/src/api.ts';
import { CAREER_NAME, FORMATS, FORMAT_NAME, LAST_YEAR, ROLE_NAME, average, styleOf, type About, type Format, type Player, type Rating, type Row, type Season, type Sort, type Split, type SquadRow,  } from '../../../shared/innings/library.ts';
import { SignInDialog } from '../SignIn.tsx';
import { Pick } from './bits.tsx';
import { useLibrary } from './load.ts';
import { TeamPick, YEARS } from './setup.tsx';

const enc = encodeURIComponent;

const wanted = () => { const [, id] = location.hash.slice(1).split('/'); return id ? decodeURIComponent(id) : null; };

/** Everyone who played from 2000 to 2027: look anyone up, or see a side's squad in any year. */
export function Library({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const [signIn, setSignIn] = useState(false);
  const [look, setLook] = useState<'players' | 'teams'>('players');
  const [year, setYear] = useState(LAST_YEAR - 1);
  const [format, setFormat] = useState<Format>('odi');
  const [sort, setSort] = useState<Sort>('best');
  const [typed, setTyped] = useState('');
  const [name, setName] = useState('');
  const [team, setTeam] = useState('India');
  const [open, setOpen] = useState(wanted);
  const card = useRef<HTMLDivElement>(null);
  const place = useRef(0);
  const about = useLibrary<About>(session ? 'about' : null);

  useEffect(() => { const t = setTimeout(() => setName(typed.trim()), 220); return () => clearTimeout(t); }, [typed]);
  useEffect(() => {
    const change = () => setOpen(wanted());
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  useEffect(() => { card.current?.scrollTo(0, open ? 0 : place.current); }, [open]);
  const show = (id: string) => { place.current = card.current?.scrollTop ?? 0; location.hash = `players/${enc(id)}`; };

  const when = `year=${year}&format=${format}`;
  return (
    <div className="in-card in-menu in-lib" ref={card}>
      <button type="button" className="in-quiet in-back" onClick={() => (open ? (location.hash = 'players') : onClose())}>{open ? 'All players' : 'Back'}</button>
      {!session ? (
        <>
          <h1>Players and teams</h1>
          <p className="in-lede">This part is private. Sign in with the account the host has let in.</p>
          <button type="button" className="in-go" onClick={() => setSignIn(true)}>Sign in</button>
        </>
      ) : about.error ? (
        <><h1>Players and teams</h1><p className="in-lede" role="alert">{about.error}</p></>
      ) : (
        <>
          {open && <Profile id={open} />}
          <div className="in-lib-list" hidden={!!open}>
            <h1>Players and teams</h1>
            {about.data && <p className="in-lede">{about.data.players.toLocaleString()} players, from {about.data.matches.toLocaleString()} matches up to {new Date(`${about.data.upTo}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.</p>}
            <div className="in-tabs in-two" role="radiogroup" aria-label="Look up">
              {([['players', 'Players'], ['teams', 'Teams']] as const).map(([id, text]) => <button key={id} type="button" role="radio" aria-checked={look === id} onClick={() => setLook(id)}>{text}</button>)}
            </div>
            <div className="in-shirt in-find">
              {look === 'players'
                ? <label>Name<input type="search" value={typed} placeholder="Any player" autoComplete="off" onChange={(e) => setTyped(e.target.value)} /></label>
                : <TeamPick when={when} team={team} onPick={setTeam} />}
              <label>Year<select value={year} onChange={(e) => setYear(Number(e.target.value))}>{YEARS.map((y) => <option key={y}>{y}</option>)}</select></label>
            </div>
            <Pick label="Format" value={format} onPick={setFormat} options={FORMATS.map((id) => ({ id, name: FORMAT_NAME[id] }))} />
            {look === 'players' && !name && <Pick label="Best at" value={sort} onPick={setSort} options={[{ id: 'best', name: 'Anything' }, { id: 'bat', name: 'Batting' }, { id: 'bowl', name: 'Bowling' }]} />}
            {year === LAST_YEAR && <p className="in-note">{LAST_YEAR} hasn’t been played yet, so sides are {LAST_YEAR - 1}’s, a year older.</p>}
            {look === 'players' ? <Players key={`${when}${sort}${name}`} query={`${when}&sort=${sort}&q=${enc(name)}`} name={name} year={year} onOpen={show} /> : <Squad query={`${when}&team=${enc(team)}`} onOpen={show} />}
            {format === 'test' && <p className="in-note">Tests here include state, county and other matches of three days or more.</p>}
            <p className="in-note">Ratings are out of 99, worked out from what each player did around that year. “About” means there’s little ball-by-ball for them, so it’s an estimate.</p>
            <p className="in-note">Match data from <a href="https://cricsheet.org">Cricsheet</a>. Career figures from <a href="https://en.wikipedia.org">Wikipedia</a>, CC BY-SA.</p>
          </div>
        </>
      )}
      {signIn && <SignInDialog title="Sign in to The Long Innings" onClose={() => setSignIn(false)} />}
    </div>
  );
}

function Line({ r, note, onOpen }: { r: Row; note?: string; onOpen: (id: string) => void }) {
  const mark = (v: number | null) => (v === null ? '–' : v);
  return (
    <li>
      <button type="button" onClick={() => onOpen(r.id)}>
        <span><strong>{r.name}</strong><small>{[r.country, ROLE_NAME[r.role], note, r.guess && r.bat !== null ? 'about' : ''].filter(Boolean).join(', ')}</small></span>
        <b aria-label={`Batting ${mark(r.bat)}`}>{mark(r.bat)}</b>
        <b aria-label={`Bowling ${mark(r.bowl)}`}>{mark(r.bowl)}</b>
      </button>
    </li>
  );
}
const Head = () => <p className="in-rowhead" aria-hidden="true"><span>Player</span><span>Bat</span><span>Bowl</span></p>;

function Players({ query, name, year, onOpen }: { query: string; name: string; year: number; onOpen: (id: string) => void }) {
  const [from, setFrom] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const { data, error } = useLibrary<{ rows: Row[]; more: boolean }>(`players?${query}&from=${from}`);
  useEffect(() => { if (data) setRows((old) => (from ? [...old.slice(0, from), ...data.rows] : data.rows)); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <p className="in-lede" role="alert">{error}</p>;
  if (!data && !rows.length) return <p className="in-note" role="status">Looking…</p>;
  if (data && !data.rows.length && !from) return <p className="in-lede" role="status">{name ? `Nobody called “${name}”. Try a surname.` : `No first-hand records for ${year} in this format.`}</p>;
  return (
    <>
      <Head />
      <ol className="in-rows">{rows.map((r) => <Line key={r.id} r={r} onOpen={onOpen} />)}</ol>
      {data?.more && <button type="button" className="in-second" onClick={() => setFrom(rows.length)}>Show more</button>}
    </>
  );
}

function Squad({ query, onOpen }: { query: string; onOpen: (id: string) => void }) {
  const { data, error } = useLibrary<{ rows: SquadRow[] }>(`squad?${query}`);
  if (error) return <p className="in-lede" role="alert">{error}</p>;
  if (!data) return <p className="in-note" role="status">Looking…</p>;
  if (!data.rows.length) return <p className="in-lede" role="status">They have no squad for that year and format. Try another year.</p>;
  const unsure = data.rows.some((r) => !r.sure);
  return (
    <>
      <Head />
      <ol className="in-rows">{data.rows.map((r) => <Line key={r.id} r={{ ...r, country: null }} note={r.matches ? `${r.matches} ${r.matches === 1 ? 'match' : 'matches'}` : undefined} onOpen={onOpen} />)}</ol>
      {unsure && <p className="in-note">Anyone without a match count is here because their career covers this year, not because we hold a scorecard.</p>}
    </>
  );
}

const total = (rows: Season[]) => rows.reduce((t, r) => ({ matches: t.matches + r.matches, runs: t.runs + r.runs, outs: t.outs + r.outs, balls: t.balls + r.balls, bowled: t.bowled + r.bowled, cost: t.cost + r.cost, wickets: t.wickets + r.wickets }), { matches: 0, runs: 0, outs: 0, balls: 0, bowled: 0, cost: 0, wickets: 0 });

function Profile({ id }: { id: string }) {
  const { data: p, error } = useLibrary<Player>(`players/${enc(id)}`);
  const [chosen, setChosen] = useState<Format | null>(null);
  if (error) return <p className="in-lede" role="alert">{error}</p>;
  if (!p || p.id !== id) return <p className="in-note" role="status">Looking…</p>;
  const has = FORMATS.filter((f) => p.ratings.some((r) => r.format === f));
  const format = chosen && has.includes(chosen) ? chosen : ([...has].sort((a, b) => p.seasons.filter((s) => s.format === b).length - p.seasons.filter((s) => s.format === a).length)[0] ?? 'odi');
  const seasons = p.seasons.filter((s) => s.format === format);
  const rows = (['international', 'club'] as const).flatMap((level) => { const mine = seasons.filter((s) => s.level === level); return mine.length ? [{ name: level === 'international' ? 'For country' : 'For club', ...total(mine) }] : []; });
  const published = (Object.entries(CAREER_NAME) as [keyof typeof CAREER_NAME, string][]).filter(([k]) => p.career[k]?.m);
  const born = p.born && p.born.length > 4 ? new Date(`${p.born}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : p.born;
  return (
    <>
      <h1>{p.name}</h1>
      <p className="in-lede">{[p.country, ROLE_NAME[p.role]].filter(Boolean).join(', ')}<br />{styleOf(p)}</p>
      {(born || p.height) && <p className="in-note">{born && `Born ${born}`}{born && p.height ? '. ' : ''}{p.height ? `${p.height} cm tall` : ''}</p>}
      <Pick label="Format" value={format} onPick={setChosen} options={has.map((f) => ({ id: f, name: FORMAT_NAME[f] }))} />
      <Years ratings={p.ratings.filter((r) => r.format === format)} />
      {published.length > 0 && (
        <table className="in-figs">
          <caption>Whole career</caption>
          <thead><tr><th scope="col"><span className="in-hide">Format</span></th><th scope="col">Mat</th><th scope="col">Runs</th><th scope="col">Avg</th><th scope="col">Wkts</th><th scope="col">Avg</th></tr></thead>
          <tbody>{published.map(([k, name]) => { const c = p.career[k]!; return <tr key={k}><th scope="row">{name}</th><td>{c.m ?? '–'}</td><td>{c.runs?.toLocaleString() ?? '–'}</td><td>{c.avg?.toFixed(1) ?? '–'}</td><td>{c.wkts ?? '–'}</td><td>{c.bavg?.toFixed(1) ?? '–'}</td></tr>; })}</tbody>
        </table>
      )}
      {rows.length > 0 && (
        <table className="in-figs">
          <caption>What we have ball by ball</caption>
          <thead><tr><th scope="col"><span className="in-hide">Level</span></th><th scope="col">Mat</th><th scope="col">Runs</th><th scope="col">Avg</th><th scope="col">Wkts</th><th scope="col">Avg</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td>{r.matches}</td><td>{r.runs.toLocaleString()}</td><td>{average(r.runs, r.outs)}</td><td>{r.wickets}</td><td>{average(r.cost, r.wickets)}</td></tr>)}</tbody>
        </table>
      )}
      <Splits rows={p.splits.filter((s) => s.format === format)} format={format} />
      {p.teams.length > 0 && <section className="in-teams"><h2>Teams</h2><ul>{p.teams.map((t) => <li key={t.team}>{t.team}<span>{t.from === t.to ? t.from : `${t.from} to ${t.to}`}</span></li>)}</ul></section>}
    </>
  );
}

/** Batting and bowling, year by year. Slide along it to read a year. */
function Years({ ratings }: { ratings: Rating[] }) {
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<SVGSVGElement>(null);
  if (!ratings.length) return null;
  const n = ratings.length;
  const top = ratings.reduce((b, r, i) => (Math.max(r.bat, r.bowl) > Math.max(ratings[b]!.bat, ratings[b]!.bowl) ? i : b), 0);
  const i = Math.min(at ?? top, n - 1);
  const r = ratings[i]!;
  const x = (k: number) => (n === 1 ? 180 : 14 + (k * 332) / (n - 1));
  const y = (v: number) => 118 - v * 1.06;
  const line = (key: 'bat' | 'bowl') => ratings.map((q, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)} ${y(q[key]).toFixed(1)}`).join('');
  const read = (clientX: number) => { const b = box.current!.getBoundingClientRect(); setAt(Math.max(0, Math.min(n - 1, Math.round((((clientX - b.left) / b.width) * 360 - 14) / (332 / Math.max(1, n - 1)))))); };
  const good = [r.bat >= 25 && `${r.avg.toFixed(0)} average, ${r.sr.toFixed(0)} runs per 100 balls`, r.bowl >= 25 && `${r.bavg.toFixed(0)} runs a wicket, ${r.econ.toFixed(1)} an over`].filter(Boolean);
  return (
    <section className="in-years">
      <h2>{r.year}{r.guess && <small> (an estimate)</small>}</h2>
      <p className="in-keys"><span className="in-key-bat">Batting <strong>{r.bat}</strong></span><span className="in-key-bowl">Bowling <strong>{r.bowl}</strong></span></p>
      <svg ref={box} viewBox="0 0 360 140" role="slider" tabIndex={0} aria-label="Year" aria-valuemin={ratings[0]!.year} aria-valuemax={ratings[n - 1]!.year} aria-valuenow={r.year} aria-valuetext={`${r.year}: batting ${r.bat}, bowling ${r.bowl}`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); read(e.clientX); }} onPointerMove={(e) => { if (e.buttons || e.pointerType === 'mouse') read(e.clientX); }}
        onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); setAt(Math.max(0, Math.min(n - 1, i + d))); } }}>
        {[0, 50, 99].map((v) => <line key={v} className="in-grid" x1="14" x2="346" y1={y(v)} y2={y(v)} />)}
        <line className="in-now" x1={x(i)} x2={x(i)} y1="8" y2="118" />
        <path className="in-p-bowl" d={line('bowl')} /><path className="in-p-bat" d={line('bat')} />
        <rect className="in-d-bowl" x={x(i) - 5} y={y(r.bowl) - 5} width="10" height="10" /><circle className="in-d-bat" cx={x(i)} cy={y(r.bat)} r="5.5" />
        <text x="14" y="136">{ratings[0]!.year}</text>{n > 1 && <text x="346" y="136" textAnchor="end">{ratings[n - 1]!.year}</text>}
      </svg>
      {good.length > 0 && <p className="in-note">Plays like: {good.join('; ')}, against Test nations.</p>}
    </section>
  );
}

const WHAT: Record<string, string> = { pace: 'Against pace', spin: 'Against spin', home: 'At home', away: 'Away', left: 'To left-handers', right: 'To right-handers' };
const PHASES: Record<Format, string[]> = { test: ['New ball', 'Middle overs', 'Old ball'], odi: ['First 10 overs', 'Middle overs', 'Last 10 overs'], t20: ['Powerplay', 'Middle overs', 'Last 4 overs'] };
function Splits({ rows, format }: { rows: Split[]; format: Format }) {
  const name = (w: string) => (w.startsWith('phase') ? PHASES[format][Number(w[5])]! : WHAT[w] ?? w);
  const order = ['pace', 'spin', 'phase0', 'phase1', 'phase2', 'home', 'away', 'right', 'left'];
  const table = (side: 'bat' | 'bowl', title: string) => {
    const mine = rows.filter((r) => r.side === side && r.balls >= 60).sort((a, b) => order.indexOf(a.what) - order.indexOf(b.what));
    return mine.length > 1 && (
      <table className="in-figs">
        <caption>{title}</caption>
        <thead><tr><th scope="col"><span className="in-hide">When</span></th><th scope="col">Balls</th><th scope="col">{side === 'bat' ? 'Avg' : 'Wkts'}</th><th scope="col">{side === 'bat' ? 'Per 100' : 'An over'}</th></tr></thead>
        <tbody>{mine.map((r) => <tr key={r.what}><th scope="row">{name(r.what)}</th><td>{r.balls.toLocaleString()}</td><td>{side === 'bat' ? average(r.runs, r.outs) : r.outs}</td><td>{side === 'bat' ? ((100 * r.runs) / r.balls).toFixed(0) : ((6 * r.runs) / r.balls).toFixed(1)}</td></tr>)}</tbody>
      </table>
    );
  };
  const outs = rows.filter((r) => r.side === 'out');
  const all = outs.reduce((t, r) => t + r.outs, 0);
  const ways = outs.sort((a, b) => b.outs - a.outs).slice(0, 4).map((r) => `${r.what === 'lbw' ? 'lbw' : r.what} ${Math.round((100 * r.outs) / all)}%`);
  return <>{table('bat', 'Batting')}{all >= 10 && <p className="in-note">How they get out: {ways.join(', ')}.</p>}{table('bowl', 'Bowling')}</>;
}
