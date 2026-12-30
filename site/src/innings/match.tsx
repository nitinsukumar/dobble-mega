import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Delivery } from '../../../shared/innings/bowling.ts';
import { giveBall, followOn, limited, man, need, now, openInnings, oversOf, record, sendIn, surname, takeToss, team, waiting, type Match, type Outcome } from '../../../shared/innings/match.ts';
import { bowlerFor, faceUp, menFor, outcomeOf, review, runIn, sendDown, spinner, type Played } from '../../../shared/innings/middle.ts';
import { isIn, settleFor, turn, WAYS, type Seat, type Turn, type Way } from '../../../shared/innings/seat.ts';
import { conditions, simulate, wantsToDeclare } from '../../../shared/innings/simulate.ts';
import { say, state, total } from '../../../shared/innings/words.ts';
import { declare } from '../../../shared/innings/match.ts';
import { Bat, type Facing } from './bat.tsx';
import { Bowl, plansOf, type Attack } from './bowl.tsx';
import { newWork } from '../../../shared/innings/plans.ts';
import { afterBatting, afterBowling, confidence, HIGH, inWords } from '../../../shared/innings/confidence.ts';
import { count, Pick, Radar, Stars, type Line } from './bits.tsx';
import { BowlerList, Captain, viceSays } from './captain.tsx';
import { edges } from '../../../shared/innings/factors.ts';
import { beyond } from '../../../shared/innings/bowling.ts';
import { Drill } from './drills.tsx';
import { verdict } from '../../../shared/innings/famous.ts';
import { clothes, faceOf, kit } from './kits.ts';
import type { FaceId } from './people.ts';
import type { Query } from './review.tsx';
import { Scorecard } from './scorecard.tsx';
import { sounds, unlock } from './sound.ts';
import type { Look, View } from './view.ts';

/** Everything about a match in progress that's worth keeping. */
export interface Keep {
  match: Match;
  seat: Seat;
  /** the balls you hit, for the wagon wheel: by innings */
  shots: Record<number, Line[]>;
  feed: { over: string; text: string; big: boolean }[];
  /** your own face, in a career */
  face?: FaceId;
  number?: string;
  title?: string;
  /** a famous match: what you've been asked to do, and what really happened */
  famous?: { id: string; goal: string; job: string; real: string; who: string; did: string };
}
export const newKeep = (match: Match, seat: Seat, more: Partial<Keep> = {}): Keep => ({ match, seat, shots: {}, feed: [], ...more });

const PITCH_SAYS = { true: 'A flat pitch, good for batting.', lively: 'Grass on the pitch: bounce and movement for the quicks.', turning: 'Dry and dusty. It will turn, and more as it wears.' };
const SKY_SAYS = { sun: 'Clear skies.', cloud: 'Cloudy, so the ball should swing.', night: 'Under lights, with dew likely later on.' };

/** The score, along the top of whatever you're doing. */
function Strip({ m, me, tips }: { m: Match; me: string; tips?: 'bat' | 'bowl' }) {
  const i = now(m);
  if (!i) return null;
  const bat = (id: string | null, on: boolean) => {
    const b = i.bat.find((x) => x.id === id);
    return b && <span key={id} className={id === me ? 'in-you' : ''}>{surname(man(m, id)!.name)}{on ? '*' : ''} <b>{b.runs}</b> ({b.balls})</span>;
  };
  const b = i.bowl.find((x) => x.id === (i.bowler ?? i.last));
  const doing = tips && i.bowler ? (tips === 'bat' ? i.striker : i.bowler) : null;
  const sure = doing ? confidence(m, doing)[tips!] : 0;
  const say = tips && !i.why && i.bowler ? edges(m)[tips].slice(0, 2) : [];
  return (
    <div className="in-strip">
      <p>{bat(i.striker, true)}{bat(i.partner, false)}</p>
      {b && <p><span className={b.id === me ? 'in-you' : ''}>{surname(man(m, b.id)!.name)} <b>{b.wickets}/{b.runs}</b> ({oversOf(b.balls)})</span></p>}
      {doing && <p className={`in-sure ${sure >= HIGH ? 'in-high' : ''}`}>Confidence <i role="img" aria-label={inWords(sure)}><b style={{ transform: `scaleX(${sure})` }} /></i>{inWords(sure)}</p>}
      {say.length > 0 && <p className="in-tips">{say.map((x) => <span key={x}>{x}</span>)}</p>}
    </div>
  );
}
const headline = (m: Match) => {
  const i = now(m)!;
  return { big: total(i), small: `${team(m, i.side).name}, ${oversOf(i.balls)} overs` };
};

