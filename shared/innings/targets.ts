import type { Style } from './bowling.ts';

/** Two-over challenges, by bowler and level. Set by playing hundreds of each: a decent player wins about half. */
type ByLevel = readonly [number, number, number];
export const CHASE = { balls: 12, wickets: 2, runs: { fast: [25, 17, 11], swing: [22, 14, 9], offspin: [23, 14, 8], legspin: [18, 12, 7] } satisfies Record<Style, ByLevel> } as const;
/** The runs the batters need when you bowl. */
export const DEFEND = { balls: 12, wickets: 3, runs: { fast: [12, 12, 13], swing: [13, 12, 12], offspin: [11, 10, 9], legspin: [9, 8, 8] } satisfies Record<Style, ByLevel> } as const;
