import { useState } from 'react';
import { GoogleSignIn } from '../../web/src/components/GoogleSignIn.tsx';
import { NameGate } from '../../web/src/components/NameGate.tsx';
import { api, setSession, useSession } from '../../web/src/api.ts';

/** Initials for the avatar. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/**
 * The one sign-in for every game on the site: Google, or a recovery code.
 * Same accounts and the same saved session as Glint.
 */
export function SignInDialog({ onClose, title = 'Sign in' }: { onClose(): void; title?: string }) {
  const [withCode, setWithCode] = useState(false);
  const [noGoogle, setNoGoogle] = useState(false);
  if (withCode || noGoogle) return <NameGate onClose={onClose} />;
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal stack" role="dialog" aria-modal="true" aria-labelledby="signin-title">
        <h2 id="signin-title">{title}</h2>
        <p className="muted" style={{ margin: 0 }}>
          One sign-in for every game here. If you play Glint, you’re already in.
        </p>
        <GoogleSignIn onDone={onClose} onUnavailable={() => setNoGoogle(true)} />
        <div className="row">
          <button className="btn-link" onClick={() => setWithCode(true)}>
            Sign in with a recovery code instead
          </button>
          <span className="spacer" />
          <button className="btn btn-ghost btn-small" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/** Avatar and name when signed in; a Sign in button when not. */
export function Who({ onSignIn }: { onSignIn(): void }) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  if (!session) {
    return (
      <button className="btn btn-ghost btn-small" onClick={onSignIn}>
        Sign in
      </button>
    );
  }
  return (
    <div className="who">
      {/* Only the host sees this; the server checks again on every admin call. */}
      {session.user.isAdmin && (
        <a href="/admin" className="who-admin">
          Admin
        </a>
      )}
      <button className="who-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="avatar">{initials(session.user.name)}</span>
        <span className="who-name">{session.user.name}</span>
      </button>
      {open && (
        <div className="who-menu">
          <button
            className="btn btn-ghost btn-small"
            onClick={async () => {
              await api.signOut().catch(() => {});
              setSession(null);
              setOpen(false);
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
