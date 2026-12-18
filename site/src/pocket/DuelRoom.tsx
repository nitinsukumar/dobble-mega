import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Finished, RoundEnd } from './DuelEnd.tsx';
import { Bidding, oppName, Proving, Reveal } from './DuelPhases.tsx';
import { useDuel } from './useDuel.ts';

function Lobby({ code, joined }: { code: string; joined: boolean }) {
  const url = `${location.origin}/pocket/duel/${code}`;
  const [copied, setCopied] = useState(false);
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Pocket Letter duel', url });
      else await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      /* closed the share sheet, or no clipboard: the link is in the box to copy by hand */
    }
  };
  return (
    <section className="pl-play pl-lobby" aria-label="Duel lobby">
      <p className="pl-kicker">Your duel code</p>
      <p className="pl-code" aria-label={`Code ${code.split('').join(' ')}`}>
        {code}
      </p>
      <label className="pl-fine" htmlFor="pl-invite">
        Invite link
      </label>
      <input id="pl-invite" className="pl-input" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className="pl-btn primary" onClick={share}>
        {copied ? 'Copied ✓' : 'Copy invite link'}
      </button>
      <p className="pl-waiting" role="status">
        {joined ? 'Both here. Starting…' : <>Waiting for a friend<span className="pl-dots">…</span></>}
      </p>
    </section>
  );
}

/** The short line for refusals and offline sends, in one place so every phase shows it. */
function NoteLine({ note }: { note: { n: number; text: string } | null }) {
  const first = useRef(note);
  const [shown, setShown] = useState<typeof note>(null);
  useEffect(() => {
    if (note === first.current) return; // one from before this screen is old news
    setShown(note);
    const id = window.setTimeout(() => setShown(null), 2200);
    return () => clearTimeout(id);
  }, [note]);
  return shown ? (
    <p className="pl-note" role="status">
      {shown.text}
    </p>
  ) : null;
}

interface Props {
  code: string;
  token: string;
  onRematch(code: string): void;
  onAuthFail(): void;
}

/** One duel room: the socket, the badges that always show, and the screen for the phase the server is in. */
export function DuelRoom({ code, token, onRematch, onAuthFail }: Props) {
  const api = useDuel({ code, token, onRematch, onAuthFail });
  const { view, receivedAt, link, taken, expired } = api.state;

  if (expired) {
    return (
      <div className="pl-page">
        <h1 className="pl-h1">This duel has expired</h1>
        <p className="pl-muted">Duels last a couple of hours.</p>
        <Link href="/duel" className="pl-btn primary">
          Start a new duel
        </Link>
      </div>
    );
  }
  if (taken) {
    return (
      <div className="pl-page">
        <h1 className="pl-h1">Open in another tab</h1>
        <p className="pl-muted">This duel is being played somewhere else with your seat.</p>
        <button type="button" className="pl-btn primary" onClick={api.retake}>
          Play here instead
        </button>
      </div>
    );
  }
  if (!view) {
    return (
      <div className="pl-page">
        <p className="pl-muted" role="status">
          {link === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
        </p>
      </div>
    );
  }

  const props = { view, board: view.board!, receivedAt, api };
  let body;
  switch (view.phase) {
    case 'lobby':
      body = <Lobby code={view.code} joined={view.names[0] !== null && view.names[1] !== null} />;
      break;
    case 'bidding':
      body = <Bidding key={`b${view.round}`} {...props} />;
      break;
    case 'reveal':
      body = view.reveal && view.board && <Reveal key={`r${view.round}`} {...props} />;
      break;
    case 'proving':
      body = view.prove && view.board && <Proving key={`p${view.round}`} {...props} />;
      break;
    case 'roundEnd':
      body = view.board && <RoundEnd key={`e${view.round}`} {...props} />;
      break;
    default:
      body = <Finished view={view} board={props.board} receivedAt={receivedAt} api={api} />;
  }
  const live = view.phase !== 'lobby' && view.phase !== 'finished';
  return (
    <div className="pl-duel">
      {link !== 'open' && (
        <p className="pl-reconnect" role="status">
          Reconnecting…
        </p>
      )}
      <NoteLine note={api.state.note} />
      {live && (
        <p className="pl-vsbar" aria-label={`${view.names[view.you]} versus ${oppName(view)}`}>
          <span>{view.names[view.you]}</span>
          <b>
            {view.scores[view.you]} – {view.scores[view.you === 0 ? 1 : 0]}
          </b>
          <span>{oppName(view)}</span>
        </p>
      )}
      {body}
    </div>
  );
}
