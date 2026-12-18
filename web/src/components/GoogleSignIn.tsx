import { useEffect, useRef, useState } from 'react';
import { api, setSession, ApiError } from '../api.ts';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize(o: { client_id: string; callback(r: { credential: string }): void; ux_mode?: string; auto_select?: boolean }): void;
          renderButton(el: HTMLElement, o: Record<string, unknown>): void;
        };
      };
    };
  }
}

let clientId: Promise<string | null> | null = null;
let script: Promise<void> | null = null;

/** The Google client id from the server, fetched once. */
export function googleClientId(): Promise<string | null> {
  clientId ??= api
    .config()
    .then((c) => c.googleClientId)
    .catch(() => null);
  return clientId;
}

function loadScript(): Promise<void> {
  script ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      script = null;
      reject(new Error('Google sign-in didn’t load.'));
    };
    document.head.appendChild(s);
  });
  return script;
}

type Step = { kind: 'button' } | { kind: 'name'; credential: string; suggested: string; email: string } | { kind: 'waiting'; firstName: string };

/**
 * "Sign in with Google", plus the two things that can follow: picking a name
 * the first time, or being told the host needs to let you in.
 */
export function GoogleSignIn({ invite, onDone, onUnavailable }: { invite?: string; onDone?(): void; onUnavailable?(): void }) {
  const holder = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>({ kind: 'button' });
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const finish = (res: Awaited<ReturnType<typeof api.google>>, credential: string) => {
    if ('token' in res) {
      setSession({ token: res.token, user: res.user });
      onDone?.();
    } else {
      setName(res.suggested);
      setStep({ kind: 'name', credential, suggested: res.suggested, email: res.email });
    }
  };

  const send = async (credential: string, chosen?: string) => {
    setBusy(true);
    setError('');
    try {
      finish(await api.google(credential, { name: chosen, invite }), credential);
    } catch (e) {
      if (e instanceof ApiError && e.body.pending) setStep({ kind: 'waiting', firstName: String(e.body.firstName ?? '') });
      else setError(e instanceof ApiError ? e.message : 'Couldn’t reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (step.kind !== 'button') return;
    let gone = false;
    (async () => {
      const id = await googleClientId();
      if (!id) return onUnavailable?.();
      try {
        await loadScript();
      } catch (e) {
        return setError((e as Error).message);
      }
      if (gone || !holder.current || !window.google) return;
      window.google.accounts.id.initialize({ client_id: id, callback: (r) => void send(r.credential) });
      window.google.accounts.id.renderButton(holder.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: Math.min(320, holder.current.clientWidth || 320),
      });
    })();
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.kind]);

  if (step.kind === 'waiting') {
    return (
      <div className="panel stack" style={{ maxWidth: 460, gap: 10 }}>
        <h2>{step.firstName ? `Nearly there, ${step.firstName}` : 'Nearly there'}</h2>
        <p className="muted" style={{ margin: 0 }}>
          These games are for a small circle, and you’re not on the list yet. The host can see you asked. Once they let you in, sign in with
          Google again.
        </p>
        <button className="btn btn-ghost" onClick={() => setStep({ kind: 'button' })}>
          Try again
        </button>
      </div>
    );
  }

  if (step.kind === 'name') {
    return (
      <form
        className="panel stack"
        style={{ maxWidth: 460 }}
        onSubmit={(e) => {
          e.preventDefault();
          void send(step.credential, name.trim());
        }}
      >
        <h2>Pick your name</h2>
        <p className="muted" style={{ margin: 0 }}>
          This is what the circle sees on scores and in rooms. You’re signing in as {step.email}.
        </p>
        <div className="field">
          <label htmlFor="g-name">Name</label>
          <input id="g-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoComplete="nickname" autoFocus required />
        </div>
        {error && <p className="error-text">{error}</p>}
        <button className="btn btn-primary" disabled={busy || name.trim().length < 2}>
          Start playing
        </button>
      </form>
    );
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div ref={holder} className="gsi" style={{ minHeight: 44, maxWidth: 320 }} />
      {busy && <p className="muted small">Signing you in…</p>}
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
