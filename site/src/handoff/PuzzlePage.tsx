import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { useSession } from '../../../web/src/api.ts';
import { wh, type PuzzleInfo, type RunView } from './api.ts';
import { fmtDay, slotName, untilLabel } from './format.ts';
import { Intro, Play } from './Play.tsx';
import { Results } from './Results.tsx';

type Stage = { at: 'info' } | { at: 'play'; run: RunView } | { at: 'results'; runId: number };

/**
 * One puzzle: the start screen (difficulty and length, no words), then play,
 * then results. Today's dailies are ranked; everything else is practice.
 */
export function PuzzlePage({ id, onSignIn }: { id: string; onSignIn(): void }) {
  const session = useSession();
  const [info, setInfo] = useState<PuzzleInfo | null>(null);
  const [stage, setStage] = useState<Stage>({ at: 'info' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    wh
      .puzzle(id)
      .then((p) => {
        setInfo(p);
        setError('');
        // A ranked run in progress resumes straight away, with the same clock.
        const resume = p.ranked ? p.daily : null;
        if (resume?.status === 'playing') wh.run(resume.id).then((run) => setStage({ at: 'play', run }));
        else if (resume?.status === 'done') setStage({ at: 'results', runId: resume.id });
        else setStage({ at: 'info' });
      })
      .catch((e: Error) => setError(e.message));

  useEffect(() => {
    void load();
  }, [id, session?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start(fresh = false) {
    if (!info) return;
    setBusy(true);
    try {
      const run = await wh.start(info.id, info.ranked ? 'daily' : 'practice', fresh);
      localStorage.setItem('wh.introSeen', '1');
      setStage(run.status === 'done' && !fresh ? { at: 'results', runId: run.id } : { at: 'play', run });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="wh-page">
        <p className="error-text">{error}</p>
        <Link href="/" className="btn btn-ghost">
          Back to today
        </Link>
      </div>
    );
  }
  if (!info) return <p className="wh-page muted">Loading…</p>;

  const title = info.tutorial ? 'Tutorial' : info.date ? `${slotName(info.difficulty, info.slot)}` : `${info.difficulty} practice`;
  const when = info.date ? fmtDay(info.date) : null;

  if (stage.at === 'play') {
    return (
      <div className="wh-page wh-page-play">
        <h1 className="wh-title-small">
          {title}
          {when && <span className="muted"> {info.ranked ? 'today' : when}</span>}
        </h1>
        {info.tutorial && stage.run.path.length === 0 && <Intro />}
        <Play initial={stage.run} onDone={(r) => (r.status === 'abandoned' ? void load() : setStage({ at: 'results', runId: r.id }))} />
      </div>
    );
  }

  if (stage.at === 'results') {
    return (
      <div className="wh-page">
        <h1 className="wh-title-small">
          {title}
          {when && <span className="muted"> {when}</span>}
        </h1>
        <Results runId={stage.runId}>
          {!info.ranked && (
            <button type="button" className="btn btn-ghost" onClick={() => start(true)} disabled={busy}>
              Play again
            </button>
          )}
          <Link href="/" className="btn btn-primary">
            {info.ranked ? 'Today’s other puzzles' : 'Back to today'}
          </Link>
        </Results>
      </div>
    );
  }

  // The start screen: difficulty and length only. Words appear on Start.
  const ranked = info.ranked;
  const daily = info.daily;
  const practice = info.practice;
  const showIntro = info.tutorial || !localStorage.getItem('wh.introSeen');
  return (
    <div className="wh-page">
      <article className="wh-start">
        <p className="wh-kicker">{ranked ? `Today’s ${info.difficulty === 'Hard' ? 'Hard' : 'Normal'} puzzle` : info.tutorial ? 'Learn the game' : when ? `From ${when}` : 'Practice'}</p>
        <h1 className="wh-start-title">{title}</h1>
        <p className="wh-start-meta">
          <span className={`wh-diff wh-diff-${info.difficulty.toLowerCase()}`}>{info.difficulty}</span>
          <span>
            {info.links} missing words, {info.links + 1}-word chain
          </span>
        </p>
        {showIntro && <Intro />}
        {ranked ? (
          <p className="muted">
            One ranked go. The clock starts when you press Start and keeps running if you leave. Type your answers: each extra attempt adds 5 seconds, and showing the word bank adds 15.
            {info.closesAt && ` Closes at midnight India time, in ${untilLabel(info.closesAt - Date.now())}.`}
          </p>
        ) : (
          <p className="muted">Practice: type your answers, or show the word bank for free. First-letter hints and Show solution are on, and it doesn’t go on the leaderboard.</p>
        )}

        {ranked && daily?.status === 'abandoned' && <p className="wh-note">You gave up today’s go on this one. It joins the Catalog after midnight.</p>}

        {info.lockedByDuel ? (
          <p className="wh-note">This puzzle is in one of your live duels. Play it from the duel.</p>
        ) : ranked && !session ? (
          <div className="stack">
            <button type="button" className="btn btn-primary wh-big" onClick={onSignIn}>
              Sign in to play
            </button>
            <p className="muted small">
              Ranked dailies need your account so the clock and score follow you. You can <Link href="/catalog">practise as a guest</Link> first.
            </p>
          </div>
        ) : ranked && daily?.status === 'abandoned' ? null : (
          <div className="row">
            <button type="button" className="btn btn-primary wh-big" onClick={() => start(false)} disabled={busy}>
              {practice?.status === 'playing' ? 'Continue' : practice?.status === 'done' ? 'See your result' : 'Start'}
            </button>
            {practice && (
              <button type="button" className="btn btn-ghost" onClick={() => start(true)} disabled={busy}>
                Start over
              </button>
            )}
          </div>
        )}
      </article>
    </div>
  );
}
