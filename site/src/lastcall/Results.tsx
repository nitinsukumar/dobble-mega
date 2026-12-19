import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { bestMiss, boardAt } from '../../../shared/lastcall.ts';
import { totals, type Match } from '../../../shared/lastcall-match.ts';
import { TIER_NAME } from './bits.tsx';
import { getPack } from './content.ts';
import { copyText } from './input.ts';
import { shareText } from './share.ts';
import { recordFinish, type SoloRun } from './store.ts';

export function Results({ run, match, onReplay, onAnother }: { run: SoloRun; match: Match; onReplay(): void; onAnother?: () => void }) {
  const pack = getPack();
  const played = match.accepted.map((b) => b[0]?.word ?? null);
  const score = totals(match)[0];
  const rescues = match.accepted.filter((b) => b[0]?.rescue).length;
  const miss = useMemo(() => bestMiss(run.stream, played, pack), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Recorded once, when this result first shows.
  const [rec] = useState(() => recordFinish(run, score, played));
  const [shared, setShared] = useState('');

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
        {played.map((w, i) => (
          <li key={i} className={w ? (match.accepted[i][0]!.rescue ? 'lc-w lc-w-rescue' : 'lc-w') : 'lc-w lc-w-miss'}>
            {w ? (
              <>
                {w} <small>+{match.accepted[i][0]!.points}</small>
              </>
            ) : (
              <span aria-label="missed">—</span>
            )}
          </li>
        ))}
      </ol>
      <p className="lc-res-miss">
        {miss ? (
          <>
            Best chance missed: on <b>{boardAt(run.stream, miss.beat).split('').join(' ')}</b>, <b>{miss.best}</b> was worth {miss.bestPoints}
            {miss.played ? `, ${miss.gain} more than ${miss.played}.` : ' and you didn’t play a word.'}
          </>
        ) : (
          'You didn’t miss any points. Every word was the best on its board.'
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
        <Link href="/" className="lc-btn lc-btn-quiet">
          Last Call menu
        </Link>
      </div>
      {shared && <p className="lc-quiet lc-shared">{shared}</p>}
    </div>
  );
}
