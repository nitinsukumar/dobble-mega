import { enableOffline } from '../offline.ts';
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { Link, Route, Router, Switch, useLocation, useParams } from 'wouter';
import { useSession } from '../../../web/src/api.ts';
import { SignInDialog, Who } from '../SignIn.tsx';
import { wh, type CatalogEntry, type Difficulty, type Today } from './api.ts';
import { fmtDay, fmtTenths, slotName, untilLabel } from './format.ts';
import { PuzzlePage } from './PuzzlePage.tsx';
import { DuelPage, Duels } from './Duels.tsx';
import { BoardsPage } from './Boards.tsx';
import { handoffMusic } from './music.ts';
import { MusicToggle } from '../MusicToggle.tsx';
import '@fontsource-variable/roboto-slab';
import '../site.css';
import './handoff.css';

function Masthead({ onSignIn }: { onSignIn(): void }) {
  const [loc] = useLocation();
  const tab = (href: string, label: string) => (
    <Link href={href} className={`wh-nav-link${(href === '/' ? loc === '/' : loc.startsWith(href)) ? ' on' : ''}`}>
      {label}
    </Link>
  );
  return (
    <header className="wh-top">
      <div className="wh-top-row">
        <a href="/" className="wh-site">
          nitinsugu.io
        </a>
        <span className="wh-top-end">
          <MusicToggle music={handoffMusic} label="Ticking clock sound" />
          <Who onSignIn={onSignIn} />
        </span>
      </div>
      <Link href="/" className="wh-mast">
        Word Handoff
      </Link>
      <nav className="wh-nav" aria-label="Word Handoff">
        {tab('/', 'Today')}
        {tab('/catalog', 'Catalog')}
        {tab('/duels', 'Duels')}
        {tab('/boards', 'Leaderboards')}
      </nav>
    </header>
  );
}

function statusLine(p: Today['puzzles'][number]): string {
  const r = p.run;
  if (!r) return 'Not started';
  if (r.status === 'done' && r.score) return `Solved in ${fmtTenths(r.score.adjusted)}`;
  if (r.status === 'abandoned') return 'Gave up';
  if (!r.ranked) return 'Unfinished';
  return `In progress, row ${r.rows + 1} of ${p.links}`;
}

