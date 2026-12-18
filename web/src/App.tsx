import { useEffect, useState } from 'react';
import { Router, Route, Switch, Link, useRoute } from 'wouter';
import { BASE, api, setSession, useSession } from './api.ts';
import { Home } from './pages/Home.tsx';
import { Solo } from './pages/Solo.tsx';
import { RoomPage } from './pages/Room.tsx';
import { Profile } from './pages/Profile.tsx';
import { Leaderboard } from './pages/Leaderboard.tsx';
import { Private, Join } from './pages/Private.tsx';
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

export function TopBar({ bare }: { bare?: boolean }) {
  const session = useSession();
  const [gate, setGate] = useState(false);
  return (
    <header className="topbar">
      <Link href="/" className="wordmark">
        <Logo />
        Glint
      </Link>
      {!bare && (
        <nav>
          {/* Home is the games site, outside Glint; the Glint wordmark goes to Glint's own start page. */}
          <a href="/" className="navlink">Home</a>
          <span className="hide-sm">
            <NavLink href="/solo">Solo</NavLink>
          </span>
          <NavLink href="/leaderboard">Leaderboard</NavLink>
          {session ? (
            <Link href="/me" className="whoami" title="Your stats and coach">
              <span className="avatar">{initials(session.user.name)}</span>
              <span className="hide-sm">{session.user.name}</span>
            </Link>
          ) : (
            <button className="btn btn-ghost btn-small" onClick={() => setGate(true)}>
              Sign in
            </button>
          )}
        </nav>
      )}
      {gate && <NameGate onClose={() => setGate(false)} />}
    </header>
  );
}

export function Page({ children, bare }: { children: React.ReactNode; bare?: boolean }) {
  return (
    <div className="shell">
      <TopBar bare={bare} />
      <main className="page">{children}</main>
    </div>
  );
}

export function App() {
  const session = useSession();
  // Check the saved session is still good, and pick up admin status.
  useEffect(() => {
    if (!session) return;
    api
      .me()
      .then((r) => {
        if (r.user.isAdmin !== session.user.isAdmin || r.user.name !== session.user.name) setSession({ ...session, user: r.user });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token]);

  return (
    <Router base={BASE}>
      <Switch>
        <Route path="/join/:code" component={Join} />
        {!session && <Route component={Private} />}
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
