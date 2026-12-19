import type { SoloRun } from './store.ts';

const TIER_NAME = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Spoiler-free: the date or tier, the score and the rescue count. Never the words. */
export function shareText(run: SoloRun, score: number, rescues: number): string {
  const head = run.daily ? `Last Call daily, ${run.daily}${run.replay ? ' (replay)' : ''}` : `Last Call practice (${TIER_NAME[run.tier]})`;
  return `${head}\n${plural(score, 'point')}, ${plural(rescues, 'rescue')}\nnitinsugu.io/lastcall`;
}
