import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/figtree';
import { useSession } from '../../../web/src/api.ts';
import { HZ, SURFACES, type Vec } from '../../../shared/loveall/physics.ts';
import { LAG, MISSES, TOSS_TOP, TO_WIN, aimAt, arm, circle, newMatch, preview, serveBox, stand, step, swing, toss, windowOf, yours, type Match, type Seat, type Shot, type Swing, type Why } from '../../../shared/loveall/match.ts';
import { HEROES, PEOPLE, opponent, roster, type Character } from '../../../shared/loveall/people.ts';
import { KINDS, powerOf } from '../../../shared/loveall/powers.ts';
import { CUPS, INTRO, cupOf, sceneOf, type Line } from '../../../shared/loveall/story.ts';
import { reportPlay } from '../activity.ts';
import { GameHubLink } from '../GameHubLink.tsx';
import { enableOffline } from '../offline.ts';
import { SignInDialog } from '../SignIn.tsx';
import { draw, viewOf, type View } from './draw.ts';
import type { Extras, Mark, Pop } from './overlay.ts';
import type { View3D } from './view3d.ts';
import { flickOf, type Dot } from './gesture.ts';
import { isMuted, setMuted, sounds, unlock } from './sound.ts';
import { introSeen, noteIntro, notePlayed, played, readHero, readLadder, readRally, saveHero, saveLadder, saveRally } from './store.ts';
import { Story } from './Story.tsx';
import '../site.css';
import './loveall.css';

/** Thumbs need a little longer than rackets: the match runs slightly slower than life. */
const PACE = 0.8;
/** Steps of holding until you are fully ready, which narrows the circle. */
const READY = 60;
/** A swing this many steps early still counts; sooner than that only sets the aim. */
const SOON = 42;

