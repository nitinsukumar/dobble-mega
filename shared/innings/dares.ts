import { confidence } from './confidence.ts';
import { draw, now, type Match } from './match.ts';

/** Something to aim for over the next six balls. Manage it and your confidence goes up; miss it and nothing's lost. */
export interface Dare { who: string; kind: 'runs' | 'tight' | 'dots'; n: number; /** the innings and over it's for, and the score when it began */ inns: number; over: number; from: number; dots: number }
const N = { runs: { test: 5, odi: 7, t20: 10 }, tight: { test: 1, odi: 3, t20: 6 }, dots: { test: 5, odi: 4, t20: 3 } } as const;
const OFTEN = 0.35;
const WORTH = 0.15;
export const dareSays = (d: Dare): string => ({ runs: `Your partner says: let’s take ${d.n} off this over.`, tight: `Your captain wants no more than ${d.n} off this over.`, dots: `Your captain wants ${d.n} dot balls this over.` })[d.kind];

/** At the start of an over that's yours, now and then there's something to go for. */
export function offerDare(m: Match, who: string, doing: 'bat' | 'bowl'): string {
  const i = now(m);
  if (!m.laws || !i || i.over.length || m.dare || i.free || draw(m) > OFTEN) return '';
  const kind = doing === 'bat' ? 'runs' : draw(m) < 0.5 ? 'tight' : 'dots';
  m.dare = { who, kind, n: N[kind][m.setup.kind], inns: m.innings.length, over: i.overs.length, from: i.runs, dots: 0 };
  return dareSays(m.dare);
}
/** After every ball: what to say if that settled it. */
export function checkDare(m: Match, o: { runs: number; out?: unknown; extra?: unknown }): string {
  const d = m.dare;
  if (!d) return '';
  const i = m.innings[d.inns - 1];
  if (!i || i.overs.length > d.over + 1) { m.dare = null; return ''; }
  if (!o.runs && !o.extra) d.dots++;
  const ended = i.overs.length > d.over || !!i.why;
  const gone = i.runs - d.from;
  const did = d.kind === 'runs' ? gone >= d.n : d.kind === 'dots' ? d.dots >= d.n : ended && gone <= d.n;
  const lost = ended || (d.kind === 'tight' && gone > d.n) || (d.kind === 'runs' && !!o.out);
  if (!did && !lost) return '';
  m.dare = null;
  if (!did) return '';
  const c = confidence(m, d.who);
  const k = d.kind === 'runs' ? 'bat' : 'bowl';
  c[k] = Math.min(1, c[k] + WORTH);
  return d.kind === 'runs' ? `${gone} off the over, as asked. Your confidence is up.` : 'Just what your captain wanted. Your confidence is up.';
}
