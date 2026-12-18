// Runs the BFS off the main thread. Imports only the pure engine.
import { fitHash, shortest, type State } from '../../../shared/pocket.ts';

export interface HintRequest { state: State; words: string[]; fit: { salt: string; hashes: string[] } }
export type HintReply = { kind: 'row'; row: number } | { kind: 'won' } | { kind: 'none' };

self.addEventListener('message', (e: MessageEvent<HintRequest>) => {
  const { state, words, fit } = e.data;
  const hashes = new Set(fit.hashes);
  const route = shortest(state, (w) => hashes.has(fitHash(fit.salt, w)), new Set(words));
  const reply: HintReply = route === null ? { kind: 'none' } : route.length === 0 ? { kind: 'won' } : { kind: 'row', row: route[0].row };
  self.postMessage(reply);
});
