import { enableOffline } from '../offline.ts';
import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState } from 'react';
import { Router, Route, Switch, useLocation, useParams } from 'wouter';
import { useSession } from '../../../web/src/api.ts';
import { SignInDialog, Who } from '../SignIn.tsx';
import { caseApi, type EpisodeSummary } from './api.ts';
import { Player } from './Player.tsx';
import { caseMusic } from './music.ts';
import { MusicToggle } from '../MusicToggle.tsx';
import { GameHubLink } from '../GameHubLink.tsx';
import '../site.css';
import './case.css';

function Masthead({ onSignIn }: { onSignIn(): void }) {
  return (
    <header className="cc-top">
      <GameHubLink />
      <span className="cc-top-end">
        <MusicToggle music={caseMusic} label="Background music" />
        <Who onSignIn={onSignIn} />
      </span>
    </header>
  );
}

function Stars({ n, of = 3 }: { n: number; of?: number }) {
  return (
    <span className="cc-starrow" aria-label={`${n} of ${of} stars`}>
      {'★'.repeat(n)}
      <span>{'★'.repeat(Math.max(0, of - n))}</span>
    </span>
  );
}

function Shelf() {
  const session = useSession();
  const [, go] = useLocation();
  const [signIn, setSignIn] = useState(false);
  const [eps, setEps] = useState<EpisodeSummary[] | null>(null);
  const [board, setBoard] = useState<Awaited<ReturnType<typeof caseApi.board>>>([]);
  const [error, setError] = useState('');
  // the file is closed: the bed stays low
  useEffect(() => caseMusic.setIntensity(0.15), []);

  useEffect(() => {
    if (!session) return;
    caseApi
      .episodes()
      .then((e) => {
        setEps(e);
        if (e[0]) caseApi.board(e[0].id).then(setBoard).catch(() => {});
      })
      .catch((e: Error) => setError(e.message));
  }, [session]);

  return (
    <div className="cc-shelf">
      <Masthead onSignIn={() => setSignIn(true)} />
      <section className="cc-hero">
        <h1>
          Case <span className="cc-closed">Closed?</span>
        </h1>
        <p>The police have already written up the case. Read their summary, tap the line that doesn’t sit right, and prove what really happened.</p>
      </section>

      {!session && (
        <section className="cc-signin">
          <p>The case files are for the circle. Sign in with the same account you use for Glint.</p>
          <button className="btn btn-primary" onClick={() => setSignIn(true)}>
            Sign in
          </button>
        </section>
      )}

      {error && <p className="cc-error">{error}</p>}

      {session && eps && eps.length === 0 && <p className="cc-empty">No cases on the desk yet.</p>}

      {eps?.map((e) => {
        const p = e.progress;
        const next = Math.min(p.current?.chapter ?? p.done + 1, e.chapters.length);
        const waiting = !p.solved && e.chapters[next - 1]?.soon;
        const label = p.solved ? 'Read it again' : waiting ? `Chapter ${next} is still being written` : p.done === 0 && !p.current ? 'Open the file' : `Continue: chapter ${next}`;
        return (
          <article key={e.id} className="cc-file">
            <div className="cc-file-tab">Episode 1</div>
            <h2>{e.title}</h2>
            <p>{e.blurb}</p>
            <ol className="cc-chapters">
              {e.chapters.map((c, i) => (
                <li key={c.n} className={c.soon ? 'soon' : i < p.done ? 'done' : i === p.done ? 'now' : ''}>
                  <span>{c.soon ? 'Coming soon' : c.title}</span>
                  {i < p.done && <Stars n={p.stars[i] ?? 1} />}
                </li>
              ))}
            </ol>
            {p.solved && <p className="cc-solved">Case closed in {p.tries} {p.tries === 1 ? 'try' : 'tries'}.</p>}
            <button className="btn btn-primary" disabled={!!waiting} onClick={() => go(`/${e.id}`)}>
              {label}
            </button>
          </article>
        );
      })}

      {board.length > 0 && (
        <section className="cc-board">
          <h3>On the case</h3>
          <ul>
            {board.map((b) => (
              <li key={b.name}>
                <span>{b.name}</span>
                <span className="muted">{b.solved ? `closed it${b.tries ? ` in ${b.tries} ${b.tries === 1 ? 'try' : 'tries'}` : ''}` : `chapter ${Math.min(b.done + 1, 4)}`}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {signIn && <SignInDialog onClose={() => setSignIn(false)} title="Sign in to open the case" />}
    </div>
  );
}

function Play() {
  const { ep } = useParams<{ ep: string }>();
  const [, go] = useLocation();
  const session = useSession();
  const [episode, setEpisode] = useState<EpisodeSummary | null>(null);
  const [n, setN] = useState<number | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      caseApi.episodes().then((list) => {
        const e = list.find((x) => x.id === ep);
        if (!e) throw new Error('That case isn’t on the desk.');
        setEpisode(e);
        return e;
      }),
    [ep],
  );

  useEffect(() => {
    if (!session) return go('/');
    load()
      .then((e) => {
        const n = e.progress.solved ? 1 : Math.min(e.progress.current?.chapter ?? e.progress.done + 1, e.chapters.length);
        if (e.chapters[n - 1]?.soon) return go('/');
        setN(n);
      })
      .catch((e: Error) => setError(e.message));
  }, [session, load, go]);

  const onChapterDone = useCallback(
    async (done: number, stars: number) => {
      if (!episode) return;
      const p = episode.progress;
      // The last chapter is finished by the accusation, which the server records itself.
      if (!p.solved && done > p.done && done < episode.chapters.length) {
        const s = [...p.stars.slice(0, done - 1), stars];
        await caseApi.save(episode.id, { done, stars: s }).catch(() => {});
      }
      const e = await load().catch(() => null);
      const next = e?.chapters[done];
      if (!e || !next || next.soon) return go('/');
      setN(done + 1);
    },
    [episode, load, go],
  );

  if (error) return <div className="cc-page"><GameHubLink /><p className="cc-error">{error}</p><button className="btn btn-ghost" onClick={() => go('/')}>Back</button></div>;
  if (!episode || n === null) return <div className="cc-page cc-loading"><GameHubLink /><p>Opening the file…</p></div>;
  const resume = episode.progress.current?.chapter === n ? episode.progress.current : undefined;
  return <Player key={n} episode={episode} n={n} resume={resume} onChapterDone={onChapterDone} onExit={() => go('/')} />;
}

function App() {
  // the eerie bed runs everywhere in /case/, after the first tap
  useEffect(() => {
    caseMusic.start();
    return () => caseMusic.stop();
  }, []);
  return (
    <Router base="/case">
      <Switch>
        <Route path="/" component={Shelf} />
        <Route path="/:ep" component={Play} />
      </Switch>
    </Router>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(<App />);
