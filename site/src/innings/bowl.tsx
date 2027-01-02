import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HZ } from '../../../shared/innings/flight.ts';
import { BALLS, ballName, EFFORT, GRIPS, gripOf, overstep, REACH, type Aim, type Ball, type Bowler, type Fingers, type Pace } from '../../../shared/innings/bowling.ts';
import { chanceFrom, grab, HANDS, type Chance, type Grab } from '../../../shared/innings/catching.ts';
import { advance, along, newRunners, runFor, type Runners } from '../../../shared/innings/running.ts';
import { takeOrDrop, yours, type Bowled } from '../../../shared/innings/spell.ts';
import { amiss, offer, patch, settle, survived, planNow, plansFor, targetOf, FIELD_SAYS, WEAK_SAYS, moveOn, type Plan, type Target, type Way, type Work } from '../../../shared/innings/plans.ts';
import type { Side } from '../../../shared/innings/batting.ts';
import type { Fielder } from '../../../shared/innings/field.ts';
import type { Level } from '../../../shared/innings/nets.ts';
import { CallOut, count, How, Last, OUT, Paused, Radar, Timing, useCallbackRef, type Call, type Line } from './bits.tsx';
import { fingersOf, type Dot } from './gesture.ts';
import { RUN } from './people.ts';
import { Asking, type Query } from './review.tsx';
import { sounds, unlock } from './sound.ts';
import type { Moment, View } from './view.ts';

/** The ring closes as the arm starts to come over, so there is still time to be late. */
const RING_AT = -0.2;
export const BOWL_HOW = [
  ['Hold and slide', 'Starts the run-up and moves the mark to where the ball will land.'],
  ['Let go', 'As the ring closes on the mark. Early goes full, late drags short.'],
  ['Follow the plan', 'Land each ball in the yellow ring, with the flick that’s lit up. The last one is your wicket ball. You can always bowl something else.'],
  ['Work them out', 'Every batter has one way they tend to get out. Try different plans until you find it. A plan they’ve already seen works less well.'],
  ['Change your pace', 'Extra pace rushes them, but tires you and is harder to land. Pace off brings a mistake in the air. Some wicket balls ask for one or the other.'],
  ['Keep at them', 'Every good ball builds the pressure, even when they survive it, and makes the next wicket ball more dangerous. Runs let it go.'],
  ['Flick as you let go', 'Bowls something different: swing, turn, a bouncer or a slower ball.'],
  ['A skied hit', 'Is yours to catch. Slide your hands under it and let go as it arrives.'],
] as const;

/** Whoever you're bowling to: in the nets, or in a match. */
export interface Attack {
  /** a ball they haven't learnt yet */
  beyond?(ball: Ball): boolean;
  level: Level;
  bowler: Bowler;
  side: Side;
  men(): Fielder[];
  deliver(a: Aim): Bowled;
  book(b: Bowled, line: Line | null): void;
  more(): boolean;
  hint(): string;
  /** is this chance yours to take? Any skied hit is, unless said */
  mine?(b: Bowled): boolean;
  query?(b: Bowled): Query | null;
  /** how much more forgiving your hands are, once you've trained them */
  soft?: number;
  /** something worth saying before anything else, once */
  news?(): string;
  /** puts the field where a plan wants it; `on` when it's there already */
  field?: { on(p: Plan): boolean; set(p: Plan): void };
  /** plans for getting this batter out, if there are any to be had */
  plans?: Plans;
  /** can you change your pace here? */
  pace?: boolean;
  /** lets some of the match go by */
  skip?(): void;
  score(): { big: ReactNode; small: ReactNode; about: string; last: { runs: number; out: boolean; extra?: string | null }[]; under?: ReactNode };
}
export interface Plans { list(): Plan[]; now(): Plan | null; target(): Target | null; work: Work; pick(id: string): void; /** how they get out, once you know */ weak(): { way: Way; say: string } | null; /** have they seen this one today? */ stale(p: Plan): boolean }
/** Whoever's batting, and what you know about them. */
export interface Reading { who(): string; weak(): Way; known?(): boolean; used?(plan: string): number; /** no bouncers left this over */ spent?(): boolean; skills?: Record<string, number> }
/** Everything the bowling screen needs to work on whoever `who` says is batting. */
export function plansOf(work: Work, bowler: Bowler, side: Side, on: Reading): Plans {
  const known = () => on.known?.() ?? true;
  const { who } = on;
  const all = () => plansFor(bowler, side, known() ? on.weak() : null, on.skills);
  const now = () => planNow(work, all(), who());
  const list = () => offer(all(), now()?.id ?? null, (id) => on.used?.(id) || (work.tried?.[id] ?? 0));
  return {
    work, list, now,
    target: () => { const p = now(); return p && targetOf(p, work.step, bowler, side, on.spent?.()); },
    pick: (id) => { if (now()?.id !== id) Object.assign(work, { id, step: 0 }); },
    weak: () => (known() ? { way: on.weak(), say: WEAK_SAYS[on.weak()] } : null),
    stale: (p) => (on.used?.(p.id) ?? 0) > 0,
  };
}
interface State {
  phase: 'ready' | 'run' | 'flight' | 'done';
  t: number;
  aim: { x: number; y: number };
  sent: Aim | null;
  ball: Bowled | null;
  runners: Runners;
  chance: Chance | null;
  hands: { u: number; z: number };
  how: Grab | null;
  told: boolean;
  end: number;
  cues: Set<string>;
  steps: number;
  asking: boolean;
}
interface Board { call: Call | null; error: number | null; about: string; line: Line | null; hint: string }

