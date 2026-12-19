import { Link } from 'wouter';
import { PuzzleScreen } from './PuzzleScreen.tsx';
import { findPuzzle, nextPuzzle, usePack } from './pack.ts';
import { recordSolve } from './progress.ts';
import { Loading } from './Loading.tsx';

export function PathPage({ id }: { id: string }) {
  const pack = usePack();
  if (!pack) return <Loading />;
  const p = findPuzzle(pack, id);
  if (!p) {
    return (
      <div className="bw-page">
        <p>No puzzle has that number.</p>
        <Link href="/">Back to the towers</Link>
      </div>
    );
  }
  const next = nextPuzzle(pack, p.id);
  return (
    <PuzzleScreen
      key={p.id}
      puzzle={p}
      heading={<><b>{p.id}</b><span>{p.tier}</span></>}
      back={`/?tier=${p.tier}`}
      onSolved={(s) => recordSolve(p.id, s)}
      solvedActions={(s, replay) => (
        <>
          <button type="button" className="bw-btn" onClick={replay}>Replay</button>
          {next && <Link href={`/p/${next.id}`} className="bw-btn bw-primary">Next</Link>}
          {s.assisted && <span className="bw-muted small">Solved with a hint</span>}
        </>
      )}
    />
  );
}
