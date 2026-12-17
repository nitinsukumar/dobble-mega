import { useState } from 'react';
import { api, setSession, ApiError } from '../api.ts';

interface Props {
  onClose(): void;
  /** called once the player has a name, after they've seen their recovery code */
  onDone?(): void;
  reason?: string;
}

export function NameGate({ onClose, onDone, reason }: Props) {
  const [mode, setMode] = useState<'new' | 'existing'>('new');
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
      if (mode === 'new') {
        const res = await api.createUser(name.trim());
        setSession({ token: res.token, user: res.user });
        setRecovery(res.recoveryCode);
      } else {
        const res = await api.signIn(name.trim(), code.trim());
        setSession({ token: res.token, user: res.user });
        (onDone ?? onClose)();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t reach the server. Check your connection and try again.');
      if (err instanceof ApiError && err.status === 409) setMode('existing');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !recovery && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="gate-title">
        {recovery ? (
          <div className="stack">
            <h2 id="gate-title">Keep this code</h2>
            <p className="muted" style={{ margin: 0 }}>
              It’s how you sign in as <strong style={{ color: '#fff' }}>{name.trim()}</strong> on another phone or browser. It
              won’t be shown again.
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
                Done
              </button>
            </div>
          </div>
        ) : (
          <form className="stack" onSubmit={submit}>
            <h2 id="gate-title">{mode === 'new' ? 'Pick a name' : 'Sign in'}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {reason ??
                (mode === 'new'
                  ? 'Your name shows to other players and keeps your scores. No password needed.'
                  : 'Enter your name and the recovery code you got when you made it.')}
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
            {mode === 'existing' && (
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
              {mode === 'new' ? 'Use this name' : 'Sign in'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                setMode(mode === 'new' ? 'existing' : 'new');
                setError('');
              }}
            >
              {mode === 'new' ? 'I already have a name' : 'Make a new name instead'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
