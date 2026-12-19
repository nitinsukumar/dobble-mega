import { BEATS, type Tier } from '../../../shared/lastcall.ts';

export const TIER_NAME: Record<Tier, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/** Fifteen beats: done, current, still to come. */
export function Pips({ beat, done }: { beat: number; done: number }) {
  return (
    <span className="lc-pips" role="img" aria-label={beat < 0 ? `${BEATS} letters` : `Letter ${Math.min(beat + 1, BEATS)} of ${BEATS}`}>
      {Array.from({ length: BEATS }, (_, i) => (
        <i key={i} className={i < done ? 'lc-pip-done' : i === beat ? 'lc-pip-now' : ''} />
      ))}
    </span>
  );
}

export function Wordmark({ small }: { small?: boolean }) {
  return (
    <span className={`lc-wordmark${small ? ' lc-wordmark-sm' : ''}`}>
      Last <span className="lc-wordmark-call">Call</span>
    </span>
  );
}
