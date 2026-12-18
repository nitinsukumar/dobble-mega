import { useEffect, useState } from 'react';
import { api, inviteLink, type Circle as CircleData } from '../../../web/src/api.ts';
import { ago, initials } from '../../../web/src/ui.ts';

/** The host's view of the circle: who's in, and invite links to send. One circle for every game on the site. */
export function Circle() {
  const [data, setData] = useState<CircleData | null>(null);
  const [note, setNote] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [emailNote, setEmailNote] = useState('');
  const [emailError, setEmailError] = useState('');

  const load = () => api.circle().then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);

  const share = async (code: string, who: string | null) => {
    const url = inviteLink(code);
    const text = `${who ? `${who}, ` : ''}join me on ${location.host}, a few games for friends: ${url}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${location.host} invite`, text, url });
        return;
      } catch {
        /* cancelled: copy instead */
      }
    }
    await navigator.clipboard?.writeText(url);
    setCopied(code);
    setTimeout(() => setCopied(null), 1800);
  };

  const allow = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError('');
    try {
      await api.allowEmail(email.trim(), emailNote.trim());
      setEmail('');
      setEmailNote('');
      await load();
    } catch (err) {
      setEmailError((err as Error).message);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const inv = await api.createInvite(note.trim());
      setFresh(inv.code);
      setNote('');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (error) return <p className="error-text">{error}</p>;
  if (!data) return <p className="muted">Loading your circle…</p>;
  const active = data.members.filter((m) => !m.disabled);
  const removed = data.members.filter((m) => m.disabled);

  return (
    <div className="setup">
      <section className="stack" style={{ gap: 18 }}>
        {data.requests.length > 0 && (
          <div className="panel stack" style={{ gap: 10, borderColor: 'var(--glint)' }}>
            <h2>Asking to join</h2>
            <p className="muted" style={{ margin: 0 }}>These people signed in with Google but aren’t in the circle yet.</p>
            <ul className="plist">
              {data.requests.map((r) => (
                <li key={r.email}>
                  <span className="avatar">{initials(r.name)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>{r.name}</div>
                    <div className="tag" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {r.email}, asked {ago(r.createdAt)}
                    </div>
                  </div>
                  <button
                    className="btn btn-primary btn-small"
                    onClick={async () => {
                      await api.allowEmail(r.email, r.name);
                      await load();
                    }}
                  >
                    Let in
                  </button>
                  <button
                    className="btn btn-ghost btn-small"
                    onClick={async () => {
                      await api.dismissRequest(r.email);
                      await load();
                    }}
                  >
                    Ignore
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {data.google && (
          <>
            <div>
              <h2>Add a friend</h2>
              <p className="muted" style={{ margin: '6px 0 0' }}>
                Add their Google email. Then they open {location.host}, tap Sign in, then Continue with Google, and they’re in.
              </p>
            </div>
            <form className="stack" style={{ gap: 8 }} onSubmit={allow}>
              <div className="joinrow">
                <input
                  className="input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="friend@gmail.com"
                  aria-label="Friend’s Google email"
                  required
                />
                <button className="btn btn-primary">Let in</button>
              </div>
              <input
                className="input"
                value={emailNote}
                onChange={(e) => setEmailNote(e.target.value)}
                placeholder="Who is it? (optional, just for you)"
                aria-label="Who the email belongs to"
                maxLength={40}
              />
              {emailError && <p className="error-text">{emailError}</p>}
            </form>
            {data.allowed.length > 0 && (
              <ul className="plist">
                {data.allowed.map((a) => (
                  <li key={a.email}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>{a.note || a.email}</div>
                      <div className="tag">{a.note ? `${a.email}, ` : ''}hasn’t signed in yet</div>
                    </div>
                    <button
                      className="btn btn-danger btn-small"
                      onClick={async () => {
                        await api.disallowEmail(a.email);
                        await load();
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        <div>
          <h2>{data.google ? 'Or send an invite link' : 'Invite someone'}</h2>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Each link lets one person join. It expires after 7 days. Send it on WhatsApp or anywhere.
          </p>
        </div>
        <form className="joinrow" onSubmit={create}>
          <input
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Who is it for? (optional)"
            aria-label="Who the invite is for"
            maxLength={40}
          />
          <button className="btn btn-primary">Make link</button>
        </form>
        {data.invites.length > 0 && (
          <ul className="plist">
            {data.invites.map((i) => (
              <li key={i.code} style={{ outline: fresh === i.code ? '2px solid var(--glint)' : undefined }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{i.note || 'Invite link'}</div>
                  <div className="tag" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {inviteLink(i.code).replace(/^https?:\/\//, '')}, expires {new Date(i.expiresAt).toLocaleDateString()}
                  </div>
                </div>
                <button className="btn btn-ghost btn-small" onClick={() => share(i.code, i.note)}>
                  {copied === i.code ? 'Copied' : 'Send'}
                </button>
                <button
                  className="btn btn-danger btn-small"
                  onClick={async () => {
                    await api.revokeInvite(i.code);
                    await load();
                  }}
                >
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <aside className="panel stack">
        <div className="row">
          <h3>Your circle</h3>
          <span className="spacer" />
          <span className="muted small">{active.length === 1 ? '1 person' : `${active.length} people`}</span>
        </div>
        <ul className="plist">
          {active.map((m) => (
            <li key={m.id}>
              <span className="avatar">{initials(m.name)}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>
                  {m.name}
                  {m.isAdmin && <span className="muted small"> (host)</span>}
                </div>
                <div className="tag">
                  {m.lastSeen ? `on ${ago(m.lastSeen)}` : 'not played yet'}, {m.games} games{m.email ? `, ${m.email}` : ''}
                </div>
              </div>
              {!m.isAdmin && (
                <button
                  className="btn btn-danger btn-small"
                  onClick={async () => {
                    if (!confirm(`Remove ${m.name} from the circle? They’ll be signed out everywhere. Their games stay in the history.`)) return;
                    await api.setMemberDisabled(m.id, true);
                    await load();
                  }}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {removed.length > 0 && (
          <>
            <h3 style={{ marginTop: 8 }}>Removed</h3>
            <ul className="plist">
              {removed.map((m) => (
                <li key={m.id} style={{ opacity: 0.6 }}>
                  <span className="avatar">{initials(m.name)}</span>
                  <div style={{ flex: 1 }}>{m.name}</div>
                  <button
                    className="btn btn-ghost btn-small"
                    onClick={async () => {
                      await api.setMemberDisabled(m.id, false);
                      await load();
                    }}
                  >
                    Let back in
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  );
}
