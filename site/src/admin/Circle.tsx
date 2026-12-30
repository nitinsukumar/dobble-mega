import { useEffect, useState } from 'react';
import { api, inviteLink, type Circle as CircleData } from '../../../web/src/api.ts';
import { ago, initials } from '../../../web/src/ui.ts';
import { ALL_GAMES, type ActivityEvent } from '../../../shared/activity.ts';
import { GAME_NAME, dayHeading, describeEvent } from './describe.ts';

type Member = CircleData['members'][number];
type FeedEvent = ActivityEvent & { userId: number; name: string };

const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/**
 * The host's view of everyone on the site: who's been playing, which games,
 * and each player's recent plays. Anyone with a Google account can sign in.
 */
export function Circle() {
  const [data, setData] = useState<CircleData | null>(null);
  const [feed, setFeed] = useState<FeedEvent[]>([]);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);

  const load = () =>
    Promise.all([api.circle(), api.recentActivity()])
      .then(([c, f]) => {
        setData(c);
        setFeed(f.events);
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);

  if (error) return <p className="error-text">{error}</p>;
  if (!data) return <p className="muted">Loading players…</p>;
  const active = data.members.filter((m) => !m.disabled);
  const removed = data.members.filter((m) => m.disabled);
  const { summary } = data;

  return (
    <div className="setup">
      <section className="stack" style={{ gap: 18 }}>
        <p className="adm-sum">
          {summary.activeDay} {summary.activeDay === 1 ? 'person' : 'people'} were active in the last 24 hours and {summary.activeWeek} this week, out of{' '}
          {active.length} {active.length === 1 ? 'player' : 'players'}.
        </p>

        <table className="adm-table">
          <caption className="sr-only">Plays per game</caption>
          <thead>
            <tr>
              <th scope="col">Game</th>
              <th scope="col">This week</th>
              <th scope="col">Players this week</th>
              <th scope="col">All time</th>
            </tr>
          </thead>
          <tbody>
            {ALL_GAMES.map((g) => (
              <tr key={g}>
                <th scope="row">{GAME_NAME[g]}</th>
                <td>{summary.games[g].week}</td>
                <td>{summary.games[g].players}</td>
                <td>{summary.games[g].total}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small" style={{ margin: '-8px 0 0' }}>
          Pocket Letter, Bellwether and Last Call are counted from 20 December 2026 on. Plays only count when the player is signed in.
        </p>

        <div>
          <h2>Players</h2>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Anyone with a Google account can sign in. Tap a player to see what they played.
          </p>
        </div>
        <ul className="plist">
          {active.map((m) => (
            <MemberRow key={m.id} m={m} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} onChanged={load} />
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

        <Invites invites={data.invites} onChanged={load} />
      </section>

      <aside className="panel stack">
        <h3>Recent plays</h3>
        {feed.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Nothing played yet.
          </p>
        ) : (
          <EventList events={feed} withName />
        )}
      </aside>
    </div>
  );
}

function MemberRow({ m, open, onToggle, onChanged }: { m: Member; open: boolean; onToggle(): void; onChanged(): void }) {
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    setError('');
    api
      .memberActivity(m.id)
      .then((r) => setEvents(r.events))
      .catch((e) => setError(e.message));
  }, [open, m.id]);
  const played = ALL_GAMES.filter((g) => m.counts[g] > 0);

  return (
    <li className={`adm-member${open ? ' is-open' : ''}`}>
      <button className="adm-member-head" aria-expanded={open} onClick={onToggle}>
        <span className="avatar">{initials(m.name)}</span>
        <span className="adm-member-who">
          <span className="adm-member-name">
            {m.name}
            {m.isAdmin && <span className="muted small"> (host)</span>}
          </span>
          <span className="tag">
            {m.lastActive ? `active ${ago(m.lastActive)}` : 'hasn’t played yet'}
            {m.email ? `, ${m.email}` : ''}
          </span>
        </span>
        <span className="adm-member-total">
          <strong>{m.plays}</strong> {m.plays === 1 ? 'play' : 'plays'}
        </span>
      </button>
      {played.length > 0 && (
        <ul className="adm-chips" aria-label={`${m.name}’s plays per game`}>
          {played.map((g) => (
            <li key={g}>
              {GAME_NAME[g]} <strong>{m.counts[g]}</strong>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="adm-member-more">
          {error ? (
            <p className="error-text">{error}</p>
          ) : !events ? (
            <p className="muted">Loading…</p>
          ) : events.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              No plays recorded yet.
            </p>
          ) : (
            <EventList events={events} />
          )}
          <p className="muted small" style={{ margin: 0 }}>
            Joined {new Date(m.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
            {m.invitedBy ? `, invited by ${m.invitedBy}` : ''}.
          </p>
          {!m.isAdmin && (
            <div className="row">
              <button
                className="btn btn-ghost btn-small"
                onClick={async () => {
                  await api.setMemberInnings(m.id, !m.innings);
                  onChanged();
                }}
              >
                {m.innings ? 'Take away The Long Innings' : 'Let them play The Long Innings'}
              </button>
              <button
                className="btn btn-danger btn-small"
                onClick={async () => {
                  if (!confirm(`Remove ${m.name}? They’ll be signed out everywhere and can’t sign in again until you let them back in. Their history stays.`)) return;
                  await api.setMemberDisabled(m.id, true);
                  onChanged();
                }}
              >
                Remove {m.name}
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Plays grouped under Today / Yesterday / a date, newest first. */
function EventList({ events, withName = false }: { events: (ActivityEvent & { name?: string })[]; withName?: boolean }) {
  const groups: { day: string; items: typeof events }[] = [];
  for (const e of events) {
    const day = dayHeading(e.at);
    if (groups.at(-1)?.day !== day) groups.push({ day, items: [] });
    groups.at(-1)!.items.push(e);
  }
  return (
    <div className="adm-events">
      {groups.map((g) => (
        <section key={g.day}>
          <h4>{g.day}</h4>
          <ul>
            {g.items.map((e, i) => {
              const d = describeEvent(e);
              return (
                <li key={`${e.at}-${i}`}>
                  <span className="adm-ev-main">
                    {withName && <strong>{e.name} </strong>}
                    <span className="adm-ev-game">{d.game}</span> {d.what}
                  </span>
                  <span className="adm-ev-meta">
                    {d.outcome && <span>{d.outcome}</span>}
                    <time dateTime={new Date(e.at).toISOString()}>{time(e.at)}</time>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Invite links still let someone without Google make an account with a recovery code. */
function Invites({ invites, onChanged }: { invites: CircleData['invites']; onChanged(): void }) {
  const [note, setNote] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState('');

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

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const inv = await api.createInvite(note.trim());
      setFresh(inv.code);
      setNote('');
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <details className="adm-invites" open={invites.length > 0 || undefined}>
      <summary>Invite someone without Google</summary>
      <p className="muted" style={{ margin: '8px 0 10px' }}>
        People with Google just sign in. For anyone else, make a link: it lets one person pick a name and get a recovery code. It expires after 7 days.
      </p>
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
      {error && <p className="error-text">{error}</p>}
      {invites.length > 0 && (
        <ul className="plist" style={{ marginTop: 10 }}>
          {invites.map((i) => (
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
                  onChanged();
                }}
              >
                Cancel
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
