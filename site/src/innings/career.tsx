import { useCallback, useEffect, useRef, useState } from 'react';
import { pickEleven, powerOf, type Candidate } from '../../../shared/innings/eleven.ts';
import { FORMAT_NAME, type Format } from '../../../shared/innings/library.ts';
import type { Match } from '../../../shared/innings/match.ts';
import type { Level } from '../../../shared/innings/nets.ts';
import type { Seat, Way } from '../../../shared/innings/seat.ts';
import { WAYS } from '../../../shared/innings/seat.ts';
import { playOut } from '../../../shared/innings/simulate.ts';
import { GAMES, STANDARD } from '../../../shared/innings/training.ts';
import type { Tag } from '../../../shared/innings/notebook.ts';
import type { SeasonPack } from '../../../shared/innings/world.ts';
import {
  BASE, BATTING, BOWLING, FIELDING, GOALS, STAFF, STAGES, TIRING, TREAT, aTour, age, answer, bats, bowls, build, buildMatch, compOf, dateOf, fame, finish, fit, freeDays, hire, joinLeague, leading, legacy, money, nearly, netRate, nextFixture, openYear, ranking, scouted, suggest, pass, pick, rating, retire, skip, spirit, standings, standardOpen, sum, train, treat, turnYear, unlocks,
  type Career, type Fixture, type Skill, type Totals, type Where,
} from '../../../shared/innings/career.ts';
import { count, Pick } from './bits.tsx';
import { ask } from './load.ts';
import { LevelPick, Selection, WayPick, eleven, short } from './setup.tsx';
import { Medal, Training } from './training.tsx';
import type { View } from './view.ts';

const enc = encodeURIComponent;
const day = (y: number, d: number) => dateOf(y, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const pool = (team: string, year: number, format: Format) => ask<{ squad: Candidate[] }>(`candidates?team=${enc(team)}&year=${year}&format=${format}`).then((r) => r.squad);
const Bar = ({ n, bad = false }: { n: number; bad?: boolean }) => <i className={bad ? 'in-meter in-meter-bad' : 'in-meter'}><b style={{ transform: `scaleX(${Math.max(0, Math.min(1, n))})` }} /></i>;
const PITCH = { true: 'flat', lively: 'green', turning: 'dusty' };

interface Props { c: Career; stage: () => Promise<View>; onSave: (soon?: boolean) => void; onPlay: (m: Match, s: Seat) => void; onLeave: () => void }
type Tab = 'next' | 'train' | 'life' | 'diary' | 'record';

/** Everything between matches. */
export function CareerHub({ c, stage, onSave, onPlay, onLeave }: Props) {
  const [, draw] = useState(0);
  const [tab, setTab] = useState<Tab>('next');
  const [session, setSession] = useState<{ skill: Skill; tier: Level; against?: Tag } | null>(null);
  const [side, setSide] = useState<{ f: Fixture; ours: Candidate[]; theirs: Candidate[] } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  /** Something changed: keep it, and show it. */
  const kept = useCallback((soon = false) => { onSave(soon); draw((n) => n + 1); }, [onSave]);
  useEffect(() => { top.current?.scrollTo(0, 0); }, [tab]);

  if (c.over) return <Farewell c={c} onLeave={onLeave} />;
  if (c.report) return <After c={c} onGo={() => { c.report = null; kept(); }} />;
  if (c.planned !== c.year) return <NewYear c={c} onReady={() => kept(true)} onLeave={onLeave} />;
  if (c.offers.length) return <Auction c={c} onDone={() => kept(true)} onLeave={onLeave} />;
  if (session) return <Training stage={stage} c={c} skill={session.skill} tier={session.tier} against={session.against} stop={noTraining(c)} onLeave={() => setSession(null)} onDone={(medal) => { const grew = train(c, session.skill, session.tier, medal); onSave(true); return grew; }} />;
  const begin = (f: Fixture, ours: Candidate[], theirs: Candidate[], ids?: string[], quick = false) => {
    const { match, seat } = buildMatch(c, f, ours, theirs, ids && eleven(f.us, ours, ids, c.me.id));
    c.day = Math.max(c.day, f.day);
    if (quick) {
      playOut(match);
      finish(c, f, match);
      setSide(null);
      return kept(true);
    }
    c.playing = f.id;
    onPlay(match, seat);
  };
  if (side) return <PickSide {...side} c={c} onBack={() => setSide(null)} onGo={(ids, quick) => begin(side.f, side.ours, side.theirs, ids, quick)} />;
  const tour = c.start === 'tour';
  const tabs: [Tab, string][] = [['next', 'Next'], ['train', 'Train'], ...(tour ? [] : [['life', 'Life'] as [Tab, string]]), ['diary', 'Diary'], ['record', 'Record']];
  return (
    <div className="in-card in-menu in-career" ref={top}>
      <div className="in-bar"><button type="button" className="in-quiet" onClick={onLeave}>Save and leave</button>{!tour && <span>{money(c.cash)}</span>}</div>
      <header>
        <h1 className="in-h">{c.me.name}</h1>
        <p className="in-lede">{day(c.year, c.day)} {c.year}. {tour ? c.only : `${STAGES[Math.min(c.stage, STAGES.length - 1)]!.name}, aged ${age(c)}`}.</p>
      </header>
      <div className="in-tabs in-tabs-n" role="tablist">{tabs.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{name}</button>)}</div>
      {tab === 'next' && <Next c={c} kept={kept} onSide={(f, ours, theirs) => setSide({ f, ours, theirs })} onGo={begin} />}
      {tab === 'train' && <Skills c={c} onPick={(skill, tier, against) => setSession({ skill, tier, against })} />}
      {tab === 'life' && <Life c={c} kept={kept} />}
      {tab === 'diary' && <Diary c={c} />}
      {tab === 'record' && <RecordBook c={c} kept={kept} />}
    </div>
  );
}

