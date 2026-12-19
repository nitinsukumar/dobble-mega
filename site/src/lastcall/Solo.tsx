import { useEffect, useReducer, useRef, useState } from 'react';
import { Link } from 'wouter';
import { BEAT_MS, dailyRunId, utcDateKey, type Tier } from '../../../shared/lastcall.ts';
import { graceBeat, newMatch, noteDraft, settleUntil, submitWord, wordPoints, type Match } from '../../../shared/lastcall-match.ts';
import { getPack } from './content.ts';
import { attemptId } from './input.ts';
import { PlaySurface } from './PlaySurface.tsx';
import { Pips, TIER_NAME } from './bits.tsx';
import { Results } from './Results.tsx';
import { phaseAt, type Clock } from './soloClock.ts';
import { lastPractice, loadStore, setLastPractice, type SoloRun } from './store.ts';
import { useViewport } from './useViewport.ts';

export function dailyRun(now = Date.now()): SoloRun {
  const pack = getPack();
  const date = utcDateKey(now);
  const run = pack.byId.get(dailyRunId(pack, date))!;
  return { runId: run.id, version: pack.version, tier: run.tier, stream: run.stream, daily: date, replay: !!loadStore().daily[date] };
}

export function practiceRun(tier: Tier): SoloRun {
  const pack = getPack();
  const last = lastPractice(tier);
  const pool = pack.runs.filter((r) => r.tier === tier && r.id !== last);
  const run = pool[Math.floor(Math.random() * pool.length)];
  return { runId: run.id, version: pack.version, tier, stream: run.stream, daily: null, replay: false };
}

const total = (m: Match) => m.accepted.reduce((s, b) => s + wordPoints(b[0]), 0);

/** One Solo run on the shared reducer, timed by local monotonic time. */
function SoloGame({ first, next }: { first: () => SoloRun; next?: () => SoloRun }) {
  useViewport();
  const [run, setRun] = useState(first);
  const match = useRef<Match>(newMatch(run.stream, 1));
  const inputRef = useRef<HTMLInputElement>(null);
  const [t0, setT0] = useState<number | null>(null);
  const startTime = useRef<number | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [session, nextSession] = useReducer((n: number) => n + 1, 0);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const m = match.current;
  const tNow = () => startTime.current === null ? 0 : performance.now() - startTime.current;

  function reset(r: SoloRun) {
    if (r !== run) setRun(r);
    match.current = newMatch(r.stream, 1);
    startTime.current = null;
    setClock(null);
    setT0(null);
    nextSession();
    inputRef.current?.focus({ preventScroll: true });
  }

  function draft(text: string, beat: number) {
    if (startTime.current === null) {
      if (!/[A-Za-z]/.test(text)) return;
      const now = performance.now();
      startTime.current = now;
      setT0(now);
      setClock(phaseAt(0));
      if (!run.daily) setLastPractice(run.tier, run.runId);
    }
    noteDraft(m, 0, beat, text, tNow());
  }
  const done = clock?.phase === 'done';
  useEffect(() => {
    if (done) inputRef.current?.blur();
  }, [done]);

  useEffect(() => {
    if (t0 === null) return;
    let raf = 0;
    const loop = () => {
      cancelAnimationFrame(raf);
      const c = phaseAt(performance.now() - t0);
      if (settleUntil(m, c.t).length) bump();
      setClock((p) => p && p.phase === c.phase && p.beat === c.beat
        && Math.floor(p.inBeat / 1000) === Math.floor(c.inBeat / 1000) ? p : c);
      if (c.phase !== 'done') raf = requestAnimationFrame(loop);
    };
    loop();
    // rAF sleeps with the tab; on return the next frame jumps to the right beat or the end.
    const wake = () => document.visibilityState === 'visible' && loop();
    document.addEventListener('visibilitychange', wake);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [t0]); // eslint-disable-line react-hooks/exhaustive-deps

  const beat = clock?.beat ?? 0;
  const playing = clock?.phase === 'playing';
  const last = beat > 0 ? m.settled[beat - 1] : undefined;
  const title = run.daily ? (run.replay ? `Daily ${run.daily}, replay (not counted)` : `Daily ${run.daily}`) : `Practice, ${TIER_NAME[run.tier]}`;
  return (
    <PlaySurface
      stream={run.stream}
      beat={beat}
      playing={playing}
      countdown={null}
      ready={t0 === null}
      session={session}
      inBeat={clock?.inBeat ?? 0}
      inputRef={inputRef}
      canGrace={(old) => graceBeat(m, 0, tNow()) === old}
      onDraft={draft}
      onSubmit={(text, b) => {
        const ack = submitWord(m, 0, b, attemptId(), text, tNow(), getPack().words);
        if (ack.ok) bump();
        return ack;
      }}
      top={
        <div className="lc-bar">
          <Link href="/" className="lc-back" aria-label="Leave this run">
            ✕
          </Link>
          <div className="lc-bar-mid">
            <span className="lc-bar-title">{title}</span>
            <Pips beat={t0 === null ? -1 : beat} done={m.settled.length} />
          </div>
          <div className="lc-score" aria-label={`Score ${total(m)}`}>
            {total(m)}
          </div>
        </div>
      }
      below={
        last ? (
          <span className="lc-prev">
            {last.words[0].length ? (
              <>
                <b>{last.words[0].join(', ')}</b> +{last.points[0]}
              </>
            ) : (
              'Missed that one'
            )}
          </span>
        ) : null
      }
      notice={t0 === null ? (
        <>Your first letter starts the clock. Play any number of words in {BEAT_MS / 1000} seconds per board.</>
      ) : undefined}
      overlay={
        done ? (
          <Results
            key={t0}
            run={run}
            match={m}
            onReplay={() => reset(run.daily ? { ...run, replay: true } : { ...run })}
            onAnother={next && (() => reset(next()))}
          />
        ) : null
      }
    />
  );
}

export function DailyPage() {
  return <SoloGame first={() => dailyRun()} />;
}

export function PracticePage({ tier }: { tier: Tier }) {
  return <SoloGame key={tier} first={() => practiceRun(tier)} next={() => practiceRun(tier)} />;
}
