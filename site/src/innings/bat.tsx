import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HZ } from '../../../shared/innings/flight.ts';
import { ballName, type Delivery } from '../../../shared/innings/bowling.ts';
import { bestShot, idealStep, POWER, stepAt, type Can, type Power, type Side, type Swing } from '../../../shared/innings/batting.ts';
import type { Fielder } from '../../../shared/innings/field.ts';
import { LEVELS, type Level, type Result } from '../../../shared/innings/nets.ts';
import { advance, along, call as callRun, newRunners, risk, runFor, sendBack, type Risk, type Runners } from '../../../shared/innings/running.ts';
import { CallOut, callFor, How, Last, Paused, Radar, Timing, useCallbackRef, type Call, type Line } from './bits.tsx';
import { flickOf, HOLD, isTap, type Dot } from './gesture.ts';
import { RUN } from './people.ts';
import { Asking, type Query } from './review.tsx';
import { sounds, unlock } from './sound.ts';
import type { Moment, View } from './view.ts';

export const BAT_HOW = [
  ['Flick', 'Hits the ball that way. Up is straight back past the bowler.'],
  ['Hold, then flick', 'Hits it in the air.'],
  ['Soft, Normal, Hard', 'How much power. Soft drops it short or chips it over the ring. Hard beats fielders, but your timing has to be better.'],
  ['Tap', 'Blocks it.'],
  ['Do nothing', 'Leaves it. Careful if it’s straight.'],
  ['Tap after the hit', 'Calls a run. Tap again while running for another, or swipe down to send them back.'],
] as const;

/** Whatever is bowling at you: the nets, or a match. */
export interface Facing {
  level: Level;
  side: Side;
  spin: boolean;
  calls: 'me' | 'auto';
  /** the shots you have, for the ring that shows when */
  can?: Can;
  men: () => Fielder[];
  next(): Delivery;
  face(d: Delivery, s: Swing | null): Result;
  /** the ball is over: put it in the book */
  book(r: Result, line: Line | null): void;
  /** another one, once the replay has had its moment? */
  more(): boolean;
  hint(): string;
  /** what this ball asks for, while it's on its way */
  now?(): string;
  /** somewhere to hit it, for the little map */
  gate?(): { x: number; y: number; r: number } | null;
  /** lets some of the match go by */
  skip?(): void;
  /** a decision that can be sent upstairs */
  query?(r: Result): Query | null;
  score(): { big: ReactNode; small: ReactNode; about: string; last: { runs: number; out: boolean }[]; under?: ReactNode };
}
interface State {
  phase: Moment['phase'];
  t: number;
  delivery: Delivery | null;
  result: Result | null;
  swung: number | null;
  best: number;
  /** seconds after release when the ball is finished with */
  end: number;
  told: boolean;
  cues: Set<string>;
  /** the batters, once the ball is in play; null for a boundary, a miss or a wicket */
  runners: Runners | null;
  asking: boolean;
}
interface Prompt { risk: Risk | null; going: boolean }
interface Board { kmh: number | null; ball: string; call: Call | null; error: number | null; hint: string; line: Line | null }

/** Stays as you left it, over to over, and goes back to normal for the next match or session. */
let chosen: Power = 0;
export const usualPower = () => { chosen = 0; };
const LOADS: Power[] = [-1, 0, 1];

