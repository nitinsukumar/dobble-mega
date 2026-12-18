import { useEffect, useState } from 'react';
import type { Lexicon } from '../../../shared/pocket.ts';
import { loadLexicon, pl, type ExampleView } from './api.ts';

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
