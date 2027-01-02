import { useEffect, useRef, useState } from 'react';
import { rng } from '../../../shared/rng.ts';
import { HZ } from '../../../shared/innings/flight.ts';
import { shotOf } from '../../../shared/innings/batting.ts';
import { chance, grab, HANDS, shy, TASKS, throwAt, wander, type Chance, type Shied, type Shy, type Task } from '../../../shared/innings/catching.ts';
import type { Level, Result } from '../../../shared/innings/nets.ts';
import { CallOut, How, Paused, Timing, useCallbackRef, type Call } from './bits.tsx';
import { clampHands } from './bowl.tsx';
import { sounds, unlock } from './sound.ts';
import type { View } from './view.ts';

export const GOES = 10;
/** Seconds to get ready before each one. */
const READY = 1.5;
interface State {
  random: () => number;
  t: number;
  go: number;
  good: number;
  c: Chance | null;
  y: Shy | null;
  hands: { u: number; z: number };
  how: 'held' | 'dropped' | 'missed' | null;
  thrown: number | null;
  shied: Shied | null;
  end: number;
  cues: Set<string>;
  marks: boolean[];
}
export const DRILL_HOW: Record<Task, readonly (readonly [string, string])[]> = {
  slip: [['Hold and slide', 'Moves your hands. Keep your thumb down and be ready.'], ['Let go', 'As the ball arrives, when the rings meet.']],
  high: [['Hold and slide', 'Moves you under the ball. The feet follow the hands.'], ['Let go', 'As it drops into your hands, when the rings meet.']],
  throw: [['Hold and slide', 'Moves the mark. Your arm wavers, so watch it.'], ['Let go', 'Throws. Green means it will hit, but don’t wait too long.']],
};

/** A made-up hit, so the batter plays a stroke at the other end. */
function stroke(c: Chance): Result {
  const v = c.hit.v[0];
  const shot = c.task === 'slip' ? shotOf('cover') : shotOf('straight');
  return { delivery: null as never, play: null, runs: 0, out: null, step: 0, contact: { shot, step: 0, at: c.hit.at[0], timing: 'late', error: 0, fit: 0.5, how: 'edge', v: c.task === 'slip' ? { x: 14, y: 14, z: 0 } : v, loft: c.task === 'high' } };
}