export function MatchPlay({ stage, keep, onSave, onEnd, onLeave }: { stage: () => Promise<View>; keep: Keep; onSave: (k: Keep) => void; onEnd: (k: Keep) => void; onLeave: () => void }) {
  const { match: m, seat } = keep;
  const [, draw] = useState(0);
  const redraw = () => draw((n) => n + 1);
  const [at, setAt] = useState<Turn | 'loading' | 'catch' | 'captain' | 'broken'>('loading');
  const [sheet, setSheet] = useState(false);
  const [round, setRound] = useState(0);
  const view = useRef<View | null>(null);
  const pending = useRef<{ o: Outcome; seed: number } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // What a batter has faced lately, and dot balls in a row: it only matters over by over, so it isn't saved.
  const seen = useRef<{ who: string; balls: Delivery[]; quiet: number }>({ who: '', balls: [], quiet: 0 });
  const work = useRef(newWork()).current;
  const colors = useMemo(() => clothes(m), [m]);

  /** Puts the right people on the field. */
  const cast = useCallback(async () => {
    const i = now(m)!;
    const field = i.side ? 0 : 1;
    const v = (view.current ??= await stage());
    const [bat, two, bowl] = [man(m, i.striker)!, man(m, i.partner)!, man(m, i.bowler)!];
    const names = [team(m, i.side).name, team(m, field).name];
    const face = (p: typeof bat, t: string) => (p.id === seat.me && keep.face ? keep.face : faceOf(p, t));
    const [ours, theirs] = [colors[i.side], colors[field]];
    const worn = (p: typeof bat) => (p.id === seat.me && keep.number ? { number: keep.number } : {});
    const others = team(m, field).players.filter((p) => p.id !== bowl.id);
    const look: Look = {
      batter: { face: face(bat, names[0]!), kit: kit(ours, bat, { ...worn(bat), mirror: bat.hand === -1 }), cap: ours.cap },
      partner: { face: face(two, names[0]!), kit: kit(ours, two, { ...worn(two), mirror: two.hand === -1 }), side: two.hand },
      bowler: { face: face(bowl, names[1]!), kit: kit(theirs, bowl, { ...worn(bowl), mirror: bowl.arm === -1 }), arm: bowl.arm },
      faces: [...new Set(others.map((p) => faceOf(p, names[1]!)))].slice(0, 4).sort(),
      side: bat.hand, spin: spinner(bowl), pitch: m.setup.pitch, sky: m.setup.sky, ball: m.setup.kind === 'test' ? (m.setup.sky === 'night' ? 'pink' : 'red') : 'white',
    };
    await v.cast(look, menFor(m));
  }, [m]);

  /** Looks at the match and goes to whatever comes next. */
  const onward = useCallback(async () => {
    const t = keep.famous && verdict(m, seat, keep.famous.goal) !== null ? 'end' : turn(m, seat);
    onSave(keep);
    if (t === 'end') return setAt('end');
    if (t === 'bat' || t === 'bowl') {
      setAt((was) => (was === 'bat' || was === 'bowl' || was === 'watch' ? was : 'loading'));
      try {
        await cast();
      } catch (e) {
        console.error(e);
        view.current = null;
        if (alive.current) setAt('broken');
        return;
      }
      if (!alive.current) return;
      setRound((n) => n + 1);
    }
    setAt(t);
  }, [m, cast]);
  useEffect(() => { void onward(); }, [onward]);

  /** Writes a ball down. */
  const write = (o: Outcome, played?: Played, line?: Line | null) => {
    const i = now(m)!;
    const k = m.innings.length - 1;
    keep.feed.push(say(m, o, played?.contact?.v && played.contact.how !== 'edge' ? played.contact.shot.name.toLowerCase() : undefined));
    if (keep.feed.length > 60) keep.feed.splice(0, keep.feed.length - 60);
    if (line && i.striker === seat.me) (keep.shots[k] ??= []).push(line);
    seen.current.quiet = o.runs || o.out ? 0 : seen.current.quiet + 1;
    record(m, o);
    onSave(keep);
  };
  const remember = (d: Delivery) => {
    const s = seen.current;
    const who = now(m)!.striker!;
    if (s.who !== who) Object.assign(s, { who, balls: [], quiet: 0 });
    s.balls.push(d);
    if (s.balls.length > 6) s.balls.shift();
  };
  /** A leg-before decision, with a replay if there's one left. `mine` is true when the wicket would be yours. */
  const query = (b: Played, mine: boolean): Query | null => {
    if (!b.pad || b.extra === 'no-ball' || now(m)!.free) return null;
    const left = m.reviews[seat.side];
    // Nobody appeals for one that was never close.
    const interest = mine ? !b.pad.given && (b.pad.hits > -0.12 && b.pad.high > -0.12 && b.pad.pitched !== 'leg') : b.pad.given;
    if (!left || !interest || !(seat.captain || seat.me)) return null;
    return {
      title: b.pad.given ? 'Given out, LBW' : 'Not out, says the umpire', left,
      ask: () => {
        const r = review(b);
        b.out = r.out ? 'lbw' : null;
        if (!r.kept) m.reviews[seat.side]--;
        return { lines: r.lines, verdict: r.out ? 'Out!' : 'Not out' };
      },
      then: () => undefined,
    };
  };

  /** The computer sees out the over for you. */
  const skipOver = () => {
    const i = now(m)!;
    const [me, inns] = [i.bowler, m.innings.length];
    while (m.innings.length === inns && !i.why && i.bowler === me) {
      if (need(m).what === 'ball') write(simulate(m));
      else settleFor(m, seat);
    }
    void onward();
  };
  const facing = (): Facing => {
    const i = now(m)!;
    const me = i.striker!;
    const [bowler, inns] = [i.bowler, m.innings.length];
    return {
      level: seat.difficulty, side: man(m, me)!.hand, spin: spinner(man(m, bowler)), calls: seat.calls, men: () => menFor(m),
      next: () => sendDown(m, seat.difficulty), face: (d, s) => faceUp(m, d, s, seat.difficulty),
      book: (r, line) => { afterBatting(confidence(m, me), r); write(outcomeOf(m, r as Played), r as Played, line); },
      more: () => m.innings.length === inns && turn(m, seat) === 'bat' && i.striker === me && i.bowler === bowler,
      hint: () => (i.free ? 'Free hit! You can’t be caught or bowled.' : (i.bat.find((b) => b.id === me)?.balls ?? 0) === 0 ? 'Flick where you want to hit it.' : ''),
      query: (r) => query(r as Played, false),
      score: () => ({ ...headline(m), under: <Strip m={m} me={seat.me} tips="bat" />, about: state(m), last: i.over }),
    };
  };
  const attack = (): Attack => {
    const i = now(m)!;
    const me = i.bowler!;
    const [bat, inns] = [i.striker, m.innings.length];
    const p = man(m, me)!;
    const plans = plansOf(work, bowlerFor(m, p), man(m, bat)!.hand, () => bat!, p.skills);
    return {
      plans, skip: skipOver,
      level: seat.difficulty, bowler: { ...bowlerFor(m, p), name: p.name }, side: man(m, i.striker)!.hand, men: () => menFor(m),
      beyond: (ball) => beyond(ball, man(m, i.bowler)?.skills),
      deliver: (a) => { const b = runIn(m, a, seat.difficulty, seen.current.who === i.striker ? seen.current.balls : [], seen.current.quiet, undefined, plans.target()); remember(b.delivery); return b; },
      book: (b, line) => { afterBowling(confidence(m, me), b as Played); write(outcomeOf(m, b as Played), b as Played, line); },
      more: () => m.innings.length === inns && turn(m, seat) === 'bowl' && i.striker === bat && i.bowler === me,
      hint: () => (i.over.length === 0 && (i.bowl.find((x) => x.id === me)?.balls ?? 0) === 0 ? 'Hold, then let go as the ring closes.' : seen.current.who !== bat ? plans.weak().say : ''),
      mine: () => seat.way === 'all', query: (b) => query(b as Played, true),
      score: () => ({ ...headline(m), under: <Strip m={m} me={seat.me} tips="bowl" />, about: state(m), last: i.over }),
    };
  };
  const on = useMemo(() => (at === 'bat' ? facing() : at === 'bowl' ? attack() : null), [at, round]);

  const settings = (
    <>
      <Pick label="How you play" value={seat.way} onPick={(way) => { seat.way = way; redraw(); }} options={(Object.keys(WAYS) as Way[]).map((id) => ({ id, name: WAYS[id].name, about: WAYS[id].about }))} />
      {seat.captain && now(m) && !now(m)!.why && <button type="button" className="in-second" onClick={() => setAt('captain')}>Captain’s choices</button>}
      <Scorecard m={m} me={seat.me} />
    </>
  );
  const toss = (chose: 'bat' | 'bowl') => { takeToss(m, chose); void onward(); };

  return (
    <>
      {at === 'loading' && <div className="in-card in-mid"><p className="in-lede" role="status">Walking out to the middle…</p></div>}
      {at === 'broken' && (
        <div className="in-card in-mid">
          <p className="in-lede">The ground couldn’t open. It needs 3D graphics and a connection the first time. Your match is saved.</p>
          <button type="button" className="in-go" onClick={() => void onward()}>Try again</button>
          <button type="button" className="in-second" onClick={onLeave}>Leave the match</button>
        </div>
      )}
      {at === 'bat' && on && view.current && <Bat key={round} view={view.current} on={on as Facing} finish="Save and leave" extra={settings} onDone={() => void onward()} onFinish={onLeave} />}
      {at === 'bowl' && on && view.current && <Bowl key={round} view={view.current} on={on as Attack} finish="Save and leave" extra={settings} onDone={() => void onward()} onFinish={onLeave} />}
      {at === 'catch' && view.current && (
        <Drill key={pending.current!.seed} view={view.current} task="high" level={seat.difficulty} seed={pending.current!.seed} goes={1} onDone={(good) => {
          const { o } = pending.current!;
          write(good ? o : { runs: 1 });
          void onward();
        }} />
      )}
      {at === 'watch' && (
        <Watch keep={keep} write={write} onStop={() => void onward()} onLeave={onLeave} onCaptain={() => setAt('captain')} onSheet={() => setSheet(true)} held={sheet} onCatch={(o) => {
          pending.current = { o, seed: (m.dice >>> 1) + 1 };
          void cast().then(() => alive.current && setAt('catch'), () => { write(o); void onward(); });
        }} />
      )}
      {at === 'captain' && <Captain m={m} seat={seat} onChange={() => onSave(keep)} onClose={() => void onward()} onDeclare={() => void onward()} />}
      {at === 'toss' && (
        <div className="in-card in-menu" role="dialog" aria-label="The toss">
          <h1 className="in-h">You won the toss</h1>
          <p className="in-lede">{m.setup.ground}. {PITCH_SAYS[m.setup.pitch]} {SKY_SAYS[m.setup.sky]}</p>
          <button type="button" className="in-go" onClick={() => toss('bat')}>Bat first</button>
          <button type="button" className="in-second" onClick={() => toss('bowl')}>Bowl first</button>
        </div>
      )}
      {at === 'follow-on' && (
        <div className="in-card in-menu" role="dialog" aria-label="Follow-on">
          <h1 className="in-h">Make them bat again?</h1>
          <p className="in-lede">They’re {m.innings[0]!.runs - m.innings[1]!.runs} behind. Your bowlers have just sent down {oversOf(m.innings[1]!.balls)} overs, and the pitch will only get harder to bat on.</p>
          <button type="button" className="in-go" onClick={() => { followOn(m, true); void onward(); }}>Enforce the follow-on</button>
          <button type="button" className="in-second" onClick={() => { followOn(m, false); void onward(); }}>Bat again ourselves</button>
          <Scorecard m={m} me={seat.me} />
        </div>
      )}
      {at === 'bowler' && (
        <div className="in-card in-menu" role="dialog" aria-label="Who bowls?">
          <h1 className="in-h">Who bowls next?</h1>
          <p className="in-lede">{headline(m).small.split(',')[0]} are {headline(m).big} after {oversOf(now(m)!.balls)} overs. {state(m)}.</p>
          <BowlerList m={m} onPick={(id) => { giveBall(m, id); void onward(); }} />
          <button type="button" className="in-second" onClick={() => { giveBall(m, viceSays(m)); void onward(); }}>Leave it to the vice-captain</button>
          <button type="button" className="in-quiet" onClick={() => { seat.ask = false; giveBall(m, viceSays(m)); void onward(); }}>Stop asking me</button>
        </div>
      )}
      {at === 'break' && <Break keep={keep} onGo={() => void onward()} onLeave={onLeave} />}
      {at === 'end' && <End keep={keep} onDone={() => onEnd(keep)} />}
      {sheet && (
        <div className="in-card in-menu" role="dialog" aria-label="Scorecard">
          <button type="button" className="in-quiet in-back" onClick={() => setSheet(false)}>Back to the match</button>
          {settings}
        </div>
      )}
    </>
  );
}

