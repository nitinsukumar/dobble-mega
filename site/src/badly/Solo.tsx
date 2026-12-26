import { useCallback, useEffect, useRef, useState } from 'react';
import { CHALLENGE_NAME, CLUES, WRONG_COSTS, answer, newRun, next, type Challenge, type Run } from '../../../shared/badly/game.ts';
import type { Lang } from '../../../shared/badly/films.ts';
import { randomSeed, rng } from '../../../shared/rng.ts';
import { reportPlay } from '../activity.ts';
import { Screen } from './Screen.tsx';
import { sounds } from './sound.ts';
import { loadBest, loadSeen, markSeen, saveBest } from './store.ts';

/** How long the answer stays up. The clock is stopped meanwhile. */
const RIGHT_MS = 700;
const WRONG_MS = 2000;

/** Titles shown since the page opened, so going again brings different options. */
let shown: string[] = [];

export interface SoloResult {
  challenge: Challenge;
  run: Run;
  record: boolean;
}

/** As many films as you can before the clock runs out. No limit on any one film. */
export function Solo({ challenge, langs, onOver, onQuit }: { challenge: Challenge; langs: Lang[]; onOver(r: SoloResult): void; onQuit(): void }) {
  const runRef = useRef<Run>(null as unknown as Run);
  runRef.current ??= newRun(langs, loadSeen(), rng(randomSeed()), shown);
  const run = runRef.current;
  const total = challenge * 1000;
  const left = useRef(total);
  const [shownLeft, setShownLeft] = useState(total);
  const [clues, setClues] = useState(1);
  const [done, setDone] = useState<{ picked: string; right: boolean } | null>(null);
  const [hidden, setHidden] = useState(document.hidden);
  const over = useRef(false);

  useEffect(() => {
    const change = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);

  const finish = useCallback(() => {
    if (over.current) return;
    over.current = true;
    shown = run.shown;
    const record = run.score > loadBest(challenge);
    if (record) saveBest(challenge, run.score);
    reportPlay({ game: 'badly', mode: 'solo', label: CHALLENGE_NAME[challenge], score: run.score });
    onOver({ challenge, run, record });
  }, [challenge, run, onOver]);

  // The clock stops while an answer is up or the page is hidden.
  useEffect(() => {
    if (done || hidden) return;
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now();
      left.current = Math.max(0, left.current - (now - last));
      last = now;
      setShownLeft(left.current);
      if (left.current > 0) return;
      clearInterval(t);
      // Time ran out with this one on screen: say what it was.
      run.missed.push(run.question.film);
      finish();
    }, 100);
    return () => clearInterval(t);
  }, [done, hidden, run, finish]);

  const pick = useCallback(
    (picked: string) => {
      if (done || over.current) return;
      const right = answer(run, picked);
      markSeen(run.question.film.id);
      if (right) sounds.right(3);
      else {
        left.current = Math.max(0, left.current - WRONG_COSTS * 1000);
        setShownLeft(left.current);
        sounds.wrong();
        navigator.vibrate?.(80);
      }
      setDone({ picked, right });
    },
    [done, run],
  );

  useEffect(() => {
    if (!done || hidden) return;
    const t = setTimeout(() => {
      if (left.current <= 0) return finish();
      next(run);
      setClues(1);
      setDone(null);
    }, done.right ? RIGHT_MS : WRONG_MS);
    return () => clearTimeout(t);
  }, [done, hidden, run, finish]);

  const more = clues < CLUES && !done ? () => {
    setClues(clues + 1);
    sounds.clue();
  } : undefined;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const o = run.question.options[Number(e.key) - 1];
      if (o) pick(o);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [run, pick]);

  const q = run.question;
  const seconds = Math.ceil(shownLeft / 1000);
  return (
    <main className="bp-play">
      <div className="bp-bar">
        <button className="bp-quiet" onClick={onQuit}>Quit</button>
        <p className="bp-score" aria-label={`Score ${run.score}`}>{run.score}</p>
        <p className="bp-clock">{done ? `${seconds}s left` : ''}</p>
      </div>
      <Screen
        id={run.asked}
        clues={q.film.clues.slice(0, clues)}
        count={seconds}
        countLabel={`${seconds} seconds left`}
        used={1 - shownLeft / total}
        onMore={more}
        options={q.options}
        answer={done && q.film}
        picked={done?.picked ?? null}
        disabled={!!done}
        onPick={pick}
        verdict={done && (done.right ? 'Yes!' : `No, −${WRONG_COSTS} seconds`)}
      />
    </main>
  );
}
