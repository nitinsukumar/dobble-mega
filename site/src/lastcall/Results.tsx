import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { bestMiss, boardAt } from '../../../shared/lastcall.ts';
import { totals, type Match } from '../../../shared/lastcall-match.ts';
import { TIER_NAME } from './bits.tsx';
import { getPack } from './content.ts';
import { copyText } from './input.ts';
import { shareText } from './share.ts';
import { reportPlay } from '../activity.ts';
import { recordFinish, type SoloRun } from './store.ts';

export function Results({ run, match, onReplay, onAnother }: { run: SoloRun; match: Match; onReplay(): void; onAnother?: () => void }) {
  const pack = getPack();
  const perBoard = match.accepted.map((b) => b[0]);
  const played = perBoard.map((words) => words.map(({ word }) => word));
  const score = totals(match)[0];
  const rescues = perBoard.flat().filter(({ rescue }) => rescue).length;
  const miss = useMemo(() => bestMiss(run.stream, played, pack), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Recorded once, when this result first shows.
  const [rec] = useState(() => recordFinish(run, score, played));
  const [shared, setShared] = useState('');
  // Reported once per finished run (Solo remounts this per run; the ref survives StrictMode's second effect pass).
  const reported = useRef(false);
  useEffect(() => {
    if (reported.current) return;
    reported.current = true;
    reportPlay({
      game: 'lastcall',
      mode: run.daily ? 'daily' : 'practice',
      label: (run.daily ? `Daily ${run.daily}` : `${TIER_NAME[run.tier]} tier`).slice(0, 60),
      score,
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function share() {
    const text = shareText(run, score, rescues);
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
    } catch {
      /* cancelled, or not allowed: copy instead */
    }
    setShared((await copyText(text)) ? 'Copied' : text);
  }

  const title = run.daily ? `Daily ${run.daily}` : `Practice, ${TIER_NAME[run.tier]}`;
  return (
    <div className="lc-card lc-results" role="dialog" aria-label="Results">
      <p className="lc-res-title">
        {title}
        {run.replay && <span className="lc-badge">Replay (not counted)</span>}
      </p>
      <p className="lc-res-score">
        <b>{score}</b> points
      </p>
      <p className="lc-res-line">
        {rescues} {rescues === 1 ? 'rescue' : 'rescues'}: {rescues === 1 ? 'a word' : 'words'} that used the leaving letter.
        {rec.firstDaily && <> Saved as today’s result.</>}
        {!rec.firstDaily && rec.newBest && <> New best for {TIER_NAME[run.tier]}.</>}
      </p>
      <ol className="lc-res-words" aria-label="Your words">
        {perBoard.map((words, i) => (
          <li key={i} className="lc-word-board" aria-label={`Board ${i + 1}`}>
            {words.length ? words.map(({ word, points, rescue }) => (
              <span key={word} className={rescue ? 'lc-w lc-w-rescue' : 'lc-w'}>{word} <small>+{points}</small></span>
            )) : (
              <span className="lc-w lc-w-miss" aria-label="missed">—</span>
            )}
          </li>
        ))}
      </ol>
      <p className="lc-res-miss">
        {miss ? (
          <>
            You could also have played <b>{miss.best}</b> for +{miss.bestPoints} on <b>{boardAt(run.stream, miss.beat).split('').join(' ')}</b>.
          </>
        ) : (
          'You found every word on these boards.'
        )}
      </p>
      <div className="lc-res-actions">
        <button type="button" className="lc-btn lc-btn-main" onClick={onReplay}>
          Replay
        </button>
        {onAnother && (
          <button type="button" className="lc-btn" onClick={onAnother}>
            Another {TIER_NAME[run.tier]} run
          </button>
        )}
        <button type="button" className="lc-btn" onClick={share}>
          Share
        </button>
        <a href="/scores/#lastcall" className="lc-btn lc-btn-quiet">
          High scores
        </a>
        <Link href="/" className="lc-btn lc-btn-quiet">
          Last Call menu
        </Link>
      </div>
      {shared && <p className="lc-quiet lc-shared">{shared}</p>}
    </div>
  );
}