function say(b: Bowled, how: Grab | null, side: Side): Call {
  const c = b.contact;
  const ball = ballName(b.delivery.ball, b.delivery.bowler, side);
  if (b.out) return { big: OUT[b.out], tone: 'good', small: how === 'held' ? 'You held it' : b.out === 'caught' ? `At ${b.play!.by!.name.toLowerCase()}` : b.out === 'bowled' && c ? 'Through the gate' : ball };
  if (b.extra === 'no-ball') return { big: 'No-ball', tone: 'bad', small: `${(b as { high?: boolean }).high ? 'One bouncer too many this over' : 'You overstepped'}${b.runs ? `, and they took ${b.runs}` : ''}` };
  const { bye, more } = b as { bye?: 'bye' | 'leg bye'; more?: number };
  if (b.extra === 'wide') return { big: 'Wide', tone: 'bad', small: more ? 'And it ran away for four' : 'Too far from the bat' };
  if (bye) return { big: more === 4 ? `Four ${bye}s` : bye === 'bye' ? 'A bye' : 'A leg bye', tone: 'plain', small: 'Not against your name' };
  if (how) return { big: 'Dropped', tone: 'bad', small: how === 'missed' ? 'You weren’t under it' : 'You let go at the wrong moment' };
  const small = b.play?.chance && b.play.by?.name === 'Keeper' ? 'Edged, and the keeper put it down' : !c ? 'Left alone' : c.how === 'miss' ? 'Beat the bat' : c.how === 'edge' ? 'Found the edge' : c.shot.id === 'defend' ? 'Blocked' : c.shot.name;
  if (b.runs === 6) return { big: 'Six', tone: 'bad', small };
  if (b.play?.hit.rope != null && !b.play.by) return { big: 'Four', tone: 'bad', small };
  return { big: b.runs ? count(b.runs, 'run') : 'Dot ball', tone: 'plain', small };
}

/** Stays as you left it, over to over, and goes back to normal for the next match or session. */
let paced: Pace = 0;
export const usualPace = () => { paced = 0; };
const PACES: Pace[] = [-1, 0, 1];

/** How that went for the plan. */
const follow = (t: Target, good: number, how: string | undefined, why: () => string) => (good ? (t.last ? survived(how) : 'That’s the ball. On to the next one.') : why());