/** The parts of a match you aren't in: the score ticks over, with the commentary, until you're needed. */
function Watch({ keep, write, onStop, onLeave, onCaptain, onSheet, onCatch, held }: { keep: Keep; write: (o: Outcome) => void; onStop: () => void; onLeave: () => void; onCaptain: () => void; onSheet: () => void; onCatch: (o: Outcome) => void; held: boolean }) {
  const { match: m, seat } = keep;
  const [, draw] = useState(0);
  const [paused, setPaused] = useState(false);
  const [quick, setQuick] = useState(false);
  const still = useRef(false);
  still.current = paused || held;
  const over = useRef(false);
  /** One step. False once it's someone's turn who isn't the computer. */
  const step = (): boolean => {
    if (turn(m, seat) !== 'watch') return false;
    if (need(m).what !== 'ball') { settleFor(m, seat); return true; }
    if (!(seat.captain && now(m)!.side === seat.side) && wantsToDeclare(m)) { declare(m); return true; }
    const o = simulate(m);
    if (o.out === 'caught' && o.fielder === seat.me && seat.way !== 'key' && !quickly.current) {
      over.current = true;
      onCatch(o);
      return true;
    }
    write(o);
    return true;
  };
  const quickly = useRef(false);
  quickly.current = quick;
  useEffect(() => {
    let t = 0;
    const beat = () => {
      if (over.current) return;
      let wait = 0;
      if (!still.current) {
        const near = isIn(m, seat.me) || now(m)?.bowler === seat.me;
        const goes = quick ? 60 : near || limited(m) ? 1 : 3;
        for (let k = 0; k < goes; k++) {
          if (!step()) { over.current = true; onStop(); return; }
          if (over.current) return;
          if (!quick && keep.feed.at(-1)?.big && k === goes - 1) wait = 650;
        }
        draw((n) => n + 1);
        wait += quick ? 0 : near ? 330 : 90;
      }
      t = window.setTimeout(beat, Math.max(16, wait));
    };
    t = window.setTimeout(beat, 120);
    const hide = () => document.hidden && setPaused(true);
    document.addEventListener('visibilitychange', hide);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', hide); };
  }, [quick]);
  const i = now(m);
  return (
    <div className="in-card in-menu in-watch">
      <div className="in-bar">
        <button type="button" className="in-quiet" onClick={onLeave}>Save and leave</button>
        <button type="button" className="in-quiet" onClick={onSheet}>Scorecard</button>
      </div>
      {i ? (
        <div className="in-state">
          <p>{team(m, i.side).name}</p>
          <strong className="in-big-score">{total(i)}</strong>
          <p>{oversOf(i.balls)} overs. {state(m)}</p>
          <Strip m={m} me={seat.me} />
        </div>
      ) : <p className="in-lede">{state(m)}</p>}
      <div className="in-acts">
        <button type="button" className="in-go" aria-pressed={quick} onClick={() => setQuick(true)}>{seat.way === 'all' ? 'Skip ahead' : 'Skip to my turn'}</button>
        <button type="button" className="in-second" onClick={() => setPaused((p) => !p)}>{paused ? 'Carry on' : 'Pause'}</button>
      </div>
      {seat.captain && i && !i.why && i.bowler && <button type="button" className="in-second" onClick={onCaptain}>Captain’s choices</button>}
      <ol className="in-feed" aria-label="Commentary">
        {[...keep.feed].reverse().slice(0, 24).map((f, k) => <li key={keep.feed.length - k + f.over + f.text} className={f.big ? 'in-big' : ''}><b>{f.over}</b><span>{f.text}</span></li>)}
      </ol>
    </div>
  );
}

