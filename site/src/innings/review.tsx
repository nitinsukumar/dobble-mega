import { useEffect, useState } from 'react';

/** An umpire's decision someone might challenge. */
export interface Query {
  title: string;
  left: number;
  /** the other side is asking, so there's nothing to decide */
  theirs?: boolean;
  /** looks at the replay, changes the ball if it has to, and says what it showed */
  ask(): { lines: string[]; verdict: string };
  /** carry on */
  then(): void;
}
/** Ten seconds to decide, then the replay comes up a line at a time. */
export function Asking({ query }: { query: Query }) {
  const [shown, setShown] = useState<{ lines: string[]; verdict: string } | null>(() => (query.theirs ? query.ask() : null));
  const [n, setN] = useState(0);
  const [left, setLeft] = useState(10);
  useEffect(() => {
    if (shown) {
      const t = setTimeout(() => (n > shown.lines.length ? query.then() : setN(n + 1)), n > shown.lines.length ? 1600 : 850);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => (left <= 1 ? query.then() : setLeft(left - 1)), 1000);
    return () => clearTimeout(t);
  }, [shown, n, left]);
  return (
    <div className="in-ask" role="dialog" aria-label="Umpire’s decision">
      <h2>{query.title}</h2>
      {shown ? (
        <ul aria-live="polite">
          {shown.lines.slice(0, n).map((l) => <li key={l}>{l}</li>)}
          {n > shown.lines.length && <li className="in-verdict">{shown.verdict}</li>}
        </ul>
      ) : (
        <>
          <p>{query.left === 1 ? 'One review left.' : `${query.left} reviews left.`} {left} seconds to decide.</p>
          <div>
            <button type="button" className="in-go" onClick={() => setShown(query.ask())}>Review it</button>
            <button type="button" className="in-second" onClick={() => query.then()}>Accept it</button>
          </div>
        </>
      )}
    </div>
  );
}
