import { useEffect, useReducer, useRef, useState } from 'react';
import { Link } from 'wouter';
import { BEATS, COUNTDOWN_MS, dailyRunId, utcDateKey, type Tier } from '../../../shared/lastcall.ts';
import { graceBeat, newMatch, noteDraft, settleUntil, submitWord, type Match } from '../../../shared/lastcall-match.ts';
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

const total = (m: Match) => m.accepted.reduce((s, b) => s + (b[0]?.points ?? 0), 0);

/** One Solo run on the shared reducer, timed by local monotonic time. */
function SoloGame({ first, next }: { first: () => SoloRun; next?: () => SoloRun }) {
  useViewport();
  const [run, setRun] = useState(first);
  const match = useRef<Match>(newMatch(run.stream, 1));
  const inputRef = useRef<HTMLInputElement>(null);
  const [t0, setT0] = useState<number | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const m = match.current;
  const tNow = () => (t0 === null ? -COUNTDOWN_MS : performance.now() - t0 - COUNTDOWN_MS);

  // Start, Replay and Another all focus the field inside the tap itself (the input stays
  // mounted under the results), so phone keyboards open without a second tap.
  function start(r: SoloRun = run) {
    inputRef.current?.focus({ preventScroll: true });
    if (!r.daily) setLastPractice(r.tier, r.runId);
    if (r !== run) setRun(r);
    match.current = newMatch(r.stream, 1);
    setClock(null);
    setT0(performance.now());
  }
  const done = clock?.phase === 'done';
  useEffect(() => {
    if (done) inputRef.current?.blur();
  }, [done]);

  useEffect(() => {
    if (t0 === null) return;
    let raf = 0;
    const loop = () => {
      const c = phaseAt(performance.now() - t0);
      if (settleUntil(m, c.t).length) bump();
      setClock((p) => (p && p.phase === c.phase && p.beat === c.beat && p.count === c.count ? p : c));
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
      countdown={clock?.phase === 'countdown' ? clock.count : null}
      inBeat={clock?.inBeat ?? 0}
      inputRef={inputRef}
      canGrace={(old) => graceBeat(m, 0, tNow()) === old}
      lockOf={(b) => m.accepted[b]?.[0] ?? null}
      onDraft={(text, b) => noteDraft(m, 0, b, text, tNow())}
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
            {last.words[0] ? (
              <>
                <b>{last.words[0]}</b> +{last.points[0]}
              </>
            ) : (
              'Missed that one'
            )}
          </span>
        ) : null
      }
      overlay={
        done ? (
          <Results
            key={t0}
            run={run}
            match={m}
            onReplay={() => start(run.daily ? { ...run, replay: true } : { ...run })}
            onAnother={next && (() => start(next()))}
          />
        ) : t0 === null ? (
          <div className="lc-card lc-start">
            <p className="lc-start-title">{title}</p>
            <p>
              {BEATS} letters, 4 seconds each. One word per letter. Use the <b className="lc-out-word">leaving</b> letter for +2.
            </p>
            <button type="button" className="lc-btn lc-btn-main" onClick={() => start()}>
              Start
            </button>
            {run.daily && run.replay && <p className="lc-quiet">You’ve played today’s Daily. This replay won’t change your result.</p>}
          </div>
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
