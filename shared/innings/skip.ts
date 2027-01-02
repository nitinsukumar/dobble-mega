import { live, man, need, now, oversOf, record, settleExtra, surname, type Match, type Outcome } from './match.ts';
import { simulate, urgency, wantsToDeclare } from './simulate.ts';
import { declare } from './match.ts';
import { settleFor, type Seat } from './seat.ts';

/** How much to let go by, and how your side should go about it. */
export type Far = 'over' | 'five' | 'wicket' | 'innings';
export type Mood = -1 | 0 | 1;
export const FAR: Record<Far, string> = { over: 'This over', five: 'Five overs', wicket: 'To the next wicket', innings: 'The rest of the innings' };
export const MOOD: Record<Mood, { bat: string; bowl: string }> = { [-1]: { bat: 'Carefully', bowl: 'Keep it tight' }, 0: { bat: 'As it comes', bowl: 'As it comes' }, 1: { bat: 'Go for runs', bowl: 'Go for wickets' } };

/** What you missed. */
export interface Missed { balls: number; runs: number; wickets: number; lines: string[]; over: boolean }

/** Lets the match go on without you. It stops at the end of the innings whatever was asked for, and as soon as `enough` says so. `write` puts each ball in the book. */
export function skipAhead(whole: Match, seat: Seat, far: Far, mood: Mood, write: (o: Outcome) => void = (o) => { record(live(whole), o); if (live(whole) !== whole || whole.extra?.length) settleExtra(whole); }, enough: () => boolean = () => false): Missed {
  const m = live(whole);
  const i = now(m);
  const out: Missed = { balls: 0, runs: 0, wickets: 0, lines: [], over: true };
  if (!i || i.why) return out;
  const inns = m.innings.length;
  const was = { balls: i.balls, runs: i.runs, wickets: i.wickets, overs: i.overs.length, bat: i.bat.find((b) => b.id === seat.me), bowl: i.bowl.find((b) => b.id === seat.me) };
  const [bat, bowl] = [was.bat && { ...was.bat }, was.bowl && { ...was.bowl }];
  const ours = i.side === seat.side;
  const upTo = was.overs + (far === 'over' ? 1 : far === 'five' ? 5 : Infinity);
  const going = () => m.innings.length === inns && !i.why && !m.done && live(whole) === m && i.overs.length < upTo && !(far === 'wicket' && i.wickets > was.wickets) && !enough();
  for (let n = 0; n < 6000 && going(); n++) {
    if (need(m).what !== 'ball') { if (!between(m)) break; settleFor(m, seat); continue; }
    if (!(seat.captain && ours) && wantsToDeclare(m)) { declare(m); break; }
    write(ours ? simulate(m, Math.max(-1, Math.min(1, urgency(m) + mood * 0.25))) : simulate(m, undefined, mood));
  }
  Object.assign(out, { balls: i.balls - was.balls, runs: i.runs - was.runs, wickets: i.wickets - was.wickets, over: !!i.why });
  const mine = i.bat.find((b) => b.id === seat.me);
  if (mine && mine.balls > (bat?.balls ?? 0)) out.lines.push(`${you(m, seat)} made ${mine.runs - (bat?.runs ?? 0)} from ${mine.balls - (bat?.balls ?? 0)}${mine.out && !bat?.out ? `, then out: ${mine.out}` : ''}`);
  const spell = i.bowl.find((b) => b.id === seat.me);
  if (spell && spell.balls > (bowl?.balls ?? 0)) out.lines.push(`${you(m, seat)} bowled ${oversOf(spell.balls - (bowl?.balls ?? 0))} overs: ${spell.wickets - (bowl?.wickets ?? 0)} for ${spell.runs - (bowl?.runs ?? 0)}`);
  for (const f of i.falls.slice(was.wickets)) if (f.id !== seat.me) out.lines.push(`${surname(man(m, f.id)!.name)} out for ${i.bat.find((b) => b.id === f.id)!.runs}: ${i.bat.find((b) => b.id === f.id)!.out}`);
  return out;
}
/** Things that get settled on the way: a new bowler or batter, and nothing bigger. */
const between = (m: Match) => ['bowler', 'batter'].includes(need(m).what);
const you = (m: Match, seat: Seat) => surname(man(m, seat.me)!.name);
