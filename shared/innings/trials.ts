import type { Skill } from './career.ts';
import type { Level } from './nets.ts';

/** Every drill there is. The first for each skill has the skill's own name. */
export type Trial = Skill | 'tick' | 'soft' | 'leave' | 'back' | 'sweep' | 'straight' | 'dig' | 'long' | 'twos' | 'same' | 'ladder' | 'wide' | 'both' | 'change' | 'last' | 'high' | 'deep' | 'death';
/** Each has three standards, and three medals at each. */
export interface Game { skill: Skill; name: string; how: string; kind: 'bat' | 'bowl' | 'slip' | 'high' | 'throw' | 'puzzle'; goes: number; unit: string; teaches: string }
export const GAMES: Record<Trial, Game> = {
  gaps: { skill: 'gaps', name: 'Hit the gaps', how: 'A ring lights up in the field as each ball comes. Send the ball through it, along the ground.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Drives and flicks, off a good length' },
  short: { skill: 'short', name: 'Duck or pull', how: 'Pull the ones at your ribs, and let the ones over your head go.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Playing the short ball' },
  spin: { skill: 'spin', name: 'Read the hand', how: 'Spin, turning both ways. Watch it out of the hand and hit it cleanly.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Playing spin' },
  power: { skill: 'power', name: 'Clear the rope', how: 'Hold, then flick, to hit it in the air. Only the ones that reach the rope count.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Hitting sixes' },
  finish: { skill: 'finish', name: 'Last-over chase', how: 'Three short chases. Winning one is worth four more, and a wicket costs you five.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Scoring when it matters' },
  running: { skill: 'running', name: 'Quick singles', how: 'The field is in. Only the runs you run count, and being run out costs three.', kind: 'bat', goes: 9, unit: 'runs', teaches: 'Judging a run' },
  yorker: { skill: 'yorker', name: 'Knock one over', how: 'Hit the lit stump with the wicket ball from Short, then full. Aim very full.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'Yorkers' },
  swing: { skill: 'swing', name: 'Round the cone', how: 'The wicket balls that move. Land it in the ring, then make it pass the cone on the side you’re told. Flick as you let go.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'Swing, or drift and turn' },
  length: { skill: 'length', name: 'Land it on the coin', how: 'The balls that set a batter up, from your own plans. A new place every ball: land it in the ring, and nearer the coin is worth more.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'Line and length' },
  fool: { skill: 'fool', name: 'Fool the batter', how: 'A real batter who learns. Pick a weakness, set them up for it, then bowl the wicket ball.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'Slower balls and googlies' },
  slip: { skill: 'slip', name: 'Slip catches', how: 'Slide your hands to the ball and let go as it arrives.', kind: 'slip', goes: 9, unit: 'held', teaches: 'Catching' },
  throw: { skill: 'throw', name: 'Direct hits', how: 'Slide the mark onto the stumps and let go before they’re home.', kind: 'throw', goes: 9, unit: 'run out', teaches: 'Throwing' },
  captain: { skill: 'captain', name: 'Captain’s puzzle', how: 'Here’s where a batter likes to hit it. Move the field to stop them, then see how it goes.', kind: 'puzzle', goes: 3, unit: 'out of 100', teaches: 'Setting a field' },
  tick: { skill: 'gaps', name: 'Keep it ticking', how: 'Get something off every ball. A dot costs one.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Finding a run when nothing’s on' },
  soft: { skill: 'gaps', name: 'Soft hands', how: 'The ring is close. Stop the ball inside it: Soft is your friend.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Judging how hard to hit it' },
  leave: { skill: 'gaps', name: 'Leave it alone', how: 'Play the ones at the stumps and let the wide ones go by. Doing nothing leaves it.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Knowing where your off stump is' },
  back: { skill: 'short', name: 'On the back foot', how: 'Short of a length, and climbing. Go back and punch, cut or pull it.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Punches, cuts and pulls' },
  sweep: { skill: 'spin', name: 'Sweep it', how: 'Spin, full enough to sweep. Flick square, to either side.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Sweeps and reverse sweeps' },
  straight: { skill: 'power', name: 'Down the ground', how: 'In the air and straight back over the bowler, into the ring on the rope.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Hitting straight' },
  dig: { skill: 'finish', name: 'Dig it out', how: 'Yorkers, one after another. Keep them out, and score if you can.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Playing the yorker' },
  long: { skill: 'finish', name: 'The long chase', how: 'One chase, nine balls. Winning it is worth six more, and a wicket costs you five.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Pacing a chase' },
  twos: { skill: 'running', name: 'Turn ones into twos', how: 'The field is back and slow. A single is worth one and a two is worth four, but being run out costs three.', kind: 'bat', goes: 9, unit: 'points', teaches: 'Coming back for the second' },
  same: { skill: 'length', name: 'Same again', how: 'Three balls in a row on the same spot, and then the ring moves.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'Repeating a good ball' },
  ladder: { skill: 'length', name: 'Up and down', how: 'Full, good and short, one after the other. Land each one in its ring.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'Changing your length' },
  wide: { skill: 'yorker', name: 'Wide yorkers', how: 'Very full and well outside off. Land it in the ring.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'The ball they can’t reach' },
  both: { skill: 'swing', name: 'One each way', how: 'The cone again, but the side changes every ball. Flick as you let go.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'Moving it both ways' },
  change: { skill: 'fool', name: 'Change of pace', how: 'You’re told how quick to bowl it. Set your pace, then land it in the ring.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'Extra pace, and pace off' },
  last: { skill: 'fool', name: 'Keep them quiet', how: 'A batter who’s swinging at everything. Dots and wickets score; boundaries cost two.', kind: 'bowl', goes: 9, unit: 'points', teaches: 'Bowling at the end of an innings' },
  high: { skill: 'slip', name: 'High catches', how: 'Get under it, and let go as it drops into your hands.', kind: 'high', goes: 9, unit: 'held', teaches: 'Judging a skier' },
  deep: { skill: 'throw', name: 'From the deep', how: 'A longer throw at a smaller target. Let go before they’re home.', kind: 'throw', goes: 9, unit: 'run out', teaches: 'Long throws' },
  death: { skill: 'captain', name: 'The last five overs', how: 'Everyone’s hitting in the air now. Put your fielders where the catches go.', kind: 'puzzle', goes: 3, unit: 'out of 100', teaches: 'Fields for the end of an innings' },
};
/** The drills that work on a skill, its own first. */
export const TRIALS = (skill: Skill): Trial[] => (Object.keys(GAMES) as Trial[]).filter((t) => GAMES[t].skill === skill);
/** Every session is three rounds, and each asks for something more. */
export const ROUNDS: Record<Trial, readonly [string, string, string]> = {
  gaps: ['Through the ring.', 'A smaller ring.', 'Now mind how hard you hit it.'],
  short: ['Short ones only.', 'Some are full.', 'Three are out for the hook.'],
  spin: ['Mostly one way.', 'Either way now.', 'It turns more now.'],
  power: ['Over the rope, anywhere.', 'Double over the ring.', 'Fielders on the rope.'],
  finish: ['7 to win off 3.', '9 to win off 3.', '11 to win off 3.'],
  running: ['Take the singles.', 'Quicker fielders.', 'Only twos and threes count.'],
  yorker: ['Aim for the ring.', 'No ring now.', 'No ring, and a miss costs one.'],
  swing: ['One way.', 'Either way.', 'Remember where the ring was.'],
  length: ['Land it in the ring.', 'Full, short, full.', 'Remember where the ring was.'],
  fool: ['The first batter.', 'A new batter.', 'The last one is well set.'],
  slip: ['Gentle ones.', 'Quicker.', 'Quickest of all.'], throw: ['Take your time.', 'Less time.', 'Hardly any time.'],
  captain: ['Five may stand outside the circle.', 'Only four this time.', 'This one has an extra shot.'],
  tick: ['Score off every ball.', 'They’re in to stop the single.', 'Now they’re all spread out.'],
  soft: ['Stop it in the ring.', 'A smaller ring.', 'Smaller still.'],
  leave: ['Stumps or wide?', 'They’re closer together now.', 'You’ll have to be sure.'],
  back: ['Any back-foot shot.', 'Only the ones that get runs.', 'Fielders out for the cut and the pull.'],
  sweep: ['Any sweep.', 'Keep it on the ground.', 'Only the ones that get runs.'],
  straight: ['A big ring.', 'A smaller ring.', 'Fielders on the rope.'],
  dig: ['Just keep them out.', 'Some are slower.', 'Now score off them.'],
  long: ['Nine balls.', 'Six balls left.', 'The last three.'],
  twos: ['Run hard.', 'Quicker fielders.', 'Quicker still.'],
  same: ['Here, three times.', 'Now here.', 'Remember where the ring was.'],
  ladder: ['Full, good, short.', 'Any order.', 'Remember where the ring was.'],
  wide: ['Land it in the ring.', 'A touch wider.', 'No ring now.'],
  both: ['One each way.', 'And again.', 'Remember where the ring was.'],
  change: ['Two paces.', 'All three now.', 'Remember where the ring was.'],
  last: ['Swinging hard.', 'A new batter.', 'The last one is well set.'],
  high: ['Gentle ones.', 'Further to go.', 'Hardest of all.'], deep: ['Take your time.', 'Less time.', 'Hardly any time.'],
  death: ['Five may stand outside the circle.', 'Only four this time.', 'This one has an extra shot.'],
};
export const roundOf = (skill: Trial, go: number) => Math.min(2, Math.floor(go / (GAMES[skill].goes / 3)));
/** This many good ones in a row, and each one after is worth one more. */
export const RUN = 3;
export const CHASE = [7, 9, 11] as const;
/** What the long chase needs off its nine balls. */
export const LONG = 22;
export const STANDARD = ['Club', 'State', 'International'] as const;
export const MEDAL = ['No medal', 'Bronze', 'Silver', 'Gold'] as const;
/** Bronze, silver and gold, at each standard. Set by watching robots of different skill play thousands of each. */
export const MARKS: Record<Trial, readonly [readonly number[], readonly number[], readonly number[]]> = {
  gaps: [[10, 17, 22], [8, 14, 18], [6, 11, 15]], short: [[14, 22, 27], [12, 19, 25], [10, 18, 23]], spin: [[22, 27, 31], [16, 23, 27], [12, 17, 22]], power: [[11, 21, 29], [8, 17, 24], [5, 12, 19]], finish: [[19, 27, 34], [14, 22, 28], [8, 16, 23]], running: [[4, 6, 9], [3, 5, 7], [2, 4, 6]],
  yorker: [[12, 16, 19], [12, 17, 20], [11, 16, 20]], swing: [[15, 23, 28], [13, 21, 26], [11, 19, 25]], length: [[20, 25, 30], [18, 23, 28], [15, 21, 26]], fool: [[5, 8, 12], [4, 6, 10], [2, 4, 8]],
  slip: [[4, 6, 8], [4, 6, 8], [4, 6, 8]], throw: [[3, 6, 7], [3, 6, 7], [3, 6, 7]], captain: [[25, 45, 70], [30, 50, 75], [35, 55, 80]],
  tick: [[10, 15, 20], [6, 10, 15], [4, 7, 11]], soft: [[10, 17, 23], [7, 13, 18], [4, 9, 14]], leave: [[12, 18, 23], [10, 16, 21], [8, 14, 18]], back: [[10, 17, 23], [7, 13, 18], [4, 8, 12]], sweep: [[14, 20, 25], [9, 14, 18], [6, 11, 15]], straight: [[14, 25, 36], [8, 17, 28], [5, 12, 20]], dig: [[18, 24, 29], [11, 16, 20], [7, 12, 16]], long: [[14, 27, 36], [8, 16, 27], [6, 12, 18]], twos: [[8, 12, 17], [5, 8, 12], [4, 7, 10]], same: [[20, 26, 31], [16, 22, 28], [12, 18, 24]], ladder: [[20, 26, 31], [16, 22, 28], [12, 18, 24]], wide: [[20, 26, 31], [16, 22, 28], [12, 18, 24]], both: [[14, 23, 29], [11, 18, 24], [9, 15, 20]], change: [[20, 26, 31], [16, 22, 28], [12, 18, 24]], last: [[9, 13, 17], [8, 12, 16], [7, 11, 15]], high: [[4, 6, 8], [4, 6, 8], [4, 6, 8]], deep: [[4, 6, 8], [4, 6, 8], [3, 5, 7]], death: [[25, 45, 70], [30, 50, 75], [35, 55, 80]],
};
export const medalFor = (skill: Trial, tier: Level, points: number) => MARKS[skill][tier].filter((m) => points >= m).length;
