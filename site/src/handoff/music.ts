import { createMusic } from '../music.ts';
import { clock } from '../music-scores.ts';

/** Word Handoff's ticking clock: plays only while a puzzle is on screen. */
export const handoffMusic = createMusic(clock, { key: 'handoff.music', level: 0.26 });
