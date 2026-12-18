import { useEffect, useState } from 'react';
import { Link, Redirect } from 'wouter';
import { isoOfOrdinal, dayOrdinal } from '../../../shared/pocket.ts';
import { loadLexicon, pl, type BoardView, type Season } from './api.ts';
import { Attempt } from './Attempt.tsx';
import { tutorialSeen } from './prefs.ts';
import { appStorage, readSave, type Opened } from './save.ts';
import { openBoard, useAsync } from './useBoard.ts';

type View =
  | { kind: 'before'; start: string }
  | { kind: 'complete' }
  | { kind: 'play'; opened: Opened; today: string; resumed: string | null };

export const TODAY_EVENT = 'pocket:today';
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });

async function load(skipResume: boolean): Promise<View> {
  const season: Season = await pl.season();
  if (season.status === 'before') return { kind: 'before', start: season.start };
  if (season.status === 'complete') return { kind: 'complete' };
  loadLexicon(season.version).catch(() => {}); // the dictionary downloads while the board is fetched; openBoard reuses it
  const daily = await pl.daily();
  if ('status' in daily) return daily.status === 'before' ? { kind: 'before', start: daily.start } : { kind: 'complete' };
  // A game started before midnight UTC finishes as that day's attempt.
  let board: BoardView = daily;
  let resumed: string | null = null;
  if (season.day > 1 && !skipResume) {
    const id = `PL-${String(season.day - 1).padStart(3, '0')}`;
    const s = readSave(appStorage(), id);
    if (s && !s.finishedAt && !s.practice && s.taps.length > 0 && s.date === isoOfOrdinal(dayOrdinal(season.today) - 1)) {
      try {
        board = await pl.day(s.date, s.version);
        resumed = s.date;
      } catch {
        board = daily;
      }
    }
  }
  return { kind: 'play', opened: await openBoard(board), today: season.today, resumed };
}

/** Today: the daily board while the season is live, a countdown page before it and the archive after. */
export function Today() {
  if (!tutorialSeen()) return <Redirect to="/learn" replace />;
  return <TodayLive />;
}

function TodayLive() {
  // Resuming yesterday's board is a choice the player can leave; their save stays untouched.
  const [skip, setSkip] = useState(false);
  const [visit, setVisit] = useState(0);
  const { data, error, retry } = useAsync(() => load(skip), `today:${skip}:${visit}`);
  // The Today tab pressed while already on Today starts over from the season.
  useEffect(() => {
    const again = () => {
      setSkip(false);
      setVisit((n) => n + 1);
    };
    window.addEventListener(TODAY_EVENT, again);
    return () => window.removeEventListener(TODAY_EVENT, again);
  }, []);
  return (
    <div className="pl-page">
      {error && (
        <p className="pl-error">
          {error}{' '}
          <button type="button" className="pl-link" onClick={retry}>
            Retry
          </button>
        </p>
      )}
      {!data && !error && <p className="pl-muted">Loading…</p>}
      {data?.kind === 'before' && (
        <div className="pl-card">
          <h1 className="pl-h1">Pocket Letter opens on {longDate(data.start)}</h1>
          <p>Until then, you can learn the game or try an example.</p>
          <p className="pl-row-links">
            <Link href="/learn" className="pl-btn primary">
              Play the tutorial
            </Link>
            <Link href="/example/animals" className="pl-btn">
              Animals example
            </Link>
          </p>
        </div>
      )}
      {data?.kind === 'complete' && (
        <div className="pl-card">
          <h1 className="pl-h1">Season complete</h1>
          <p>Every board is out. Play any of them from the archive.</p>
          <Link href="/archive" className="pl-btn primary">
            Archive
          </Link>
        </div>
      )}
      {data?.kind === 'play' && (
        <>
          {data.resumed && (
            <div className="pl-banner">
              <span>You're finishing {longDate(data.resumed)}'s board</span>
              <button type="button" className="pl-btn" onClick={() => setSkip(true)}>
                Go to today's board
              </button>
            </div>
          )}
          <Attempt opened={data.opened} kind="daily" today={data.today} onToday={data.resumed ? () => setSkip(true) : undefined} />
        </>
      )}
    </div>
  );
}