export function Bowl({ view, on, finish: leave, onDone, onFinish, extra }: { view: View; on: Attack; finish: string; onDone: () => void; onFinish: () => void; extra?: ReactNode }) {
  const [board, setBoard] = useState<Board>(() => ({ call: null, error: null, about: '', line: null, hint: on.hint() }));
  const [paused, setPaused] = useState(false);
  const [first] = useState<State>(() => ({ phase: 'ready', t: 0, aim: { x: 0.1, y: 6 }, sent: null, ball: null, runners: newRunners(), chance: null, hands: { u: 0, z: 1.2 }, how: null, told: false, end: 0, cues: new Set(), steps: 0, asking: false }));
  const s = useRef(first).current;
  const touch = useRef<HTMLDivElement>(null);
  const stop = useRef(false);
  const [query, setQuery] = useState<Query | null>(null);
  stop.current = paused || !!query;
  const done = useCallbackRef(onDone);
  const dots = useRef<Dot[]>([]);
  const start = useRef({ x: 0, y: 0, u: 0, z: 0 });
  const trail = useRef<{ t: number; x: number; y: number }[]>([]);
  const { bowler } = on;
  const long = bowler.spin ? RUN.spin : RUN.fast;

  const plans = on.plans;
  const [pace, setPace] = useState<Pace>(paced);
  const quicker = (p: Pace) => { if (s.phase === 'ready') { paced = p; setPace(p); } };
  /** Club level gives half a second to let go in, so the ring closes a little sooner to fit it. */
  const easy = on.level === 0;
  const ringAt = easy ? -0.3 : RING_AT;
  /** Lights up where the next ball should land. At the easiest level the mark starts there too. */
  const light = (spot?: { x: number; y: number }) => {
    const t = plans?.target();
    if (!plans) return;
    const size = patch(on.level);
    view.marks([...(t ? [{ x: t.x, y: t.y, r: size.x, long: size.y, kind: 'ring' as const }] : []), ...(spot ? [{ ...spot, r: 0.09, long: 0.16, kind: 'spot' as const }] : [])]);
    if (t && on.level === 0 && s.phase === 'ready') s.aim = { x: t.x, y: t.y };
  };
  const setOff = () => {
    if (s.phase !== 'ready' || stop.current) return;
    s.phase = 'run';
    s.t = -long;
    s.sent = null;
    s.ball = null;
    s.chance = null;
    s.how = null;
    s.told = false;
    s.runners = newRunners();
    s.cues.clear();
    trail.current = [];
    view.newBall();
    setBoard((b) => ({ ...b, call: null, error: null, line: null, hint: '' }));
  };
  const move = (x: number, y: number) => {
    s.aim = settle(plans?.target() ?? null, { x: Math.max(-REACH.x, Math.min(REACH.x, x)), y: Math.max(REACH.full, Math.min(REACH.short, y)) }, on.level);
  };
  const letGo = (fingers: Fingers, force: number, late: number) => {
    if (s.phase !== 'run' || s.sent) return;
    const error = s.t - late - ringAt;
    if (error < -0.45) {
      // Far too soon: he pulls out and walks back.
      s.phase = 'ready';
      setBoard((b) => ({ ...b, hint: 'Keep holding until the ring closes on the mark.' }));
      return;
    }
    s.sent = { ...s.aim, fingers, force, error, steady: on.level, pace: on.pace ? paced : 0 };
  };

  useEffect(() => {
    light();
    return () => { if (plans) view.marks([]); };
  }, []);
  useEffect(() => {
    view.cut = true;
    let raf = 0;
    let before = performance.now();
    const cue = (name: string, f: () => void) => {
      if (s.cues.has(name)) return;
      s.cues.add(name);
      f();
    };
    const finish = (b: Bowled) => {
      s.told = true;
      s.phase = 'done';
      const q = on.query?.(b) ?? null;
      if (q) {
        s.asking = true;
        setQuery({ ...q, then: () => { q.then(); s.asking = false; setQuery(null); tell(b); } });
      } else tell(b);
    };
    const tell = (b: Bowled) => {
      s.end = s.t + (b.out || b.runs >= 4 ? 1.5 : 0.95);
      const line = b.play ? { x: b.play.at.x, y: b.play.at.y, runs: b.runs, out: !!b.out } : null;
      const aimed = plans?.target() ?? null;
      // A new batter starts a new plan, so move this one on before the ball goes in the book.
      if (plans) moveOn(plans.work, aimed, b.landed ?? 0);
      on.book(b, line);
      if (b.out || b.runs >= 4) sounds.crowd(!!b.out);
      setBoard({ call: say(b, s.how, on.side), error: s.sent!.error, about: `${ballName(b.delivery.ball, bowler, on.side)}, ${Math.round(b.delivery.kmh)} km/h`, line, hint: on.news?.() || (aimed && !b.out && b.extra !== 'no-ball' && (b.runs < 4 || !b.landed) ? follow(aimed, b.landed ?? 0, b.contact?.how, () => amiss(aimed, s.sent!, b.delivery, bowler, on.level)) : on.hint()) });
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const real = (now - before) / 1000;
      before = now;
      const dt = stop.current ? 0 : Math.min(0.05, real);
      if (s.phase !== 'ready') s.t += dt;
      if (s.phase === 'run') {
        const n = Math.floor((s.t + long) * 5.4);
        if (!bowler.spin && n > s.steps) sounds.step();
        s.steps = n;
        if (s.t >= 0) {
          s.sent ??= { ...s.aim, fingers: null, force: 0, error: overstep(on.level) + 0.03, steady: on.level, pace: on.pace ? paced : 0 };
          s.ball = on.deliver(s.sent);
          if (yours(s.ball) && (on.mine?.(s.ball) ?? true)) {
            const p = s.ball.play!;
            s.chance = chanceFrom(p.hit, p.step, s.ball.contact!.at);
            p.step = s.chance.step;
            p.at = p.hit.at[p.step];
            p.caught = false;
            s.ball.runs = 1;
            s.hands = { u: 0, z: 1.2 };
          }
          s.phase = 'flight';
        }
      }
      const b = s.ball;
      let shown: Bowled | null = null;
      let grabbing: Moment['grab'] = null;
      let running: Moment['running'] = null;
      if (b && (s.phase === 'flight' || s.phase === 'done')) {
        const step = s.t * HZ;
        const bounce = b.delivery.path.bounces[0];
        if (bounce !== undefined && step >= bounce && !(b.play && b.step < bounce)) cue('pitch', () => { sounds.pitch(); light(b.delivery.pitch); });
        // The batter doesn't show their hand until they have to.
        if (step >= b.step - (b.contact ? 44 : 60)) shown = b;
        if (step >= b.step) {
          if (b.contact?.v) cue('bat', () => sounds.bat(b.contact!.how, b.contact!.shot.id === 'defend'));
          else if (b.out === 'bowled' || b.out === 'stumped') cue('bat', sounds.wicket);
          else if (b.out === 'lbw') cue('bat', sounds.pad);
        }
        const p = b.play;
        const since = p ? s.t - b.step / HZ : 0;
        if (p && since >= 0) {
          if (s.chance) {
            if (since > 0.45) {
              if (dots.current.length && !s.cues.has('hands')) {
                const last = dots.current[dots.current.length - 1];
                start.current = { ...start.current, x: last.x, y: last.y, u: 0, z: 1.2 };
              }
              cue('hands', () => { view.cut = true; setBoard((x) => ({ ...x, hint: 'Yours! Get your hands under it. Let go as it arrives.' })); });
              if (since < p.step / HZ + 1) grabbing = { c: s.chance, hands: s.hands, t: since, how: s.how, who: p.by!.name };
            }
            if (!s.how && since > p.step / HZ + HANDS[on.level].late * (on.soft ?? 1)) decide(null);
          }
          if (p.by && !(s.chance && !s.how)) {
            if (since * HZ >= p.step) cue('take', () => (p.caught ? sounds.gloves() : undefined));
          }
          const out = b.out;
          if (p.by && !out) {
            runFor(s.runners, since, b.runs);
            const dead = advance(s.runners, since, p.back / HZ);
            running = { runs: s.runners.runs, k: along(s.runners, since) };
            const settled = !s.chance || !!s.how;
            if (!s.told && settled && (dead || (since * HZ > p.step && s.runners.runs >= b.runs && !s.runners.leg))) finish(b);
          } else if (!s.told && since * HZ >= (out ? p.step : Math.min(p.step, HZ * 1.1)) && (!s.chance || s.how)) finish(b);
        } else if (!s.told && step >= b.step + 14 && !p) finish(b);
        if (s.told && !s.asking && s.t > s.end) {
          if (!on.more()) {
            cancelAnimationFrame(raf);
            done.current();
            return;
          }
          s.phase = 'ready';
          view.newBall();
          light();
          setBoard((x) => ({ ...x, call: null }));
        }
      }
      const left = ringAt - s.t;
      const aiming = s.phase === 'ready' || s.phase === 'run';
      view.draw({
        phase: s.phase === 'ready' ? 'wait' : s.phase, t: s.phase === 'ready' ? -99 : s.t, delivery: s.phase === 'flight' || s.phase === 'done' ? b!.delivery : null, result: shown, swung: null,
        ring: s.phase === 'run' && !s.sent ? Math.min(1, Math.max(0, left / 0.75)) : null, mark: false, dt, from: 'bowler', aim: aiming ? s.sent ?? s.aim : null, running, grab: grabbing,
      });
      if (touch.current) {
        touch.current.dataset.phase = s.phase;
        // For the browser tests: milliseconds until the moment to let go, of the ball or of a catch.
        touch.current.dataset.left = s.phase === 'run' && !s.sent ? String(Math.round(left * 1000)) : grabbing && !s.how ? String(Math.round((s.chance!.step / HZ - grabbing.t) * 1000)) : '';
        touch.current.dataset.off = grabbing ? `${(s.chance!.u - s.hands.u).toFixed(3)},${(s.chance!.z - s.hands.z).toFixed(3)}` : '';
      }
    };
    raf = requestAnimationFrame(frame);
    const hide = () => document.hidden && setPaused(true);
    document.addEventListener('visibilitychange', hide);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', hide);
    };
    // Everything that changes is kept in `s`, which lasts as long as the spell.
  }, []);

  const decide = (error: number | null) => {
    if (!s.chance || s.how || !s.ball) return;
    s.how = grab(s.chance, s.hands, error, on.level, on.soft);
    takeOrDrop(s.ball, s.how === 'held');
    if (s.how !== 'missed') sounds.gloves();
  };
  /** Seconds since the bat, less a little for a touch that happened before this frame. */
  const catchLeft = (late: number) => s.t - late - s.ball!.step / HZ - s.chance!.step / HZ;
  const catching = () => !!s.chance && !s.how && s.cues.has('hands');

  useEffect(() => {
    const held = new Set<string>();
    let raf = 0;
    const slide = () => {
      raf = requestAnimationFrame(slide);
      const x = Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft'));
      const y = Number(held.has('ArrowUp')) - Number(held.has('ArrowDown'));
      if (!x && !y) return;
      if (catching()) s.hands = clampHands(s.hands.u + x * 0.035, s.hands.z + y * 0.03);
      else if (!s.sent) move(s.aim.x - x * 0.018, s.aim.y - y * 0.09);
    };
    raf = requestAnimationFrame(slide);
    const down = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === 'Escape') return setPaused((p) => !p);
      if (stop.current) return;
      if (on.pace && (e.key === '1' || e.key === '2' || e.key === '3')) return quicker(PACES[Number(e.key) - 1]!);
      if (e.key === ' ') {
        e.preventDefault();
        unlock();
        setOff();
      }
      if (e.key.startsWith('Arrow')) e.preventDefault();
      held.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      held.delete(k);
      if (k !== ' ' || stop.current) return;
      if (catching()) decide(catchLeft(0));
      else letGo(held.has('a') ? 'left' : held.has('d') ? 'right' : held.has('w') ? 'up' : held.has('s') ? 'down' : null, 0.85, 0);
    };
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
    };
  }, []);

  const scale = () => Math.max(0.8, Math.min(1.8, innerWidth / 390));
  const press = (e: React.PointerEvent) => {
    if (!e.isPrimary || stop.current) return;
    unlock();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* the touch has already ended */
    }
    dots.current = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    start.current = { x: e.clientX, y: e.clientY, u: s.hands.u, z: s.hands.z };
    trail.current = [];
    if (s.phase === 'ready') setOff();
    from.current = { ...s.aim };
  };
  const from = useRef({ x: 0, y: 0 });
  const drag = (e: React.PointerEvent) => {
    if (!e.isPrimary || !dots.current.length || stop.current) return;
    dots.current.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    const [dx, dy] = [(e.clientX - start.current.x) / scale(), (e.clientY - start.current.y) / scale()];
    if (catching()) s.hands = clampHands(start.current.u + dx * 0.0075, start.current.z - dy * 0.0075);
    else if (s.phase === 'run' && !s.sent) {
      trail.current.push({ t: e.timeStamp, ...s.aim });
      move(from.current.x - dx * 0.0075, from.current.y + dy * 0.04);
    }
  };
  const lift = (e: React.PointerEvent) => {
    if (!e.isPrimary || !dots.current.length) return;
    dots.current.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    const all = dots.current;
    dots.current = [];
    if (stop.current) return;
    const late = Math.max(0, Math.min(0.05, (performance.now() - e.timeStamp) / 1000));
    if (catching()) return decide(catchLeft(late));
    const f = fingersOf(all, scale());
    // The flick itself shouldn't drag the mark away from where it was aimed.
    if (f) {
      const was = trail.current.find((p) => p.t >= f.since);
      if (was && s.phase === 'run' && !s.sent) s.aim = { x: was.x, y: was.y };
    }
    letGo(f?.way ?? null, f?.force ?? 0, late);
  };

  const none = GRIPS[bowler.id].none;
  const name = (k: 'left' | 'up' | 'down' | 'right') => {
    const ball = gripOf(bowler, k);
    const called = ballName(ball, bowler, on.side);
    return bowler.spin && k === 'down' ? 'Slower, higher' : ball === none ? `Big ${(bowler.arm === -1 ? called : BALLS[ball].name).toLowerCase()}` : called;
  };
  const score = on.score();
  const plan = plans?.now() ?? null;
  const target = plans?.target() ?? null;
  const weak = plans?.weak()?.way;
  const fits = plan && on.field?.on(plan);
  const [, again] = useState(0);
  const grips = (
            <ul className="in-grips" aria-label="Flick as you let go">
              {(['left', 'up', 'down', 'right'] as const).map((k) => <li key={k} className={on.beyond?.(gripOf(bowler, k)) ? 'in-unlearnt' : ''}><i className={`in-way in-way-${k}`} aria-label={`Flick ${k}`} />{name(k)}{on.beyond?.(gripOf(bowler, k)) && <svg viewBox="0 0 24 24" role="img" aria-label="not learnt yet"><path d="M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9.5h-13z" /></svg>}</li>)}
            </ul>
  );
  return (
    <>
      {!paused && (
        <>
          <div className="in-touch" ref={touch} onPointerDown={press} onPointerMove={drag} onPointerUp={lift} onPointerCancel={lift} />
          <header className="in-hud">
            <div className="in-leave">
              <button type="button" className="in-quit" onClick={() => setPaused(true)}>Pause</button>
              {on.skip && <button type="button" className="in-quit" disabled={s.phase !== 'ready'} onClick={on.skip}>Skip</button>}
            </div>
            <p className="in-score" aria-live="polite">
              <strong>{score.big}</strong>
              <span>{score.small}</span>
            </p>
            <Radar men={on.men()} lines={board.line ? [board.line] : []} flip />
          </header>
          {score.under}
          <CallOut call={board.call} />
          <footer className={`in-foot ${plans ? 'in-foot-plan' : ''}`}>
            {board.hint && <p className="in-hint">{board.hint}</p>}
            <div className="in-line">
              <span>{board.about || score.about}</span>
              <Last balls={score.last} bowling />
            </div>
            <Timing error={board.error} wide={easy ? 1.2 : 0.2} />
            {plans && plan && target && (
              <div className="in-plan">
                <div className="in-plans" role="group" aria-label="Your plan">
                  {plans.list().map((p) => (
                    <button key={p.id} type="button" aria-pressed={p.id === plan.id} disabled={s.phase !== 'ready'} onClick={() => { plans.pick(p.id); light(); setBoard((b) => ({ ...b, hint: '' })); }}>{p.name}{plans.stale(p) ? <small>Seen it</small> : p.way === weak && <small>Suits them</small>}</button>
                  ))}
                </div>
                {on.field && s.phase === 'ready' && <button type="button" className="in-skip" disabled={!!fits} onClick={() => { on.field!.set(plan); again((n) => n + 1); }}>{fits ? `Field set: ${FIELD_SAYS[plan.way]}` : `Set the field: ${FIELD_SAYS[plan.way]}`}</button>}
                <p className={target.last ? 'in-last' : ''}><b>{target.last ? 'Wicket ball' : `Ball ${plans.work.step + 1} of ${plan.steps.length}`}</b> {target.say}{target.pace ? `, with ${target.pace > 0 ? 'extra pace' : 'pace off'}` : ''}</p>
                <p className="in-flick">{target.fingers ? <><i className={`in-way in-way-${target.fingers}`} aria-hidden />Flick {target.fingers} as you let go: {target.ball.toLowerCase()}</> : 'Just let go, no flick'}</p>
              </div>
            )}
            {!target && grips}
            {on.pace && (
              <div className="in-power in-pace" role="radiogroup" aria-label="Pace">
                {PACES.map((p) => <button key={p} type="button" role="radio" aria-checked={p === pace} disabled={s.phase !== 'ready'} onClick={() => quicker(p)}>{EFFORT[p].name}</button>)}
              </div>
            )}
          </footer>
        </>
      )}
      {query && <Asking query={query} />}
      {paused && <Paused finish={leave} onResume={() => setPaused(false)} onFinish={onFinish}>{extra}{grips}<How rows={BOWL_HOW} /></Paused>}
    </>
  );
}
export const clampHands = (u: number, z: number) => ({ u: Math.max(-2.6, Math.min(2.6, u)), z: Math.max(0.12, Math.min(2.2, z)) });