const Fit = ({ c }: { c: Career }) => (
  <dl className="in-fit">
    <div><dt>Tiredness</dt><dd><Bar n={c.body.tired} bad={c.body.tired > 0.6} />{c.body.tired < 0.25 ? 'Fresh' : c.body.tired < 0.55 ? 'A bit heavy' : c.body.tired < 0.8 ? 'Tired' : 'Exhausted'}</dd></div>
    {c.body.sore && <div><dt>Injury</dt><dd>{c.body.sore.what[0]!.toUpperCase() + c.body.sore.what.slice(1)}, about {count(Math.max(1, Math.ceil(c.body.sore.days)), 'day')} more</dd></div>}
  </dl>
);

function Next({ c, kept, onSide, onGo }: { c: Career; kept: (soon?: boolean) => void; onSide: (f: Fixture, ours: Candidate[], theirs: Candidate[]) => void; onGo: (f: Fixture, ours: Candidate[], theirs: Candidate[], ids?: string[], quick?: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [out, setOut] = useState('');
  const f = nextFixture(c);
  const free = freeDays(c);
  const ready = fit(c);
  const goals = GOALS[c.stage];
  const go = async (quick: boolean) => {
    if (!f) return;
    setBusy(true);
    setError('');
    setOut('');
    try {
      const [ours, theirs] = await Promise.all([pool(f.us, c.year, f.format), pool(f.them, c.year, f.format)]);
      // Someone doing well at home can be sent on an A tour, which needs that year's sides.
      if (nearly(c) && !c.comps.some((x) => x.level === 'a')) {
        aTour(c, await ask<SeasonPack>(`season?country=${enc(c.me.country)}&year=${c.year}`));
        if (nextFixture(c) !== f) { kept(true); return setBusy(false); }
      }
      pass(c, free, 0.8);
      const p = c.start === 'tour' ? { in: true, squad: [...ours.filter((x) => x.id !== c.me.id), ...ours.filter((x) => x.id === c.me.id)], text: '' } : pick(c, f, ours);
      if (!p.in) {
        setOut(`You’re not in the ${f.us} side${f.level === 'country' ? ' for this series' : ''}. ${p.text} Runs and wickets are the only way back.`);
        kept(true);
        return setBusy(false);
      }
      if (leading(c, f)) onSide(f, p.squad, theirs);
      else onGo(f, p.squad, theirs, undefined, quick);
      kept(true);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const miss = (why: string) => { if (!f) return; pass(c, free, 0.9); skip(c, f, why); if (why === 'rested') c.trust[f.level] = Math.max(0, c.trust[f.level] - 2); c.day = Math.max(c.day, f.day + f.length - 1); kept(true); };
  const comp = f && compOf(c, f);
  return (
    <>
      {out && <p className="in-lede in-out" role="status">{out}</p>}
      {c.asks.map((a) => (
        <section key={a.id} className="in-asked">
          <h2>{a.title}</h2><p>{a.text}</p>
          <div className="in-acts"><button type="button" className="in-go" onClick={() => { answer(c, a.id, true); kept(true); }}>{a.yes}</button>{a.no && <button type="button" className="in-second" onClick={() => { answer(c, a.id, false); kept(true); }}>{a.no}</button>}</div>
        </section>
      ))}
      {f && comp ? (
        <section className="in-next">
          <p>{comp.name}{f.stage !== 'group' ? `, ${f.stage === 'semi' ? 'semi-final' : 'final'}` : ''}</p>
          <h2>{f.us} v {f.them}</h2>
          <p>{f.format === 'test' ? `${f.days} days` : f.format === 'odi' ? '50 overs' : '20 overs'} from {day(c.year, f.day)}. {f.ground}, a {PITCH[f.pitch]} pitch.</p>
          <p>{free > 0 ? `${count(free, 'free day')} before it.` : 'No time to train before it.'}{comp.rate && scouted(f) ? ' Your scouts have a report on their best batters.' : ''}</p>
        </section>
      ) : <p className="in-lede">That’s the last match of {c.year}.</p>}
      <Fit c={c} />
      {error && <p className="in-lede" role="alert">{error}</p>}
      {f && ready === 'choose' && c.body.sore && (
        <section className="in-asked">
          <h2>Play with {c.body.sore.what}?</h2><p>You’ll be below your best, and it could get much worse.</p>
          <div className="in-acts"><button type="button" className="in-go" onClick={() => { c.body.sore!.playing = true; kept(); }}>Play through it</button><button type="button" className="in-second" onClick={() => miss('injured')}>Miss it</button></div>
        </section>
      )}
      {f && ready === 'no' && <button type="button" className="in-go" onClick={() => miss('injured')}>Miss this one and heal</button>}
      {f && ready === 'yes' && <button type="button" className="in-go" disabled={busy} onClick={() => void go(false)}>{busy ? 'Naming the sides…' : leading(c, f) ? 'Pick your side' : 'Go to the match'}</button>}
      {f && ready === 'yes' && !leading(c, f) && <button type="button" className="in-second" disabled={busy} onClick={() => void go(true)}>Play it out without you watching</button>}
      {f && free > 0 && <button type="button" className="in-second" onClick={() => { pass(c, 1, 1); kept(); }}>Rest a day</button>}
      {f && ready === 'yes' && c.body.tired > 0.5 && c.start !== 'tour' && <button type="button" className="in-quiet" onClick={() => miss('rested')}>Ask to be rested for this one</button>}
      {!f && c.start !== 'tour' && <button type="button" className="in-go" onClick={() => { turnYear(c); kept(true); }}>Finish the year</button>}
      {c.start !== 'tour' && goals && (
        <section>
          <h2>To move up</h2>
          <ul className="in-goals">{goals.map((g) => <li key={g.id} className={c.done.includes(g.id) ? 'in-done' : ''}>{g.text}{c.done.includes(g.id) ? ': done' : g.id === 'caps' || g.id === 'regular' ? ` (${c.caps.test + c.caps.odi + c.caps.t20} so far)` : g.id === 'hall' ? ` (${legacy(c)} of 1000)` : ''}</li>)}</ul>
          {c.rival && c.caps.test + c.caps.odi + c.caps.t20 < 100 && <p className="in-note">{c.rival.name} is the one you’re up against for {c.me.country}.</p>}
        </section>
      )}
      {c.news.length > 0 && <section><h2>News</h2><ol className="in-feed in-news">{[...c.news].reverse().slice(0, 12).map((n, k) => <li key={c.news.length - k} className={n.big ? 'in-big' : ''}><b>{day(n.year, n.day)}</b><span>{n.text}</span></li>)}</ol></section>}
    </>
  );
}

function PickSide({ c, f, ours, theirs, onBack, onGo }: { c: Career; f: Fixture; ours: Candidate[]; theirs: Candidate[]; onBack: () => void; onGo: (ids: string[], quick: boolean) => void }) {
  const [ids, setIds] = useState<string[]>(() => {
    const best = pickEleven(f.us, ours.map((p) => (p.id === c.me.id ? { ...p, bat: p.bat + (bats(c) ? 60 : 0), bowl: p.bowl + (bowls(c) ? 60 : 0), matches: 99 } : p)), f.format, f.pitch === 'turning').players.map((p) => p.id);
    return best.includes(c.me.id) ? best : [...best.slice(0, 10), c.me.id];
  });
  const wrong = short(ours, ids);
  const grown = spirit(c, f, powerOf(pickEleven(f.us, ours, f.format)));
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={onBack}>Back</button>
      <h1 className="in-h">Pick your side</h1>
      <p className="in-lede">Against {f.them}, whose best are {[...theirs].sort((a, b) => Math.max(b.bat, b.bowl) - Math.max(a.bat, a.bowl)).slice(0, 2).map((p) => p.name).join(' and ')}. A {PITCH[f.pitch]} pitch.{grown > 0 && ` Your side has grown around you: ${grown} better than on paper.`}</p>
      <button type="button" className="in-go" disabled={!!wrong} onClick={() => onGo(ids, false)}>Go to the toss</button>
      <button type="button" className="in-second" disabled={!!wrong} onClick={() => onGo(ids, true)}>Play it out without you watching</button>
      {wrong && <p className="in-note" role="status">{wrong}</p>}
      <p className="in-rowhead" aria-hidden="true"><span>{ids.length} picked</span><span>Bat</span><span>Bowl</span></p>
      <Selection squad={ours} chosen={ids} lock={c.me.id} onChange={setIds} />
    </div>
  );
}

/** Why a session can't count just now, if it can't. */
const noTraining = (c: Career) => (freeDays(c) < 1 ? 'There’s no time to train before your next match.' : c.body.tired > 0.85 ? 'You’re too tired to train. Rest first.' : c.body.sore ? 'You can’t train until you’re fit.' : null);
const GROUPS: [string, Skill[]][] = [['Batting', BATTING], ['Bowling', BOWLING], ['Fielding and mind', FIELDING]];
function Skills({ c, onPick }: { c: Career; onPick: (s: Skill, tier: Level, against?: Tag) => void }) {
  const [open, setOpen] = useState<Skill | null>(null);
  const free = freeDays(c);
  const r = rating(c);
  const stop = noTraining(c);
  const best = suggest(c);
  const earned = unlocks(c);
  return (
    <>
      <p className="in-lede">{stop ? `${stop} Free practice is always open.` : `${count(free, 'free day')} before your next match. Each session takes one.`}</p>
      {best && (
        <section className="in-asked">
          <h2>{GAMES[best.skill].name}</h2><p>{best.why}</p>
          <button type="button" className="in-go" onClick={() => onPick(best.skill, best.tier, best.against)}>Work on this</button>
        </section>
      )}
      <dl className="in-ratings"><div><dt>Batting</dt><dd>{r.bat}</dd></div>{c.me.bowls && <div><dt>Bowling</dt><dd>{r.bowl}</dd></div>}</dl>
      {GROUPS.map(([name, list]) => (name === 'Bowling' && !c.me.bowls ? null : (
        <section key={name}>
          <h2>{name}</h2>
          <ul className="in-skills">
            {list.map((s) => {
              const x = c.skills[s];
              return (
                <li key={s}>
                  <button type="button" aria-expanded={open === s} onClick={() => setOpen(open === s ? null : s)}>
                    <span><strong>{GAMES[s].name}</strong><small>{GAMES[s].teaches}</small></span><b>{Math.round(x.at * 100)}</b><Bar n={x.at} />
                  </button>
                  {open === s && (
                    <div className="in-tiers">
                      {([0, 1, 2] as Level[]).map((t) => {
                        const ok = standardOpen(c, s, t);
                        return <button key={t} type="button" className="in-second" disabled={!ok} onClick={() => onPick(s, t)}><Medal n={x.medals[t]!} /><span>{STANDARD[t]}</span><small>{ok ? '' : x.medals[t - 1]! < 2 ? `Win silver at ${STANDARD[t - 1]} first` : 'Needs better nets, or a better coach'}</small></button>;
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )))}
      <section><h2>To learn</h2><ul className="in-goals">{earned.map((u) => <li key={u.what} className={u.got ? 'in-done' : ''}>{u.what}{u.got ? ': learnt' : ` at ${Math.round(u.at * 100)} in ${GAMES[u.skill].name}`}</li>)}</ul></section>
      <p className="in-note">A session adds about {Math.round(TIRING * 100)}% to your tiredness. Skills you leave alone for two months start to fade.</p>
    </>
  );
}

function Life({ c, kept }: { c: Career; kept: (soon?: boolean) => void }) {
  const known = fame(c);
  return (
    <>
      <section>
        <h2>Your body</h2>
        <Fit c={c} />
        {c.body.sore ? <button type="button" className="in-second" disabled={c.cash < TREAT || freeDays(c) < 1} onClick={() => { treat(c); kept(); }}>See a physio ({money(TREAT)}, one day)</button> : <p className="in-note">No injuries. Tired players get hurt, so rest between matches.</p>}
      </section>
      <section>
        <h2>People</h2>
        {(Object.keys(STAFF) as (keyof typeof STAFF)[]).map((k) => {
          const s = STAFF[k];
          const at = c.staff[k];
          const next = s.levels[at];
          const small = k === 'agent' && (at + 1) * 26 > known + 26;
          return (
            <div key={k} className="in-buy">
              <div><strong>{s.name}</strong><small>{at ? `${s.levels[at - 1]![0]}, ${money(s.levels[at - 1]![1])} a year` : 'Nobody yet'}</small><small>{s.does}</small></div>
              {next && <button type="button" className="in-second" disabled={c.cash < next[1] || small} onClick={() => { hire(c, k, at + 1); kept(true); }}>{next[0]}<small>{small ? 'Wants a bigger name' : `${money(next[1])} a year`}</small></button>}
              {at > 0 && <button type="button" className="in-quiet" onClick={() => { hire(c, k, at - 1); kept(true); }}>{at > 1 ? 'Go back a level' : 'Let them go'}</button>}
            </div>
          );
        })}
      </section>
      <section>
        <h2>Your base</h2>
        {(Object.keys(BASE) as (keyof typeof BASE)[]).map((k) => {
          const b = BASE[k];
          const next = b.levels[c.base[k]];
          return (
            <div key={k} className="in-buy">
              <div><strong>{b.name}</strong><small>{c.base[k] ? b.levels[c.base[k] - 1]![0] : 'None yet'}</small><small>{b.does}</small></div>
              {next ? <button type="button" className="in-second" disabled={c.cash < next[1]} onClick={() => { build(c, k); kept(true); }}>{next[0]}<small>{money(next[1])}</small></button> : <span className="in-note">As good as it gets.</span>}
            </div>
          );
        })}
      </section>
      <section>
        <h2>Money</h2>
        <p className="in-lede">{money(c.cash)} in the bank. {c.sponsors.length ? `Sponsored by ${c.sponsors.map((s) => s.name).join(' and ')}.` : 'No sponsors yet.'}</p>
        <ol className="in-ledger">{[...c.ledger].reverse().slice(0, 12).map((l, k) => <li key={k}><span>{l.what}</span><b className={l.n < 0 ? 'in-minus' : ''}>{money(l.n)}</b></li>)}</ol>
      </section>
      <section>
        <h2>What they think of you</h2>
        <dl className="in-fit">{([['club', c.club], ['league', c.league?.team], ['country', c.me.country]] as [Where, string | undefined][]).filter(([, n]) => n).map(([w, n]) => <div key={w}><dt>{n}</dt><dd><Bar n={c.trust[w] / 100} />{c.leads[w as 'club'] ? 'You’re captain' : c.trust[w] > 65 ? 'They trust you' : c.trust[w] > 35 ? 'Making a name' : 'Yet to be convinced'}</dd></div>)}<div><dt>Fame</dt><dd><Bar n={known / 100} />{known < 10 ? 'Known to your neighbours' : known < 35 ? 'Known at home' : known < 70 ? 'A household name' : 'Known everywhere'}</dd></div></dl>
      </section>
    </>
  );
}

const signed = (n: number) => `${n < -0.004 ? '−' : n > 0.004 ? '+' : ''}${Math.abs(n).toFixed(2)}`;
function Diary({ c }: { c: Career }) {
  return (
    <>
      <section>
        <h2>Matches</h2>
        <ol className="in-diary">
          {c.diary.map((f) => (
            <li key={f.id} className={f.state === 'open' ? '' : 'in-past'}>
              <b>{day(c.year, f.day)}</b>
              <span><strong>{f.level === 'club' ? f.them : `${f.us} v ${f.them}`}</strong><small>{f.name}{f.stage !== 'group' ? `, ${f.stage === 'semi' ? 'semi-final' : 'final'}` : ''}, {f.format === 'test' ? `${f.days} days` : f.format === 'odi' ? '50 overs' : '20 overs'}</small></span>
              <em>{f.state === 'open' ? '' : `${f.result === 'won' ? 'Won' : f.result === 'lost' ? 'Lost' : 'Drew'}${f.state === 'missed' ? `, ${f.said}` : ''}`}</em>
            </li>
          ))}
        </ol>
      </section>
      {c.comps.filter((x) => x.kind === 'table' && Object.values(x.games).some(Boolean)).map((x) => (
        <table key={x.id} className="in-figs">
          <caption>{x.name}{x.over ? (x.over === 'shared' ? ': shared' : `: won by ${x.over}`) : ''}</caption>
          <thead><tr><th scope="col">Side</th><th scope="col">Played</th><th scope="col">Points</th>{x.rate && x.format !== 'test' && <th scope="col">Run rate</th>}</tr></thead>
          <tbody>{standings(x).map((s) => <tr key={s} className={s === x.us ? 'in-me' : ''}><th scope="row">{s}</th><td>{x.games[s]}</td><td>{x.pts[s]}</td>{x.rate && x.format !== 'test' && <td>{signed(netRate(x, s))}</td>}</tr>)}</tbody>
        </table>
      ))}
    </>
  );
}

const avg = (t: Totals) => (t.inns - t.no ? (t.runs / (t.inns - t.no)).toFixed(1) : t.runs ? '∞' : '–');
function RecordBook({ c, kept }: { c: Career; kept: (soon?: boolean) => void }) {
  const [sure, setSure] = useState(false);
  const rows: [string, Totals][] = [];
  for (const w of ['country', 'league', 'a', 'club'] as Where[]) for (const f of ['test', 'odi', 't20'] as Format[]) {
    const t = c.stats[w][f];
    if (t.m) rows.push([`${w === 'country' ? c.me.country : w === 'league' ? 'League' : w === 'a' ? `${c.me.country} A` : 'State'}, ${w !== 'country' && f === 'test' ? 'first-class' : FORMAT_NAME[f]}`, t]);
  }
  const all = sum(c);
  return (
    <>
      {rows.length === 0 && <p className="in-lede">Nothing yet. It starts with one match.</p>}
      {all.inns > 0 && <table className="in-figs"><caption>Batting</caption><thead><tr><th scope="col">For</th><th scope="col">M</th><th scope="col">Runs</th><th scope="col">Avg</th><th scope="col">Best</th><th scope="col">100s</th></tr></thead><tbody>{rows.map(([n, t]) => <tr key={n}><th scope="row">{n}</th><td>{t.m}</td><td>{t.runs}</td><td>{avg(t)}</td><td>{t.top}{t.topOut ? '' : '*'}</td><td>{t.hundreds}</td></tr>)}</tbody></table>}
      {all.bowled > 0 && <table className="in-figs"><caption>Bowling</caption><thead><tr><th scope="col">For</th><th scope="col">Wkts</th><th scope="col">Avg</th><th scope="col">Econ</th><th scope="col">Best</th><th scope="col">5s</th></tr></thead><tbody>{rows.filter(([, t]) => t.bowled).map(([n, t]) => <tr key={n}><th scope="row">{n}</th><td>{t.wkts}</td><td>{t.wkts ? (t.cost / t.wkts).toFixed(1) : '–'}</td><td>{((t.cost * 6) / t.bowled).toFixed(1)}</td><td>{t.best ? `${t.best[0]}/${t.best[1]}` : '–'}</td><td>{t.fives}</td></tr>)}</tbody></table>}
      <Rankings c={c} />
      <section><h2>Trophy room</h2>{c.honours.length ? <ul className="in-trophies">{[...c.honours].reverse().map((h, k) => <li key={k}><Medal n={h.world ? 3 : 2} title="" /><span>{h.what}</span><b>{h.year}</b></li>)}</ul> : <p className="in-note">Empty for now.</p>}</section>
      {c.start !== 'tour' && <section><h2>The road</h2><ol className="in-road">{STAGES.map((s, k) => <li key={s.name} className={k < c.stage ? 'in-done' : k === c.stage ? 'in-here' : ''}><strong>{s.name}</strong><small>{s.about}</small></li>)}</ol></section>}
      <section>
        <h2>How you play</h2>
        <WayPick way={c.way} onPick={(way: Way) => { c.way = way; kept(); }} />
        <LevelPick level={c.difficulty} onPick={(l) => { c.difficulty = l; kept(); }} />
        <Pick label="Running" value={c.calls} onPick={(calls) => { c.calls = calls; kept(); }} options={[{ id: 'me', name: 'I call the runs' }, { id: 'auto', name: 'Automatic' }]} />
        <p className="in-note">{WAYS[c.way].about} It counts from your next match.</p>
      </section>
      {c.start !== 'tour' && (sure ? <section className="in-asked"><h2>Retire from cricket?</h2><p>Your record stays, but this career ends here.</p><div className="in-acts"><button type="button" className="in-go" onClick={() => { retire(c); kept(true); }}>Retire</button><button type="button" className="in-second" onClick={() => setSure(false)}>Play on</button></div></section> : <button type="button" className="in-quiet" onClick={() => setSure(true)}>Retire</button>)}
    </>
  );
}

/** Where you stand in the world, with those just above and below. */
function Rankings({ c }: { c: Career }) {
  const lists = (['test', 'odi', 't20'] as Format[]).flatMap((f) => (['bat', 'bowl'] as const).flatMap((side) => { const r = ranking(c, f, side); return r ? [{ f, side, ...r }] : []; }));
  if (!lists.length) return null;
  return (
    <section>
      <h2>World rankings</h2>
      {lists.map(({ f, side, table, at }) => {
        const from = at === null ? 0 : Math.max(0, Math.min(at - 3, table.length - 5));
        return (
          <table key={f + side} className="in-figs">
            <caption>{FORMAT_NAME[f]}, {side === 'bat' ? 'batting' : 'bowling'}{at === null ? `: you’re outside the top ${table.length}` : ''}</caption>
            <thead><tr><th scope="col">Player</th><th scope="col">Rank</th><th scope="col">Points</th></tr></thead>
            <tbody>{table.slice(from, from + (at === null ? 3 : 5)).map((x, k) => <tr key={x.id} className={x.id === c.me.id ? 'in-you' : ''}><th scope="row">{x.name}<small>{x.country}</small></th><td>{from + k + 1}</td><td>{x.at * 10}</td></tr>)}</tbody>
          </table>
        );
      })}
    </section>
  );
}

function After({ c, onGo }: { c: Career; onGo: () => void }) {
  const r = c.report!;
  return (
    <div className="in-card in-menu" role="dialog" aria-label="After the match">
      <h1 className="in-h">{r.won === null ? (/tied/i.test(r.text) ? 'Tied' : 'Drawn') : r.won ? 'Won' : 'Lost'}</h1>
      <p className="in-lede">{r.title}. {r.text}.</p>
      {r.lines.map((l) => <p key={l} className="in-lede in-out">{l}</p>)}
      <ul className="in-goals">
        {c.goal && r.goal !== null && <li className={r.goal ? 'in-done' : ''}>The coach asked: {c.goal.text.toLowerCase()}. {r.goal ? 'You did it.' : 'Not this time.'}</li>}
        <li>{r.trust > 0.5 ? 'The dressing room thinks more of you.' : r.trust < -0.5 ? 'The dressing room expected more.' : 'About what they expected of you.'}</li>
        <li>{money(r.fee)} match fee.</li>
        <li>{c.body.tired > 0.6 ? 'You’re tired. Rest before the next one.' : c.body.tired > 0.3 ? 'A little weary.' : 'Still fresh.'}</li>
      </ul>
      <button type="button" className="in-go" onClick={onGo}>Carry on</button>
    </div>
  );
}

/** The old year's reckoning and the new year's diary. */
function NewYear({ c, onReady, onLeave }: { c: Career; onReady: () => void; onLeave: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const last = c.seasons.at(-1);
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      openYear(c, await ask<SeasonPack>(`season?country=${enc(c.me.country)}&year=${c.year}`));
      onReady();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={onLeave}>Save and leave</button>
      <h1 className="in-h">{last ? `${last.year} is done` : `${c.year} begins`}</h1>
      {last ? (
        <>
          <p className="in-lede">{count(last.runs, 'run')}{last.wkts ? ` and ${count(last.wkts, 'wicket')}` : ''} in {count(last.m, 'match', 'matches')}{last.caps ? `, ${last.caps} of them for ${c.me.country}` : ''}.</p>
          {last.titles.length > 0 && <ul className="in-trophies">{last.titles.map((t, k) => <li key={k}><Medal n={2} title="" /><span>{t}</span></li>)}</ul>}
          <p className="in-lede">You’re {age(c)} now{age(c) > 34 ? ', and the legs are going' : ''}.</p>
        </>
      ) : <p className="in-lede">{c.me.name}, {age(c)}, of {c.club}. {c.start === 'new' ? 'You’ve got a place in the squad and everything to prove.' : 'The story’s yours from here.'}</p>}
      {error && <p className="in-lede" role="alert">{error}</p>}
      <button type="button" className="in-go" disabled={busy} onClick={() => void go()}>{busy ? 'Filling the diary…' : `Start ${c.year}`}</button>
    </div>
  );
}

/** The bids go up one at a time. */
function Auction({ c, onDone, onLeave }: { c: Career; onDone: () => void; onLeave: () => void }) {
  const o = c.offers[0]!;
  const [n, setN] = useState(1);
  const [error, setError] = useState('');
  const over = n >= o.bids.length;
  useEffect(() => {
    if (over) return;
    const t = setTimeout(() => setN((k) => k + 1), n > o.bids.length - 4 ? 900 : 380);
    return () => clearTimeout(t);
  }, [n, over]);
  const bid = o.bids[Math.min(n, o.bids.length) - 1]!;
  const sign = async () => {
    try {
      const pack = await ask<SeasonPack>(`season?country=${enc(c.me.country)}&year=${c.year}`);
      joinLeague(c, pack, o.comp, bid.team, bid.at);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="in-card in-mid in-menu" role="dialog" aria-label="The auction">
      <p className="in-lede">{o.comp} auction</p>
      <h1 className="in-h">{c.me.name}</h1>
      <strong className="in-big-score">{money(bid.at)}</strong>
      <p className="in-lede" role="status">{over ? `Sold to ${bid.team}` : bid.team}</p>
      {error && <p className="in-lede" role="alert">{error}</p>}
      {over ? (
        <>
          <button type="button" className="in-go" onClick={() => void sign()}>Sign for {bid.team}</button>
          <button type="button" className="in-second" onClick={() => { c.offers.shift(); setN(1); onDone(); }}>{c.offers.length > 1 ? `Pull out, and try the ${c.offers[1]!.comp}` : 'Pull out and rest instead'}</button>
          <p className="in-note">Three years. The money’s good, but it’s a lot of cricket.</p>
        </>
      ) : <button type="button" className="in-second" onClick={() => setN(o.bids.length)}>Skip to the hammer</button>}
      <button type="button" className="in-quiet" onClick={onLeave}>Save and leave</button>
    </div>
  );
}

function Farewell({ c, onLeave }: { c: Career; onLeave: () => void }) {
  const t = sum(c);
  const n = sum(c, ['country']);
  const comp = c.comps[0];
  if (c.over === 'tour') {
    return (
      <div className="in-card in-menu">
        <h1 className="in-h">{comp?.over === comp?.us ? 'You won it' : comp?.over === 'shared' ? 'Shared' : 'Not this time'}</h1>
        <p className="in-lede">{c.only}{comp?.over && comp.over !== 'shared' ? ` goes to ${comp.over}` : ''}.</p>
        <p className="in-lede">{c.me.name}: {count(t.runs, 'run')}{t.wkts ? ` and ${count(t.wkts, 'wicket')}` : ''} in {count(t.m, 'match', 'matches')}.</p>
        <button type="button" className="in-go" onClick={onLeave}>Back to your games</button>
        <Diary c={c} />
      </div>
    );
  }
  return (
    <div className="in-card in-menu">
      <h1 className="in-h">{c.done.includes('hall') ? 'A Hall of Famer' : 'The end of the innings'}</h1>
      <p className="in-lede">{c.over === 'age' ? 'Nobody plays for ever. ' : c.over === 'time' ? 'That’s as far as the calendar goes. ' : ''}{c.me.name} finishes after {count(c.seasons.length, 'season')} with {count(n.m, 'cap')} for {c.me.country}, {count(t.runs, 'run')} and {count(t.wkts, 'wicket')}.</p>
      <button type="button" className="in-go" onClick={onLeave}>Back to your games</button>
      <RecordBook c={{ ...c, start: 'tour' }} kept={() => undefined} />
    </div>
  );
}
