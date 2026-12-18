import { useEffect, useState } from 'react';
import { wh, type PhraseInfo, type Results as R } from './api.ts';
import { fmtDay, fmtTenths, ordinal, slotName } from './format.ts';

function Phrase({ p }: { p: PhraseInfo }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="wh-phrase">
      <button type="button" className="wh-phrase-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {p.display}
      </button>
      {open && (
        <span className="wh-why" role="note">
          <span>{p.sense}.</span>{' '}
          <a href={p.url} target="_blank" rel="noreferrer noopener">
            {p.publisher.replace(' English Dictionary', '').replace(' Dictionary', '')} entry
          </a>
        </span>
      )}
    </span>
  );
}

/** Time, extra attempts and adjusted time together; then the route, with each phrase's meaning and source. */
export function Results({ runId, children }: { runId: number; children?: React.ReactNode }) {
  const [res, setRes] = useState<R | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    wh.results(runId).then(setRes).catch((e: Error) => setError(e.message));
  }, [runId]);

  if (error) return <p className="error-text">{error}</p>;
  if (!res) return <p className="muted">Loading…</p>;
  const { run } = res;
  const sc = run.score;
  const solved = run.status === 'done';

  const share = async () => {
    const label = res.date ? `${fmtDay(res.date, true)}, ${slotName(run.difficulty, res.slot)}` : `${run.difficulty} practice`;
    const text = `Word Handoff · ${label}\n${sc ? `${fmtTenths(sc.adjusted)} adjusted` : ''}${run.rewinds ? ` · ${run.rewinds} ${run.rewinds === 1 ? 'rewind' : 'rewinds'}` : ' · no rewinds'}\n${location.origin}/handoff/`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setCopied(true);
      }
    } catch {
      /* closed the share sheet */
    }
  };

  return (
    <div className="wh-results">
      {solved && sc ? (
        <>
          <h2 className="wh-solved">Solved{run.kind === 'practice' || (run.kind === 'daily' && !run.ranked) ? ', practice' : ''}.</h2>
          <dl className="wh-score">
            <div>
              <dt>Time</dt>
              <dd>{fmtTenths(sc.tenths)}</dd>
            </div>
            <div>
              <dt>Extra attempts</dt>
              <dd>
                {sc.extra} <span className="muted small">(+{sc.extra * 5}s)</span>
              </dd>
            </div>
            {sc.bank > 0 && (
              <div>
                <dt>Words shown</dt>
                <dd>+{sc.bank / 10}s</dd>
              </div>
            )}
            <div className="wh-score-main">
              <dt>Adjusted time</dt>
              <dd>{fmtTenths(sc.adjusted)}</dd>
            </div>
          </dl>
          <p className="muted small">
            {run.attempts} attempts for {run.links} links{run.rewinds ? `, ${run.rewinds} ${run.rewinds === 1 ? 'rewind' : 'rewinds'}` : ''}
            {run.hints ? `, ${run.hints} ${run.hints === 1 ? 'hint' : 'hints'}` : ''}.
            {res.place && ` ${ordinal(res.place.rank)} of ${res.place.of} on this puzzle so far.`}
            {!run.ranked && run.kind !== 'duel' && ' Practice doesn’t go on the leaderboard.'}
          </p>
        </>
      ) : (
        <h2 className="wh-solved">The route</h2>
      )}

      <ol className="wh-route" aria-label="The complete route">
        {res.route.map((r, i) => (
          <li key={i}>
            <span className="wh-route-words">
              {r.left.toUpperCase()} <strong>{r.word.toUpperCase()}</strong> {r.right.toUpperCase()}
            </span>
            <span className="wh-route-phrases">
              <Phrase p={r.phrases[0]} />
              <Phrase p={r.phrases[1]} />
            </span>
          </li>
        ))}
      </ol>
      <p className="muted small">Tap a phrase to see why it counts and the dictionary entry.</p>

      <div className="row">
        {solved && sc && (
          <button type="button" className="btn btn-ghost" onClick={share}>
            {copied ? 'Copied' : 'Share result'}
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
