import { useCallback, useState } from 'react';
import type { Lexicon, Tap } from '../../../shared/pocket.ts';
import { fitTester, type BoardView } from './api.ts';
import { PocketGame, type Snapshot, type TapResult } from './game.ts';

export interface PocketHook extends Snapshot {
  tap(row: number, col: number): TapResult;
  undo(): void;
  reset(): void;
}

/**
 * Solo game state for one board. `tap` applies the move synchronously through the game object and then
 * asks React to render the new snapshot, so rapid taps never see a stale state.
 */
export function usePocketGame(board: Pick<BoardView, 'words' | 'pocket' | 'fit'>, lexicon: Lexicon, initialTaps?: Tap[]): PocketHook {
  // One game per mounted board: callers key the component by board id to start another.
  const [game] = useState(() => new PocketGame(board, lexicon, fitTester(board.fit), initialTaps));
  const [snap, setSnap] = useState(() => game.snapshot());
  const tap = useCallback(
    (row: number, col: number) => {
      const r = game.tap(row, col);
      setSnap(game.snapshot());
      return r;
    },
    [game],
  );
  const undo = useCallback(() => {
    if (game.undo()) setSnap(game.snapshot());
  }, [game]);
  const reset = useCallback(() => {
    game.reset();
    setSnap(game.snapshot());
  }, [game]);
  return { ...snap, tap, undo, reset };
}