/** Between innings. The captain settles the batting order here. */
function Break({ keep, onGo, onLeave }: { keep: Keep; onGo: () => void; onLeave: () => void }) {
  const { match: m, seat } = keep;
  // A captain who made them follow on has already opened the innings.
  const last = now(m)?.bat.length ? now(m) : m.innings.at(-2) ?? null;
  const [side] = useState<0 | 1>(() => need(m).side as 0 | 1);
  const mine = side === seat.side;
  const [, draw] = useState(0);
  const order = team(m, side).players;
  const c = conditions(m);
  const swap = (k: number, d: number) => { [order[k], order[k + d]] = [order[k + d]!, order[k]!]; draw((n) => n + 1); };
  const target = last && (limited(m) ? m.innings.length === 1 : m.innings.filter((i) => i.bat.length).length === 3) ? [0, 1].map((s) => m.innings.filter((i) => i.side === s).reduce((n, i) => n + i.runs, 0)) : null;
  const go = () => {
    unlock();
    if (!now(m) || now(m)!.why) openInnings(m, side);
    // Your order stands for the openers; everyone else follows as wickets fall.
    sendIn(m, waiting(m)[0]!.id);
    sendIn(m, waiting(m)[0]!.id);
    sounds.crowd(false);
    onGo();
  };
  return (
    <div className="in-card in-menu" role="dialog" aria-label="Between innings">
      <button type="button" className="in-quiet in-back" onClick={onLeave}>Save and leave</button>
      <h1 className="in-h">{target ? `${team(m, side).name} need ${target[side ? 0 : 1]! - target[side]! + 1}` : last ? `${team(m, last.side).name} ${total(last)}` : `${team(m, 0).name} v ${team(m, 1).name}`}</h1>
      <p className="in-lede">{m.news.slice(-2).join(' ')}</p>
      {!last && <p className="in-note">{m.setup.ground}. {PITCH_SAYS[m.setup.pitch]} {SKY_SAYS[m.setup.sky]}</p>}
      {last && !limited(m) && <p className="in-note">Day {m.day}. {c.turn > 0.6 ? 'The pitch is turning sharply now.' : c.turn > 0.4 ? 'The pitch has started to turn.' : 'The pitch is holding together.'}</p>}
      <button type="button" className="in-go" onClick={go}>{mine ? 'Start batting' : 'Take the field'}</button>
      {mine && seat.captain && (
        <section>
          <h2>Batting order</h2>
          <ol className="in-order">
            {order.map((p, k) => (
              <li key={p.id} className={p.id === seat.me ? 'in-me' : ''}>
                <span>{k + 1}. <strong>{p.name}</strong> <small>{p.bat}</small></span>
                <button type="button" disabled={k === 0} aria-label={`Move ${p.name} up`} onClick={() => swap(k, -1)}><i className="in-way" /></button>
                <button type="button" disabled={k === order.length - 1} aria-label={`Move ${p.name} down`} onClick={() => swap(k, 1)}><i className="in-way in-way-down" /></button>
              </li>
            ))}
          </ol>
        </section>
      )}
      {last && <Scorecard m={m} me={seat.me} />}
    </div>
  );
}

