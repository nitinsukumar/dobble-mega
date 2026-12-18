import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { announce, type Move, type State } from '../../../shared/pocket.ts';
import { sfx } from '../../../web/src/sound.ts';
import type { Shake } from './game.ts';

export interface BoardProps {
  state: State;
  fit: [boolean, boolean, boolean];
  onTap(row: number, col: number): void;
  disabled?: boolean;
  /** a row to light up (the tutorial uses it) */
  highlightRow?: number | null;
  /** the row a hint marked: pulses until the next move */
  hintRow?: number | null;
  /** when set, only this tile answers a tap, and it pulses */
  coach?: { row: number; col: number } | null;
  /** the move that was just played: drives the flip, the arc into the pocket and the check pop */
  lastMove?: Move | null;
  /** the tap that was just rejected: drives the shake and the reason line */
  shake?: Shake | null;
  /** accessible name for the board */
  label?: string;
  /** no sound or haptics: a board you watch (the opponent's, a replay) */
  quiet?: boolean;
  /** a board you watch live (the opponent's): soft cues, no haptics */
  soft?: boolean;
}

const ROWS = [0, 1, 2];
const COLS = [0, 1, 2, 3];
// Twelve pocket letters burst out of the pocket when the board is won.
const BURST = Array.from({ length: 12 }, (_, i) => ({ a: (i / 12) * 360 + (i % 2 ? 10 : -6), d: 62 + ((i * 37) % 44) }));

let moveSeq = 0;
const moveIds = new WeakMap<Move, number>();
/** A stable number per move object, so animations replay for each new move and only then. */
const moveId = (m: Move) => {
  let id = moveIds.get(m);
  if (id === undefined) moveIds.set(m, (id = ++moveSeq));
  return id;
};

interface Fly { id: number; dx: number; dy: number; letter: string }

/**
 * The 3 x 4 board and its pocket. Pure presentation: the caller owns the state and passes taps back up.
 * Sound, haptics and every animation follow the `lastMove` and `shake` props, so a duel can render it
 * from server state and get the same feel.
 */