export function Drill({ view, task, level, seed, goes = GOES, soft = 1, rounds, deep = false, onDone }: { view: View; task: Task; /** throws from the boundary */ deep?: boolean; level: Level; seed: number; goes?: number; /** how much more forgiving your hands are, once you've trained them */ soft?: number; /** three rounds, each harder, and what to say about them */ rounds?: readonly string[]; onDone: (good: number, goes: number) => void }) {
  const round = (go: number) => (rounds ? Math.min(2, Math.floor(go / (goes / 3))) : 0);
  const make = (s: State) => {
    // In a match there's only the one, and it comes out of nowhere.
    s.t = goes === 1 ? -2.2 : -READY;
    s.how = s.thrown = s.shied = null;
    s.end = 0;
    s.cues.clear();
    if (task === 'throw') {
      s.y = shy(s.random, level, round(s.go), deep);
      s.hands = { ...s.y.start };
    } else {
      s.c = chance(s.random, task, level, round(s.go));
      s.hands = { u: 0, z: task === 'slip' ? 0.7 : 1.3 };
    }
    view.newBall();
    view.cut = true;
  };
  const [first] = useState(() => {
    const s: State = { random: rng(seed), t: 0, go: 0, good: 0, c: null, y: null, hands: { u: 0, z: 1 }, how: null, thrown: null, shied: null, end: 0, cues: new Set(), marks: [] };
    make(s);
    return s;
  });
  const s = useRef(first).current;
  const [board, setBoard] = useState<{ call: Call | null; error: number | null; hint: string }>({ call: null, error: null, hint: rounds ? `Round 1. ${rounds[0]} ${TASKS[task].how}` : TASKS[task].how });
  const [paused, setPaused] = useState(false);
  const stop = useRef(false);
  stop.current = paused;
  const done = useCallbackRef(onDone);
  const touch = useRef<HTMLDivElement>(null);
  const home = useRef<HTMLElement>(null);
  const start = useRef<{ x: number; y: number; u: number; z: number } | null>(null);
  const stroked = useRef<{ c: Chance; r: Result } | null>(null);

  const finish = (good: boolean, call: Call, error: number | null) => {
    s.end = s.t + 1.5;
    s.go++;
    if (good) s.good++;
    s.marks.push(good);
    if (good) sounds.crowd(false);
    setBoard({ call, error, hint: '' });
  };
  const act = (late: number) => {
    if (s.end || stop.current) return;
    if (s.c) {
      const error = s.t - late - s.c.step / HZ;
      // A thumb lifted long before the ball comes is just settling.
      if (s.how || error < -0.4) return;
      s.how = grab(s.c, s.hands, error, level, soft);
      const when = Math.abs(error) <= HANDS[level].late * soft ? '' : error < 0 ? 'Closed too soon' : 'Closed too late';
      s.cues.add('decided');
      pending.current = { good: s.how === 'held', error, call: s.how === 'held' ? { big: 'Held!', tone: 'good', small: task === 'slip' ? 'Clean take' : 'Safe as houses' } : { big: s.how === 'dropped' ? 'Dropped' : 'Missed', tone: 'bad', small: when || 'Hands in the wrong place' } };
    } else if (s.y && s.thrown === null && s.t > 0) {
      s.thrown = s.t - late;
      const w = wander(s.y, s.thrown);
      s.hands = { u: s.hands.u + w.u, z: s.hands.z + w.z };
      s.shied = throwAt(s.y, s.hands, s.thrown).how;
    }
  };
  const pending = useRef<{ good: boolean; error: number | null; call: Call } | null>(null);

  useEffect(() => {
    let raf = 0;
    let before = performance.now();
    const cue = (name: string, f: () => void) => {
      if (s.cues.has(name)) return;
      s.cues.add(name);
      f();
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = stop.current ? 0 : Math.min(0.05, (now - before) / 1000);
      before = now;
      s.t += dt;
      if (s.c) {
        const at = s.c.step / HZ;
        if (s.t >= 0) cue('bat', () => sounds.bat(task === 'slip' ? 'edge' : 'middle', false));
        if (!s.how && s.t > at + HANDS[level].late * soft) {
          s.how = grab(s.c, s.hands, null, level, soft);
          pending.current = { good: false, error: null, call: { big: s.how === 'missed' ? 'Missed' : 'Dropped', tone: 'bad', small: s.how === 'missed' ? 'Hands in the wrong place' : 'Let go as it arrives' } };
        }
        if (s.how && s.t >= at && !s.end && pending.current) {
          if (s.how !== 'missed') sounds.gloves();
          finish(pending.current.good, pending.current.call, pending.current.error);
          pending.current = null;
        }
      } else if (s.y) {
        const lands = s.thrown === null ? Infinity : throwAt(s.y, s.hands, s.thrown).lands;
        if (!s.end && s.t >= lands) {
          if (s.shied !== 'wide') sounds.wicket();
          const by = s.y.home - lands;
          finish(s.shied === 'out', s.shied === 'out' ? { big: 'Run out!', tone: 'good', small: by < 0.15 ? 'By a whisker' : 'Direct hit' } : { big: s.shied === 'late' ? 'Safe' : 'Missed', tone: 'bad', small: s.shied === 'late' ? 'Direct hit, but they were home' : 'Past the stumps' }, null);
        } else if (!s.end && s.thrown === null && s.t > s.y.home + 0.1) finish(false, { big: 'Safe', tone: 'bad', small: 'They were home before you threw' }, null);
      }
      if (s.end && s.t > s.end) {
        if (s.go >= goes) {
          done.current(s.good, s.go);
          return;
        }
        make(s);
        setBoard((b) => ({ ...b, call: null, hint: rounds && s.go % (goes / 3) === 0 ? `Round ${round(s.go) + 1}. ${rounds[round(s.go)]}` : s.go < 2 ? TASKS[task].how : '' }));
      }
      if (s.c && stroked.current?.c !== s.c) stroked.current = { c: s.c, r: stroke(s.c) };
      view.draw({
        phase: 'flight', t: s.t, delivery: null, result: s.c ? stroked.current!.r : null, swung: null, ring: null, mark: false, dt,
        grab: s.c ? { c: s.c, hands: s.hands, t: s.t, how: s.how && s.t >= s.c.step / HZ ? s.how : null, who: task === 'slip' ? 'Slip' : 'Mid-off' } : null,
        shy: s.y ? { s: s.y, mark: s.hands, t: Math.max(0, s.t), thrown: s.thrown, hit: s.shied === 'out' || s.shied === 'late' } : null,
      });
      if (home.current && s.y) home.current.style.transform = `scaleX(${Math.max(0, Math.min(1, s.t / s.y.home))})`;
      if (touch.current) {
        // For the browser tests: milliseconds to go, and how far the hands or the mark are from right.
        touch.current.dataset.left = s.end || s.how || s.thrown !== null ? '' : String(Math.round(((s.c ? s.c.step / HZ : 0.9) - s.t) * 1000));
        const w = s.y ? wander(s.y, Math.max(0, s.t)) : { u: 0, z: 0 };
        touch.current.dataset.off = s.c ? `${(s.c.u - s.hands.u).toFixed(3)},${(s.c.z - s.hands.z).toFixed(3)}` : `${(-s.hands.u - w.u).toFixed(3)},${(0.35 - s.hands.z - w.z).toFixed(3)}`;
      }
    };
    raf = requestAnimationFrame(frame);
    const held = new Set<string>();
    let slider = 0;
    const slide = () => {
      slider = requestAnimationFrame(slide);
      const x = Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft'));
      const y = Number(held.has('ArrowUp')) - Number(held.has('ArrowDown'));
      if (x || y) shift(s.hands.u + x * 0.035, s.hands.z + y * 0.03);
    };
    slider = requestAnimationFrame(slide);
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat) setPaused((p) => !p);
      if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
      if (e.key === ' ' && !e.repeat) act(0);
      held.add(e.key);
    };
    const up = (e: KeyboardEvent) => held.delete(e.key);
    const hide = () => document.hidden && setPaused(true);
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    document.addEventListener('visibilitychange', hide);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(slider);
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      document.removeEventListener('visibilitychange', hide);
    };
    // Everything that changes is kept in `s`, which lasts as long as the drill.
  }, []);

  const shift = (u: number, z: number) => {
    if (s.how || s.thrown !== null || stop.current) return;
    s.hands = clampHands(u, z);
  };
  const press = (e: React.PointerEvent) => {
    if (!e.isPrimary) return;
    unlock();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* the touch has already ended */
    }
    start.current = { x: e.clientX, y: e.clientY, ...s.hands };
    turn.current = s.go;
  };
  const turn = useRef(0);
  const drag = (e: React.PointerEvent) => {
    if (!e.isPrimary || !start.current) return;
    // A thumb still down from the last one starts afresh from where it is.
    if (turn.current !== s.go && !s.end) {
      turn.current = s.go;
      start.current = { x: e.clientX, y: e.clientY, ...s.hands };
    }
    const k = (task === 'throw' ? 0.005 : 0.0085) / Math.max(0.8, Math.min(1.8, innerWidth / 390));
    shift(start.current.u + (e.clientX - start.current.x) * k, start.current.z - (e.clientY - start.current.y) * k);
  };
  const lift = (e: React.PointerEvent) => {
    if (!e.isPrimary || !start.current) return;
    start.current = null;
    if (e.type !== 'pointercancel') act(Math.max(0, Math.min(0.05, (performance.now() - e.timeStamp) / 1000)));
  };

  return (
    <>
      {!paused && (
        <>
          <div className="in-touch" ref={touch} onPointerDown={press} onPointerMove={drag} onPointerUp={lift} onPointerCancel={lift} />
          <header className="in-hud">
            <button type="button" className="in-quit" onClick={() => setPaused(true)}>Pause</button>
            <p className="in-score" aria-live="polite">
              {goes === 1 ? <strong>Yours!</strong> : <><strong>{s.good}</strong><span>{task === 'throw' ? 'run out' : 'held'}, {goes - s.go} to go</span></>}
            </p>
          </header>
          <CallOut call={board.call} />
          <footer className="in-foot">
            {board.hint && <p className="in-hint">{board.hint}</p>}
            <div className="in-line">
              <span>{TASKS[task].name}</span>
              <ol aria-label="So far">{s.marks.slice(-6).map((g, i) => <li key={s.marks.length + i} className={g ? 'in-b-big' : 'in-b-out'} aria-label={g ? 'Yes' : 'No'}>{g ? '✓' : '✕'}</li>)}</ol>
            </div>
            {task === 'throw' && <div className="in-home"><span>Batter</span><i><b ref={home} /></i><span>Home</span></div>}
            {task !== 'throw' && <Timing error={board.error} wide={0.25} />}
          </footer>
        </>
      )}
      {paused && <Paused finish={goes === 1 ? 'Let it go' : 'Finish this drill'} onResume={() => setPaused(false)} onFinish={() => onDone(s.good, s.go)}><How rows={DRILL_HOW[task]} /></Paused>}
    </>
  );
}
