import { HighScoresLink } from '../HighScoresLink.tsx';
import { useEffect, useMemo, useState } from 'react';
import { Link, Redirect } from 'wouter';
import type { PathEntry } from '../../../shared/pocket-api.ts';
import { loadPath, peekPath, prefetchBoard } from './api.ts';
import { loadProgress, nextUnsolved, nodeState, perfectCount, tally, type NodeState } from './progress.ts';
import { tutorialSeen } from './prefs.ts';
import { appStorage, inProgress } from './save.ts';
import { useAsync } from './useBoard.ts';

export const PATH_EVENT = 'pocket:path';
export const LEVEL: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const SECTIONS = ['easy', 'medium', 'hard'] as const;
const PER_ROW = 5;
const GLYPH: Record<NodeState, string> = { unsolved: '', progress: '◐', solved: '✓', perfect: '★' };
const STATE_TEXT: Record<NodeState, string> = { unsolved: 'not played', progress: 'in progress', solved: 'solved', perfect: 'perfect' };

/** Home: every board as a numbered path, with one big button to carry on from where you are. */
export function PathPage() {
  if (!tutorialSeen()) return <Redirect to="/learn" replace />;
  return <PathLoader />;
}

function PathLoader() {
  const { data, error, retry } = useAsync(() => loadPath(), 'path', peekPath);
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
      {data && <PathBody boards={data.boards} />}
    </div>
  );
}

function PathBody({ boards }: { boards: PathEntry[] }) {
  const store = appStorage();
  // Another tab finishing a board changes storage; reread so this path is not stale.
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key === null || e.key.startsWith('pocket.')) setStamp((n) => n + 1);
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
  const progress = useMemo(() => loadProgress(store), [store, stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = useMemo(() => nextUnsolved(boards, progress), [boards, progress]);
  const [section, setSection] = useState<string>(next?.difficulty ?? 'easy');
  const total = boards.length;
  const solved = tally(boards, progress).solved;

  // The next board's data is fetched while the player looks at the path.
  useEffect(() => {
    if (next) prefetchBoard(next.id);
  }, [next]);

  // Bring the next node into view on arrival, and again when its section is chosen or the Path tab is pressed.
  const reveal = () => document.querySelector('.pl-node.next')?.scrollIntoView({ block: 'center' });
  useEffect(() => {
    reveal();
  }, [section]);
  useEffect(() => {
    const again = () => {
      if (next) setSection(next.difficulty);
      reveal();
      if (!next) window.scrollTo?.({ top: 0 });
    };
    window.addEventListener(PATH_EVENT, again);
    return () => window.removeEventListener(PATH_EVENT, again);
  }, [next]);

  const list = boards.filter((b) => b.difficulty === section);
  // Only the visible section's saves are read.
  const saved = useMemo(() => new Set(list.filter((b) => inProgress(store, b.id)).map((b) => b.id)), [boards, section, store, stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows: PathEntry[][] = [];
  for (let i = 0; i < list.length; i += PER_ROW) rows.push(list.slice(i, i + PER_ROW));

  return (
    <>
      <p className="pl-prog" aria-live="polite">
        <b>{solved}</b> of {total} solved · <b>{perfectCount(boards, progress)}</b> perfect
      </p>
      <p className="pl-scores">
        <HighScoresLink game="pocket" />
      </p>
      {next ? (
        <Link href={`/play/${next.id}`} className="pl-btn primary pl-continue">
          Continue → #{next.n}
        </Link>
      ) : (
        <p className="pl-btn primary pl-continue done" role="status">
          All {total} solved!
        </p>
      )}

      <div className="pl-filters pl-sections" role="group" aria-label="Section">
        {SECTIONS.map((d) => {
          const t = tally(boards, progress, d);
          return (
            <button key={d} type="button" className={`pl-filter${section === d ? ' on' : ''}`} aria-pressed={section === d} onClick={() => setSection(d)}>
              {LEVEL[d]} {t.solved}/{t.total}
            </button>
          );
        })}
      </div>

      <div className="pl-path" aria-label={`${LEVEL[section]} puzzles`}>
        {rows.map((row, r) => (
          <div key={r} className={`pl-path-row${r % 2 ? ' back' : ''}`}>
            {row.map((b) => {
              const st = nodeState(progress, b.id, saved.has(b.id));
              const isNext = next?.id === b.id;
              return (
                <Link
                  key={b.id}
                  href={`/play/${b.id}`}
                  className={`pl-node ${st}${st === 'solved' || st === 'perfect' ? ' done' : ''}${isNext ? ' next' : ''}`}
                  aria-label={`Puzzle ${b.n}, ${LEVEL[b.difficulty]}, ${isNext && st === 'unsolved' ? 'next up' : STATE_TEXT[st]}`}
                >
                  <span className="pl-node-n">{b.n}</span>
                  <span className="pl-node-g" aria-hidden="true">
                    {GLYPH[st]}
                  </span>
                </Link>
              );
            })}
          </div>
        ))}
      </div>

      <p className="pl-foot-links">
        <Link href="/duel" className="pl-link">
          Duel a friend
        </Link>
        <Link href="/learn" className="pl-link">
          Tutorial
        </Link>
        <Link href="/help" className="pl-link">
          Help
        </Link>
      </p>
    </>
  );
}
