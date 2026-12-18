import { useEffect, type ReactNode } from 'react';
import type { Lexicon, Tap } from '../../../shared/pocket.ts';
import type { BoardView } from './api.ts';
import { Board } from './Board.tsx';
import type { PocketHook } from './useGame.ts';
import { usePocketGame } from './useGame.ts';

export interface PlayProps {
  board: BoardView;
  lexicon: Lexicon;
  /** a tile to coach: only that tile answers, until this returns null */
  coach?(g: PocketHook): Tap | null;
  highlightRow?(g: PocketHook): number | null;
  /** between the theme and the board: prompts */
  above?(g: PocketHook): ReactNode;
  /** under the pocket: win panel, notes */
  below?(g: PocketHook): ReactNode;
  /** once, when the third row fits */
  onWin?(g: PocketHook): void;
}

/**
 * One solo board with its theme line, swap counter and undo. The tutorial, the animals example and
 * (in Task 4) the daily and archive pages all render this; they differ only in the slots.
 */
export function Play({ board, lexicon, coach, highlightRow, above, below, onWin }: PlayProps) {
  const g = usePocketGame(board, lexicon);
  useEffect(() => {
    if (g.won) onWin?.(g);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.won]);

  return (
    <section className="pl-play" aria-label={`Theme: ${board.theme.name}`}>
      <header className="pl-theme">
        <p className="pl-theme-name">{board.theme.name}</p>
        <p className="pl-theme-clue">{board.theme.clue}</p>
      </header>
      <div className="pl-above">{above?.(g)}</div>
      <Board
        state={g.state}
        fit={g.fit}
        onTap={g.tap}
        disabled={g.won}
        coach={coach?.(g) ?? null}
        highlightRow={highlightRow?.(g) ?? null}
        lastMove={g.lastMove}
        shake={g.shake}
        label={`${board.theme.name} board`}
      />
      <div className="pl-tools">
        <span className="pl-count" aria-live="off">
          Swaps <b>{g.moves.length}</b>
        </span>
        <button type="button" className="pl-link" onClick={g.undo} disabled={g.moves.length === 0 || g.won}>
          Undo
        </button>
        <button type="button" className="pl-link" onClick={g.reset} disabled={g.moves.length === 0 || g.won}>
          Start over
        </button>
      </div>
      {below?.(g)}
    </section>
  );
}
