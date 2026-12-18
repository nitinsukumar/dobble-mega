import { Link, useLocation } from 'wouter';
import { Play } from './Play.tsx';
import { markTutorialSeen } from './prefs.ts';
import { useExample } from './useBoard.ts';

/** First launch and "Replay tutorial": the bakery board, with the first tap coached. */
export function LearnPage() {
  const { loaded, error } = useExample('tutorial');
  const [, go] = useLocation();
  const skip = () => {
    markTutorialSeen();
    go('/');
  };

  return (
    <div className="pl-page">
      <div className="pl-learn-top">
        <h1 className="pl-h1">Tutorial</h1>
        <button type="button" className="pl-link pl-skip" onClick={skip}>
          Skip tutorial
        </button>
      </div>
      {error && <p className="pl-error">{error}</p>}
      {!loaded && !error && <p className="pl-muted">Loading…</p>}
      {loaded && (
        <Play
          key={loaded.board.id}
          board={loaded.board}
          lexicon={loaded.lexicon}
          coach={(g) => (g.moves.length === 0 ? loaded.board.solution[0] : null)}
          highlightRow={(g) => (g.moves.length > 0 && g.fit.filter(Boolean).length === 2 ? g.fit.indexOf(false) : null)}
          onWin={markTutorialSeen}
          above={(g) => {
            const first = loaded.board.solution[0];
            const fitCount = g.fit.filter(Boolean).length;
            let text = '';
            if (g.won) text = 'Three for three. The letter you pick up is the letter you play.';
            else if (g.moves.length === 0) text = `Tap the ${first.out} in ${first.from} to trade it for ${first.in}.`;
            else if (fitCount >= 2) text = 'One more row';
            else text = `Where could that ${g.state[3]} go?`;
            return (
              <p key={text} className={`pl-prompt${fitCount >= 2 && !g.won ? ' quiet' : ''}${g.won ? ' done' : ''}`} role="status">
                {text}
              </p>
            );
          }}
          below={(g) =>
            g.won && (
              <div className="pl-win">
                <p className="pl-win-line">You made all three fit in {g.moves.length} swaps.</p>
                <Link href="/" className="pl-btn primary">
                  Play today's puzzle
                </Link>
                <Link href="/example/animals" className="pl-btn">
                  Try the animals example
                </Link>
              </div>
            )
          }
        />
      )}
    </div>
  );
}

/** The animals board, with no coaching. */
export function ExamplePage() {
  const { loaded, error } = useExample('animals-demo');
  return (
    <div className="pl-page">
      <h1 className="pl-h1">Animals example</h1>
      {error && <p className="pl-error">{error}</p>}
      {!loaded && !error && <p className="pl-muted">Loading…</p>}
      {loaded && (
        <Play
          key={loaded.board.id}
          board={loaded.board}
          lexicon={loaded.lexicon}
          above={() => <p className="pl-prompt quiet">Make all three words animals.</p>}
          below={(g) => (
            <>
              {g.moves.length > 0 && <p className="pl-note">Count positions from the left — CALL → CALF needs the last L.</p>}
              {g.won && (
                <div className="pl-win">
                  <p className="pl-win-line">
                    Solved in {g.moves.length}. Par {loaded.board.par}.
                  </p>
                  <Link href="/" className="pl-btn primary">
                    Play today's puzzle
                  </Link>
                  <Link href="/help" className="pl-btn">
                    How it works
                  </Link>
                </div>
              )}
            </>
          )}
        />
      )}
    </div>
  );
}
