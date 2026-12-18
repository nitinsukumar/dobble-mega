import { useEffect, useState } from 'react';
import type { Lexicon } from '../../../shared/pocket.ts';
import { loadLexicon, peekBoard, peekLexicon, pl, type BoardView, type ExampleView } from './api.ts';
import { appStorage, openAttempt, openAttemptNow, type Opened } from './save.ts';

export interface Loaded<B> { board: B; lexicon: Lexicon }

/** Fetches a public example and the play dictionary for its pack version. */
export function useExample(id: string): { loaded: Loaded<ExampleView> | null; error: string } {
  const [loaded, setLoaded] = useState<Loaded<ExampleView> | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setLoaded(null);
    setError('');
    pl.example(id)
      .then(async (board) => ({ board, lexicon: await loadLexicon(board.version) }))
      .then((l) => live && setLoaded(l))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [id]);
  return { loaded, error };
}

/** Runs an async loader on mount and whenever `key` changes; errors become text, and `retry` runs it again. */
export function useAsync<T>(load: () => Promise<T>, key: string, now?: () => T | null | undefined): { data: T | null; error: string; retry(): void } {
  const [nonce, setNonce] = useState(0);
  const id = `${key}#${nonce}`;
  // `now` gives the value synchronously when it is already cached, so the first frame is the real screen.
  const [state, setState] = useState<{ key: string; data: T | null; error: string }>(() => ({ key: id, data: now?.() ?? null, error: '' }));
  useEffect(() => {
    let live = true;
    const ready = now?.();
    if (ready) {
      setState((s) => (s.key === id && s.data ? s : { key: id, data: ready, error: '' }));
      return;
    }
    setState({ key: id, data: null, error: '' });
    load().then(
      (data) => live && setState({ key: id, data, error: '' }),
      (e: Error) => live && setState({ key: id, data: null, error: e.message }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const retry = () => setNonce((n) => n + 1);
  return state.key === id ? { data: state.data, error: state.error, retry } : { data: null, error: '', retry };
}

/** The same, with no waiting, when the board and dictionary were prefetched (see openAttemptNow). */
export function openBoardNow(id: string): Opened | null {
  const board = peekBoard(id);
  const lexicon = board && peekLexicon(board.version);
  return board && lexicon ? openAttemptNow(appStorage(), board, lexicon) : null;
}

/** Opens a board for play: restores its save, or migrates a v1 one. */
export function openBoard(board: BoardView): Promise<Opened> {
  return openAttempt(appStorage(), board, { loadLexicon, fetchBoard: pl.board });
}