function Home() {
  const session = useSession();
  const [today, setToday] = useState<Today | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    wh.today().then(setToday).catch((e: Error) => setError(e.message));
  }, [session?.token]);

  // Roll over at midnight India time without a reload.
  useEffect(() => {
    if (!today) return;
    const ms = today.nextRolloverAt - Date.now() + 1500;
    if (ms <= 0 || ms > 86_400_000) return;
    const t = setTimeout(() => wh.today().then(setToday).catch(() => {}), ms);
    return () => clearTimeout(t);
  }, [today]);

  if (error) return <p className="wh-page error-text">{error}</p>;
  if (!today) return <p className="wh-page muted">Loading…</p>;

  return (
    <div className="wh-page">
      <p className="wh-dateline">
        {fmtDay(today.today)}
        {today.phase === 'live' && <span> · Day {today.dayNumber}</span>}
      </p>

      {today.phase === 'live' ? (
        <ul className="wh-today">
          {today.puzzles.map((p) => (
            <li key={p.id}>
              <Link href={`/p/${p.id}`} className={`wh-card wh-card-${p.difficulty.toLowerCase()}${p.run?.status === 'done' ? ' is-done' : ''}`}>
                <span className="wh-card-name">{slotName(p.difficulty, p.slot)}</span>
                <span className="wh-card-len" aria-hidden="true">
                  {Array.from({ length: p.links + 1 }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>
                <span className="wh-card-meta">
                  {p.links} links · {statusLine(p)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : today.phase === 'before' ? (
        <div className="wh-empty">
          <h2>The first dailies arrive on {fmtDay(today.launch)}.</h2>
          <p>Until then, the Catalog is open for practice.</p>
        </div>
      ) : (
        <div className="wh-empty">
          <h2>No new dailies today.</h2>
          <p>All {today.scheduleDays * 3} published dailies are in the Catalog. New puzzles are being written.</p>
        </div>
      )}

      {today.phase === 'live' && (
        <p className="muted small">Ranked until midnight India time ({untilLabel(today.nextRolloverAt - Date.now())} left). Then they move to the Catalog.</p>
      )}

      <div className="wh-more">
        {today.tutorialId && (
          <Link href={`/p/${today.tutorialId}`} className="wh-more-link">
            <strong>New here?</strong> Play the tutorial
          </Link>
        )}
        <Link href="/catalog" className="wh-more-link">
          <strong>Catalog</strong> Practice boards and past dailies
        </Link>
        <Link href="/duels" className="wh-more-link">
          <strong>Duels</strong> Challenge a friend to the same puzzle
        </Link>
        <Link href="/boards" className="wh-more-link">
          <strong>Leaderboards</strong> Daily and weekly, Normal and Hard
        </Link>
      </div>
    </div>
  );
}

function Catalog() {
  const session = useSession();
  const [filter, setFilter] = useState<Difficulty | 'All'>('All');
  const [list, setList] = useState<CatalogEntry[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    wh.catalog(filter === 'All' ? undefined : filter).then((c) => setList(c.puzzles)).catch((e: Error) => setError(e.message));
  }, [filter, session?.token]);

  const label = (p: CatalogEntry) => (p.tutorial ? 'Tutorial' : p.date ? `${fmtDay(p.date, true)}, ${slotName(p.difficulty, p.slot)}` : `Practice ${p.id.replace(/^\D+0*/, '')}`);
  const status = { new: '', playing: 'In progress', tried: 'Tried', solved: 'Solved' } as const;
  return (
    <div className="wh-page">
      <h1 className="wh-h1">Catalog</h1>
      <p className="muted">Practice boards and past dailies. Hints are on, progress is saved, and nothing here goes on the leaderboard.{!session && ' You’re playing as a guest on this device.'}</p>
      <div className="wh-seg" role="group" aria-label="Difficulty">
        {(['All', 'Normal', 'Hard'] as const).map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
      </div>
      {error && <p className="error-text">{error}</p>}
      {!list ? (
        <p className="muted">Loading…</p>
      ) : (
        <ul className="wh-list">
          {list.map((p) => (
            <li key={p.id}>
              <Link href={`/p/${p.id}`} className="wh-list-item">
                <span className={`wh-diff wh-diff-${p.difficulty.toLowerCase()}`}>{p.difficulty}</span>
                <span className="wh-list-name">{label(p)}</span>
                <span className={`wh-list-status st-${p.status}`}>{status[p.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function App() {
  const [signIn, setSignIn] = useState(false);
  const open = () => setSignIn(true);
  return (
    <div className="wh">
      <Masthead onSignIn={open} />
      <main>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/catalog" component={Catalog} />
          <Route path="/p/:id">{() => <PuzzleRoute onSignIn={open} />}</Route>
          <Route path="/duels">{() => <Duels onSignIn={open} />}</Route>
          <Route path="/duel/:code">{() => <DuelRoute onSignIn={open} />}</Route>
          <Route path="/boards">{() => <BoardsPage onSignIn={open} />}</Route>
          <Route>
            <div className="wh-page">
              <p>Nothing here.</p>
              <Link href="/">Back to today</Link>
            </div>
          </Route>
        </Switch>
      </main>
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </div>
  );
}

function PuzzleRoute({ onSignIn }: { onSignIn(): void }) {
  const { id } = useParams<{ id: string }>();
  return <PuzzlePage key={id} id={id} onSignIn={onSignIn} />;
}
function DuelRoute({ onSignIn }: { onSignIn(): void }) {
  const { code } = useParams<{ code: string }>();
  return <DuelPage key={code} code={code} onSignIn={onSignIn} />;
}

enableOffline();
createRoot(document.getElementById('root')!).render(
  <Router base="/handoff">
    <App />
  </Router>,
);
