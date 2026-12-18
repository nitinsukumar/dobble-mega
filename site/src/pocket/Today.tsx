import { Link, Redirect } from 'wouter';
import { isoOfOrdinal, dayOrdinal } from '../../../shared/pocket.ts';
import { pl, type BoardView, type Season } from './api.ts';
import { Attempt } from './Attempt.tsx';
import { tutorialSeen } from './prefs.ts';
import { appStorage, readSave, type Opened } from './save.ts';
import { openBoard, useAsync } from './useBoard.ts';

type View =
  | { kind: 'before'; start: string }
  | { kind: 'complete' }
  | { kind: 'play'; opened: Opened; today: string; resumed: boolean };

const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });

async function load(): Promise<View> {
  const season: Season = await pl.season();
  if (season.status === 'before') return { kind: 'before', start: season.start };
  if (season.status === 'complete') return { kind: 'complete' };
  const daily = await pl.daily();
  if ('status' in daily) return daily.status === 'before' ? { kind: 'before', start: daily.start } : { kind: 'complete' };
  // A game started before midnight UTC finishes as that day's attempt.
  let board: BoardView = daily;
  let resumed = false;
  if (season.day > 1) {
    const id = `PL-${String(season.day - 1).padStart(3, '0')}`;
    const s = readSave(appStorage(), id);
    if (s && !s.finishedAt && !s.practice && s.taps.length > 0 && s.date === isoOfOrdinal(dayOrdinal(season.today) - 1)) {
      try {
        board = await pl.day(s.date, s.version);
        resumed = true;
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
  const { data, error } = useAsync(load, 'today');
  return (
    <div className="pl-page">
      {error && <p className="pl-error">{error}</p>}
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
          {data.resumed && <p className="pl-note">Still on yesterday's board. Finish it and it counts for yesterday.</p>}
          <Attempt opened={data.opened} kind="daily" today={data.today} />
        </>
      )}
    </div>
  );
}
