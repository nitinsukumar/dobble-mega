import type { Match } from './match.ts';

/** How sure of yourself a player you play for is in this match, 0 to 1, with the bat and with the ball. It starts level and moves with every ball. */
export interface Confidence { bat: number; bowl: number }
export const LEVEL = 0.4;
export const HIGH = 0.75;
export const confidence = (m: Match, id: string): Confidence => ((m.sure ??= {})[id] ??= { bat: LEVEL, bowl: LEVEL });
const clamp = (n: number) => Math.max(0.05, Math.min(1, n));

/** It drifts back to level: you have to keep earning it. */
const settle = (n: number) => n - (n - LEVEL) * 0.07;
interface Ball { runs: number; out?: unknown; extra?: string | null; landed?: number; /** bowled at the change of pace the plan wanted */ varied?: boolean; contact?: { how: string; shot: { id: string } } | null }
/** What the ball just bowled by you did for it. */
export function afterBowling(c: Confidence, b: Ball) {
  const how = b.contact?.how;
  const by = b.out ? 0.25 : b.extra ? -0.08 : b.runs >= 6 ? -0.14 : b.runs >= 4 ? -0.1 : (b.landed ? 0.04 : 0) + (b.landed && b.varied ? 0.03 : 0) + (how === 'miss' || how === 'edge' ? 0.06 : 0) + (b.runs ? -0.01 : 0.01);
  c.bowl = clamp(settle(c.bowl) + by);
}
/** And the ball you just faced. */
export function afterBatting(c: Confidence, b: Ball) {
  if (b.out) { c.bat = LEVEL; return; }
  const how = b.contact?.how;
  const good = how === 'middle' || how === 'good';
  c.bat = clamp(settle(c.bat) + (how === 'miss' || how === 'edge' ? -0.06 : b.runs >= 4 ? 0.1 : good ? 0.04 : 0.01));
}
export const inWords = (n: number) => (n >= HIGH ? 'High' : n >= 0.3 ? 'Steady' : 'Low');
