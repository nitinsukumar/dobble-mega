import { BEATS, BOARD } from '../../../shared/lastcall.ts';

/**
 * One continuous rail. Tiles are keyed by their position in the stream and placed at
 * (index − beat) steps, so at the bell every tile slides one step left: the outgoing tile
 * leaves off the left edge and the small preview grows into the fifth slot.
 */
export function Rail({ stream, beat, used, dim }: { stream: string; beat: number; used: boolean[] | null; dim?: boolean }) {
  const last = beat >= BEATS - 1;
  const tiles = [];
  for (let i = Math.max(0, beat - 1); i <= Math.min(stream.length - 1, beat + BOARD + 1); i++) {
    const slot = i - beat;
    const kind = slot < 0 ? 'gone' : slot === 0 ? 'out' : slot < BOARD ? 'in' : slot === BOARD ? 'next' : 'later';
    const on = slot >= 0 && slot < BOARD && used?.[slot];
    tiles.push(
      <div
        key={i}
        className={`lc-tile lc-${kind}${on ? ' lc-on' : ''}`}
        style={{ ['--slot' as string]: slot }}
        aria-hidden="true"
      >
        <span className="lc-letter">{stream[i]}</span>
        {kind === 'out' && (
          <span className="lc-tag">
            <span className="lc-tag-icon">⇠</span> Leaving
          </span>
        )}
        {kind === 'next' && <span className="lc-tag">Next</span>}
      </div>,
    );
  }
  const board = stream.slice(beat, beat + BOARD);
  const next = last ? null : stream[beat + BOARD];
  return (
    <div className={`lc-rail${dim ? ' lc-dim' : ''}`}>
      <p className="lc-sr">
        Letters {board.split('').join(' ')}. {board[0]} is leaving. {next ? `Next letter ${next}.` : 'Last call.'}
      </p>
      <div className="lc-track">{tiles}</div>
      {last && (
        <div className="lc-lastcall" aria-hidden="true">
          Last call
        </div>
      )}
    </div>
  );
}
