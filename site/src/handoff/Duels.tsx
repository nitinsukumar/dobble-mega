import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useSession } from '../../../web/src/api.ts';
import { HandoffError, wh, type Difficulty, type DuelView, type RunView } from './api.ts';
import { fmtTenths, untilLabel } from './format.ts';
import { Play } from './Play.tsx';
import { Results } from './Results.tsx';

const inviteUrl = (code: string) => `${location.origin}/handoff/duel/${code}`;

function InviteBox({ d }: { d: DuelView }) {
  const [copied, setCopied] = useState(false);
  const url = inviteUrl(d.code);
  const share = async () => {
    const text = `Word Handoff duel: ${d.difficulty}, ${d.links} links. Same puzzle, best adjusted time wins.`;
    try {
      if (navigator.share) await navigator.share({ text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setCopied(true);
      }
    } catch {
      /* closed the share sheet */
    }
  };
  return (
    <div className="wh-invite">
      <label className="small" htmlFor={`inv-${d.code}`}>
        Invite link
      </label>
      <input id={`inv-${d.code}`} className="input" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      <div className="row">
        <button type="button" className="btn btn-primary btn-small" onClick={share}>
          {copied ? 'Copied' : 'Share invite'}
        </button>
        <span className="muted small">Expires in {untilLabel(d.expiresAt - d.serverNow)}.</span>
      </div>
    </div>
  );
}

function verdict(d: DuelView): string {
  const r = d.result;
  if (!r) return d.label;
  const them = d.them?.name ?? 'your friend';
  if (r.outcome === 'draw') return 'A draw: the same adjusted time.';
  if (r.outcome === 'none') return 'Nobody finished before the duel expired. No winner.';
  if (r.reason === 'completion') return r.outcome === 'win' ? `You win: ${them} didn’t finish in time.` : `${them} wins: you didn’t finish in time.`;
  return r.outcome === 'win' ? `You beat ${them}.` : `${them} wins.`;
}

export function Duels({ onSignIn }: { onSignIn(): void }) {
  const session = useSession();
  const [, go] = useLocation();
  const [list, setList] = useState<DuelView[] | null>(null);
  const [error, setError] = useState('');
  const [offer, setOffer] = useState<Difficulty | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!session) return;
    wh.duels().then(setList).catch((e: Error) => setError(e.message));
  }, [session?.token]);

  async function create(difficulty: Difficulty) {
    setBusy(true);
    setError('');
    setOffer(null);
    try {
      const d = await wh.createDuel(difficulty);
      go(`/duel/${d.code}`);
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof HandoffError && e.body.other) setOffer(e.body.other as Difficulty);
    } finally {
      setBusy(false);
    }
  }

  if (!session) {
    return (
      <div className="wh-page">
        <h1 className="wh-h1">Duels</h1>
        <p>Send a friend a link. You both get the same fresh puzzle, each with your own clock. Best adjusted time wins.</p>
        <button type="button" className="btn btn-primary" onClick={onSignIn}>
          Sign in to duel
        </button>
      </div>
    );
  }
  return (
    <div className="wh-page">
      <h1 className="wh-h1">Duels</h1>
      <p className="muted">Pick a difficulty and send the link. When your friend joins, you’re both dealt a puzzle neither of you has opened. One go each, no hints, and showing the word bank adds 15 seconds; you have 24 hours.</p>
      <div className="row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => create('Normal')}>
          Challenge on Normal
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => create('Hard')}>
          Challenge on Hard
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}
      {offer && (
        <button type="button" className="btn btn-ghost btn-small" onClick={() => create(offer)}>
          Use {offer} instead
        </button>
      )}

      <h2 className="wh-h2">Your duels</h2>
      {!list ? (
        <p className="muted">Loading…</p>
      ) : list.length === 0 ? (
        <p className="muted">No duels yet.</p>
      ) : (
        <ul className="wh-list">
          {list.map((d) => (
            <li key={d.code}>
              <Link href={`/duel/${d.code}`} className="wh-list-item">
                <span className={`wh-diff wh-diff-${d.difficulty.toLowerCase()}`}>{d.difficulty}</span>
                <span className="wh-list-name">{d.role === 'creator' ? (d.opponent ? `vs ${d.opponent}` : 'Open invite') : `vs ${d.creator}`}</span>
                <span className="wh-list-status">{d.phase === 'final' ? verdict(d).split(':')[0] : d.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DuelPage({ code, onSignIn }: { code: string; onSignIn(): void }) {
  const session = useSession();
  const [, go] = useLocation();
  const [d, setD] = useState<DuelView | null>(null);
  const [run, setRun] = useState<RunView | null>(null);
  const [error, setError] = useState('');
  const [offer, setOffer] = useState<Difficulty | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => wh.duel(code).then(setD).catch((e: Error) => setError(e.message));
  useEffect(() => {
    if (session) void refresh();
  }, [code, session?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  // While waiting on the other player, look again every 15 seconds.
  useEffect(() => {
    if (!d || d.phase === 'final' || run) return;
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [d, run]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    setOffer(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof HandoffError && e.body.other) setOffer(e.body.other as Difficulty);
    } finally {
      setBusy(false);
    }
  };

  if (!session) {
    return (
      <div className="wh-page">
        <h1 className="wh-h1">A Word Handoff duel</h1>
        <p>Sign in to see the challenge and play. Same puzzle for both of you, your own clock, best adjusted time wins.</p>
        <button type="button" className="btn btn-primary" onClick={onSignIn}>
          Sign in
        </button>
      </div>
    );
  }
  if (error && !d) return <p className="wh-page error-text">{error}</p>;
  if (!d) return <p className="wh-page muted">Loading…</p>;

  if (run && run.status === 'playing') {
    return (
      <div className="wh-page wh-page-play">
        <h1 className="wh-title-small">
          Duel vs {d.them?.name ?? 'friend'} <span className="muted">{d.difficulty}</span>
        </h1>
        <Play initial={run} onDone={(r) => { setRun(r); void refresh(); }} />
      </div>
    );
  }

  const me = d.you;
  return (
    <div className="wh-page">
      <p className="wh-kicker">Duel</p>
      <h1 className="wh-start-title">
        {d.creator} vs {d.opponent ?? '…'}
      </h1>
      <p className="wh-start-meta">
        <span className={`wh-diff wh-diff-${d.difficulty.toLowerCase()}`}>{d.difficulty}</span>
        <span>{d.links} missing words</span>
      </p>

      {d.phase === 'final' && d.result ? (
        <div className={`wh-verdict v-${d.result.outcome}`} role="status">
          <h2>{verdict(d)}</h2>
          <dl className="wh-vs">
            <div>
              <dt>You</dt>
              <dd>{d.result.you ? `${fmtTenths(d.result.you.adjusted)}` : 'Didn’t finish'}</dd>
              {d.result.you && <dd className="muted small">{fmtTenths(d.result.you.tenths)}, {d.result.you.extra} extra {d.result.you.extra === 1 ? 'attempt' : 'attempts'}{d.result.you.bank ? ', words shown' : ''}</dd>}
            </div>
            <div>
              <dt>{d.them?.name}</dt>
              <dd>{d.result.them ? `${fmtTenths(d.result.them.adjusted)}` : 'Didn’t finish'}</dd>
              {d.result.them && <dd className="muted small">{fmtTenths(d.result.them.tenths)}, {d.result.them.extra} extra {d.result.them.extra === 1 ? 'attempt' : 'attempts'}{d.result.them.bank ? ', words shown' : ''}</dd>}
            </div>
          </dl>
        </div>
      ) : (
        <p className="wh-state" role="status">
          {d.label}
        </p>
      )}

      {d.phase === 'open' && d.role === 'creator' && <InviteBox d={d} />}

      {d.phase === 'open' && d.role === 'visitor' && (
        <div className="stack">
          <p>
            {d.creator} challenges you to a {d.difficulty} puzzle. You’ll both get the same one; your clock starts when you press Start.
          </p>
          <button type="button" className="btn btn-primary wh-big" disabled={busy} onClick={() => act(async () => setD(await wh.joinDuel(code)))}>
            Accept the duel
          </button>
          {offer && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => act(async () => setD(await wh.joinDuel(code, offer)))}>
              Play {offer} instead
            </button>
          )}
        </div>
      )}

      {d.phase === 'playing' && me && (me.state === 'not-started' || me.state === 'playing') && (
        <button type="button" className="btn btn-primary wh-big" disabled={busy}
          onClick={() => act(async () => setRun(await wh.startDuel(code)))}>
          {me.state === 'playing' ? 'Continue your go' : 'Start'}
        </button>
      )}

      {error && <p className="error-text">{error}</p>}

      {me?.runId && me.state === 'finished' && (
        <details className="wh-details" open={d.phase === 'final'}>
          <summary>Your route</summary>
          <Results runId={me.runId} />
        </details>
      )}

      {d.phase === 'final' && d.role !== 'visitor' && d.opponent && (
        <div className="row">
          {d.rematch ? (
            <Link href={`/duel/${d.rematch}`} className="btn btn-primary">
              Go to the rematch
            </Link>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act(async () => go(`/duel/${(await wh.rematch(code)).code}`))}>
              Rematch
            </button>
          )}
          {offer && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => act(async () => go(`/duel/${(await wh.rematch(code, offer)).code}`))}>
              Rematch on {offer}
            </button>
          )}
        </div>
      )}
      <p>
        <Link href="/duels">All your duels</Link>
      </p>
    </div>
  );
}
