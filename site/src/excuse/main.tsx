import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/figtree';
import { getSession, useSession } from '../../../web/src/api.ts';
import { CHARACTERS, H, HZ, LIVES, SPEED, W, aim, newRun, pack, step, type Run, type Station } from '../../../shared/excuse.ts';
import { reportPlay } from '../activity.ts';
import { HighScoresLink } from '../HighScoresLink.tsx';
import { GameHubLink } from '../GameHubLink.tsx';
import { enableOffline } from '../offline.ts';
import { SignInDialog } from '../SignIn.tsx';
import { draw, type Pop } from './draw.ts';
import { REACH, Stick } from './stick.ts';
import { isMuted, setMuted, sounds, unlock } from './sound.ts';
import '../site.css';
import './excuse.css';

const BEST = 'excuse.best';
const readBest = () => {
  try {
    return Number(localStorage.getItem(BEST)) || 0;
  } catch {
    return 0;
  }
};
const EMPTY: Station = { friends: [], best: [], stopped: 0 };
const auth = (): Record<string, string> => {
  const s = getSession();
  return s ? { authorization: `Bearer ${s.token}` } : {};
};

interface Outcome {
  two: boolean;
  score: number;
  title: string;
  why: string;
}

function outcome(run: Run, record: boolean): Outcome {
  const by = run.over!.by;
  const why = by.kind !== 'you'
      ? `${by.name} bumped you.`
      : run.two
        ? `${by.name}’s walk from crossing ${by.crossing} got in the way.`
        : `You bumped into yourself, from crossing ${by.crossing}.`;
  const title = run.two ? `Player ${2 - run.seat} wins` : record ? 'New best!' : 'Excuse me!';
  return { two: run.two, score: run.score, title, why };
}

