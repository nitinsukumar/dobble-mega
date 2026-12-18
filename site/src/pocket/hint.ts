import type { Lexicon, State } from '../../../shared/pocket.ts';
import type { HintReply, HintRequest } from './hint.worker.ts';

/** Asks a worker for the row of the first move on a shortest route from the current state. */
export function requestHint(state: State, lexicon: Lexicon, fit: HintRequest['fit']): Promise<HintReply> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./hint.worker.ts', import.meta.url), { type: 'module' });
    } catch (e) {
      reject(e);
      return;
    }
    const done = (fn: () => void) => {
      clearTimeout(timer);
      worker.terminate();
      fn();
    };
    const timer = setTimeout(() => done(() => reject(new Error('hint timed out'))), 15_000);
    worker.onmessage = (e: MessageEvent<HintReply>) => done(() => resolve(e.data));
    worker.onerror = () => done(() => reject(new Error('hint failed')));
    worker.postMessage({ state, words: [...lexicon], fit } satisfies HintRequest);
  });
}
