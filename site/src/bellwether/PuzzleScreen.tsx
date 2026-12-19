import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { chooseSlideDirection, decoyBell, outSign, recipeInputs, seconds, STORM_NOTES, ticksForMs, windAt, type Attempt, type Goal, type Puzzle, type Recipe, type Strike } from '../../../shared/bellwether.ts';
import { railX } from '../../../shared/bellwether-physics.ts';
import { PuzzleRunner, type PuzzleEvents } from './runner.ts';
import { attachSlider, placeKnob } from './slider.ts';
import { Tower } from './tower.ts';
import { StormKeyboard } from './StormKeyboard.tsx';
import { SoundButton } from './SoundButton.tsx';
import { wake } from './sound.ts';
import { GameHubLink } from '../GameHubLink.tsx';

export interface Solve { attempts: number; ticks: number; assisted: boolean }

export const arrowFor = (p: { startPct: number }, travel: Goal['travel']) => {
  if (travel === 'either') return '';
  const right = (travel === 'out' ? 1 : -1) * outSign(p) > 0;
  return right ? '→' : '←';
};

/** The goal phrase: each note, with an arrow in the real screen direction when travel matters. */
export function Phrase({ puzzle, a }: { puzzle: Puzzle; a: Attempt | null }) {
  const n = a?.strikes.length ?? 0;
  const live = !a || a.status === 'ready' || a.status === 'live';
  return (
    <ol className="bw-phrase" aria-label={`Ring ${puzzle.goal.map((g) => (g.travel === 'either' ? g.note : `${g.note} on the way ${g.travel}`)).join(', then ')}`}>
      {puzzle.goal.map((g, i) => {
        const s: Strike | undefined = a?.strikes[i];
        const cls = s ? (s.ok ? 'done' : 'bad') : live && i === n ? 'next' : '';
        const arrow = arrowFor(puzzle, g.travel);
        return (
          <li key={i} className={`bw-chip ${cls}`}>
            <span className="bw-note">{g.note}</span>
            {g.travel !== 'either' && (
              <span className="bw-way">
                {arrow === '←' && <b aria-hidden="true">←</b>}
                {g.travel}
                {arrow === '→' && <b aria-hidden="true">→</b>}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function statusText(p: Puzzle, a: Attempt, intro: string): [string, string] {
  const k = a.strikes.length;
  const want = p.goal[k];
  if (a.status === 'ready') return [p.goal.map((g) => g.note).join(' then '), intro];
  if (a.status === 'live') {
    if (!k) return ['Listen…', 'Let it swing.'];
    const way = want.travel === 'either' ? '' : ` on the way ${want.travel}`;
    return [`${a.strikes.map((s) => s.note).join(', ')}!`, `Now ${want.note}${way}.`];
  }
  if (a.status === 'won') return [`${p.goal.map((g) => g.note).join(', ')}!`, `Solved in ${seconds(a.solveTick!).toFixed(2)} s of swing.`];
  const last = a.strikes.at(-1);
  switch (a.reason) {
    case 'wrong-note':
      if (last!.note === decoyBell(p)) return [`${last!.note} is the quiet bell`, 'Keep it quiet until the four-note phrase is complete. Hold the handle to retry.'];
      return [`${last!.note} rang ${k === 1 ? 'first' : 'next'}`, `It needed ${p.goal[k - 1].note}. Slide again to retry.`];
    case 'wrong-way': {
      const need = p.goal[k - 1];
      return [`${last!.note} rang on the way ${last!.travel}`, `It has to ring on the way ${need.travel}. Slide again to retry.`];
    }
    case 'reversed':
      return ['One slide per try', 'Keep moving one way, then lift. Slide again to retry.'];
    default:
      return ['Six seconds are up', k ? `Only ${a.strikes.map((s) => s.note).join(', ')} rang. Slide again to retry.` : 'No bell rang. Slide again to retry.'];
  }
}

const describeDistance = (p: Puzzle) => {
  const travel = Math.abs(p.solution.endPct - p.startPct);
  const dir = p.solution.endPct > p.startPct ? 'right' : 'left';
  if (p.solution.endPct === 0 || p.solution.endPct === 100) return `Slide all the way ${dir}.`;
  return `Slide ${dir}, about ${travel}% of the rail, to the mark.`;
};

export interface PuzzleScreenProps {
  puzzle: Puzzle;
  heading: ReactNode;
  back?: string;
  replaceOnBack?: boolean;
  onLeave?: () => void;
  intro?: string;
  /** called once per solved attempt */
  onSolved?(s: Solve): void;
  /** rendered under the info line once solved (Replay / Next and the like) */
  solvedActions?(s: Solve, replay: () => void): ReactNode;
  /** extra live hooks (Versus) */
  events?: PuzzleEvents;
  onRunner?(r: PuzzleRunner | null, tower: Tower | null): void;
  onFrame?(): void;
  hints?: boolean;
  /** shown over the stage (countdown, verdicts) */
  overlay?: ReactNode;
  /** shown in the status bar beside the attempt count */
  aside?: ReactNode;
  /** replaces the info line */
  info?: ReactNode;
  /** start over with a fresh runner when this changes */
  session?: string | number;
  /** attempts made before this visit (the daily keeps counting across reloads) */
  attemptOffset?: number;
  /** extra coaching shown after a miss */
  coach?: string;
}

export function PuzzleScreen(props: PuzzleScreenProps) {
  const { puzzle, heading, back = '/towers', intro = 'Slide, lift, and let it swing.', hints = true } = props;
  const svg = useRef<SVGSVGElement>(null);
  const pad = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const wind = useRef<HTMLDivElement>(null);
  const runner = useRef<PuzzleRunner | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [hint, setHint] = useState(0);
  const [solve, setSolve] = useState<Solve | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const hintRef = useRef(0);
  hintRef.current = hint;

  useEffect(() => {
    const tower = new Tower(svg.current!);
    tower.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setHint(0);
    setSolve(null);
    const r = new PuzzleRunner(puzzle, tower, {
      change: () => { propsRef.current.events?.change?.(); redraw(); },
      ring: (i, s) => propsRef.current.events?.ring?.(i, s),
      attempt: (n) => { setSolve(null); propsRef.current.events?.attempt?.(n); },
      input: (n, x) => propsRef.current.events?.input?.(n, x),
      solved: (a, n) => {
        const s = { attempts: n + (propsRef.current.attemptOffset ?? 0), ticks: a.solveTick!, assisted: hintRef.current > 0 };
        setSolve(s);
        propsRef.current.onSolved?.(s);
        propsRef.current.events?.solved?.(a, n);
      },
    });
    r.onFrame = () => {
      if (pad.current && knob.current) placeKnob(pad.current, knob.current, r.target());
      if (wind.current && puzzle.conditions) {
        const force = windAt(puzzle.conditions, r.sim.time);
        const direction = Math.abs(force) < 12 ? 'still' : force < 0 ? 'left' : 'right';
        wind.current.dataset.direction = direction;
        wind.current.dataset.strength = String(Math.min(3, Math.ceil(Math.abs(force) / 85)));
        const label = direction === 'still' ? 'Still air' : `Wind ${direction === 'left' ? '←' : '→'}`;
        if (wind.current.firstChild!.textContent !== label) wind.current.firstChild!.textContent = label;
      }
      propsRef.current.onFrame?.();
    };
    runner.current = r;
    propsRef.current.onRunner?.(r, tower);
    r.start();
    const detach = attachSlider(pad.current!, () => runner.current);
    redraw();
    return () => {
      detach();
      r.stop();
      runner.current = null;
      propsRef.current.onRunner?.(null, null);
    };
  }, [puzzle, props.session]);

  const r = runner.current;
  const a = r?.a ?? null;
  const quiet = decoyBell(puzzle);
  useEffect(() => {
    runner.current?.tower.setMark(hint >= 1 ? railX(puzzle.solution.endPct) : null);
  }, [hint, puzzle, r]);
  useEffect(() => {
    if (!a) return;
    const next = a.status === 'ready' || a.status === 'live' ? a.strikes.length : -1;
    const want = puzzle.goal[next]?.note;
    runner.current?.tower.setLabelState(puzzle.anchors.map((_, i) => {
      const s = a.strikes.find((x) => x.bell === i);
      if (s) return s.ok ? 'done' : 'bad';
      if (STORM_NOTES[i] === quiet) return 'quiet';
      return !puzzle.conditions && want === STORM_NOTES[i] ? 'next' : '';
    }));
  });

  const replay = () => { setSolve(null); runner.current?.reset(); };
  const [title, message] = a ? statusText(puzzle, a, intro) : ['', ''];
  const demo = r?.demoing ?? false;
  const startRight = puzzle.startPct < 50;
  const storm = !!puzzle.conditions;
  const chooseDirection = chooseSlideDirection(puzzle);
  const waiting = storm && a?.status === 'ready';
  const wait = (recipe: Recipe) => ticksForMs(recipe.waitMs ?? 0);
  const timingHint = `Hold for about ${((puzzle.solution.waitMs ?? 0) / 1000).toFixed(2)} s before sliding.`;
  const strokeHint = `Lift after about ${(puzzle.solution.ms / 1000).toFixed(2).replace(/0$/, '')} s.`;

  return (
    <div className={`bw-play${storm ? ' bw-storm-play' : ''}${a?.status === 'won' && !demo ? ' won' : ''}`}>
      <header className="bw-bar">
        <Link href={back} replace={props.replaceOnBack} onClick={props.onLeave} className="bw-back" aria-label="Back">‹</Link>
        <div className="bw-heading">{heading}</div>
        <GameHubLink compact onClick={props.onLeave} />
        <SoundButton compact={storm} />
        <button type="button" className="bw-btn" onClick={replay}>Reset</button>
      </header>
      <Phrase puzzle={puzzle} a={a} />
      <section className="bw-stage" aria-label="Bell tower">
        <svg ref={svg} role="img" />
        {storm && (
          <div ref={wind} className="bw-wind">
            <span>Still air</span>
            <span className="bw-wind-bars" aria-hidden="true"><i /><i /><i /></span>
          </div>
        )}
        {demo ? <div className="bw-tag">Demonstration</div> : quiet && <div className="bw-tag bw-quiet">Keep {quiet} quiet</div>}
        {props.overlay}
      </section>
      {props.info ?? (
        <div className="bw-info" aria-live="polite" aria-atomic="true">
          <h2>{demo ? 'Watch the swing' : waiting ? (r?.holding ? 'Choose when to slide' : 'Hold to start the swing') : title}</h2>
          <p>{demo
            ? (storm ? timingHint : `${describeDistance(puzzle)} Lift after ${(puzzle.solution.ms / 1000).toFixed(1)} s.`)
            : waiting ? (r?.holding ? 'Watch the ball and the wind, then slide and lift.' : chooseDirection ? 'Hold the handle, then choose which way to slide.' : 'Press and hold the handle. Slide once to ring the phrase.') : message}</p>
          {!demo && a?.status === 'missed' && props.coach && <p className="bw-coach">{props.coach}</p>}
          {solve && a?.status === 'won' && props.solvedActions && <div className="bw-row">{props.solvedActions(solve, replay)}</div>}
        </div>
      )}
      <section className="bw-dock">
        <div className="bw-foot">
          <label id="bw-padlabel">{chooseDirection ? 'Hold, then slide either way' : `${storm ? 'Hold, then slide' : 'Drag'} ${startRight ? 'right' : 'left'}${storm ? '' : ', then lift'}`}</label>
          <span className="bw-score">
            {props.aside}
            {r && r.n + (props.attemptOffset ?? 0) > 0 && `Attempt ${r.n + (props.attemptOffset ?? 0)}`}
            {storm && a && a.status !== 'ready' && !demo && ` · Held ${seconds(a.waitTicks).toFixed(2)} s`}
            {!storm && a?.status === 'won' && ` · ${seconds(a.solveTick!).toFixed(2)} s`}
          </span>
        </div>
        <div ref={pad} className="bw-pad" tabIndex={0} role="slider" aria-labelledby="bw-padlabel" aria-valuemin={0} aria-valuemax={100} aria-valuenow={puzzle.startPct}>
          <div className="bw-line">
            <span ref={knob} className="bw-knob" aria-hidden="true" style={{ left: `${puzzle.startPct}%` }}>{chooseDirection ? '↔' : startRight ? '›' : '‹'}</span>
          </div>
        </div>
        {hints && (
          <div className="bw-hints">
            {hint === 0 && <button type="button" className="bw-link" onClick={() => setHint(1)}>Hint</button>}
            {hint >= 1 && <span>{storm ? timingHint : describeDistance(puzzle)}</span>}
            {hint === 1 && <button type="button" className="bw-link" onClick={() => setHint(2)}>More</button>}
            {hint >= 2 && <span>{storm ? `${describeDistance(puzzle)} ${strokeHint}` : `Lift after about ${(puzzle.solution.ms / 1000).toFixed(1)} s.`}</span>}
            {hint >= 2 && (
              <button type="button" className="bw-link" disabled={demo} onClick={() => {
                wake();
                setHint(3);
                runner.current?.demonstrate(recipeInputs(puzzle, puzzle.solution), wait(puzzle.solution));
              }}>
                Show me
              </button>
            )}
            {storm && <StormKeyboard puzzle={puzzle} launch={(recipe) => runner.current?.launch(recipeInputs(puzzle, recipe), wait(recipe))} />}
          </div>
        )}
      </section>
    </div>
  );
}
