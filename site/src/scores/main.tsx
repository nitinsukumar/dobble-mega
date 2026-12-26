import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useSession } from '../../../web/src/api.ts';
import { ALL_GAMES, type AnyGame } from '../../../shared/activity.ts';
import { formatScore, places, type Board } from '../../../shared/scores.ts';
import { GAME_NAME } from '../admin/describe.ts';
import { GameHubLink } from '../GameHubLink.tsx';
import { enableOffline } from '../offline.ts';
import { SignInDialog, Who } from '../SignIn.tsx';
import { syncBests } from './phone.ts';
import '../site.css';
import './scores.css';

/** Games with fuller leaderboards of their own. */
const MORE: Partial<Record<AnyGame, { href: string; text: string }>> = {
  glint: { href: '/glint/leaderboard', text: 'Ratings and more Glint boards' },
  handoff: { href: '/handoff/boards', text: 'Daily and weekly Word Handoff boards' },
};

const fromHash = (): AnyGame => {
  const h = location.hash.slice(1) as AnyGame;
  return ALL_GAMES.includes(h) ? h : 'glint';
};

function Scores() {
  const session = useSession();
  const [signIn, setSignIn] = useState(false);
  const [game, setGame] = useState(fromHash);
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const change = () => setGame(fromHash());
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  useEffect(() => {
    setBoards(null);
    setError('');
    if (!session) return;
    let gone = false;
    void (async () => {
      await syncBests();
      try {
        const res = await fetch('/scores/api/boards', { headers: { authorization: `Bearer ${session.token}` } });
        const body = (await res.json()) as { boards?: Board[]; error?: string };
        if (gone) return;
        if (res.ok && body.boards) setBoards(body.boards);
        else setError(body.error ?? 'The scores didn’t load. Try again.');
      } catch {
        if (!gone) setError('You’re offline. Scores need a connection.');
      }
    })();
    return () => {
      gone = true;
    };
  }, [session?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = boards?.filter((b) => b.game === game) ?? [];
  const shown = mine.filter((b) => b.rows.length);
  const more = MORE[game];
  return (
    <div className="sc">
      <header className="sc-top">
        <GameHubLink />
        <Who onSignIn={() => setSignIn(true)} />
      </header>
      <main>
        <h1>High scores</h1>
        <nav className="sc-games" aria-label="Games">
          {ALL_GAMES.map((g) => (
            <a key={g} href={`#${g}`} aria-current={g === game ? 'true' : undefined}>
              {GAME_NAME[g]}
            </a>
          ))}
        </nav>

        {!session ? (
          <div className="sc-note">
            <p>Sign in to see everyone’s scores and put yours on the board.</p>
            <button className="btn btn-primary" onClick={() => setSignIn(true)}>
              Sign in
            </button>
          </div>
        ) : error ? (
          <p className="sc-note" role="alert">{error}</p>
        ) : !boards ? (
          <p className="sc-note">Loading scores…</p>
        ) : (
          <>
            {shown.length === 0 && <p className="sc-note">No scores in {GAME_NAME[game]} yet. The first one takes the top spot.</p>}
            <div className="sc-boards">
              {shown.map((b) => {
                const place = places(b.rows);
                return (
                  <section key={b.id} aria-labelledby={b.id}>
                    <h2 id={b.id}>{b.title}</h2>
                    <ol>
                      {b.rows.map((r, i) => (
                        <li key={r.userId} className={r.userId === session.user.id ? 'sc-me' : undefined}>
                          <span className={`sc-place sc-place-${place[i]}`}>{place[i]}</span>
                          <span className="sc-name">{r.userId === session.user.id ? `${r.name} (you)` : r.name}</span>
                          <strong>{formatScore(r.score, b.unit)}</strong>
                        </li>
                      ))}
                    </ol>
                  </section>
                );
              })}
            </div>
            <p className="sc-links">
              <a className="btn btn-primary" href={`/${game}/`}>
                Play {GAME_NAME[game]}
              </a>
              {more && <a href={more.href}>{more.text}</a>}
            </p>
          </>
        )}
      </main>
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </div>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(<Scores />);
