import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Delivery } from '../../../shared/innings/bowling.ts';
import { chase, giveBall, followOn, limited, live, man, need, now, openInnings, oversOf, record, sendIn, settleExtra, skyNow, surname, takeToss, team, waiting, type Match, type Outcome } from '../../../shared/innings/match.ts';
import { bowlerFor, canPlay, faceUp, menFor, outcomeOf, overturn, runIn, sendDown, shortsGone, spinner, theyReview, weakIn, whoMoved, type Played } from '../../../shared/innings/middle.ts';
import { isIn, settleFor, turn, WAYS, type Seat, type Turn, type Way } from '../../../shared/innings/seat.ts';
import { conditions, ringLimit, simulate, wantsToDeclare } from '../../../shared/innings/simulate.ts';
import { say, state, total } from '../../../shared/innings/words.ts';
import { declare } from '../../../shared/innings/match.ts';
import { Bat, usualPower, type Facing } from './bat.tsx';
import { Bowl, plansOf, usualPace, type Attack } from './bowl.tsx';
import { SkipAhead, WhileAway } from './skip.tsx';
import { skipAhead, type Far, type Missed, type Mood } from '../../../shared/innings/skip.ts';
import { afterFielding, comesToYou, type Moment } from '../../../shared/innings/chances.ts';
import { checkDare, dareSays, offerDare } from '../../../shared/innings/dares.ts';
import { fieldFor, newWork, squeeze, WEAK_SAYS, type Way as Out } from '../../../shared/innings/plans.ts';
import { knows, noticed, sawHit, TAG_SAYS, timesUsed, watchYou } from '../../../shared/innings/notebook.ts';
import { boost } from '../../../shared/innings/skills.ts';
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
  const known = tips === 'bat' && m.laws && noticed(m.eyes?.[i.striker!]);
  const first = known ? [`They know about you and ${TAG_SAYS[known.tag]}`] : tips === 'bowl' && i.short && shortsGone(m) ? ['No more bouncers this over'] : [];
  const tight = tips === 'bowl' && (m.squeeze?.[i.striker!] ?? 0) >= 0.45 ? ['They’re under pressure'] : [];
  const say = tips && !i.why && i.bowler ? [...(m.dare?.who === me ? [dareSays(m.dare)] : []), ...tight, ...first, ...edges(m)[tips]].slice(0, 2) : [];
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
  const { match: whole, seat } = keep;
  // The super over, while there's one on.
  const m = live(whole);
  const [, draw] = useState(0);
  const redraw = () => draw((n) => n + 1);
  const [at, setAt] = useState<Turn | 'loading' | 'catch' | 'captain' | 'broken' | 'skip' | 'missed'>('loading');
  const [sheet, setSheet] = useState(false);
  const [round, setRound] = useState(0);
  const view = useRef<View | null>(null);
  const pending = useRef<{ c: Moment; seed: number } | null>(null);
  const [missed, setMissed] = useState<Missed | null>(null);
  /** letting a lot go by at once: it's saved when that's done */
  const many = useRef(false);
  const dared = useRef('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; usualPower(); usualPace(); return () => { alive.current = false; }; }, []);
  // What a batter has faced lately, and dot balls in a row: it only matters over by over, so it isn't saved.
  const soft = m.laws ? 1 + boost(man(m, seat.me), 'slip') : 1;
  const seen = useRef<{ who: string; balls: Delivery[]; quiet: number }>({ who: '', balls: [], quiet: 0 });
  const work = useRef(newWork()).current;
  /** something to tell you after this ball */
  const news = useRef('');
  const tell = () => { const t = news.current; news.current = ''; return t; };
  const colors = useMemo(() => clothes(m), [m]);

  /** Puts the right people on the field. */
  const cast = useCallback(async () => {
    const m = live(whole);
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
      side: bat.hand, spin: spinner(bowl), pitch: m.setup.pitch, sky: skyNow(m), ball: m.setup.kind === 'test' ? (m.setup.sky === 'night' ? 'pink' : 'red') : 'white',
    };
    await v.cast(look, menFor(m));
  }, [whole]);

  /** Looks at the match and goes to whatever comes next. */
  const onward = useCallback(async () => {
    const t = keep.famous && verdict(whole, seat, keep.famous.goal) !== null ? 'end' : turn(whole, seat);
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
    // At the start of an over, there may be something to aim for.
    const m = live(whole);
    if (t === 'bat' || t === 'bowl') {
      const mine = (t === 'bat' ? now(m)!.striker : now(m)!.bowler) === seat.me;
      news.current = [news.current, mine ? offerDare(m, seat.me, t) : ''].filter(Boolean).join(' ');
    } else news.current = '';
    setAt(t);
  }, [whole, cast]);
  useEffect(() => { void onward(); }, [onward]);

  /** Writes a ball down. */
  const write = (o: Outcome, played?: Played, line?: Line | null) => {
    const i = now(m)!;
    // Super overs keep their own drawings.
    const k = m.innings.length - 1 + (m === whole ? 0 : whole.extra!.length * 10);
    const heard = m.news.length;
    keep.feed.push(say(m, o, played?.contact?.v && played.contact.how !== 'edge' ? played.contact.shot.name.toLowerCase() : undefined));
    if (keep.feed.length > 60) keep.feed.splice(0, keep.feed.length - 60);
    if (line && i.striker === seat.me) (keep.shots[k] ??= []).push(line);
    seen.current.quiet = o.runs || o.out ? 0 : seen.current.quiet + 1;
    record(m, o);
    const met = checkDare(m, o);
    if (!i.why && !m.done) for (const text of m.news.slice(heard)) { keep.feed.push({ over: '', text, big: true }); news.current = text; }
    if (met) { news.current = met; dared.current = met; }
    if (m !== whole) settleExtra(whole);
    if (!many.current) onSave(keep);
  };
  const remember = (d: Delivery) => {
    const s = seen.current;
    const who = now(m)!.striker!;
    if (s.who !== who) Object.assign(s, { who, balls: [], quiet: 0 });
    s.balls.push(d);
    if (s.balls.length > 6) s.balls.shift();
  };
  /** A decision for leg before or a catch behind, with a replay if there's one left. `mine` is true when the wicket would be yours. */
  const query = (b: Played, mine: boolean): Query | null => {
    if ((!b.pad && !b.edge) || b.extra === 'no-ball' || now(m)!.free) return null;
    const given = (b.edge ?? b.pad)!.given;
    const title = given ? `Given out, ${b.edge ? 'caught behind' : 'LBW'}` : 'Not out, says the umpire';
    const ask = (side: 0 | 1) => () => { const r = overturn(m, b, side); return { lines: r.lines, verdict: r.out ? 'Out!' : 'Not out' }; };
    const them = seat.side ? 0 : 1;
    if (theyReview(m, b, them)) return { title: `${title}. They’re reviewing it`, left: m.reviews[them], theirs: true, ask: ask(them), then: () => undefined };
    const left = m.reviews[seat.side];
    // Nobody appeals for one that was never close.
    const interest = mine ? !given && (!b.pad || (b.pad.hits > -0.12 && b.pad.high > -0.12 && b.pad.pitched !== 'leg')) : given;
    if (!left || !interest || !(seat.captain || seat.me)) return null;
    return { title, left, ask: ask(seat.side), then: () => undefined };
  };

  /** The innings may have ended with the ball you were waiting on. */
  const toSkip = () => { const i = now(m); if (!i || i.why || m.done) void onward(); else setAt('skip'); };
  /** The computer plays some of it for you, the way you'd want. */
  const skip = (far: Far, mood: Mood) => {
    many.current = true;
    dared.current = '';
    const got = skipAhead(whole, seat, far, mood, write, () => !!keep.famous && verdict(whole, seat, keep.famous.goal) !== null);
    many.current = false;
    onSave(keep);
    if (dared.current) got.lines.unshift(dared.current.replace(/\.$/, ''));
    news.current = far === 'over' ? [`${count(got.runs, 'run')} and ${count(got.wickets, 'wicket')} while you were away`, ...got.lines.slice(0, 1)].join('. ') + '.' : '';
    if (far === 'over') return void onward();
    setMissed(got);
    setAt('missed');
  };
  const facing = (): Facing => {
    const i = now(m)!;
    const me = i.striker!;
    const [bowler, inns] = [i.bowler, m.innings.length];
    return {
      level: seat.difficulty, side: man(m, me)!.hand, spin: spinner(man(m, bowler)), calls: seat.calls, can: canPlay(man(m, me)), men: () => menFor(m),
      next: () => sendDown(m, seat.difficulty), face: (d, s) => faceUp(m, d, s, seat.difficulty),
      book: (r, line) => {
        afterBatting(confidence(m, me), r);
        const said = m.laws && me === seat.me ? watchYou(m, me, r.delivery, man(m, me)!.hand, r.runs, !!r.out && r.out !== 'run out') : null;
        const c = r.contact;
        if (m.laws && me === seat.me && line && !r.out && c?.v && c.how !== 'edge') sawHit(m, me, line, man(m, me)!.hand, r.runs, c.loft || r.play?.hit.rope != null);
        write(outcomeOf(m, r as Played), r as Played, line);
        if (said) news.current = said;
      },
      skip: toSkip,
      more: () => m.innings.length === inns && turn(m, seat) === 'bat' && i.striker === me && i.bowler === bowler,
      hint: () => tell() || whoMoved(m) || (i.free ? 'Free hit! You can’t be caught or bowled.' : (i.bat.find((b) => b.id === me)?.balls ?? 0) === 0 ? 'Flick where you want to hit it.' : ''),
      query: (r) => query(r as Played, false),
      score: () => ({ ...headline(m), under: <Strip m={m} me={seat.me} tips="bat" />, about: state(m), last: i.over }),
    };
  };
  const attack = (): Attack => {
    const i = now(m)!;
    const me = i.bowler!;
    const [bat, inns] = [i.striker, m.innings.length];
    const p = man(m, me)!;
    const spin = spinner(p);
    const weak = () => weakIn(m, man(m, bat)!, spin);
    const plans = plansOf(work, bowlerFor(m, p), man(m, bat)!.hand, {
      who: () => bat!, weak, known: () => !m.laws || knows(m.book, bat!, spin, weak()),
      used: (id) => (m.laws ? timesUsed(m.book, bat!, id) : 0), spent: () => shortsGone(m), skills: p.skills,
    });
    const own = m.field[seat.side].own;
    /** was the last one bowled at the pace the plan wanted? */
    let varied = false;
    const want = (way: Out) => fieldFor(way, ringLimit(m), spin);
    return {
      plans, skip: toSkip, pace: true, news: tell, soft,
      field: { on: (x) => JSON.stringify(own[me]) === JSON.stringify(want(x.way)), set: (x) => { own[me] = want(x.way); view.current?.place(menFor(m)); onSave(keep); } },
      level: seat.difficulty, bowler: { ...bowlerFor(m, p), name: p.name }, side: man(m, i.striker)!.hand, men: () => menFor(m),
      beyond: (ball) => beyond(ball, man(m, i.bowler)?.skills),
      deliver: (a) => { const t = plans.target(); varied = !!a.pace && a.pace === t?.pace; const b = runIn(m, a, seat.difficulty, seen.current.who === i.striker ? seen.current.balls : [], seen.current.quiet, undefined, plans.target()); remember(b.delivery); return b; },
      book: (b, line) => {
        const got = (b as Played).learnt;
        afterBowling(confidence(m, me), { ...(b as Played), varied });
        (m.squeeze ??= {})[bat!] = squeeze(m.squeeze[bat!] ?? 0, b);
        write(outcomeOf(m, b as Played), b as Played, line);
        if (got) news.current = `You’ve worked out ${surname(man(m, bat)!.name)}: ${WEAK_SAYS[got].toLowerCase()}.`;
      },
      more: () => m.innings.length === inns && turn(m, seat) === 'bowl' && i.striker === bat && i.bowler === me,
      hint: () => tell() || (i.over.length === 0 && (i.bowl.find((x) => x.id === me)?.balls ?? 0) === 0 ? 'Hold, then let go as the ring closes.' : seen.current.who !== bat ? plans.weak()?.say ?? 'Try a plan, and see how they get out.' : ''),
      mine: () => seat.way === 'all', query: (b) => query(b as Played, true),
      score: () => ({ ...headline(m), under: <Strip m={m} me={seat.me} tips="bowl" />, about: state(m), last: i.over }),
    };
  };
  const on = useMemo(() => (at === 'bat' ? facing() : at === 'bowl' ? attack() : null), [at, round]);

  const settings = (
    <>
      <Pick label="How you play" value={seat.way} onPick={(way) => { seat.way = way; redraw(); }} options={(Object.keys(WAYS) as Way[]).map((id) => ({ id, name: WAYS[id].name, about: WAYS[id].about }))} />
      {seat.captain && now(m) && !now(m)!.why && <button type="button" className="in-second" onClick={() => setAt('captain')}>Captain’s choices</button>}
      {m.laws && m.reviews.some(Boolean) && <p className="in-note">Reviews left this innings: {m.reviews[seat.side]}.</p>}
      <Scorecard m={whole} me={seat.me} />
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
        <Drill key={pending.current!.seed} view={view.current} task={pending.current!.c.task} level={seat.difficulty} seed={pending.current!.seed} goes={1} soft={soft} onDone={(good) => {
          const { c } = pending.current!;
          write(good ? c.good : c.bad);
          afterFielding(m, seat.me, !!good);
          void onward();
        }} />
      )}
      {at === 'watch' && (
        <Watch keep={keep} write={write} onStop={(said) => { if (said) news.current = said; void onward(); }} onLeave={onLeave} onCaptain={() => setAt('captain')} onSheet={() => setSheet(true)} held={sheet} onCatch={(c, o) => {
          pending.current = { c, seed: (m.dice >>> 1) + 1 };
          void cast().then(() => alive.current && setAt('catch'), () => { write(o); void onward(); });
        }} />
      )}
      {at === 'skip' && <SkipAhead m={m} seat={seat} onBack={() => void onward()} onGo={skip} />}
      {at === 'missed' && missed && <WhileAway m={m} missed={missed} onGo={() => void onward()} />}
      {at === 'captain' && <Captain m={m} seat={seat} onChange={() => onSave(keep)} onClose={() => void onward()} onDeclare={() => void onward()} />}
      {at === 'toss' && (
        <div className="in-card in-menu" role="dialog" aria-label="The toss">
          <h1 className="in-h">You won the toss</h1>
          <p className="in-lede">{m.setup.ground}. {PITCH_SAYS[m.setup.pitch]} {SKY_SAYS[skyNow(m)]}</p>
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
          <Scorecard m={whole} me={seat.me} />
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
function Watch({ keep, write, onStop, onLeave, onCaptain, onSheet, onCatch, held }: { keep: Keep; write: (o: Outcome) => void; onStop: (said: string) => void; onLeave: () => void; onCaptain: () => void; onSheet: () => void; onCatch: (c: Moment, o: Outcome) => void; held: boolean }) {
  const { seat } = keep;
  const [, draw] = useState(0);
  const [paused, setPaused] = useState(false);
  const [quick, setQuick] = useState(false);
  const still = useRef(false);
  still.current = paused || held;
  const over = useRef(false);
  /** One step. False once it's someone's turn who isn't the computer. */
  const step = (): boolean => {
    const m = live(keep.match);
    if (turn(m, seat) !== 'watch') return false;
    if (need(m).what !== 'ball') { settleFor(m, seat); return true; }
    if (!(seat.captain && now(m)!.side === seat.side) && wantsToDeclare(m)) { declare(m); return true; }
    const o = simulate(m);
    const c = quickly.current ? null : comesToYou(keep.match, seat, o);
    if (c) {
      over.current = true;
      onCatch(c, o);
      return true;
    }
    write(o);
    return true;
  };
  const quickly = useRef(false);
  /** where things stood when you skipped, and what's happened since */
  const was = useRef<{ inns: number; runs: number; wickets: number; balls: number } | null>(null);
  const since = () => {
    const m = live(keep.match);
    const [i, w] = [now(m), was.current];
    if (!i || !w || w.inns !== m.innings.length || i.balls - w.balls < 6) return '';
    return `${count(i.runs - w.runs, 'run')} and ${count(i.wickets - w.wickets, 'wicket')} in ${oversOf(i.balls - w.balls)} overs while you waited.`;
  };
  quickly.current = quick;
  useEffect(() => {
    let t = 0;
    const beat = () => {
      if (over.current) return;
      let wait = 0;
      const m = live(keep.match);
      if (!still.current) {
        const near = isIn(m, seat.me) || now(m)?.bowler === seat.me;
        const goes = quick ? 60 : near || limited(m) ? 1 : 3;
        for (let k = 0; k < goes; k++) {
          if (!step()) { over.current = true; onStop(since()); return; }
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
  const m = live(keep.match);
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
        <button type="button" className="in-go" aria-pressed={quick} onClick={() => { const at = now(live(keep.match)); was.current = at && { inns: live(keep.match).innings.length, runs: at.runs, wickets: at.wickets, balls: at.balls }; setQuick(true); }}>{seat.way === 'all' ? 'Skip ahead' : 'Skip to my turn'}</button>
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
  const { seat } = keep;
  const [m] = useState(() => live(keep.match));
  const extra = m !== keep.match;
  // A captain who made them follow on has already opened the innings.
  const last = now(m)?.bat.length ? now(m) : m.innings.at(-2) ?? null;
  const [side] = useState<0 | 1>(() => need(m).side as 0 | 1);
  const mine = side === seat.side;
  const [, draw] = useState(0);
  const order = team(m, side).players;
  const c = conditions(m);
  const swap = (k: number, d: number) => { [order[k], order[k + d]] = [order[k + d]!, order[k]!]; draw((n) => n + 1); };
  const target = now(m) && !now(m)!.why ? now(m)!.target : m.innings.length ? chase(m, side) : null;
  // What you know about the side you're about to bowl to.
  const book = mine || !m.laws ? [] : order.flatMap((p) => {
    const says = [false, true].flatMap((spin) => { const w = weakIn(m, p, spin); return knows(m.book, p.id, spin, w) ? [{ spin, w }] : []; });
    const line = says.length === 2 && says[0]!.w === says[1]!.w ? WEAK_SAYS[says[0]!.w] : says.map(({ spin, w }) => `${spin ? 'To spin' : 'To pace'}: ${WEAK_SAYS[w].toLowerCase()}`).join('. ');
    return says.length ? [{ id: p.id, name: p.name, line }] : [];
  });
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
      <h1 className="in-h">{target ? `${team(m, side).name} need ${target}` : extra ? 'Super over' : last ? `${team(m, last.side).name} ${total(last)}` : `${team(m, 0).name} v ${team(m, 1).name}`}</h1>
      <p className="in-lede">{m.news.slice(-3).join(' ')}</p>
      {!last && !extra && <p className="in-note">{m.setup.ground}. {PITCH_SAYS[m.setup.pitch]} {SKY_SAYS[skyNow(m)]}</p>}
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
      {book.length > 0 && (
        <section>
          <h2>In your notebook</h2>
          <ul className="in-book">{book.map((b) => <li key={b.id}><strong>{b.name}</strong><span>{b.line}.</span></li>)}</ul>
        </section>
      )}
      {(last || extra) && <Scorecard m={keep.match} me={seat.me} />}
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
  const overs = (m.extra ?? []).filter((x) => x.innings.length === 2);
  return (
    <div className="in-card in-menu" role="dialog" aria-label="Result">
      <h1 className="in-h">{f ? (did ? 'You did it' : 'Not this time') : done.winner === null ? done.text : done.winner === seat.side ? 'You won' : 'You lost'}</h1>
      {f && <Stars n={did ? seat.difficulty + 1 : 0} />}
      <p className="in-lede">{(done.winner !== null || (f && done.text)) && `${done.text}. `}{done.best && `Player of the match: ${man(m, done.best)!.name}.`}</p>
      {overs.map((x, k) => <p key={k} className="in-lede">Super over: {x.innings.map((i) => `${team(m, i.side).name} ${total(i)}`).join(', ')}.</p>)}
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
