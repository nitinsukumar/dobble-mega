import { PEOPLE } from './people.ts';

export interface Line {
  /** a character's name, 'you' for whoever you play as, or null for the narrator */
  who: string | null;
  text: string;
}
/** Three rivals each; the third holds the cup. */
export const CUPS = [
  { name: 'Seaside Cup', about: 'Sun, sand and a very relaxed first round.' },
  { name: 'Storm Cup', about: 'The sky has gone dark without the Golden Ball.' },
  { name: 'Golden Cup', about: 'The Professor’s own stadium, at sunset.' },
] as const;
export const cupOf = (rung: number) => Math.floor((rung % PEOPLE.length) / 3);

const P = 'The Professor';
export const INTRO: Line[] = [
  { who: null, text: 'On Racket Island the sun is a tennis ball. Every morning someone serves the Golden Ball into the sky, and the day begins.' },
  { who: null, text: 'This morning, there was nothing to serve.' },
  { who: P, text: 'I have the Golden Ball! I have worked out every rally that could ever be played. Tennis is solved. You may all go home.' },
  { who: 'you', text: 'Solved? You haven’t played me.' },
  { who: P, text: 'Charming. Win my three cups, then, and we shall see. You won’t.' },
];

/** What is said before and after each rival, in ladder order. */
const SCENES: { before: Line[]; after: Line[] }[] = [
  {
    before: [{ who: 'Sunday Suresh', text: 'A match? On a Sunday?' }, { who: 'you', text: 'It’s Wednesday.' }, { who: 'Sunday Suresh', text: 'With no sun, who can tell? Fine. Gently, please.' }],
    after: [{ who: 'Sunday Suresh', text: 'I ran! Twice! Take me with you, I want to see how this ends. From a chair.' }],
  },
  {
    before: [{ who: 'Lobby Lata', text: 'I hit it up to look for the Golden Ball. It hasn’t come down with it yet.' }, { who: 'you', text: 'How many have you sent up?' }, { who: 'Lobby Lata', text: 'All of them.' }],
    after: [{ who: 'Lobby Lata', text: 'Lovely. If you need something put very, very high, I’m your partner.' }],
  },
  {
    before: [{ who: 'Slice Sebastian', text: 'I hold the Seaside Cup, and also this sandwich. I cut both myself.' }, { who: 'you', text: 'I only need the cup.' }, { who: 'Slice Sebastian', text: 'Good. The sandwich was never on offer.' }],
    after: [{ who: 'Slice Sebastian', text: 'Beaten! Take the cup. And half the sandwich. Thin half.' }, { who: P, text: 'One cup. A rounding error. Let us see how you like the weather.' }],
  },
  {
    before: [{ who: 'Netji', text: 'Can’t stop. Never have. I’m late for the net.' }, { who: 'you', text: 'We haven’t started.' }, { who: 'Netji', text: 'Then I’m early! First time!' }],
    after: [{ who: 'Netji', text: 'You went over me AND past me. I’ll come along. I’ll probably get there first.' }],
  },
  {
    before: [{ who: 'Leela Lefty', text: 'Everyone practises against right-handers. It’s adorable.' }, { who: 'you', text: 'I’ll just stand on the other side.' }, { who: 'Leela Lefty', text: 'That’s what the last one said.' }],
    after: [{ who: 'Leela Lefty', text: 'All right, that was good. Left hand up: I’m in.' }],
  },
  {
    before: [{ who: 'Thunder Thomas', text: 'THIS STORM IS MINE!' }, { who: 'you', text: 'Really?' }, { who: 'Thunder Thomas', text: 'No. But I shout over it nicely.' }],
    after: [{ who: 'Thunder Thomas', text: 'I HIT IT AS HARD AS I COULD. YOU HIT IT BACK. WE ARE FRIENDS NOW.' }, { who: P, text: 'Two cups. Statistically annoying. Come to my stadium, then.' }],
  },
  {
    before: [{ who: 'Dropshot Dev', text: 'Pick a ball, any ball. Now look closely.' }, { who: 'you', text: 'It’s gone.' }, { who: 'Dropshot Dev', text: 'It’s behind you. It’s always behind you.' }],
    after: [{ who: 'Dropshot Dev', text: 'You watched the ring and not my hands. Clever. For my next trick, I join your side.' }],
  },
  {
    before: [{ who: 'Backboard Bina', text: 'I built this court. I built that wall. Then I became the wall.' }, { who: 'you', text: 'Walls have doors.' }, { who: 'Backboard Bina', text: 'Not this one.' }],
    after: [{ who: 'Backboard Bina', text: 'Hm. There was a door. The Professor is through it. Mind the step.' }],
  },
  {
    before: [
      { who: P, text: 'I have calculated this match. You lose by four.' },
      { who: 'you', text: 'Did you count my friends?' },
      { who: 'Thunder Thomas', text: 'HELLO!' },
      { who: P, text: 'That was not in the model.' },
    ],
    after: [
      { who: P, text: 'But it was solved. I checked it twice.' },
      { who: 'you', text: 'Did you enjoy it?' },
      { who: P, text: 'That was not in the model either. Yes. Enormously.' },
      { who: null, text: 'The Golden Ball went up, and the sun came out over Racket Island. The Professor served it.' },
      { who: 'Sunday Suresh', text: 'Is it Sunday yet?' },
    ],
  },
];

/** Past the first time round, everyone wants a rematch and nobody makes a speech. */
export function sceneOf(rung: number, when: 'before' | 'after'): Line[] {
  if (rung < PEOPLE.length) return SCENES[rung][when];
  const { name } = PEOPLE[rung % PEOPLE.length];
  return when === 'before' ? [{ who: name, text: 'You again! I’ve been practising. Champions first.' }] : [{ who: name, text: 'Still the champion. Same time next year?' }];
}
