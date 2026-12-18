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
  /** the row a hint marked, pulsing until the next move */
  hintRow?(g: PocketHook): number | null;
  /** between the theme and the board: prompts */
  above?(g: PocketHook): ReactNode;
  /** under the pocket: win panel, notes */
  below?(g: PocketHook): ReactNode;
  /** once, when the third row fits */
  onWin?(g: PocketHook): void;
  /** right under the theme: the board's number and level, practice flag */
  meta?: ReactNode;
  /** replaces the swap counter, undo and start-over row */
  tools?(g: PocketHook): ReactNode;
}

/** The board page for a game whose state the caller already holds (the path's attempt keeps its own so it can save it). */
export function PlayView({ g, board, coach, highlightRow, hintRow, above, below, onWin, meta, tools }: PlayProps & { g: PocketHook }) {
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
      {meta}
      <div className="pl-above">{above?.(g)}</div>
      <Board
        state={g.state}
        fit={g.fit}
        onTap={g.tap}
        disabled={g.won}
        coach={coach?.(g) ?? null}
        highlightRow={highlightRow?.(g) ?? null}
        hintRow={hintRow?.(g) ?? null}
        lastMove={g.lastMove}
        shake={g.shake}
        label={`${board.theme.name} board`}
      />
      {tools ? (
        tools(g)
      ) : (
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
      )}
      {below?.(g)}
    </section>
  );
}

/**
 * One solo board with its theme line, swap counter and undo. The tutorial and the animals example render
 * this; a path board renders PlayView with their own game. Callers key it by board id so
 * a new board starts a new game.
 */
export function Play(props: PlayProps) {
  const g = usePocketGame(props.board, props.lexicon);
  return <PlayView {...props} g={g} />;
}
