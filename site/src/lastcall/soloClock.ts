import { BEATS, BEAT_MS, COUNTDOWN_MS, GRACE_MS, MATCH_MS } from '../../../shared/lastcall.ts';

export interface Clock {
  phase: 'countdown' | 'playing' | 'done';
  /** whole seconds left in the countdown (3, 2, 1) */
  count: number;
  /** the beat on the rail; 0 during the countdown */
  beat: number;
  /** ms since beat 0 started (negative in the countdown) */
  t: number;
  /** ms into the current beat */
  inBeat: number;
}

/** Where a Solo run is, from ms since the Start tap. A tab that slept simply lands later. */
export function phaseAt(elapsed: number): Clock {
  const t = elapsed - COUNTDOWN_MS;
  if (t < 0) return { phase: 'countdown', count: Math.ceil(-t / 1000), beat: 0, t, inBeat: 0 };
  if (t >= MATCH_MS + GRACE_MS) return { phase: 'done', count: 0, beat: BEATS - 1, t, inBeat: BEAT_MS };
  const beat = Math.min(BEATS - 1, Math.floor(t / BEAT_MS));
  return { phase: 'playing', count: 0, beat, t, inBeat: Math.min(BEAT_MS, t - beat * BEAT_MS) };
}
