import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'wouter';
import { Page } from '../App.tsx';
import { NameGate } from '../components/NameGate.tsx';
import { GoogleSignIn } from '../components/GoogleSignIn.tsx';
import { api, ApiError } from '../api.ts';

/** What a visitor without an account sees, wherever they land. */
export function Private() {
  const [signIn, setSignIn] = useState(false);
  const [noGoogle, setNoGoogle] = useState(false);
  return (
    <Page bare>
      <section className="stack" style={{ maxWidth: 560, paddingTop: 'clamp(16px, 6vw, 64px)' }}>
        <h1>A private table</h1>
        <p className="lede" style={{ maxWidth: '40ch' }}>
          Glint is a spot-the-match game for a small circle of friends.{' '}
          {noGoogle ? 'To play, open the invite link someone in the circle sent you.' : 'If you’re in the circle, sign in with Google.'}
        </p>
        {!noGoogle && !signIn && <GoogleSignIn onUnavailable={() => setNoGoogle(true)} />}
        {signIn ? (
          <NameGate inline onClose={() => setSignIn(false)} />
        ) : (
          <div className="row">
            <button className="btn btn-ghost btn-small" onClick={() => setSignIn(true)}>
              Sign in with a recovery code instead
            </button>
          </div>
        )}
      </section>
    </Page>
  );
}

/** /join/:code: an invite link. */
export function Join() {
  const { code } = useParams<{ code: string }>();
  const [, navigate] = useLocation();
  const [state, setState] = useState<{ invitedBy?: string; error?: string } | null>(null);
  const [noGoogle, setNoGoogle] = useState(false);
  const [byName, setByName] = useState(false);

  useEffect(() => {
    api
      .invite(code)
      .then((r) => setState({ invitedBy: r.invitedBy }))
      .catch((e) => setState({ error: e instanceof ApiError ? e.message : 'Couldn’t reach the server. Check your connection.' }));
  }, [code]);

  return (
    <Page bare>
      <section className="stack" style={{ maxWidth: 560, paddingTop: 'clamp(16px, 6vw, 64px)' }}>
        {!state && <p className="lede">Checking your invite…</p>}
        {state?.error && (
          <>
            <h1>That link doesn’t work</h1>
            <p className="lede">{state.error}</p>
          </>
        )}
        {state?.invitedBy && (
          <>
            <h1>Welcome to Glint</h1>
            <p className="lede">Two cards, one shared symbol. Spot it first. Play on your own, or with the whole circle.</p>
            {noGoogle || byName ? (
              <NameGate inline invite={code} invitedBy={state.invitedBy} onClose={() => navigate('/')} onDone={() => navigate('/', { replace: true })} />
            ) : (
              <div className="panel stack" style={{ maxWidth: 460 }}>
                <h2>{state.invitedBy} invited you</h2>
                <p className="muted" style={{ margin: 0 }}>Sign in with Google and pick the name your friends will see. Nothing to remember.</p>
                <GoogleSignIn invite={code} onUnavailable={() => setNoGoogle(true)} onDone={() => navigate('/', { replace: true })} />
                <button className="btn btn-ghost btn-small" style={{ alignSelf: 'flex-start' }} onClick={() => setByName(true)}>
                  No Google account? Join with a name and code
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </Page>
  );
}
