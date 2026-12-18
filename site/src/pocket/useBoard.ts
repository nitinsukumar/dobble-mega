import { useEffect, useState } from 'react';
import type { Lexicon } from '../../../shared/pocket.ts';
import { loadLexicon, pl, type BoardView, type ExampleView } from './api.ts';
import { appStorage, openAttempt, type Opened } from './save.ts';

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

/** Runs an async loader on mount and whenever `key` changes; errors become text. */
export function useAsync<T>(load: () => Promise<T>, key: string): { data: T | null; error: string } {
  const [state, setState] = useState<{ key: string; data: T | null; error: string }>({ key, data: null, error: '' });
  useEffect(() => {
    let live = true;
    setState({ key, data: null, error: '' });
    load().then(
      (data) => live && setState({ key, data, error: '' }),
      (e: Error) => live && setState({ key, data: null, error: e.message }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state.key === key ? { data: state.data, error: state.error } : { data: null, error: '' };
}

/** Opens a board for play: restores its save, or migrates a v1 one. */
export function openBoard(board: BoardView): Promise<Opened> {
  return openAttempt(appStorage(), board, { loadLexicon, fetchBoard: pl.day });
}
