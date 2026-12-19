import { BEATS, BEAT_MS, GRACE_MS, MATCH_MS } from '../../../shared/lastcall.ts';

export interface Clock {
  phase: 'playing' | 'done';
  /** The board on the rail. */
  beat: number;
  /** ms since the first board started */
  t: number;
  /** ms into the current beat */
  inBeat: number;
}

/** Where a Solo run is, from ms since the first input. */
export function phaseAt(t: number): Clock {
  if (t >= MATCH_MS + GRACE_MS) return { phase: 'done', beat: BEATS - 1, t, inBeat: BEAT_MS };
  const beat = Math.min(BEATS - 1, Math.floor(t / BEAT_MS));
  return { phase: 'playing', beat, t, inBeat: Math.min(BEAT_MS, t - beat * BEAT_MS) };
}
