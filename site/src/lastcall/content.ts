// The supplied lc-en-v1 kit, bundled so Solo works offline and without the server.
import sequences from '../../../lastcall-kit/content/sequences.json?raw';
import words from '../../../lastcall-kit/content/words.txt?raw';
import familiar from '../../../lastcall-kit/content/familiar.txt?raw';
import { parsePack, type Pack } from '../../../shared/lastcall.ts';

let pack: Pack | null = null;
export const getPack = (): Pack => (pack ??= parsePack(JSON.parse(sequences), words, familiar));
