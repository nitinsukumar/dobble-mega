import { useCallback, useEffect, useRef, useState } from 'react';
import { CLUES, LIVES, answer, isOver, newRun, next, worth, type Run } from '../../../shared/badly/game.ts';
import type { Lang } from '../../../shared/badly/films.ts';
import { randomSeed, rng } from '../../../shared/rng.ts';
import { reportPlay } from '../activity.ts';
import { Screen } from './Screen.tsx';
import { sounds } from './sound.ts';
import { loadBest, loadSeen, markSeen, saveBest } from './store.ts';

/** How long the answer stays up. A miss stays longer, to read what it was. */
const RIGHT_MS = 1100;
const MISS_MS = 2400;

export interface SoloResult {
  run: Run;
  record: boolean;
}

export function Solo({ langs, onOver, onQuit }: { langs: Lang[]; onOver(r: SoloResult): void; onQuit(): void }) {
  const runRef = useRef<Run>(null as unknown as Run);
  runRef.current ??= newRun(langs, loadSeen(), rng(randomSeed()));
  const run = runRef.current;
  const [shown, setShown] = useState(1);
  const [done, setDone] = useState<{ picked: string | null; points: number } | null>(null);
  // Time already used on this question, not counting time with the page hidden.
  const used = useRef(0);
  const since = useRef(performance.now());
  const elapsed = () => used.current + performance.now() - since.current;
  const [into, setInto] = useState(0);
  const [hidden, setHidden] = useState(document.hidden);

  useEffect(() => {
    const change = () => {
      if (document.hidden) used.current = elapsed();
      else {
        since.current = performance.now();
        setInto(used.current % run.question.step);
      }
      setHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, [run]);

  const settle = useCallback(
    (picked: string | null) => {
      if (done) return;
      // The clue on screen sets the price, even if its timer ran a little late.
      const at = Math.min(elapsed(), run.question.step * shown - 1);
      const points = answer(run, picked, picked === null ? Infinity : at);
      markSeen(run.question.film.id);
      if (points) sounds.right(points);
      else {
        sounds.wrong();
        navigator.vibrate?.(80);
      }
      setDone({ picked, points });
    },
    [done, run, shown],
  );

  // The next clue, or time's up.
  useEffect(() => {
    if (done || hidden) return;
    const t = setTimeout(() => {
      if (shown >= CLUES) return settle(null);
      setInto(0);
      setShown(shown + 1);
      sounds.clue();
    }, Math.max(0, run.question.step * shown - elapsed()));
    return () => clearTimeout(t);
  }, [done, hidden, shown, run, settle, run.question]);

  const go = useCallback(() => {
    if (isOver(run)) {
      const record = run.score > loadBest();
      if (record) saveBest(run.score);
      reportPlay({ game: 'badly', mode: 'solo', score: run.score });
      return onOver({ run, record });
    }
    next(run);
    used.current = 0;
    since.current = performance.now();
    setInto(0);
    setShown(1);
    setDone(null);
  }, [run, onOver]);
  useEffect(() => {
    if (!done || hidden) return;
    const t = setTimeout(go, done.points ? RIGHT_MS : MISS_MS);
    return () => clearTimeout(t);
  }, [done, hidden, go]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const o = run.question.options[Number(e.key) - 1];
      if (o && !done) settle(o);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [run, done, settle]);

  const q = run.question;
  return (
    <main className="bp-play">
      <div className="bp-bar">
        <button className="bp-quiet" onClick={onQuit}>Quit</button>
        <p className="bp-score" aria-label={`Score ${run.score}`}>{run.score}</p>
        <p className="bp-lives" role="img" aria-label={`${run.lives} of ${LIVES} tickets left`}>
          {Array.from({ length: LIVES }, (_, i) => <i key={i} className={i < run.lives ? undefined : 'bp-torn'} />)}
        </p>
      </div>
      <Screen
        id={run.asked}
        clues={q.film.clues.slice(0, shown)}
        worth={worth(q.step * (shown - 1), q.step)}
        step={q.step}
        into={into}
        options={q.options}
        answer={done && q.film}
        picked={done?.picked ?? null}
        disabled={!!done}
        onPick={settle}
        verdict={done && (done.points ? `+${done.points}` : done.picked ? 'Not that one' : 'Time’s up')}
      />
    </main>
  );
}
