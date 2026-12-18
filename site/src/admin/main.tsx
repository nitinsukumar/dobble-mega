import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { api, setSession, useSession } from '../../../web/src/api.ts';
import { SignInDialog, Who } from '../SignIn.tsx';
import { Circle } from './Circle.tsx';
import '../site.css';
import './admin.css';

type Access = 'checking' | 'host' | 'not-host';

/**
 * The host's page for the whole site. The saved session only decides what to
 * show; the server checks the host on every admin call.
 */
function Admin() {
  const session = useSession();
  const [signIn, setSignIn] = useState(false);
  const [access, setAccess] = useState<Access>('checking');

  useEffect(() => {
    if (!session) return;
    setAccess('checking');
    api
      .me()
      .then((r) => {
        if (r.user.isAdmin !== session.user.isAdmin || r.user.name !== session.user.name) setSession({ ...session, user: r.user });
        setAccess(r.user.isAdmin ? 'host' : 'not-host');
      })
      .catch(() => setAccess('not-host'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token]);

  return (
    <div className="adm">
      <header className="adm-top">
        <a href="/" className="adm-mark">
          nitinsugu<span>.io</span>
        </a>
        <Who onSignIn={() => setSignIn(true)} />
      </header>

      <main className="adm-main">
        <h1>Admin</h1>
        {!session ? (
          <div className="panel stack adm-note">
            <p style={{ margin: 0 }}>Sign in as the host to manage the site.</p>
            <button className="btn btn-primary" onClick={() => setSignIn(true)}>
              Sign in
            </button>
          </div>
        ) : access === 'checking' ? (
          <p className="muted">Checking your account…</p>
        ) : access === 'not-host' ? (
          <div className="panel stack adm-note">
            <p style={{ margin: 0 }}>Only the host can open this page.</p>
            <a className="btn btn-ghost" href="/">
              Back to the games
            </a>
          </div>
        ) : (
          <>
            <section className="adm-section">
              <h2>The circle</h2>
              <p className="muted adm-lede">Who can sign in. One circle covers every game on the site.</p>
              <Circle />
            </section>
          </>
        )}
      </main>
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Admin />);
