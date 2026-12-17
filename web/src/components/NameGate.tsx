import { useState } from 'react';
import { api, setSession, ApiError } from '../api.ts';

interface Props {
  onClose(): void;
  /** called once the player is in, after they've seen their recovery code */
  onDone?(): void;
  /** with an invite, the player picks a new name; without, they sign in with a recovery code */
  invite?: string;
  invitedBy?: string;
  /** a modal over the page, or inline on a page of its own */
  inline?: boolean;
}

export function NameGate({ onClose, onDone, invite, invitedBy, inline }: Props) {
  const joining = !!invite;
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (joining) {
        const res = await api.createUser(name.trim(), invite!);
        setSession({ token: res.token, user: res.user });
        setRecovery(res.recoveryCode);
      } else {
        const res = await api.signIn(name.trim(), code.trim());
        setSession({ token: res.token, user: res.user });
        (onDone ?? onClose)();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const body = recovery ? (
    <div className="stack">
      <h2 id="gate-title">You’re in. Keep this code.</h2>
      <p className="muted" style={{ margin: 0 }}>
        This phone stays signed in as <strong style={{ color: '#fff' }}>{name.trim()}</strong>. The code is how you sign in on another
        phone or laptop. It won’t be shown again, so screenshot it or save it in your notes.
      </p>
      <div className="recovery">{recovery}</div>
      <div className="row">
        <button
          className="btn btn-ghost"
          onClick={() => {
            void navigator.clipboard?.writeText(recovery);
            setCopied(true);
          }}
        >
          {copied ? 'Copied' : 'Copy code'}
        </button>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={() => (onDone ?? onClose)()} autoFocus>
          Start playing
        </button>
      </div>
    </div>
  ) : (
    <form className="stack" onSubmit={submit}>
      <h2 id="gate-title">{joining ? (invitedBy ? `${invitedBy} invited you` : 'Pick your name') : 'Sign in'}</h2>
      <p className="muted" style={{ margin: 0 }}>
        {joining
          ? 'Pick the name your friends will see. No password: this device remembers you.'
          : 'Enter your name and the recovery code you saved when you joined.'}
      </p>
      <div className="field">
        <label htmlFor="gate-name">Name</label>
        <input
          id="gate-name"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={20}
          autoComplete="nickname"
          autoFocus
          required
        />
      </div>
      {!joining && (
        <div className="field">
          <label htmlFor="gate-code">Recovery code</label>
          <input
            id="gate-code"
            className="input code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="XXXX-XXXX-XXXX"
            autoComplete="off"
            required
          />
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
      <button className="btn btn-primary" disabled={busy || name.trim().length < 2}>
        {joining ? 'Join' : 'Sign in'}
      </button>
      {!inline && (
        <button type="button" className="btn btn-ghost btn-small" onClick={onClose}>
          Cancel
        </button>
      )}
    </form>
  );

  if (inline) return <div className="panel" style={{ maxWidth: 460 }}>{body}</div>;
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !recovery && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="gate-title">
        {body}
      </div>
    </div>
  );
}
