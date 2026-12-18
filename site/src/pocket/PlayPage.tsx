import { useEffect } from 'react';
import { Link, Redirect, useParams } from 'wouter';
import { loadBoard, loadPath, peekPath } from './api.ts';
import { Attempt } from './Attempt.tsx';
import { openBoard, openBoardNow, useAsync } from './useBoard.ts';

const DATE_LIKE = /^\d{4}-\d{2}-\d{2}$/;

/** /play/:id: one board of the path, with the same flow whether it is new, half played or a replay. */
export function PlayPage() {
  const { id } = useParams<{ id: string }>();
  if (DATE_LIKE.test(id)) return <Redirect to="/" replace />;
  return <PlayLoader key={id} id={id} />;
}

function PlayLoader({ id }: { id: string }) {
  const { data, error, retry } = useAsync(
    async () => {
      const [path, board] = await Promise.all([loadPath(), loadBoard(id)]);
      return { path: path.boards, opened: await openBoard(board) };
    },
    `play:${id}`,
    () => {
      const path = peekPath();
      const opened = path && openBoardNow(id);
      return path && opened ? { path: path.boards, opened } : null;
    },
  );
  useEffect(() => {
    window.scrollTo?.({ top: 0 });
  }, [id]);
  return (
    <div className="pl-page">
      {error && (
        <>
          <p className="pl-error">{error}</p>
          <button type="button" className="pl-btn primary" onClick={retry}>
            Retry
          </button>{' '}
          <Link href="/" className="pl-btn">
            Back to path
          </Link>
        </>
      )}
      {!data && !error && <p className="pl-muted">Loading…</p>}
      {data && <Attempt opened={data.opened} path={data.path} />}
    </div>
  );
}