export const Board = memo(function Board({ state, fit, onTap, disabled, highlightRow, hintRow, coach, lastMove, shake, label, quiet, soft }: BoardProps) {
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const pocketEl = useRef<HTMLDivElement>(null);
  const [cur, setCur] = useState({ row: 0, col: 0 });
  const [fly, setFly] = useState<Fly | null>(null);
  const seen = useRef({ move: lastMove ?? null, shake: shake ?? null });

  const won = fit.every(Boolean);
  const focus = coach ?? cur;
  const lastId = lastMove ? moveId(lastMove) : 0;

  // Runs before paint, so the arc starts on the same frame as the flip.
  useLayoutEffect(() => {
    if (lastMove && lastMove !== seen.current.move) {
      const from = tiles.current[lastMove.row * 4 + lastMove.col]?.getBoundingClientRect();
      const to = pocketEl.current?.getBoundingClientRect();
      if (from && to) {
        setFly({ id: moveId(lastMove), letter: lastMove.out, dx: to.left + to.width / 2 - (from.left + from.width / 2), dy: to.top + to.height / 2 - (from.top + from.height / 2) });
      }
      if (quiet) {
        /* watched, not played: no sound or haptics */
      } else if (soft) {
        if (fit[lastMove.row]) sfx.softChime();
        else sfx.softTick();
      } else if (won) sfx.streak();
      else if (fit[lastMove.row]) sfx.fit();
      else sfx.swap();
    }
    if (shake && shake !== seen.current.shake && !quiet) sfx.invalid();
    if (!lastMove) setFly(null);
    seen.current = { move: lastMove ?? null, shake: shake ?? null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMove, shake]);

  const enabled = (row: number, col: number) => !disabled && (!coach || (coach.row === row && coach.col === col));

  const move = (row: number, col: number) => {
    setCur({ row, col });
    tiles.current[row * 4 + col]?.focus();
  };
  const onKey = (e: KeyboardEvent, row: number, col: number) => {
    const d: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    const step = d[e.key];
    if (step) {
      e.preventDefault();
      move(Math.min(2, Math.max(0, row + step[0])), Math.min(3, Math.max(0, col + step[1])));
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      move(row, e.key === 'Home' ? 0 : 3);
    }
  };

  const live = shake ? { key: `s${shake.n}`, text: shake.text } : lastMove ? { key: `m${lastId}`, text: announce(state, lastMove) } : null;

  return (
    <div className={`pl-board${won ? ' won' : ''}`} onPointerDown={sfx.unlock}>
      <div className="pl-grid" role="group" aria-label={label ?? 'Pocket Letter board'}>
        {ROWS.map((r) => (
          <div key={r} className={`pl-row${fit[r] ? ' fits' : ''}${highlightRow === r ? ' hl' : ''}${hintRow === r ? ' hint' : ''}`} style={{ '--i': r } as CSSProperties}>
            {COLS.map((c) => {
              const letter = state[r][c];
              const isLast = lastMove && lastMove.row === r && lastMove.col === c;
              const shaking = shake && shake.row === r && shake.col === c;
              const faceKey = shaking ? `s${shake.n}` : isLast ? `m${lastId}` : 'rest';
              const on = enabled(r, c);
              const cls = ['pl-tile', coach && coach.row === r && coach.col === c ? 'coach' : '', coach && !on ? 'dim' : ''].filter(Boolean).join(' ');
              return (
                <button
                  key={c}
                  ref={(el) => {
                    tiles.current[r * 4 + c] = el;
                  }}
                  type="button"
                  className={cls}
                  tabIndex={focus.row === r && focus.col === c ? 0 : -1}
                  aria-disabled={!on || undefined}
                  aria-label={`Row ${r + 1}, letter ${c + 1}, ${letter}. Swap with pocket ${state[3]}`}
                  onFocus={() => setCur({ row: r, col: c })}
                  onKeyDown={(e) => onKey(e, r, c)}
                  onClick={() => on && onTap(r, c)}
                >
                  <span key={faceKey} className={`pl-face${shaking ? ' shake' : isLast ? ' flip' : ''}`}>
                    {letter}
                  </span>
                  {fly && isLast && fly.id === lastId && (
                    <span key={fly.id} className="pl-fly" aria-hidden="true" style={{ '--dx': `${fly.dx}px`, '--dy': `${fly.dy}px` } as CSSProperties}>
                      {fly.letter}
                    </span>
                  )}
                </button>
              );
            })}
            <span className="pl-tick">
              {fit[r] && (
                <span key={lastMove && lastMove.row === r ? lastId : 'rest'} className={`pl-check${lastMove && lastMove.row === r ? ' pop' : ''}`}>
                  <span aria-hidden="true">✓</span>
                  <span className="sr-only">fits</span>
                </span>
              )}
            </span>
          </div>
        ))}
      </div>

      <div className="pl-pocket-wrap">
        <div className="pl-pocket" ref={pocketEl}>
          <span className="pl-pocket-label">pocket</span>
          <span key={lastId} className={`pl-pocket-letter${lastMove ? ' land' : ''}`}>
            {state[3]}
          </span>
        </div>
        {won && lastMove && (
          <div className="pl-burst" aria-hidden="true">
            {BURST.map((b, i) => (
              <span key={i} style={{ '--a': `${b.a}deg`, '--d': `${b.d}px`, '--k': i } as CSSProperties}>
                {state[3]}
              </span>
            ))}
          </div>
        )}
      </div>

      <p className="pl-reason" aria-hidden="true">
        {shake?.text ?? ''}
      </p>
      <div className="sr-only" aria-live="polite" role="status">
        {live && <span key={live.key}>{live.text}</span>}
      </div>
    </div>
  );
});