function End({ keep, onDone }: { keep: Keep; onDone: () => void }) {
  const { match: m, seat } = keep;
  const done = m.done ?? { winner: null, text: '', best: null };
  const f = keep.famous;
  const did = f ? verdict(m, seat, f.goal) : null;
  const mine = m.innings.flatMap((i, k) => { const b = i.bat.find((x) => x.id === seat.me); return b ? [{ b, k }] : []; });
  const bowled = m.innings.flatMap((i) => i.bowl.filter((x) => x.id === seat.me));
  const shots = Object.values(keep.shots).flat();
  const me = man(m, seat.me);
  return (
    <div className="in-card in-menu" role="dialog" aria-label="Result">
      <h1 className="in-h">{f ? (did ? 'You did it' : 'Not this time') : done.winner === null ? done.text : done.winner === seat.side ? 'You won' : 'You lost'}</h1>
      {f && <Stars n={did ? seat.difficulty + 1 : 0} />}
      <p className="in-lede">{(done.winner !== null || (f && done.text)) && `${done.text}. `}{done.best && `Player of the match: ${man(m, done.best)!.name}.`}</p>
      {me && (mine.length > 0 || bowled.length > 0) && (
        <p className="in-lede"><strong>{me.name}</strong>: {[...mine.map(({ b }) => `${b.runs}${b.out ? '' : '*'} from ${count(b.balls, 'ball')}`), ...bowled.map((b) => `${b.wickets} for ${b.runs}`)].join(', ')}.</p>
      )}
      {f && <p className="in-lede">In real life: {f.real}. {f.who} {f.did.includes(' for ') ? 'took' : 'made'} {f.did}.</p>}
      <button type="button" className="in-go" onClick={onDone}>Done</button>
      {shots.length > 2 && <><Radar men={[]} lines={shots} big /><p className="in-note">Where your runs came from.</p></>}
      <Scorecard m={m} me={seat.me} />
    </div>
  );
}