export function Bat({ view, on, finish, onDone, onFinish, extra }: { view: View; on: Facing; finish: string; onDone: () => void; onFinish: () => void; extra?: ReactNode }) {
  const [board, setBoard] = useState<Board>(() => ({ kmh: null, ball: '', call: null, error: null, hint: on.hint(), line: null }));
  const [lofting, setLofting] = useState(false);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [paused, setPaused] = useState(false);
  const [query, setQuery] = useState<Query | null>(null);
  const [first] = useState<State>(() => ({ phase: 'wait', t: 0, delivery: null, result: null, swung: null, best: 0, end: 0, told: false, cues: new Set(), runners: null, asking: false }));
  const g = useRef(first).current;
  const [power, setPower] = useState<Power>(chosen);
  const load = (p: Power) => { chosen = p; setPower(p); };
  const touch = useRef<HTMLDivElement>(null);
  const dots = useRef<Dot[]>([]);
  const used = useRef(false);
  const holding = useRef(0);
  const stop = useRef(false);
  /** asked to skip with a ball still to be dealt with */
  const [leaving, setLeaving] = useState(false);
  const off = useRef(false);
  const skip = () => {
    if (g.phase === 'wait' || g.phase === 'run') return on.skip!();
    off.current = true;
    setLeaving(true);
  };
  stop.current = paused || !!query;
  const done = useCallbackRef(onDone);

  /** What the bat did is known; the running may still be to come. */
  const settle = (r: Result, swung: number | null) => {
    g.result = r;
    g.swung = swung;
    g.runners = r.play?.by && !r.out && !r.play.caught ? newRunners() : null;
  };
  /** After the hit: true sends them, false sends them back. */
  const running = (go: boolean) => {
    if (!g.runners || !g.result || g.told || on.calls !== 'me') return false;
    const since = g.t - g.result.contact!.step / HZ;
    if (since < 0) return false;
    if (go) callRun(g.runners, since);
    else sendBack(g.runners, since);
    return true;
  };
  const swing = (aim: number | null, force: number, loft: boolean, at: number) => {
    if (g.phase !== 'flight' || g.result || !g.delivery) return false;
    // The touch happened a little before this frame: count from then.
    if (g.t < 0) return false;
    const t = Math.max(0, g.t - Math.max(0, Math.min(0.12, (performance.now() - at) / 1000)));
    settle(on.face(g.delivery, { step: Math.round(t * HZ), aim, force, loft, power: chosen }), t);
    return true;
  };
  /** The ball is dead and everyone knows what happened. */
  const tell = (r: Result, line: Line | null) => {
    const d = r.delivery;
    if (r.out?.startsWith('caught')) sounds.gloves();
    if (r.runs >= 4 || r.out) sounds.crowd(r.runs === 6 || !!r.out);
    g.end = g.t + (r.out || r.runs >= 4 ? 1.5 : 0.9);
    on.book(r, line);
    setBoard((b) => ({ ...b, kmh: Math.round(d.kmh), ball: ballName(d.ball, d.bowler, on.side), call: callFor(r, on.side), hint: on.hint(), line }));
  };

  useEffect(() => {
    let raf = 0;
    let before = performance.now();
    let steps = 0;
    const cue = (name: string, f: () => void) => {
      if (g.cues.has(name)) return;
      g.cues.add(name);
      f();
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const v = view;
      const real = (now - before) / 1000;
      before = now;
      const dt = stop.current ? 0 : Math.min(0.05, real);
      g.t += dt;
      const long = on.spin ? RUN.spin : RUN.fast;
      if (g.phase === 'wait' && g.t > 0.9) {
        g.delivery = on.next();
        g.best = idealStep(g.delivery, bestShot(g.delivery, on.side, on.can).shot) / HZ;
        g.result = null;
        g.swung = null;
        g.told = false;
        g.runners = null;
        g.cues.clear();
        g.phase = 'run';
        g.t = -long;
        v.newBall();
        const asked = on.now?.();
        setBoard((b) => ({ ...b, call: null, error: null, line: null, ...(asked ? { hint: asked } : {}) }));
      }
      if (g.phase === 'run') {
        if (!on.spin && Math.floor((g.t + long) * 5.4) > steps) sounds.step();
        steps = Math.floor((g.t + long) * 5.4);
        if (g.t >= 0) g.phase = 'flight';
      }
      const d = g.delivery;
      if (d && (g.phase === 'flight' || g.phase === 'done')) {
        // Once it's level with the front pad it's too late: that's a leave.
        if (!g.result && g.t * HZ >= stepAt(d, 1.62)) settle(on.face(d, null), null);
        const step = g.t * HZ;
        if (d.path.bounces.length && step >= d.path.bounces[0] && !(g.result?.contact?.v && g.result.contact.step < d.path.bounces[0])) cue('pitch', sounds.pitch);
        const r = g.result;
        if (r) {
          const met = r.contact?.v ? r.contact.step : r.step;
          if (step >= met) {
            if (r.contact?.v) cue('bat', () => sounds.bat(r.contact!.how, r.contact!.shot.id === 'defend'));
            else if (r.out === 'bowled' || r.out === 'stumped') cue('bat', sounds.wicket);
            else if (r.out === 'lbw') cue('bat', sounds.pad);
            if (r.contact) cue('error', () => setBoard((b) => ({ ...b, error: r.contact!.error })));
          }
          let known = step >= met + (r.play ? Math.min(r.play.step, r.play.by ? Infinity : HZ * 1.1) : 12);
          const run = g.runners;
          if (run && !g.told) {
            const since = (step - met) / HZ;
            known = false;
            if (since >= 0) {
              if (on.calls === 'auto') runFor(run, since, r.runs);
              const back = r.play!.back / HZ;
              const dead = advance(run, since, back);
              // Nobody running, and no time left to: the ball is as good as dead.
              const idle = !run.leg && since * HZ > r.play!.step && (on.calls === 'auto' || risk(run, since, back) === 'no');
              const more = risk(run, since, back);
              const { ring } = LEVELS[on.level];
              const now: Prompt = { risk: ring && !run.more ? more : null, going: !!run.leg };
              if (on.calls === 'me') setPrompt((p) => (p && p.risk === now.risk && p.going === now.going ? p : now));
              if (dead || idle) {
                known = true;
                r.runs = run.runs;
                if (run.out) {
                  r.out = 'run out';
                  sounds.wicket();
                }
              }
            }
          }
          if (known && !g.told) {
            g.told = true;
            setPrompt(null);
            g.phase = 'done';
            const line = r.play ? { x: r.play.at.x, y: r.play.at.y, runs: r.runs, out: !!r.out } : null;
            const q = on.query?.(r) ?? null;
            if (q) {
              g.asking = true;
              setQuery({ ...q, then: () => { q.then(); g.asking = false; setQuery(null); tell(r, line && { ...line, out: !!r.out }); } });
            } else tell(r, line);
          }
          if (g.told && !g.asking && g.t > g.end) {
            if (off.current) {
              cancelAnimationFrame(raf);
              on.skip!();
              return;
            }
            if (!on.more()) {
              cancelAnimationFrame(raf);
              done.current();
              return;
            }
            g.phase = 'wait';
            g.t = 0;
          }
        }
      }
      const { ring } = LEVELS[on.level];
      const left = g.best - g.t;
      const drawn: Moment = {
        phase: g.phase === 'done' ? 'done' : g.phase, t: g.phase === 'wait' ? -99 : g.t, delivery: g.phase === 'wait' ? null : d, result: g.phase === 'wait' ? null : g.result, swung: g.swung,
        ring: ring && !g.result && left > -0.07 ? Math.min(1, Math.max(0, left / 0.55)) : null, mark: ring, dt,
        running: g.runners && g.result && g.phase !== 'wait' ? { runs: g.runners.runs, k: along(g.runners, g.t - g.result.contact!.step / HZ) } : null,
      };
      v.draw(drawn);
      if (touch.current) {
        touch.current.dataset.phase = g.phase;
        // Milliseconds until the best moment to flick, for the browser tests.
        touch.current.dataset.left = g.phase === 'flight' && !g.result ? String(Math.round(left * 1000)) : '';
      }
      if (!stop.current) {
        const c = view.canvas;
        v.pace(real, c.clientWidth, c.clientHeight);
      }
    };
    raf = requestAnimationFrame(frame);
    const hide = () => document.hidden && setPaused(true);
    document.addEventListener('visibilitychange', hide);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', hide);
    };
    // Everything that changes is kept in `g`, which lasts as long as you're in.
  }, []);

  // Keys: arrows aim, with Shift to go in the air; space blocks.
  useEffect(() => {
    const held = new Set<string>();
    const down = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === 'Escape') return setPaused((p) => !p);
      if (stop.current) return;
      if (e.key === '1' || e.key === '2' || e.key === '3') return load(LOADS[Number(e.key) - 1]!);
      if (e.key === ' ') {
        e.preventDefault();
        if (running(true)) return;
        swing(null, 0, false, e.timeStamp);
        return;
      }
      if (!e.key.startsWith('Arrow')) return;
      e.preventDefault();
      if (e.key === 'ArrowDown' && running(false)) return;
      held.add(e.key);
      const x = Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft'));
      const y = Number(held.has('ArrowUp')) - Number(held.has('ArrowDown'));
      // A moment for a second arrow, so diagonals work.
      const at = e.timeStamp;
      if (held.size === 1) {
        setTimeout(() => {
          const dx = Number(held.has('ArrowRight') || e.key === 'ArrowRight') - Number(held.has('ArrowLeft') || e.key === 'ArrowLeft');
          const dy = Number(held.has('ArrowUp') || e.key === 'ArrowUp') - Number(held.has('ArrowDown') || e.key === 'ArrowDown');
          swing((Math.atan2(dx, dy) * 180) / Math.PI, 0.85, e.shiftKey, at);
        }, 35);
      } else swing((Math.atan2(x, y) * 180) / Math.PI, 0.85, e.shiftKey, at);
    };
    const up = (e: KeyboardEvent) => held.delete(e.key);
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
    };
  }, []);

  const scale = () => Math.max(0.8, Math.min(1.8, innerWidth / 390));
  const press = (e: React.PointerEvent) => {
    if (!e.isPrimary || stop.current) return;
    unlock();
    dots.current = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    used.current = false;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* the touch has already ended */
    }
    clearTimeout(holding.current);
    holding.current = window.setTimeout(() => setLofting(true), HOLD);
  };
  const drag = (e: React.PointerEvent) => {
    if (!e.isPrimary || used.current || !dots.current.length) return;
    dots.current.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    const f = flickOf(dots.current, scale());
    if (f && swing(f.aim, f.force, f.loft, f.since)) used.current = true;
  };
  const lift = (e: React.PointerEvent) => {
    if (!e.isPrimary) return;
    clearTimeout(holding.current);
    setLofting(false);
    const all = dots.current;
    dots.current = [];
    if (used.current || !all.length || e.type === 'pointercancel') return;
    const last = { x: e.clientX, y: e.clientY };
    if (last.y - all[0].y > 34 * scale() && Math.abs(last.x - all[0].x) < last.y - all[0].y && running(false)) return;
    if (isTap(all, scale()) && running(true)) return;
    const f = flickOf(all, scale(), true);
    if (f) swing(f.aim, f.force, f.loft, f.since);
    else if (isTap(all, scale()) && e.timeStamp - all[0].t < HOLD) swing(null, 0, false, e.timeStamp);
  };

  // The switch is where a thumb rests, so a flick that starts on it is still a shot. Only a tap changes the power.
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    // With a ball to play or a run to call, a tap means that.
    const busy = g.phase === 'flight' && (!g.result || (!!g.runners && !g.told));
    if (e.type === 'pointerup' && !busy && !used.current && dots.current.length && isTap(dots.current, scale())) {
      clearTimeout(holding.current);
      setLofting(false);
      dots.current = [];
      load(LOADS[Math.max(0, Math.min(2, Math.floor(((e.clientX - box.left) / box.width) * 3)))]!);
    } else lift(e);
  };

  const score = on.score();
  return (
    <>
      {!paused && (
        <>
          <div className="in-touch" ref={touch} onPointerDown={press} onPointerMove={drag} onPointerUp={lift} onPointerCancel={lift} />
          <header className="in-hud">
            <div className="in-leave">
              <button type="button" className="in-quit" onClick={() => setPaused(true)}>Pause</button>
              {on.skip && <button type="button" className="in-quit" disabled={leaving} onClick={skip}>Skip</button>}
            </div>
            <p className="in-score" aria-live="polite">
              <strong>{score.big}</strong>
              <span>{score.small}</span>
            </p>
            <Radar men={on.men()} gate={on.gate?.()} lines={board.line ? [board.line] : []} />
          </header>
          {score.under}
          <CallOut call={board.call} />
          <footer className="in-foot">
            {lofting && <p className="in-air">In the air</p>}
            {prompt && (
              <p className={`in-run in-run-${prompt.risk ?? 'any'}`}>
                {prompt.going ? 'Tap for another' : 'Tap to run'}
                {prompt.risk && <span>{{ safe: 'Easy', tight: 'Tight', no: 'Too risky' }[prompt.risk]}</span>}
              </p>
            )}
            {!prompt && !lofting && board.hint && <p className="in-hint">{board.hint}</p>}
            <div className="in-power" role="radiogroup" aria-label="Power" onPointerDown={press} onPointerMove={drag} onPointerUp={pick} onPointerCancel={pick}>
              {LOADS.map((p) => <button key={p} type="button" role="radio" aria-checked={p === power} onClick={(e) => e.detail === 0 && load(p)}>{POWER[p].name}</button>)}
            </div>
            <div className="in-line">
              <span>{board.kmh ? `${board.ball}, ${board.kmh} km/h` : score.about}</span>
              <Last balls={score.last} />
            </div>
            <Timing error={board.error} />
          </footer>
        </>
      )}
      {query && <Asking query={query} />}
      {paused && <Paused finish={finish} onResume={() => setPaused(false)} onFinish={onFinish}>{extra}<How rows={BAT_HOW} /></Paused>}
    </>
  );
}
