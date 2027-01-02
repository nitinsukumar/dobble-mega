import type { Cricketer } from './match.ts';

/** What each skill changes once you're out there, and by how much with all of it learnt. The match reads the same numbers it shows you. */
export const DOES: Record<string, { what: string; most: number }> = {
  gaps: { what: 'More room for mistimed shots, off a good length', most: 0.12 },
  short: { what: 'More room for mistimed shots, against the short ball', most: 0.12 },
  spin: { what: 'More room for mistimed shots, against spin', most: 0.12 },
  power: { what: 'Lofted shots hit harder', most: 0.12 },
  finish: { what: 'More room for mistimed shots, in the last fifth of the innings', most: 0.1 },
  length: { what: 'Balls let go early or late stray less', most: 0.09 },
  swing: { what: 'More batters fooled by moving it, either way', most: 0.15 },
  yorker: { what: 'More batters fooled by Short, then full', most: 0.15 },
  fool: { what: 'More batters fooled by slower balls, googlies and top spin', most: 0.15 },
  slip: { what: 'More reach and more time to close your hands on a catch', most: 0.25 },
  throw: { what: 'More run-outs when they risk one off your bowling', most: 0.3 },
  running: { what: 'More time to get home on runs you call', most: 0.08 },
  captain: { what: 'Your fielders react quicker when you’re captain', most: 0.15 },
};
export const skill = (p: Pick<Cricketer, 'skills'> | null | undefined, name: string) => p?.skills?.[name] ?? 0;
export const boost = (p: Pick<Cricketer, 'skills'> | null | undefined, name: string) => DOES[name]!.most * skill(p, name);
/** Which drill makes each plan work better. */
export const DRILL: Record<string, string> = { nick: 'swing', back: 'swing', wider: 'swing', full: 'yorker', pace: 'fool', toss: 'fool', wrong: 'fool', jump: 'fool', hook: 'length', hold: 'swing', quick: 'fool', drop: 'length' };
