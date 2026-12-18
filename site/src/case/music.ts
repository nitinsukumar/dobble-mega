import { createMusic } from '../music.ts';
import { eerie } from '../music-scores.ts';

/** Case Closed?'s score: one ambient bed that runs across the shelf and every chapter. Master about -18 dBFS. */
export const caseMusic = createMusic(eerie, { key: 'case.music', level: 0.18 });
