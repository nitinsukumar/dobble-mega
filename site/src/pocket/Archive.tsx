import { useState } from 'react';
import { Link, Redirect, useParams } from 'wouter';
import { pl, type ArchiveEntry } from './api.ts';
import { Attempt } from './Attempt.tsx';
import { appStorage, progressOf } from './save.ts';
import { loadStats } from './stats.ts';
import { openBoard, useAsync } from './useBoard.ts';

const FILTERS = [
  { id: '', label: 'All' },
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];
const LEVEL: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/** Released boards, newest first, with a difficulty filter and a mark for what you have finished. */
export function ArchivePage() {
  const [filter, setFilter] = useState('');
  const { data, error, retry } = useAsync<ArchiveEntry[]>(() => pl.archive(filter || undefined), `archive:${filter}`);
  const store = appStorage();
  const stats = loadStats(store);
  return (
    <div className="pl-page">
      <h1 className="pl-h1">Archive</h1>
      <div className="pl-filters" role="group" aria-label="Difficulty">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className={`pl-filter${filter === f.id ? ' on' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      {error && (
        <p className="pl-error">
          {error}{' '}
          <button type="button" className="pl-link" onClick={retry}>
            Retry
          </button>
        </p>
      )}
      {!data && !error && <p className="pl-muted">Loading…</p>}
      {data && data.length === 0 && <p className="pl-muted">Nothing here yet.</p>}
      {data && (
        <ul className="pl-archive">
          {data.map((e) => {
            const p = progressOf(store, e.id, Boolean(stats.completed[e.date]));
            return (
              <li key={e.id}>
                <Link href={`/play/${e.date}`} className="pl-arch-row">
                  <span className="pl-arch-day">Day {e.day}</span>
                  <span className="pl-arch-main">
                    <b>{e.theme}</b>
                    <span className="pl-muted">
                      {' '}
                      · {LEVEL[e.difficulty]} · {e.date}
                    </span>
                  </span>
                  <span className={`pl-arch-mark ${p}`}>
                    {p === 'done' && (
                      <>
                        <span aria-hidden="true">✓</span>
                        <span className="sr-only">Done</span>
                      </>
                    )}
                    {p === 'progress' && 'In progress'}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** /play/:date: an archive board with the same flow as today's. */
export function PastPage() {
  const { date } = useParams<{ date: string }>();
  const { data, error, retry } = useAsync(async () => {
    const [season, board] = await Promise.all([pl.season(), pl.day(date)]);
    return { today: season.today, opened: await openBoard(board) };
  }, `play:${date}`);
  if (data && data.today === date) return <Redirect to="/" replace />;
  return (
    <div className="pl-page">
      {error && (
        <>
          <p className="pl-error">{error}</p>
          <button type="button" className="pl-btn primary" onClick={retry}>
            Retry
          </button>{' '}
          <Link href="/archive" className="pl-btn">
            Archive
          </Link>
        </>
      )}
      {!data && !error && <p className="pl-muted">Loading…</p>}
      {data && <Attempt opened={data.opened} kind="archive" today={data.today} />}
    </div>
  );
}
