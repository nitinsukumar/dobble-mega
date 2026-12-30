import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/figtree';
import { useSession } from '../../../web/src/api.ts';
import { HZ, SURFACES, type Vec } from '../../../shared/loveall/physics.ts';
import { LAG, MISSES, TOSS_TOP, TO_WIN, aimAt, circle, newMatch, preview, serveBox, stand, step, swing, toss, windowOf, yours, type Match, type Seat, type Shot, type Swing, type Why } from '../../../shared/loveall/match.ts';
import { PEOPLE, opponent } from '../../../shared/loveall/people.ts';
import { reportPlay } from '../activity.ts';
import { GameHubLink } from '../GameHubLink.tsx';
import { enableOffline } from '../offline.ts';
import { SignInDialog } from '../SignIn.tsx';
import { draw, viewOf, type View } from './draw.ts';
import type { Extras, Mark, Pop } from './overlay.ts';
import type { View3D } from './view3d.ts';
import { isMuted, setMuted, sounds, unlock } from './sound.ts';
import { notePlayed, played, readLadder, readRally, readSlow, readYou, saveLadder, saveRally, saveSlow, saveYou } from './store.ts';
import '../site.css';
import './loveall.css';

/** Thumbs need a little longer than rackets: the match runs slightly slower than life. */
const PACE = 0.8;
/** While you aim, time slows just enough to give you this many seconds, but never below SLOW. Then it runs on, so the last part of the ball's flight always has the same rhythm. */
const THINK = 2;
const SLOW = 0.26;
const RESUME = 40;
/** Steps of holding until you are fully ready, which narrows the circle. */
const READY = 60;
const SHOTS: { id: Shot; name: string; about: string }[] = [
  { id: 'topspin', name: 'Topspin', about: 'safe' },
  { id: 'power', name: 'Power', about: 'fast, risky' },
  { id: 'slice', name: 'Slice', about: 'low, slow' },
];

interface Board {
  score: [number, number];
  server: Seat;
  shots: number;
  missed: number;
  second: boolean;
  ready: boolean;
}
interface Result {
  mode: 'match' | 'rally';
  won: boolean;
  score: [number, number];
  shots: number;
  record: boolean;
  longest: number;
  rung: number;
}

const boardOf = (m: Match): Board => ({ score: [...m.score], server: m.server, shots: m.shots, missed: m.missed, second: m.second, ready: m.phase === 'ready' && m.server === 0 });
const same = (a: Board, b: Board) => JSON.stringify(a) === JSON.stringify(b);

function call(why: Why, winner: Seat, serving: boolean): string {
  const you = winner === 0;
  switch (why) {
    case 'ace': return you ? 'Ace!' : 'Ace';
    case 'winner': return you ? 'Winner!' : 'Too good';
    case 'double': return 'Double fault';
    case 'net': return 'Net';
    case 'wide': return 'Out, wide';
    case 'long': return serving ? 'Out' : 'Out, long';
    case 'missed': return 'Missed it';
    default: return 'Out';
  }
}

