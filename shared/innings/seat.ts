import { bestBowler, computerField, decide } from './simulate.ts';
import { matters } from './middle.ts';
import { giveBall, live, need, now, team, type Match, type Need } from './match.ts';
import type { Level } from './nets.ts';

export type Way = 'all' | 'part' | 'key';
export const WAYS: Record<Way, { name: string; about: string }> = {
  all: { name: 'Everything', about: 'Bat, bowl and field for your whole side.' },
  part: { name: 'My part', about: 'Play every ball your player is in, and watch the rest go by.' },
  key: { name: 'Key moments', about: 'Only the balls that matter most. A Test takes minutes.' },
};
/** Who you are in a match, and how much of it you want to play. */
export interface Seat {
  side: 0 | 1;
  me: string;
  way: Way;
  difficulty: Level;
  calls: 'me' | 'auto';
  captain: boolean;
  /** choose the bowler every over, or leave it to the vice-captain */
  ask: boolean;
  /** you've set a field, so the vice-captain leaves it alone */
  ownField: boolean;
}
export const SEAT: Seat = { side: 0, me: '', way: 'part', difficulty: 0, calls: 'me', captain: true, ask: false, ownField: false };

export type Turn = 'bat' | 'bowl' | 'watch' | 'toss' | 'bowler' | 'follow-on' | 'break' | 'end';
/** What happens next, and whether it's up to you. */
export function turn(whole: Match, s: Seat): Turn {
  const m = live(whole);
  const n: Need = need(m);
  const i = now(m);
  if (n.what === 'done') return 'end';
  const mine = s.captain && n.side === s.side;
  if (n.what === 'toss') return mine ? 'toss' : 'watch';
  if (n.what === 'follow-on') return mine ? 'follow-on' : 'watch';
  if (n.what === 'openers') return 'break';
  if (n.what === 'bowler') return mine && s.ask ? 'bowler' : 'watch';
  if (n.what === 'batter') return 'watch';
  const batting = i!.side === s.side;
  const who = batting ? i!.striker : i!.bowler;
  if (s.way !== 'all' && who !== s.me) return 'watch';
  if (s.way === 'key' && !matters(m, s.me)) return 'watch';
  return batting ? 'bat' : 'bowl';
}
/** Settles whatever isn't yours to settle. Your own field stays as you set it. */
export function settleFor(whole: Match, s: Seat) {
  const m = live(whole);
  const n = need(m);
  if (n.what === 'bowler' && s.captain && n.side === s.side) {
    if (!s.ownField) computerField(m);
    return giveBall(m, bestBowler(m));
  }
  decide(m, s.difficulty === 2 ? 2 : 1);
}
/** Your player's line in the book so far. */
export function lineOf(m: Match, id: string) {
  const bat = m.innings.flatMap((i) => i.bat.filter((b) => b.id === id));
  const bowl = m.innings.flatMap((i) => i.bowl.filter((b) => b.id === id));
  return { bat, bowl };
}
export const isIn = (m: Match, id: string) => { const i = now(live(m)); return !!i && !i.why && (i.striker === id || i.partner === id); };
export const sideOf = (m: Match, id: string): 0 | 1 => (team(m, 0).players.some((p) => p.id === id) ? 0 : 1);
