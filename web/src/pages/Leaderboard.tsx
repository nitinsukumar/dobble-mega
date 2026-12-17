import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Page } from '../App.tsx';
import { DeckPicker } from '../components/Settings.tsx';
import { api, useSession, type Leaderboard as LB } from '../api.ts';
import type { DeckId } from '../../../shared/deck.ts';

export function Leaderboard() {
  const session = useSession();
  const [deck, setDeck] = useState<DeckId>('mega');
  const [data, setData] = useState<LB | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api.leaderboard(deck).then(setData).catch((e) => setError(e.message));
  }, [deck]);

  const me = session?.user.name.toLowerCase();

  return (
    <Page>
      <h1>Leaderboard</h1>
      <div className="setup" style={{ marginTop: 24 }}>
        <section>
          <h2 style={{ marginBottom: 12 }}>Best 60-second sprint</h2>
          <DeckPicker value={deck} onChange={setDeck} />
          {error && <p className="error-text">{error}</p>}
          <ol className="podium">
            {data?.sprint.length === 0 && (
              <p className="muted">
                Nobody has played a sprint on this deck yet. <Link href="/solo">Be the first</Link>.
              </p>
            )}
            {data?.sprint.map((r, i) => (
              <li key={r.name} className={r.name.toLowerCase() === me ? 'me' : ''}>
                <span className="rk">{i + 1}</span>
                <Link href={`/u/${encodeURIComponent(r.name)}`} className="nm" style={{ color: '#fff', textDecoration: 'none' }}>
                  {r.name}
                </Link>
                <span className="pts">{r.score}</span>
              </li>
            ))}
          </ol>
          {(
            [
              ['hattrick', 'Best hat-trick game', 'hat-trick'],
              ['oddone', 'Best odd one out game', 'odd one out'],
              ['shrink', 'Best shrink run', 'shrink'],
            ] as const
          ).map(([mode, title, noun]) => (
            <div key={mode}>
              <h2 style={{ margin: '28px 0 12px' }}>{title}</h2>
              {data?.[mode].length === 0 && (
                <p className="muted">
                  No {noun} games on this deck yet. <Link href={`/solo?mode=${mode}`}>Try one</Link>.
                </p>
              )}
              <ol className="podium">
                {data?.[mode].map((r, i) => (
                  <li key={r.name} className={r.name.toLowerCase() === me ? 'me' : ''}>
                    <span className="rk">{i + 1}</span>
                    <span className="nm">{r.name}</span>
                    <span className="pts">{r.score}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </section>
        <aside className="stack" style={{ gap: 16 }}>
        <div className="panel">
          <h3 style={{ marginBottom: 4 }}>Ratings</h3>
          <p className="muted small" style={{ marginTop: 0 }}>Room games with friends. Everyone starts at 1200.</p>
          {data?.ratings.length === 0 && <p className="muted small">Play a room game with someone to get a rating.</p>}
          <ul className="plist">
            {data?.ratings.map((r) => (
              <li key={r.name}>
                <div style={{ flex: 1 }}>
                  <Link href={`/u/${encodeURIComponent(r.name)}`} style={{ color: '#fff', fontWeight: 700, textDecoration: 'none' }}>
                    {r.name}
                  </Link>
                  <div className="tag">{r.games} {r.games === 1 ? 'game' : 'games'}</div>
                </div>
                <span className="num" style={{ fontWeight: 800, fontSize: 20 }}>{r.rating}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <h3 style={{ marginBottom: 12 }}>Most wins against friends</h3>
          {data?.wins.length === 0 && <p className="muted small">No multiplayer wins yet.</p>}
          <ul className="plist">
            {data?.wins.map((r) => (
              <li key={r.name}>
                <div style={{ flex: 1 }}>
                  <Link href={`/u/${encodeURIComponent(r.name)}`} style={{ color: '#fff', fontWeight: 700, textDecoration: 'none' }}>
                    {r.name}
                  </Link>
                  <div className="tag">
                    {r.wins} of {r.games} games
                  </div>
                </div>
                <span className="num" style={{ fontWeight: 800, fontSize: 20 }}>
                  {r.wins}
                </span>
              </li>
            ))}
          </ul>
        </div>
        </aside>
      </div>
    </Page>
  );
}
