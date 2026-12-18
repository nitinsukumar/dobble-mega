import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Link } from 'wouter';
import { shareText } from '../../../shared/pocket.ts';
import type { BoardView, PathEntry, Reveal } from './api.ts';
import { copyText, shareOrCopy } from './share.ts';

export type RevealState = { status: 'loading' } | { status: 'ok'; data: Reveal } | { status: 'offline' };

export interface ResultProps {
  board: BoardView;
  swaps: number;
  assisted: boolean;
  practice: boolean;
  /** the three finished words */
  rows: string[];
  /** the pocket's journey: the starting letter, then the letter picked up after each swap */
  pockets: string[];
  reveal: RevealState;
  /** your lowest unassisted swap count on this board, if any */
  best: number | null;
  /** this finish just set it */
  newBest: boolean;
  /** the next unsolved board after this one on the path, wrapping; null when every board is solved */
  next: PathEntry | null;
  /** a first solve that finished a section or the whole path: "Easy complete!" */
  celebrate: string | null;
  onRetry(): void;
  onAgain(): void;
}

/** A short-lived message under the buttons. */
function useToast(): [string, (msg: string) => void] {
  const [msg, setMsg] = useState('');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    msg,
    (m) => {
      setMsg(m);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setMsg(''), 2200);
    },
  ];
}

export function Result({ board, swaps, assisted, practice, rows, pockets, reveal, best, newBest, next, celebrate, onRetry, onAgain }: ResultProps) {
  const [toast, say] = useToast();
  const [pasteText, setPasteText] = useState('');
  const [showPockets, setShowPockets] = useState(0);
  const [word, setWord] = useState('');
  const [note, setNote] = useState('');
  const par = reveal.status === 'ok' ? reveal.data : null;

  const share = async () => {
    if (!par) return;
    const text = shareText({ id: board.id, swaps, par: par.par, assisted });
    const r = await shareOrCopy(text);
    if (r === 'fallback') setPasteText(text);
    else if (r !== 'cancelled') say(r === 'copied' ? 'Copied' : 'Shared');
  };

  const report = async (e: FormEvent) => {
    e.preventDefault();
    const w = word.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(w)) return say('Enter a four-letter word');
    const text = `Pocket Letter report · ${board.id} · theme ${board.theme.name} · word ${w} · ${note.trim() || 'no note'}`;
    if (await copyText(text)) say('Copied');
    else setPasteText(text);
  };

  const others = par ? par.accepted.filter((w) => !rows.includes(w)) : [];

  return (
    <div className="pl-result" role="region" aria-label="Result">
      {celebrate && (
        <p className="pl-celebrate" role="status">
          {celebrate}
        </p>
      )}
      <p className="pl-result-line" aria-live="polite">
        <span className="pl-r1">
          Solved in <b>{swaps}</b>
        </span>
        {par && (
          <>
            {' · '}
            <span className="pl-r2">
              Best possible <b>{par.par}</b>
            </span>
          </>
        )}
        {reveal.status === 'loading' && (
          <>
            {' · '}
            <span className="pl-r2 pl-dots">Best possible …</span>
          </>
        )}
      </p>
      {reveal.status === 'offline' && (
        <p className="pl-note">
          Par shows when you're online.{' '}
          <button type="button" className="pl-link" onClick={onRetry}>
            Try again
          </button>
        </p>
      )}
      <p className="pl-badges">
        {par?.best && !assisted && <span className="pl-badge perfect">Perfect</span>}
        {assisted && <span className="pl-badge">Used help</span>}
        {practice && <span className="pl-badge">Practice</span>}
      </p>
      {practice && <p className="pl-note">A practice run: your first solve already counts.</p>}
      {par && par.legalOpenings !== undefined && par.optimalOpenings !== undefined && (
        <p className="pl-note">
          {par.optimalOpenings} of {par.legalOpenings} opening moves keep par in reach.
        </p>
      )}
      {best !== null && (
        <p className={`pl-best${newBest ? ' new' : ''}`} role="status">
          Your best: <b>{best}</b>
          {newBest && <span className="pl-badge perfect pl-best-new"> New best!</span>}
        </p>
      )}

      <div className="pl-result-actions">
        {next && (
          <Link href={`/play/${next.id}`} className="pl-btn primary pl-wide">
            Next puzzle →
          </Link>
        )}
        {par && (
          <button type="button" className="pl-btn" onClick={share}>
            Share
          </button>
        )}
        <button type="button" className="pl-btn" onClick={() => setShowPockets((n) => n + 1)}>
          Replay my pockets
        </button>
        <button type="button" className="pl-btn" onClick={onAgain}>
          Play again
        </button>
        <Link href="/" className={`pl-btn${next ? '' : ' primary'}`}>
          Back to path
        </Link>
      </div>
      <p className="pl-toast" role="status">
        {toast}
      </p>
      {pasteText && (
        <textarea className="pl-paste" readOnly rows={4} value={pasteText} aria-label="Copy this text" onFocus={(e) => e.currentTarget.select()} />
      )}

      {showPockets > 0 && (
        <ol key={showPockets} className="pl-pockets" aria-label="Your pocket letters, in order">
          {pockets.map((p, i) => (
            <li key={i} style={{ '--k': i } as CSSProperties}>
              {p}
            </li>
          ))}
        </ol>
      )}

      {others.length > 0 && (
        <details className="pl-others">
          <summary>Other accepted answers for {board.theme.name}</summary>
          <p>{others.join(' · ')}</p>
        </details>
      )}

      <details className="pl-report">
        <summary>Report a word</summary>
        <form onSubmit={report}>
          <label>
            Word
            <input value={word} onChange={(e) => setWord(e.target.value)} maxLength={4} autoCapitalize="characters" autoComplete="off" />
          </label>
          <label>
            Note
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} autoComplete="off" />
          </label>
          <button type="submit" className="pl-btn">
            Copy report
          </button>
        </form>
      </details>
    </div>
  );
}