function App() {
  const session = useSession();
  const canvas = useRef<HTMLCanvasElement>(null);
  const court = useRef<HTMLCanvasElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const match = useRef<Match>(null as unknown as Match);
  match.current ??= newMatch({ mode: 'rally' });
  const playing = useRef(false);
  const rung = useRef(readLadder());
  const [screen, setScreen] = useState<'home' | 'play' | 'over'>('home');
  const [board, setBoard] = useState<Board>(() => boardOf(match.current));
  const [say, setSay] = useState<{ text: string; good: boolean } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [ladder, setLadder] = useState(readLadder);
  const [best, setBest] = useState(readRally);
  const [signIn, setSignIn] = useState(false);
  const [muted, setMutedState] = useState(isMuted);
  const [you, setYou] = useState(readYou);
  const youRef = useRef(you);
  youRef.current = you;
  const [shot, setShot] = useState<Shot>('topspin');
  const shotRef = useRef(shot);
  shotRef.current = shot;
  const [slow, setSlow] = useState(readSlow);
  const slowRef = useRef(slow);
  slowRef.current = slow;

  const finish = useCallback(() => {
    const m = match.current;
    playing.current = false;
    const won = m.mode === 'match' && m.score[0] > m.score[1];
    const record = m.mode === 'rally' && m.shots > readRally();
    if (m.mode === 'rally') saveRally(m.shots);
    if (won) saveLadder(rung.current + 1);
    setLadder(readLadder());
    setBest(readRally());
    setResult({ mode: m.mode, won, score: [...m.score], shots: m.shots, record, longest: m.longest, rung: rung.current });
    setScreen('over');
    if (m.mode === 'rally') reportPlay({ game: 'loveall', mode: 'rally', score: m.shots });
    else reportPlay({ game: 'loveall', mode: 'match', label: `vs ${m.them.name}`, score: won ? rung.current + 1 : null, result: won ? 'won' : 'lost' });
  }, []);

  const start = (mode: 'match' | 'rally', at = readLadder()) => {
    unlock();
    rung.current = at;
    match.current = newMatch({ mode, rung: at });
    playing.current = true;
    notePlayed();
    setSay(null);
    setBoard(boardOf(match.current));
    setScreen('play');
  };
  const quit = () => {
    playing.current = false;
    match.current = newMatch({ mode: 'rally' });
    setResult(null);
    setScreen('home');
  };

  useEffect(() => {
    if (screen === 'over') primary.current?.focus({ preventScroll: true });
  }, [screen]);

  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext('2d')!;
    const stage = el.parentElement!;
    let scale = 1;
    let view: View = viewOf(390, 844, 90, 60);
    let deep: View3D | null = null;
    let odd = false;
    let held = 0;
    let gone = false;
    const size = () => {
      scale = Math.min(3, devicePixelRatio || 1);
      const { width, height } = stage.getBoundingClientRect();
      deep?.size(width, height, scale);
      el.width = Math.round(width * scale);
      el.height = Math.round(height * scale);
      const short = height < 620;
      view = viewOf(width, height, short ? 72 : 96, short ? 20 : height * 0.09);
    };
    size();
    const watch = new ResizeObserver(size);
    watch.observe(stage);
    // The 3D court loads on its own, so the menu is there at once.
    void import('./view3d.ts')
      .then(({ makeView }) => makeView(court.current!, el, youRef.current))
      .then((view3d) => {
        if (gone) return view3d.dispose();
        deep = view3d;
        size();
        stage.dataset.view = '3d';
      })
      .catch(() => {
        stage.dataset.view = 'flat';
      });

    let pops: Pop[] = [];
    let marks: Mark[] = [];
    let shown = boardOf(match.current);
    let seen = match.current;
    let told = '';
    let sayUntil = 0;
    let won: Seat | null = null;

    // ---- the thumb ----
    const thumbScale = () => Math.max(0.8, Math.min(1.5, Math.min(view.w, view.h) / 390));
    let finger: number | null = null;
    let last = { x: 0, y: 0 };
    let typing = false;
    /** how long you have been set for this ball, 0 to 1 */
    let ready = 0;
    /** the target just hit at, shown until the ball comes down */
    let sent: Extras['sent'] = null;
    let rate = PACE;
    /** the slowed rate for this ball, once a thumb is down */
    let eased: number | null = null;
    // The target on the far court: it waits deep in the middle for each new ball, and a thumb slides it.
    let aim: { x: number; y: number } | null = null;
    let aimed: unknown = null;
    let path: { key: string; at: Vec[] } = { key: '', at: [] };
    const target = (m: Match) => {
      const serving = m.phase !== 'rally';
      const now = serving ? 'serve' + m.score + m.second : m.plan;
      if (!aim || aimed !== now) {
        aimed = now;
        ready = 0;
        aim = serving ? aimAt(m, serveBox(m).x, 5.2) : aimAt(m, 0, 8.6);
      }
      return aim;
    };
    const slide = (dx: number, dy: number) => {
      const m = match.current;
      if (m.contact !== null || (m.phase === 'rally' && !m.plan)) return;
      const t = target(m);
      const k = (m.phase === 'rally' ? 1 : 0.55) / thumbScale();
      aim = aimAt(m, t.x + dx * 0.042 * k, t.y + dy * 0.062 * k);
    };
    /** steps until the best moment to let go */
    const due = (m: Match) => (m.phase === 'rally' ? (m.plan ? m.plan.i - LAG - m.i : Infinity) : m.phase === 'toss' ? TOSS_TOP - LAG - m.t : Infinity);
    const place = (m: Match): Swing => ({ aim: 0, depth: 0.7, pace: 0.4, spin: 0, bend: 0, to: { ...target(m) }, shot: shotRef.current, ready });
    const aiming = (m: Match) => yours(m) && m.contact === null && (m.phase !== 'rally' || !!m.plan);
    const hit = (s: Swing) => {
      const m = match.current;
      const late = m.phase === 'rally' && m.hitter === 1 && m.plan && m.contact === null && m.i > m.plan.i - LAG + windowOf(m);
      const r = circle(m, s.to!, s);
      if (swing(m, s)) return void (sent = { to: s.to!, r });
      if (late) pops.push({ at: { ...m.players[0], z: 2 }, text: 'Too late', age: 0, color: '#ffd9c9' });
    };
    const down = (e: PointerEvent) => {
      if (!playing.current || finger !== null || (e.target as Element).closest('button')) return;
      finger = e.pointerId;
      last = { x: e.clientX, y: e.clientY };
      typing = false;
      stage.setPointerCapture(e.pointerId);
      if (match.current.server === 0) toss(match.current);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      const m = match.current;
      if (yours(m)) {
        slide(e.clientX - last.x, last.y - e.clientY);
      } else {
        const k = 0.045 / thumbScale();
        stand(m, (e.clientX - last.x) * k, (last.y - e.clientY) * k);
      }
      last = { x: e.clientX, y: e.clientY };
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      finger = null;
      const m = match.current;
      const left = due(m);
      if (playing.current && yours(m) && e.type === 'pointerup' && m.contact === null) {
        // Letting go long before the ball arrives only sets the aim.
        if (left < (m.phase === 'toss' ? 30 : RESUME)) hit(place(m));
        else if (m.phase === 'toss') pops.push({ at: { ...m.players[0], z: 2 }, text: 'Hold until the ring closes', age: 0, color: '#ffd9c9' });
      }
    };
    // ---- arrows move and aim, space swings ----
    const keys = new Set<string>();
    const keydown = (e: KeyboardEvent) => {
      const pick = playing.current && !e.metaKey && !e.ctrlKey && !e.altKey ? SHOTS[Number(e.key) - 1] : undefined;
      if (pick) return setShot(pick.id);
      if (!playing.current || (e.key !== ' ' && !e.key.startsWith('Arrow')) || (e.target as Element).closest?.('button')) return;
      e.preventDefault();
      typing = true;
      if (e.key !== ' ') return void keys.add(e.key);
      if (e.repeat) return;
      const m = match.current;
      if (m.server === 0 && toss(m)) return;
      if (yours(m) && m.contact === null && due(m) < RESUME) hit(place(m));
    };
    const keyup = (e: KeyboardEvent) => keys.delete(e.key);
    stage.addEventListener('pointerdown', down);
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);

    const tick = (now: number) => {
      const m = match.current;
      if (!playing.current) {
        // Behind the menu, two steady players knock up.
        if (m.phase === 'rally' && m.hitter === 1 && m.plan && m.i === m.plan.i - LAG) swing(m, { aim: -m.plan.ball.x * 0.12, depth: 0.7, pace: 0.25, spin: 0.2, bend: 0 });
        if (m.phase === 'over') match.current = newMatch({ mode: 'rally' });
        step(m);
        return;
      }
      const turn = yours(m);
      if (finger !== null) {
        if (m.server === 0 && m.phase === 'ready') toss(m);
        // Nobody misses for holding on: the swing comes, late.
        if (m.phase === 'rally' && turn && m.contact === null && due(m) <= -windowOf(m)) hit(place(m));
      }
      if (aiming(m)) {
        target(m);
        if (finger !== null || typing) ready = Math.min(1, ready + 1 / READY);
      }
      if (keys.size) {
        const x = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
        const y = Number(keys.has('ArrowUp')) - Number(keys.has('ArrowDown'));
        if (turn) slide(x * 2.2, y * 1.8);
        else stand(m, x * 0.05, y * 0.05);
      }

      for (const e of step(m)) {
        if (e.type === 'hit') {
          const clean = e.timing === 'perfect' || e.timing === 'good';
          sounds.hit(e.kmh, e.seat === 1 || clean, e.shot === 'Slice' || e.shot === 'Drop shot', e.seat === 1);
          if (e.seat === 0) {
            navigator.vibrate?.(e.timing === 'perfect' ? 14 : 7);
            const p = m.players[0];
            const word = e.timing === 'perfect' ? 'Perfect' : e.timing === 'early' ? 'Early' : e.timing === 'late' ? 'Late' : e.stretched ? 'Stretched' : 'Good';
            pops.push({ at: { x: p.x, y: p.y, z: 2 }, text: `${word}, ${e.kmh} km/h`, age: 0, color: e.timing === 'perfect' ? '#e6f23c' : clean ? '#fff' : '#ffd9c9', big: e.timing === 'perfect' });
            if (!e.serve && e.shot !== 'Flat') pops.push({ at: { x: p.x, y: p.y, z: 3.1 }, text: e.shot, age: 0, color: '#fff' });
          }
        } else if (e.type === 'bounce') {
          sounds.bounce();
          if (e.first) marks.push({ at: e.at, age: 0 });
        } else if (e.type === 'net') sounds.net();
        else if (e.type === 'fault') {
          setSay({ text: m.server === 0 ? 'Fault. Second serve' : 'Fault', good: m.server === 1 });
          sayUntil = now + 1200;
        } else if (e.type === 'point') {
          won = e.winner;
          setSay({ text: call(e.why, e.winner, m.serving), good: e.winner === 0 });
          sayUntil = now + 1700;
          if (e.winner === 0) sounds.won();
          else sounds.lost();
        } else if (e.type === 'over') {
          sounds.over(e.winner === 0 && m.mode === 'match');
          finish();
          return;
        }
      }
      const b = boardOf(m);
      if (!same(b, shown)) setBoard((shown = b));
      if (sayUntil && now > sayUntil) {
        sayUntil = 0;
        setSay(null);
      }
      // Teach one thing at a time, for the first few games only.
      const next =
        m.phase === 'pause' || played() > 4 ? ''
        : m.server === 0 && m.phase === 'ready' ? 'Hold to throw the ball up'
        : m.phase === 'toss' && m.server === 0 ? 'Slide to aim, let go as the ring closes'
        : m.rally > 4 && m.hitter === 1 ? 'Red is out. Power widens the circle'
        : m.phase === 'rally' && m.hitter === 1 ? 'Slide to aim, let go as the ring closes'
        : m.phase === 'rally' && m.rally > 1 ? 'Drag to choose where you stand'
        : '';
      if (next !== told) setHint((told = next) || null);
    };

    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let before = performance.now();
    let owed = 0;
    let frame = requestAnimationFrame(function loop(now) {
      const dt = Math.min(0.1, (now - before) / 1000);
      before = now;
      if (seen !== match.current) {
        seen = match.current;
        pops = [];
        marks = [];
        finger = null;
        sent = null;
        rate = PACE;
        owed = 0;
        shown = boardOf(seen);
        keys.clear();
      }
      const now0 = match.current;
      const hush = playing.current && slowRef.current && aiming(now0) && now0.phase !== 'ready' && (finger !== null || keys.size > 0) && due(now0) > RESUME;
      eased = hush ? (eased ?? Math.max(SLOW, Math.min(PACE, (due(now0) - RESUME) / HZ / THINK))) : null;
      rate += ((eased ?? PACE) - rate) * (1 - Math.exp(-dt * 16));
      if (playing.current || !calm.matches) for (owed += dt * rate; owed >= 1 / HZ; owed -= 1 / HZ) tick(now);
      for (const p of [...pops, ...marks]) p.age += dt;
      pops = pops.filter((p) => p.age < 1.1);
      marks = marks.filter((p) => p.age < 1.6);
      if (match.current.phase !== 'pause') won = null;
      const m = match.current;
      let help: Extras['aim'] = null;
      if (playing.current && aiming(m)) {
        const to = target(m);
        const key = `${shotRef.current}${to.x.toFixed(2)},${to.y.toFixed(2)},${m.phase === 'rally' ? m.plan!.i + ':' + m.plan!.ball.x.toFixed(2) : 's' + m.players[0].x.toFixed(1)}`;
        if (key !== path.key) path = { key, at: preview(m, to, shotRef.current) };
        help = { to, path: path.at, held: finger !== null || keys.size > 0, r: circle(m, to, { shot: shotRef.current, ready }), left: due(m) };
        sent = null;
      }
      const extras = { aim: help, sent, pops, marks, help: playing.current, dt: playing.current || !calm.matches ? dt * rate : 0 };
      held += extras.dt;
      if (deep) {
        // Behind the menu, half the frames are plenty.
        if (playing.current || (odd = !odd)) {
          const able = deep.draw(match.current, { ...extras, dt: held, you: youRef.current, won, real: playing.current ? dt : 0 });
          held = 0;
          if (!able) {
            deep.dispose();
            deep = null;
            court.current!.hidden = true;
            stage.dataset.view = 'flat';
          }
        }
      } else if (stage.dataset.view === 'flat') draw(g, scale, view, match.current, extras);
      // Something tests can watch without reading pixels.
      if (playing.current) {
        const m = match.current;
        const left = m.phase === 'rally' && m.hitter === 1 && m.plan && m.contact === null ? m.plan.i - LAG - m.i : -999;
        stage.dataset.left = String(left);
        stage.dataset.aim = help ? `${help.to.x.toFixed(1)},${help.to.y.toFixed(1)}` : '';
        stage.dataset.circle = help ? help.r.toFixed(2) : '';
        stage.dataset.due = String(help ? help.left : -999);
        stage.dataset.rate = rate.toFixed(2);
        stage.dataset.phase = m.phase;
      }
      frame = requestAnimationFrame(loop);
    });
    return () => {
      gone = true;
      deep?.dispose();
      cancelAnimationFrame(frame);
      watch.disconnect();
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      stage.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
    };
  }, [finish]);

  const next = opponent(ladder);
  const them = match.current.them;
  const season = Math.floor(ladder / PEOPLE.length);
  const beat = result ? opponent(result.rung) : null;

  return (
    <div className="la-stage">
      <canvas ref={court} aria-hidden="true" />
      <canvas ref={canvas} role="img" aria-label="A tennis court seen from behind your player" />
      {screen === 'play' && (
        <>
          <header className="la-hud">
            <button className="la-quit" onClick={quit}>Quit</button>
            {match.current.mode === 'match' ? (
              <p className="la-score" aria-live="polite">
                <span className={board.server === 0 ? 'la-serving' : ''}>You</span>
                <strong>{board.score[0]}–{board.score[1]}</strong>
                <span className={board.server === 1 ? 'la-serving' : ''}>{them.name}</span>
              </p>
            ) : (
              <p className="la-score" aria-live="polite">
                <strong>{board.shots}</strong>
                <span>{MISSES - board.missed === 1 ? 'Last miss' : `${MISSES - board.missed} misses left`}</span>
              </p>
            )}
          </header>
          {say && <p role="status" className={`la-say${say.good ? ' la-good' : ''}`}>{say.text}</p>}
          {hint && !say && <p className="la-hint">{hint}</p>}
          <div className="la-shots" role="group" aria-label="Shot">
            {SHOTS.map((k) => (
              <button
                key={k.id}
                aria-pressed={shot === k.id}
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={() => setShot(k.id)}
                onClick={() => setShot(k.id)}
              >
                {k.name}
                <small>{k.about}</small>
              </button>
            ))}
          </div>
        </>
      )}
      {screen !== 'play' && (
        <main className="la-card">
          <div className="la-top">
            <GameHubLink />
            <button
              className="la-quiet"
              aria-pressed={!muted}
              onClick={() => {
                setMuted(!muted);
                setMutedState(!muted);
              }}
            >
              {muted ? 'Sound off' : 'Sound on'}
            </button>
          </div>

          {!result ? (
            <>
              <h1>Love All</h1>
              <p className="la-lede">Tennis with one thumb. Slide to aim, let go to hit.</p>
            </>
          ) : (
            <div role="status" className="la-result">
              <h1>{result.mode === 'rally' ? (result.record ? 'New best!' : 'Good rally') : result.won ? 'Game, you!' : `${beat!.name} wins`}</h1>
              <p className="la-big">{result.mode === 'rally' ? result.shots : `${result.score[0]}–${result.score[1]}`}</p>
              <p className="la-lede">
                {result.mode === 'rally'
                  ? `${result.shots === 1 ? 'shot' : 'shots'} landed. Your best is ${best}.`
                  : result.won
                    ? `Longest rally: ${result.longest} shots. Next up is ${next.name}.`
                    : beat!.tip}
              </p>
            </div>
          )}

          <section className="la-next" style={{ '--shirt': next.shirt } as React.CSSProperties}>
            <h2>{next.name}</h2>
            <p>{next.habit}</p>
            <p className="la-note">{SURFACES[next.surface].name}. First to {TO_WIN}, by two.</p>
            <button ref={primary} className="la-go" onClick={() => start('match')}>
              {result?.mode === 'match' && !result.won && result.rung === ladder ? 'Rematch' : 'Play match'}
            </button>
          </section>
          <button className="la-second" onClick={() => start('rally')}>
            <span>Long rally</span>
            <small>{best ? `Your best: ${best}` : 'How many can you land?'}</small>
          </button>

          <fieldset className="la-you">
            <legend>Your player</legend>
            {(['man', 'woman'] as const).map((b) => (
              <label key={b}>
                <input type="radio" name="you" checked={you === b} onChange={() => { setYou(b); saveYou(b); }} />
                <span>{b === 'man' ? 'Man' : 'Woman'}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="la-you">
            <legend>While you aim</legend>
            {[true, false].map((on) => (
              <label key={String(on)}>
                <input type="radio" name="slow" checked={slow === on} onChange={() => { setSlow(on); saveSlow(on); }} />
                <span>{on ? 'Time slows' : 'Real speed'}</span>
              </label>
            ))}
          </fieldset>

          <section>
            <h2>Your racket</h2>
            <dl className="la-how">
              <div><dt>Hold and slide</dt><dd>Moves the target: sideways for direction, up for deep, down for short. The longer you are set, the smaller its circle.</dd></div>
              <div><dt>Let go as the ring closes</dt><dd>On time lands in the middle of the circle. Early or late lands towards its edge.</dd></div>
              <div><dt>Red part of the circle</dt><dd>That much of it is out. Aim further in, or trust your timing.</dd></div>
              <div><dt>Topspin</dt><dd>The safe one. It dips in and kicks up.</dd></div>
              <div><dt>Power</dt><dd>Fast, but the circle is wide and the timing is tighter. Best on a ball at waist height.</dd></div>
              <div><dt>Slice</dt><dd>Low and slow. It buys you time to get back.</dd></div>
              <div><dt>Aim short</dt><dd>A drop shot, with topspin or slice.</dd></div>
              <div><dt>Aim over someone at the net</dt><dd>It goes up as a lob.</dd></div>
              <div><dt>Drag after you hit</dt><dd>Move. Go up to the net to volley.</dd></div>
            </dl>
            <p className="la-note">Stretching, fast balls and awkward heights widen the circle, so make your opponent play from there.</p>
            <p className="la-note">Watch the ball’s tail: orange is topspin and kicks up, blue is slice and stays low.</p>
          </section>

          <section>
            <h2>{season ? `The ladder, round ${season + 1}` : 'The ladder'}</h2>
            <ol className="la-ladder">
              {PEOPLE.map((p, i) => {
                const at = season * PEOPLE.length + i;
                const state = at < ladder ? 'Beaten' : at === ladder ? 'Next' : '';
                return (
                  <li key={p.name} className={at > ladder ? 'la-locked' : ''}>
                    <i style={{ background: p.shirt }} aria-hidden="true" />
                    <span>
                      <strong>{p.name}</strong>
                      <span>{p.habit}</span>
                    </span>
                    {at < ladder ? <button className="la-link" onClick={() => start('match', at)} aria-label={`Play ${p.name} again`}>Replay</button> : <em>{state}</em>}
                  </li>
                );
              })}
            </ol>
          </section>

          {session ? (
            <p className="la-note"><a href="/scores/#loveall">High scores</a></p>
          ) : (
            <p className="la-note">
              <button className="la-link" onClick={() => setSignIn(true)}>Sign in</button> to get on the high scores.
            </p>
          )}
        </main>
      )}
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </div>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(<App />);
