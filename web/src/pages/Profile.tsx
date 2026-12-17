import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { Page } from '../App.tsx';
import { api, setSession, useSession, type Stats } from '../api.ts';
import { Coach } from '../components/Coach.tsx';
import { CircleAdmin } from '../components/CircleAdmin.tsx';

type Tab = 'stats' | 'coach' | 'circle';
import { DECKS, type DeckId } from '../../../shared/deck.ts';
import { ago, ms, ordinal } from '../ui.ts';

export function Profile() {
  const params = useParams<{ name?: string }>();
  const session = useSession();
  const [, navigate] = useLocation();
  const mine = !params.name || params.name.toLowerCase() === session?.user.name.toLowerCase();
  const [data, setData] = useState<{ name: string; stats: Stats } | null>(null);
  const [error, setError] = useState('');
  const [tab, setTabState] = useState<Tab>(() => {
    const t = new URLSearchParams(location.search).get('tab');
    return t === 'coach' || t === 'circle' ? t : 'stats';
  });
  const setTab = (t: Tab) => {
    setTabState(t);
    history.replaceState(null, '', t === 'stats' ? location.pathname : `${location.pathname}?tab=${t}`);
  };

  useEffect(() => {
    setData(null);
    setError('');
    const req = params.name ? api.profile(params.name) : session ? api.me() : null;
    if (!req) return;
    req.then((r) => setData({ name: r.user.name, stats: r.stats })).catch((e) => setError(e.message));
  }, [params.name, session]);

  if (!params.name && !session) {
    return (
      <Page>
        <h1>No name yet</h1>
        <p className="lede">Pick a name from the top bar and your games will show up here.</p>
      </Page>
    );
  }

  return (
    <Page>
      {error && <p className="error-text">{error}</p>}
      {data && (
        <div className="stack" style={{ gap: 28 }}>
          <div className="row">
            <h1>{data.name}</h1>
            <span className="spacer" />
            {mine && session && (
              <button
                className="btn btn-ghost btn-small"
                onClick={() => {
                  if (confirm('Sign out on this device? You’ll need your recovery code to sign back in.')) {
                    void api.signOut().catch(() => {});
                    setSession(null);
                    navigate('/');
                  }
                }}
              >
                Sign out
              </button>
            )}
          </div>

          {mine && (
            <div className="tabs" role="tablist">
              {(['stats', 'coach', ...(session?.user.isAdmin ? ['circle'] : [])] as Tab[]).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} className="tab" onClick={() => setTab(t)}>
                  {t === 'stats' ? 'Stats' : t === 'coach' ? 'Coach' : 'Circle'}
                </button>
              ))}
            </div>
          )}
          {mine && tab === 'coach' && <Coach />}
          {mine && tab === 'circle' && session?.user.isAdmin && <CircleAdmin />}
          {(!mine || tab === 'stats') && (<>
          <div className="statgrid">
            <Stat v={data.stats.ratedGames ? data.stats.rating : '—'} k={data.stats.ratedGames ? `rating, ${data.stats.ratedGames} room games` : 'rating, after a room game'} />
            <Stat v={data.stats.games} k="games played" />
            <Stat v={`${data.stats.wins}/${data.stats.rushGames}`} k="rush games won" />
            <Stat v={data.stats.matches} k="matches found" />
            <Stat v={ms(data.stats.avgReactionMs)} k="average match time" />
            <Stat v={ms(data.stats.fastestMs)} k="fastest match" />
            <Stat v={data.stats.bestStreak} k="longest streak" />
            <Stat v={data.stats.hattrickBest || '—'} k="best hat-trick game" />
            <Stat v={data.stats.oddoneBest || '—'} k="best odd one out game" />
            <Stat v={data.stats.shrinkBest || '—'} k="best shrink run" />
          </div>

          <section>
            <h2 style={{ marginBottom: 12 }}>Best sprints</h2>
            <div className="statgrid">
              {(Object.keys(DECKS) as DeckId[]).map((d) => (
                <Stat key={d} v={data.stats.sprintBest[d] ?? '—'} k={`${DECKS[d].name} deck`} />
              ))}
            </div>
          </section>

          <section>
            <h2 style={{ marginBottom: 12 }}>Recent games</h2>
            {data.stats.recent.length === 0 ? (
              <p className="muted">
                No games yet. <Link href="/solo">Play a sprint</Link> to get on the board.
              </p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="history">
                  <thead>
                    <tr>
                      <th>Game</th>
                      <th>Result</th>
                      <th>Score</th>
                      <th>Avg</th>
                      <th>Against</th>
                      <th>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.stats.recent.map((g) => (
                      <tr key={g.id}>
                        <td>
                          {{ sprint: 'Sprint', training: 'Training', daily: 'Daily Glint', hattrick: 'Hat-trick', oddone: 'Odd one out', shrink: 'Shrink', rush: 'Rush' }[g.mode] ?? g.mode}, {DECKS[g.deck as DeckId]?.name ?? g.deck}
                          {g.modifiers.mono ? ', grey' : ''}
                          {g.modifiers.spin ? ', spin' : ''}
                          {g.modifiers.flash ? ', flash' : ''}
                        </td>
                        <td>
                          {g.mode !== 'rush' || g.players === 1 ? (
                            '—'
                          ) : (
                            <span className={`badge ${g.rank === 1 ? 'win' : ''}`}>
                              {g.rank === 1 ? 'Won' : ordinal(g.rank)}
                              {g.ratingDelta !== null ? ` ${g.ratingDelta >= 0 ? '+' : '−'}${Math.abs(Math.round(g.ratingDelta))}` : ''}
                            </span>
                          )}
                        </td>
                        <td className="n">{g.score}</td>
                        <td className="n">{ms(g.avgReactionMs)}</td>
                        <td className="muted">{g.opponents ?? '—'}</td>
                        <td className="muted">{ago(g.endedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          </>)}
        </div>
      )}
    </Page>
  );
}

function Stat({ v, k }: { v: React.ReactNode; k: string }) {
  return (
    <div className="stat">
      <div className="v">{v}</div>
      <div className="k">{k}</div>
    </div>
  );
}