interface Board {
  score: [number, number];
  server: Seat;
  shots: number;
  missed: number;
  second: boolean;
  ready: boolean;
  /** the stars, in tenths, and whether each is called up */
  star: [number, number];
  armed: [boolean, boolean];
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

const boardOf = (m: Match): Board => ({ score: [...m.score], server: m.server, shots: m.shots, missed: m.missed, second: m.second, ready: m.phase === 'ready' && m.server === 0, star: [Math.floor(m.star[0] * 10), Math.floor(m.star[1] * 10)], armed: [...m.armed] });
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

/** Bring whoever is chosen into view in the row of players. */
const show = (el: HTMLElement | null) => {
  const row = el?.parentElement;
  if (row) row.scrollLeft = el.offsetLeft - row.offsetLeft - (row.clientWidth - el.clientWidth) / 2;
};

/** Someone's picture, or their colour until it is ready. */
function Face({ c, src }: { c: Character; src?: string }) {
  return <i className="la-face" style={{ background: c.shirt }}>{src && <img src={src} alt="" />}</i>;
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
  const [screen, setScreen] = useState<'home' | 'story' | 'play' | 'over'>('home');
  const [story, setStory] = useState<{ lines: Line[]; title: string; then: () => void }>({ lines: [], title: '', then: () => {} });
  const [faces, setFaces] = useState<Record<string, string>>({});
  const [boom, setBoom] = useState<{ who: string; name: string; color: string; key: number } | null>(null);
  const [board, setBoard] = useState<Board>(() => boardOf(match.current));
  const [say, setSay] = useState<{ text: string; good: boolean } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [ladder, setLadder] = useState(readLadder);
  const [best, setBest] = useState(readRally);
  const [signIn, setSignIn] = useState(false);
  const [muted, setMutedState] = useState(isMuted);
  const [heroName, setHero] = useState(readHero);
  const cast = roster(ladder);
  const hero: Character = cast.find((c) => c.name === heroName) ?? HEROES[0];
  const heroRef = useRef(hero);
  heroRef.current = hero;
  const callUp = useCallback(() => {
    if (playing.current && arm(match.current)) {
      sounds.star();
      setBoard(boardOf(match.current));
    }
  }, []);

  const finish = useCallback(() => {
    const m = match.current;
    playing.current = false;
    const won = m.mode === 'match' && m.score[0] > m.score[1];
    const record = m.mode === 'rally' && m.shots > readRally();
    if (m.mode === 'rally') saveRally(m.shots);
    const first = won && rung.current === readLadder();
    if (won) saveLadder(rung.current + 1);
    setLadder(readLadder());
    setBest(readRally());
    setResult({ mode: m.mode, won, score: [...m.score], shots: m.shots, record, longest: m.longest, rung: rung.current });
    if (first) {
      setStory({ lines: sceneOf(rung.current, 'after'), title: '', then: () => setScreen('over') });
      setScreen('story');
    } else setScreen('over');
    if (m.mode === 'rally') reportPlay({ game: 'loveall', mode: 'rally', score: m.shots });
    else reportPlay({ game: 'loveall', mode: 'match', label: `vs ${m.them.name}`, score: won ? rung.current + 1 : null, result: won ? 'won' : 'lost' });
  }, []);

  const start = (mode: 'match' | 'rally', at = readLadder()) => {
    unlock();
    rung.current = at;
    match.current = newMatch({ mode, rung: at, you: heroRef.current });
    setBoom(null);
    playing.current = true;
    notePlayed();
    setSay(null);
    setBoard(boardOf(match.current));
    setScreen('play');
  };
  /** The next rival, with what they have to say first. */
  const meet = () => {
    unlock();
    const at = readLadder();
    const lines = [...(introSeen() ? [] : INTRO), ...sceneOf(at, 'before')];
    noteIntro();
    setStory({ lines, title: CUPS[cupOf(at)].name, then: () => start('match', at) });
    setScreen('story');
  };
  const quit = () => {
    playing.current = false;
    match.current = newMatch({ mode: 'rally', you: heroRef.current });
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
      .then(({ makeView }) => makeView(court.current!, el, heroRef.current.build))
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
    let boomUntil = 0;
    let won: Seat | null = null;

    // ---- the thumb ----
    const thumbScale = () => Math.max(0.8, Math.min(1.5, Math.min(view.w, view.h) / 390));
    let finger: number | null = null;
    let last = { x: 0, y: 0 };
    let dots: (Dot & { aim: { x: number; y: number } | null })[] = [];
    let mine = false;
    let typing = false;
    /** how long you have been set for this ball, 0 to 1 */
    let ready = 0;
    /** the target just hit at, shown until the ball comes down */
    let sent: Extras['sent'] = null;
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
    const place = (m: Match, shot: Shot = 'steady', to = target(m)): Swing => ({ aim: 0, depth: 0.7, pace: 0.4, spin: 0, bend: 0, to: { ...to }, shot, ready });
    /** Letting go hits the target steadily. A flick on the way out picks a bolder shot, and doesn't disturb the aim. */
    const stroke = (m: Match): Swing => {
      const f = flickOf(dots, thumbScale());
      if (!f) return place(m);
      const to = { ...(dots[f.from].aim ?? target(m)) };
      if (f.quick && Math.abs(f.aim) > 0.22) to.x += f.aim * 4;
      // A short chop with no aiming first is a drop shot.
      if (f.quick && f.shot === 'slice' && f.depth < 0.4) to.y = 3.2;
      return place(m, f.shot, aimAt(m, to.x, to.y));
    };
    const dot = (e: { clientX: number; clientY: number; timeStamp: number }) => dots.push({ x: e.clientX, y: e.clientY, t: e.timeStamp, aim: aim && { ...aim } });
    const aiming = (m: Match) => yours(m) && m.contact === null && (m.phase !== 'rally' || !!m.plan);
    const hit = (s: Swing) => {
      const m = match.current;
      const late = m.phase === 'rally' && m.hitter === 1 && m.plan && m.contact === null && m.i > m.plan.i - LAG + windowOf(m);
      const r = circle(m, s.to!, s);
      if (swing(m, s)) {
        sent = { to: s.to!, r };
        stage.dataset.shot = s.shot;
        stage.dataset.sent = `${s.to!.x.toFixed(1)},${s.to!.y.toFixed(1)}`;
        return;
      }
      if (late) pops.push({ at: { ...m.players[0], z: 2 }, text: 'Too late', age: 0, color: '#ffd9c9' });
    };
    const down = (e: PointerEvent) => {
      if (!playing.current || finger !== null || (e.target as Element).closest('button')) return;
      finger = e.pointerId;
      last = { x: e.clientX, y: e.clientY };
      typing = false;
      dots = [];
      mine = yours(match.current);
      if (mine && match.current.phase === 'rally' && match.current.plan) target(match.current);
      dot(e);
      stage.setPointerCapture(e.pointerId);
      if (match.current.server === 0) toss(match.current);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      const m = match.current;
      if (yours(m)) {
        slide(e.clientX - last.x, last.y - e.clientY);
        dot(e);
        if (dots.length > 400) dots.splice(0, 200);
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
        dot(e);
        const s = stroke(m);
        if (left < (m.phase === 'toss' ? 30 : SOON)) hit(s);
        else if (m.phase === 'rally' && left < 95 && s.shot !== 'steady') pops.push({ at: { ...m.players[0], z: 2 }, text: 'Too soon, try again', age: 0, color: '#ffd9c9' });
        else if (m.phase === 'toss') pops.push({ at: { ...m.players[0], z: 2 }, text: 'Hold until the ring closes', age: 0, color: '#ffd9c9' });
      }
    };
    // ---- arrows move and aim, space swings ----
    const keys = new Set<string>();
    const keydown = (e: KeyboardEvent) => {
      if (playing.current && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const m = match.current;
        const pick = ({ 1: 'topspin', 2: 'power', 3: 'slice' } as Record<string, Shot>)[e.key];
        if (pick && yours(m) && m.contact === null && due(m) < SOON) return hit(place(m, pick));
        if (e.key === '4') return callUp();
      }
      if (!playing.current || (e.key !== ' ' && !e.key.startsWith('Arrow')) || (e.target as Element).closest?.('button')) return;
      e.preventDefault();
      typing = true;
      if (e.key !== ' ') return void keys.add(e.key);
      if (e.repeat) return;
      const m = match.current;
      if (m.server === 0 && toss(m)) return;
      if (yours(m) && m.contact === null && due(m) < SOON) hit(place(m));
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
      // A thumb resting from a drag starts afresh when the ball turns round.
      if (finger !== null && turn && !mine) dots = [];
      mine = turn;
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
        if (e.type === 'power') {
          const p = powerOf(e.seat === 0 ? m.you.power : m.them.power);
          sounds.power();
          navigator.vibrate?.([20, 30, 40]);
          setBoom({ who: e.seat === 0 ? m.you.name : m.them.name, name: p.name, color: p.color, key: now });
          boomUntil = now + 1100;
        } else if (e.type === 'hit') {
          const clean = e.timing === 'perfect' || e.timing === 'good';
          sounds.hit(e.kmh, e.seat === 1 || clean, e.shot === 'Slice' || e.shot === 'Drop shot', e.seat === 1);
          if (e.seat === 0) {
            navigator.vibrate?.(e.timing === 'perfect' ? 14 : 7);
            const p = m.players[0];
            const word = e.timing === 'perfect' ? 'Perfect' : e.timing === 'early' ? 'Early' : e.timing === 'late' ? 'Late' : e.stretched ? 'Stretched' : 'Good';
            pops.push({ at: { x: p.x, y: p.y, z: 2 }, text: `${word}, ${e.kmh} km/h`, age: 0, color: e.timing === 'perfect' ? '#e6f23c' : clean ? '#fff' : '#ffd9c9', big: e.timing === 'perfect' });
            if (!e.serve && !m.power && e.shot !== 'Flat') pops.push({ at: { x: p.x, y: p.y, z: 3.1 }, text: e.shot, age: 0, color: '#fff' });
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
      if (boomUntil && now > boomUntil) {
        boomUntil = 0;
        setBoom(null);
      }
      if (sayUntil && now > sayUntil) {
        sayUntil = 0;
        setSay(null);
      }
      // Teach one thing at a time, for the first few games only.
      const next =
        m.phase === 'pause' || played() > 4 ? ''
        : m.server === 0 && m.phase === 'ready' ? 'Hold to throw the ball up'
        : m.phase === 'toss' && m.server === 0 ? 'Slide to aim, let go as the ring closes'
        : m.rally > 4 && m.hitter === 1 ? m.star[0] >= 1 && !m.armed[0] ? 'Your star is full. Tap it!' : 'Flick up for power, down for slice'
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
        dots = [];
        owed = 0;
        shown = boardOf(seen);
        keys.clear();
      }
      if (playing.current || !calm.matches) for (owed += dt * PACE; owed >= 1 / HZ; owed -= 1 / HZ) tick(now);
      for (const p of [...pops, ...marks]) p.age += dt;
      pops = pops.filter((p) => p.age < 1.1);
      marks = marks.filter((p) => p.age < 1.6);
      if (match.current.phase !== 'pause') won = null;
      const m = match.current;
      let help: Extras['aim'] = null;
      if (playing.current && aiming(m)) {
        const to = target(m);
        const key = `${to.x.toFixed(2)},${to.y.toFixed(2)},${m.phase === 'rally' ? m.plan!.i + ':' + m.plan!.ball.x.toFixed(2) : 's' + m.players[0].x.toFixed(1)}`;
        if (key !== path.key) path = { key, at: preview(m, to) };
        help = { to, path: path.at, held: finger !== null || keys.size > 0, r: circle(m, to, { ready }), hard: circle(m, to, { shot: 'power', ready }), left: due(m) };
        sent = null;
      }
      const extras = { aim: help, sent, pops, marks, help: playing.current, dt: playing.current || !calm.matches ? dt * PACE : 0 };
      held += extras.dt;
      if (deep) {
        // Behind the menu, half the frames are plenty.
        if (playing.current || (odd = !odd)) {
          const able = deep.draw(match.current, { ...extras, dt: held, mood: cupOf(rung.current), won, real: playing.current ? dt : 0 });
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
        stage.dataset.star = m.star[0].toFixed(2);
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
  }, [finish, callUp]);

  // Everyone has their picture taken once, after the court is up.
  useEffect(() => {
    let off = false;
    const wait = setTimeout(() => {
      void import('./portraits.ts')
        .then(({ takePortraits }) => takePortraits([...HEROES, ...PEOPLE], (name, url) => !off && setFaces((f) => ({ ...f, [name]: url }))))
        .catch(() => {});
    }, 300);
    return () => {
      off = true;
      clearTimeout(wait);
    };
  }, []);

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
                <i className={`la-theirs${board.armed[1] ? ' la-armed' : ''}`} style={{ '--full': board.star[1] / 10 } as React.CSSProperties} aria-hidden="true" />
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
          {boom && (
            <p key={boom.key} className="la-boom" style={{ '--glow': boom.color } as React.CSSProperties} role="status">
              {faces[boom.who] && <img src={faces[boom.who]} alt="" />}
              <strong>{boom.name}</strong>
            </p>
          )}
          {match.current.mode === 'match' && (
            <button
              className={`la-star${board.armed[0] ? ' la-armed' : ''}`}
              disabled={board.star[0] < 10 || board.armed[0]}
              style={{ '--full': board.star[0] / 10, '--glow': powerOf(match.current.you.power).color } as React.CSSProperties}
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={callUp}
              onClick={callUp}
              aria-label={board.armed[0] ? 'Power shot ready' : board.star[0] >= 10 ? 'Use your power shot' : `Star ${board.star[0] * 10}% full`}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8l3.1 6.5 7.1.9-5.2 4.9 1.3 7-6.3-3.4-6.3 3.4 1.3-7L1.8 9.2l7.1-.9z" /></svg>
            </button>
          )}
        </>
      )}
      {screen === 'story' && <Story lines={story.lines} title={story.title} you={hero} faces={faces} onDone={story.then} />}
      {(screen === 'home' || screen === 'over') && (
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
              <p className="la-lede">The Professor has stolen the Golden Ball. Win three cups to get it back.</p>
            </>
          ) : (
            <div role="status" className="la-result">
              <h1>{result.mode === 'rally' ? (result.record ? 'New best!' : 'Good rally') : !result.won ? `${beat!.name} wins` : result.rung % 3 === 2 ? `${CUPS[cupOf(result.rung)].name} won!` : 'Game, you!'}</h1>
              <p className="la-big">{result.mode === 'rally' ? result.shots : `${result.score[0]}–${result.score[1]}`}</p>
              <p className="la-lede">
                {result.mode === 'rally'
                  ? `${result.shots === 1 ? 'shot' : 'shots'} landed. Your best is ${best}.`
                  : result.won
                    ? result.rung < PEOPLE.length && result.rung === ladder - 1 ? `${beat!.name} joins your side. You can play as them now.` : `Longest rally: ${result.longest} shots.`
                    : beat!.tip}
              </p>
            </div>
          )}

          <section className="la-next" style={{ '--shirt': next.shirt } as React.CSSProperties}>
            <p className="la-cup">{CUPS[cupOf(ladder)].name}, match {(ladder % 3) + 1} of 3</p>
            <div className="la-rival">
              <div>
                <h2>{next.name}</h2>
                <p>{next.habit}</p>
              </div>
              <Face c={next} src={faces[next.name]} />
            </div>
            <p className="la-note"><strong>{powerOf(next.power).name}.</strong> {powerOf(next.power).about}</p>
            <p className="la-note">{SURFACES[next.surface].name}. First to {TO_WIN}, by two.</p>
            <button ref={primary} className="la-go" onClick={() => (result?.mode === 'match' && !result.won ? start('match') : meet())}>
              {result?.mode === 'match' && !result.won && result.rung === ladder ? 'Rematch' : 'Play match'}
            </button>
          </section>
          <fieldset className="la-cast">
            <legend>Play as</legend>
            <div>
              {cast.map((c) => (
                <label key={c.name} ref={c.name === hero.name ? show : undefined}>
                  <input type="radio" name="hero" checked={hero.name === c.name} onChange={() => { setHero(c.name); saveHero(c.name); }} />
                  <Face c={c} src={faces[c.name]} />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
            <p className="la-note"><strong>{hero.kind}.</strong> {KINDS[hero.kind].about}</p>
            <p className="la-note"><strong>{powerOf(hero.power).name}.</strong> {powerOf(hero.power).about}</p>
          </fieldset>
          <button className="la-second" onClick={() => start('rally')}>
            <span>Long rally</span>
            <small>{best ? `Your best: ${best}` : 'How many can you land?'}</small>
          </button>

          <section>
            <h2>Your racket</h2>
            <dl className="la-how">
              <div><dt>Hold and slide</dt><dd>Moves the target: sideways for direction, up for deep, down for short.</dd></div>
              <div><dt>Let go as the ring closes</dt><dd>A steady shot. On time lands in the middle of the circle, early or late towards its edge. Red is out.</dd></div>
              <div><dt>Flick up as you let go</dt><dd>Power. Faster, but it can stray as far as the dashed circle.</dd></div>
              <div><dt>Pull back, then flick up</dt><dd>Topspin. It dips in, kicks up, and strays least.</dd></div>
              <div><dt>Flick down</dt><dd>Slice, low and slow. A quick short one is a drop shot.</dd></div>
              <div><dt>Tap the star when it is full</dt><dd>You dash to the next ball and hit your power shot. Good timing fills it faster.</dd></div>
              <div><dt>Aim over someone at the net</dt><dd>It goes up as a lob.</dd></div>
              <div><dt>Drag after you hit</dt><dd>Move. Go up to the net to volley.</dd></div>
            </dl>
            <p className="la-note">Stretching, fast balls and awkward heights widen the circle, so make your opponent play from there.</p>
            <p className="la-note">Watch the ball’s tail: orange is topspin and kicks up, blue is slice and stays low.</p>
          </section>

          <section>
            <h2>{season ? `The cups, round ${season + 1}` : 'The cups'}</h2>
            <ol className="la-ladder">
              {PEOPLE.map((p, i) => {
                const at = season * PEOPLE.length + i;
                const state = at < ladder ? 'Beaten' : at === ladder ? 'Next' : '';
                return (
                  <li key={p.name} className={at > ladder ? 'la-locked' : ''}>
                    {i % 3 === 0 && <h3>{CUPS[i / 3].name}<small>{CUPS[i / 3].about}</small></h3>}
                    <Face c={p} src={faces[p.name]} />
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
