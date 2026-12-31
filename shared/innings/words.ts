import { hash } from './eleven.ts';
import { capOf, live, man, now, oversOf, surname, team, type Match, type Outcome } from './match.ts';

const pick = <T>(list: readonly T[], n: number): T => list[n % list.length]!;
const s = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What the commentator says. Called just before the ball goes in the book. `shot` is how it was really played, when it was. */
export function say(m: Match, o: Outcome, shot?: string): { over: string; text: string; big: boolean } {
  const i = now(m)!;
  const [bat, bowl] = [man(m, i.striker)!, man(m, i.bowler)!];
  const n = hash(`${i.balls}/${i.runs}/${bat.id}/${m.dice}`);
  const [B, W] = [surname(bat.name), surname(bowl.name)];
  const over = `${Math.floor(i.balls / 6)}.${(i.balls % 6) + (o.extra === 'wide' || o.extra === 'no-ball' ? 0 : 1)}`;
  const spin = bowl.style === 'offspin' || bowl.style === 'legspin';
  const f = o.fielder ? surname(man(m, o.fielder)?.name ?? '') : '';
  const line = i.bat.find((b) => b.id === bat.id)!;
  const got = line.runs + o.runs;
  const add = (text: string, big = false) => ({ over, text: `${W} to ${B}: ${text}`, big });
  if (o.out) {
    const gone = o.partner ? man(m, i.partner)! : bat;
    const score = i.bat.find((b) => b.id === gone.id)!.runs + (o.partner ? 0 : o.runs);
    const how = {
      bowled: pick([`Bowled! Through the gate.`, `Bowled! Knocks back off stump.`, `Bowled! ${spin ? 'Turned past the edge' : 'Beaten for pace'}.`], n), lbw: pick(['LBW! Trapped in front.', 'LBW! Up goes the finger.', 'LBW! Plumb.'], n),
      caught: o.fielder === bowl.id ? `Caught and bowled!` : m.setup.teams.some((t) => t.keeper === o.fielder) ? pick([`Caught behind! A thin edge to ${f}.`, `Edged and taken by ${f}.`], n) : pick([`Caught! ${f} holds on.`, `In the air, and ${f} takes it.`, `Picks out ${f}. Gone!`], n),
      stumped: `Stumped! ${f} whips off the bails.`, 'run out': `Run out! ${f ? `${f} hits.` : 'Short of the crease.'}`, 'hit wicket': 'Hit wicket!',
    }[o.out];
    const after = score === 0 ? pick([`${surname(gone.name)} goes for a duck.`, `No runs for ${surname(gone.name)}.`], n >> 4) : `${surname(gone.name)} goes for ${score}.`;
    return add(`${how} ${after}`, true);
  }
  if (o.high) return add('no-ball: one bouncer too many this over.');
  if (o.extra === 'wide') return add(o.extras ? 'wide, and it runs away for four.' : pick(['wide.', 'too far down leg, wide.', 'wide outside off.'], n));
  const free = o.extra === 'no-ball' ? 'No-ball. ' : '';
  if (o.extra === 'bye' || o.extra === 'leg bye') return add(`${s(o.extras ?? 1, o.extra)}.`);
  const mark = [50, 100, 150, 200, 250, 300].find((x) => line.runs < x && got >= x);
  const cheer = mark ? ` ${mark === 50 ? 'Fifty' : mark === 100 ? 'A hundred' : mark} for ${B}, off ${line.balls + 1} balls.` : '';
  const via = shot && shot !== 'defence' ? shot : null;
  if (o.runs === 6) return add(`${free}SIX! ${via ? cap(via) + ', all the way' : pick(spin ? ['Down the pitch and over long-on', 'Slog-swept into the crowd', 'Lofted straight, all the way'] : ['Pulled over deep square', 'Picked up over midwicket', 'Straight back over the bowler', 'Up and over cover'], n)}.${cheer}`, true);
  if (o.runs === 4 && o.boundary) return add(`${free}FOUR! ${via ? cap(via) : pick(spin ? ['Swept fine', 'Cut away behind point', 'Driven through cover', 'Worked past midwicket'] : ['Driven through the covers', 'Clipped off the pads', 'Cut hard past point', 'Pulled in front of square', 'Edged wide of slip'], n)}.${cheer}`, true);
  if (o.runs) return add(`${free}${via ? `${via}, ` : ''}${s(o.runs, 'run')}.${cheer}`, !!cheer);
  return add(free + pick(spin ? ['no run, pushed back.', 'turns past the bat.', 'defended.', 'no run, straight to cover.'] : ['no run.', 'left alone outside off.', 'beaten!', 'defended.', 'solid in defence.', 'straight to the fielder.'], n));
}
const cap = (t: string) => t[0]!.toUpperCase() + t.slice(1);

/** Where the innings stands, in a line. */
export function state(whole: Match): string {
  const m = live(whole);
  if (m !== whole && !now(m)) return 'Scores level: a super over';
  const i = now(m);
  if (m.done) return m.done.text;
  if (!i) return m.toss ? `${team(m, m.toss.won).name} chose to ${m.toss.chose}` : 'Waiting for the toss';
  if (i.target !== null) {
    const want = i.target - i.runs;
    const left = m.setup.kind === 'test' ? null : capOf(m) * 6 - i.balls;
    return want <= 0 ? 'Won' : left === null ? `Need ${want} more to win` : `Need ${s(want, 'run')} from ${s(left, 'ball')}`;
  }
  if (m.setup.kind === 'test') {
    const both = [0, 1].map((k) => m.innings.filter((x) => x.side === k).reduce((n, x) => n + x.runs, 0));
    const lead = both[i.side]! - both[i.side ? 0 : 1]!;
    return `Day ${m.day}${m.innings.length === 1 ? '' : lead > 0 ? `, ${lead} ahead` : lead < 0 ? `, ${-lead} behind` : ', level'}`;
  }
  return i.balls ? `Run rate ${((i.runs * 6) / i.balls).toFixed(2)}` : `${s(m.setup.overs, 'over')} a side`;
}
export const total = (i: { runs: number; wickets: number; balls: number; why?: string | null }) => `${i.runs}${i.wickets >= 10 ? '' : `/${i.wickets}`}${i.why === 'declared' ? 'd' : ''}`;
export { oversOf };