function App() {
  const session = useSession();
  const canvas = useRef<HTMLCanvasElement>(null);
  const run = useRef<Run>(null as unknown as Run);
  run.current ??= newRun();
  const playing = useRef(false);
  const padRef = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const [screen, setScreen] = useState<'home' | 'play' | 'over'>('home');
  const [result, setResult] = useState<Outcome | null>(null);
  const [best, setBest] = useState(readBest);
  const [station, setStation] = useState<Station>(EMPTY);
  const [signIn, setSignIn] = useState(false);
  const [muted, setMutedState] = useState(isMuted);

  const load = useCallback(async () => {
    if (!getSession()) return setStation(EMPTY);
    try {
      const res = await fetch('/excuse/api/station', { headers: auth() });
      if (!res.ok) return;
      const s = (await res.json()) as Station;
      setStation(s);
      // The menu's backdrop shows who is in the station.
      if (!playing.current && !run.current.over) run.current = newRun({ friends: s.friends });
    } catch {
      /* offline: the station's regulars are always there */
    }
  }, []);
  useEffect(() => void load(), [load, session]);

  const finish = useCallback(async () => {
    const r = run.current;
    playing.current = false;
    const record = !r.two && r.score > readBest();
    if (record) {
      try {
        localStorage.setItem(BEST, String(r.score));
      } catch {
        /* private mode */
      }
      setBest(r.score);
    }
    setResult(outcome(r, record));
    setScreen('over');
    reportPlay({ game: 'excuse', mode: r.two ? 'together' : 'solo', score: r.score });
    if (!getSession()) return;
    const by = r.over?.by;
    // Two-player walks may be someone else's, so only solo walks are shared.
    await fetch('/excuse/api/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...auth() },
      body: JSON.stringify({ walk: !r.two && r.lastWalk ? pack(r.lastWalk) : null, stoppedBy: by?.userId ?? null }),
    }).catch(() => {});
    void load();
  }, [load]);

  const start = (two: boolean) => {
    unlock();
    run.current = newRun({ two, friends: station.friends });
    playing.current = true;
    setScreen('play');
  };

  useEffect(() => {
    if (screen === 'over') primary.current?.focus({ preventScroll: true });
  }, [screen]);

  // The loop: fixed 60 Hz steps, drawn once per frame.
  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext('2d')!;
    let scale = 1;
    const size = () => {
      const dpr = Math.min(3, devicePixelRatio || 1);
      const { width } = el.getBoundingClientRect();
      el.width = Math.round(width * dpr);
      el.height = Math.round((width * dpr * H) / W);
      scale = el.width / W;
    };
    size();
    const watch = new ResizeObserver(size);
    watch.observe(el);

    const stick = new Stick();
    const thumb = { x: 0, y: 0 };
    const keys = new Set<string>();
    const stage = el.parentElement!;
    const live = () => playing.current && !run.current.over;
    /** On a phone the stick stays in the strip below the station and only its knob moves. With a mouse it shows where you press. */
    const showStick = () => {
      const pad = padRef.current;
      if (!pad) return;
      pad.classList.toggle('ex-held', stick.id !== null);
      if (stick.id === null) return pad.removeAttribute('style');
      pad.style.setProperty('--dx', `${stick.vx * REACH}px`);
      pad.style.setProperty('--dy', `${stick.vy * REACH}px`);
    };
    const halt = () => {
      run.current.tx = run.current.x;
      run.current.ty = run.current.y;
    };
    const letGo = () => {
      stick.release();
      showStick();
    };
    const down = (e: PointerEvent) => {
      if (!live() || stick.id !== null) return;
      [thumb.x, thumb.y] = [e.clientX, e.clientY];
      stick.press(e.pointerId, e.clientX, e.clientY);
      stage.setPointerCapture(e.pointerId);
      padRef.current?.style.setProperty('--x', `${e.clientX}px`);
      padRef.current?.style.setProperty('--y', `${e.clientY}px`);
      showStick();
    };
    const move = (e: PointerEvent) => {
      if (stick.id !== e.pointerId) return;
      [thumb.x, thumb.y] = [e.clientX, e.clientY];
      stick.move(e.clientX, e.clientY);
      showStick();
    };
    const up = (e: PointerEvent) => {
      if (stick.id !== e.pointerId) return;
      letGo();
      halt();
    };
    const keydown = (e: KeyboardEvent) => {
      if (!live() || !e.key.startsWith('Arrow')) return;
      keys.add(e.key);
      e.preventDefault();
    };
    const keyup = (e: KeyboardEvent) => {
      if (keys.delete(e.key) && live()) aim(run.current, run.current.x, run.current.y);
    };
    stage.addEventListener('pointerdown', down);
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);

    let last = performance.now();
    let owed = 0;
    let overAge = 0;
    let pops: Pop[] = [];
    let seen = run.current;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const tick = () => {
      const r = run.current;
      if (!playing.current) {
        // Behind the menu the crowd just keeps walking.
        if (!r.over && !calm.matches) step(r);
        return;
      }
      if (keys.size) {
        const kx = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
        const ky = Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'));
        if (kx || ky) aim(r, r.x + kx * 20, r.y + ky * 20);
      }
      const pace = SPEED / HZ;
      if (stick.vx || stick.vy) aim(r, r.x + stick.vx * pace, r.y + stick.vy * pace);
      else if (stick.id !== null && !keys.size) halt();
      for (const e of step(r)) {
        if (e.type === 'phew') {
          pops.push({ x: e.x, y: e.y - 22, text: 'Phew!', age: 0 });
          sounds.phew();
        } else if (e.type === 'crossed') {
          pops.push({ x: r.x, y: r.up ? 522 : 118, text: String(e.score), age: 0, big: true });
          sounds.crossed(e.score);
          // Alone, the stick re-centres under the thumb, ready to head back. With two, the phone changes hands.
          if (r.two) letGo();
          else if (stick.id !== null) {
            stick.center(thumb.x, thumb.y);
            showStick();
          }
          keys.clear();
        } else if (e.type === 'bump') {
          // Lift and press again: a thumb still pushing shouldn't walk you straight into the next one.
          pops.push({ x: e.x, y: e.y, text: 'Excuse me!', age: 0, bump: true });
          letGo();
          keys.clear();
          sounds.bump();
          navigator.vibrate?.(60);
        } else {
          letGo();
          sounds.bump();
          navigator.vibrate?.(90);
        }
      }
    };
    let frame = requestAnimationFrame(function loop(now) {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (seen !== run.current) {
        seen = run.current;
        pops = [];
        overAge = 0;
        letGo();
        keys.clear();
      }
      for (owed += dt; owed >= 1 / HZ; owed -= 1 / HZ) tick();
      for (const p of pops) p.age += dt;
      pops = pops.filter((p) => p.age < 0.9);
      if (playing.current && run.current.over && (overAge += dt) > 0.9) void finish();
      draw(g, scale, run.current, pops, overAge, now / 1000, playing.current || !!run.current.over);
      frame = requestAnimationFrame(loop);
    });
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      stage.removeEventListener('pointercancel', up);
    };
  }, [finish]);

  return (
    <div className="ex-stage">
      <canvas ref={canvas} role="img" aria-label="A station hall seen from above, with people walking across" />
      {screen === 'play' && (
        <div ref={padRef} className="ex-pad" aria-hidden="true">
          <i />
        </div>
      )}
      {screen !== 'play' && (
        <main className="ex-card">
          <div className="ex-top">
            <GameHubLink />
            <button
              className="ex-quiet"
              aria-pressed={!muted}
              onClick={() => {
                setMuted(!muted);
                setMutedState(!muted);
              }}
            >
              {muted ? 'Sound off' : 'Sound on'}
            </button>
          </div>

          {screen === 'home' || !result ? (
            <>
              <h1>Excuse Me</h1>
              <p className="ex-lede">Cross to the open gate without bumping into anyone. Every walk you finish joins the crowd.</p>
              <p>Take as long as you like. You have {LIVES} lives, and a bump costs one.</p>
              {best > 0 && <p className="ex-best">Your best: {best}</p>}
            </>
          ) : (
            <div role="status" className="ex-result">
              <h1>{result.title}</h1>
              <p className="ex-score">{result.score}</p>
              <p className="ex-lede">{result.why}</p>
              {!result.two && <p className="ex-best">Your best: {best}</p>}
            </div>
          )}

          <div className="ex-actions">
            <button ref={primary} className="ex-go" onClick={() => start(!!result?.two)}>
              {result ? (result.two ? 'Rematch' : 'Go again') : 'Play'}
            </button>
            <button className="ex-second" onClick={() => start(!result?.two)}>
              {result?.two ? 'Play solo' : '2 players, one phone'}
            </button>
          </div>

          {session ? (
            <>
              {station.best.length > 0 && (
                <section>
                  <h2>Best crossings</h2>
                  <ol className="ex-board">
                    {station.best.map((b) => (
                      <li key={b.userId}>
                        <span>{b.userId === session.user.id ? 'You' : b.name}</span>
                        <strong>{b.score}</strong>
                      </li>
                    ))}
                  </ol>
                  <p className="ex-more"><a href="/scores/#excuse">High scores for every game</a></p>
                </section>
              )}
              {station.stopped > 0 && (
                <p className="ex-note">
                  Your walks have stopped friends {station.stopped} {station.stopped === 1 ? 'time' : 'times'}.
                </p>
              )}
            </>
          ) : (
            <p className="ex-note">
              <button className="ex-link" onClick={() => setSignIn(true)}>Sign in</button> to meet your friends’ walks in the station.
            </p>
          )}

          {screen === 'home' && (
            <section>
              <h2>Who you might meet</h2>
              <ul className="ex-people">
                {station.friends.map((f) => (
                  <li key={f.userId}>
                    <strong>{f.name}</strong>
                    <span>The walk from their last run.</span>
                  </li>
                ))}
                {CHARACTERS.map((c) => (
                  <li key={c.name}>
                    <strong>{c.name}</strong>
                    <span>{c.habit}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </main>
      )}
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </div>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(<App />);
