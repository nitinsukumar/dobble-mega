import { useEffect, useState } from 'react';
import { Router, Route, Switch, Link, useRoute } from 'wouter';
import { BASE, api, useSession } from './api.ts';
import { Home } from './pages/Home.tsx';
import { Solo } from './pages/Solo.tsx';
import { RoomPage } from './pages/Room.tsx';
import { Profile } from './pages/Profile.tsx';
import { Leaderboard } from './pages/Leaderboard.tsx';
import { NameGate } from './components/NameGate.tsx';
import { initials } from './ui.ts';

export function Logo() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="25" cy="34" r="19" fill="#fffdf6" />
      <circle cx="41" cy="28" r="19" fill="#fffdf6" stroke="#1d2466" strokeWidth="3" />
      <path d="M33 31 36 22 39 31 48 34 39 37 36 46 33 37 24 34Z" fill="#ffc83a" />
    </svg>
  );
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const [active] = useRoute(href);
  return (
    <Link href={href} className="navlink" aria-current={active ? 'page' : undefined}>
      {children}
    </Link>
  );
}

export function TopBar() {
  const session = useSession();
  const [gate, setGate] = useState(false);
  return (
    <header className="topbar">
      <Link href="/" className="wordmark">
        <Logo />
        Glint
      </Link>
      <nav>
        <span className="hide-sm"><NavLink href="/solo">Solo</NavLink></span>
        <NavLink href="/leaderboard">Leaderboard</NavLink>
        {session ? (
          <Link href="/me" className="whoami" title="Your stats">
            <span className="avatar">{initials(session.user.name)}</span>
            <span className="hide-sm">{session.user.name}</span>
          </Link>
        ) : (
          <button className="btn btn-ghost btn-small" onClick={() => setGate(true)}>
            Pick a name
          </button>
        )}
      </nav>
      {gate && <NameGate onClose={() => setGate(false)} />}
    </header>
  );
}

export function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <TopBar />
      <main className="page">{children}</main>
    </div>
  );
}

export function App() {
  const session = useSession();
  // Check the saved session is still good (e.g. after the database was reset).
  useEffect(() => {
    if (session) api.me().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Router base={BASE}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/solo" component={Solo} />
        <Route path="/r/:code" component={RoomPage} />
        <Route path="/me" component={Profile} />
        <Route path="/u/:name" component={Profile} />
        <Route path="/leaderboard" component={Leaderboard} />
        <Route>
          <Page>
            <h1>Nothing here</h1>
            <p className="lede">
              That page doesn’t exist. <Link href="/">Go to the start</Link>.
            </p>
          </Page>
        </Route>
      </Switch>
    </Router>
  );
}
