import type { SurfaceName } from './physics.ts';
import type { Kind, PowerId } from './powers.ts';

export type Hat = 'cap' | 'sun' | 'beret' | 'band' | 'hard' | 'horns' | 'turban' | 'bun' | 'scholar' | 'bow';
/** Anyone who can stand on a court: how they look, what they are like, and their power shot. */
export interface Character {
  name: string;
  kind: Kind;
  power: PowerId;
  shirt: string;
  shorts: string;
  build: 'man' | 'woman' | 'stout';
  skin: string;
  hair: string;
  /** against 1 for the model's own height */
  tall: number;
  left?: boolean;
  hat: Hat;
  face?: 'moustache' | 'shades' | 'monocle' | 'beard';
  cape?: string;
}

/** How an opponent plays. Everyone hits with the same physics as you; only habits and skill differ. */
export interface Person extends Character {
  habit: string;
  /** how to beat them, shown after a loss */
  tip: string;
  surface: SurfaceName;
  /** running speed, m/s */
  legs: number;
  /** seconds before they start for the ball */
  react: number;
  /** how far a shot strays from its target, in metres */
  stray: number;
  /** rally and serve pace, m/s */
  pace: number;
  serve: number;
  /** usual spin, rad/s: topspin above zero, slice below */
  spin: number;
  /** how wide and how deep they aim: 0 is the middle, 1 is the line */
  wide: number;
  deep: number;
  /** how often they play a lob, a drop shot, or go for the open court */
  lob?: number;
  drop?: number;
  hunt: number;
  /** come forward after a good shot */
  net?: number;
}

/** The two you can play as from the start. */
export const HEROES: readonly Character[] = [
  { name: 'Kabir', kind: 'All-round', power: 'monsoon', shirt: '#2f7df0', shorts: '#ffffff', build: 'man', skin: '#a56b45', hair: '#1b1310', tall: 0.95, hat: 'band' },
  { name: 'Zoya', kind: 'Speed', power: 'kite', shirt: '#ff5fa8', shorts: '#fff3c9', build: 'woman', skin: '#b47a52', hair: '#241512', tall: 0.92, hat: 'bow' },
];

export const PEOPLE: readonly Person[] = [
  { name: 'Sunday Suresh', kind: 'All-round', power: 'nap', hat: 'sun', face: 'moustache', habit: 'Gets it back, gently, down the middle.', tip: 'Hit to one side, then the other. Suresh hates running.', surface: 'hard', shirt: '#f2a33a', shorts: '#f4f1ea', build: 'stout', skin: '#9a6240', hair: '#2b2320', tall: 0.94, legs: 3.1, react: 0.42, stray: 0.95, pace: 21, serve: 24, spin: 90, wide: 0.3, deep: 0.55, hunt: 0.05 },
  { name: 'Lobby Lata', kind: 'Tricky', power: 'elevator', hat: 'bun', habit: 'Everything goes up. Way up.', tip: 'Let the lob bounce, wait for it to drop to waist height, then hit it hard.', surface: 'clay', shirt: '#7b4bb3', shorts: '#f3f0fa', build: 'woman', skin: '#a8704a', hair: '#1c1310', tall: 0.88, legs: 3.6, react: 0.36, stray: 0.82, pace: 22, serve: 27, spin: 120, wide: 0.5, deep: 0.75, lob: 0.5, hunt: 0.15 },
  { name: 'Slice Sebastian', kind: 'Technique', power: 'cheese', hat: 'beret', face: 'moustache', habit: 'Keeps the ball so low you can’t attack it.', tip: 'Low balls won’t go fast and stay in. Use topspin, and save power for one that sits up.', surface: 'grass', shirt: '#2f8f83', shorts: '#f4f6f5', build: 'man', skin: '#d9a482', hair: '#6b4a2c', tall: 1.02, legs: 4.0, react: 0.32, stray: 0.65, pace: 26, serve: 31, spin: -150, wide: 0.62, deep: 0.7, drop: 0.08, hunt: 0.25 },
  { name: 'Netji', kind: 'Speed', power: 'rush', hat: 'cap', face: 'shades', habit: 'Hits one shot and comes charging in.', tip: 'Lob over the top, or hit past the side Netji leaves open.', surface: 'grass', shirt: '#3b3f8f', shorts: '#ffffff', build: 'man', skin: '#8a5535', hair: '#15100e', tall: 0.92, legs: 4.5, react: 0.27, stray: 0.58, pace: 28, serve: 35, spin: 30, wide: 0.7, deep: 0.8, net: 0.85, hunt: 0.4 },
  { name: 'Leela Lefty', kind: 'Technique', power: 'whirl', hat: 'band', habit: 'Left-handed, with topspin that jumps at your shoulder.', tip: 'Step inside the baseline and take it before it jumps.', surface: 'clay', shirt: '#e2603a', shorts: '#2b2f4a', build: 'woman', skin: '#935c3b', hair: '#17100d', tall: 1.01, left: true, legs: 4.6, react: 0.25, stray: 0.45, pace: 30, serve: 34, spin: 330, wide: 0.8, deep: 0.8, hunt: 0.45 },
  { name: 'Thunder Thomas', kind: 'Power', power: 'thunder', hat: 'horns', face: 'beard', habit: 'One big serve, one big forehand, no plan B.', tip: 'Just get the serve back. Thomas misses in long rallies.', surface: 'grass', shirt: '#22252b', shorts: '#e9ecef', build: 'man', skin: '#e0b092', hair: '#a5702f', tall: 1.16, legs: 4.4, react: 0.26, stray: 0.5, pace: 36, serve: 47, spin: 70, wide: 0.82, deep: 0.85, hunt: 0.6 },
  { name: 'Dropshot Dev', kind: 'Tricky', power: 'vanish', hat: 'turban', habit: 'Pushes you back, then drops it short.', tip: 'Stand a step further in. Dev only drops it when you are deep.', surface: 'hard', shirt: '#1f9e58', shorts: '#ffffff', build: 'man', skin: '#a06a45', hair: '#1a1210', tall: 0.98, legs: 4.7, react: 0.24, stray: 0.41, pace: 29, serve: 35, spin: 140, wide: 0.78, deep: 0.85, drop: 0.3, hunt: 0.5 },
  { name: 'Backboard Bina', kind: 'Power', power: 'wall', hat: 'hard', habit: 'Never attacks. Never misses, either.', tip: 'Be patient. Open the court with a wide ball before you go for it.', surface: 'clay', shirt: '#d64d6f', shorts: '#ffffff', build: 'woman', skin: '#b07a55', hair: '#1c1310', tall: 1.05, legs: 4.9, react: 0.22, stray: 0.4, pace: 24, serve: 28, spin: 160, wide: 0.5, deep: 0.7, hunt: 0.1 },
  { name: 'The Professor', kind: 'Technique', power: 'eureka', hat: 'scholar', face: 'monocle', cape: '#5b2a86', habit: 'Always hits it where you aren’t.', tip: 'Recover to the middle after every shot, and mix up your shots.', surface: 'hard', shirt: '#8a1f3d', shorts: '#f1ece4', build: 'man', skin: '#7d4c30', hair: '#8d8d8d', tall: 1.12, legs: 5.1, react: 0.2, stray: 0.27, pace: 33, serve: 41, spin: 210, wide: 0.86, deep: 0.85, lob: 0.08, drop: 0.1, net: 0.2, hunt: 0.85 },
];

/** Past the top, everyone comes back a little faster and steadier. */
export function opponent(rung: number): Person {
  const p = PEOPLE[rung % PEOPLE.length];
  const season = Math.min(5, Math.floor(rung / PEOPLE.length));
  if (!season) return p;
  return {
    ...p,
    legs: Math.min(7.2, p.legs + 0.5 * season),
    react: Math.max(0.15, p.react - 0.04 * season),
    stray: p.stray * 0.85 ** season,
    pace: p.pace + 1.5 * season,
    serve: p.serve + 1.5 * season,
    wide: Math.min(0.88, p.wide + 0.1 * season),
    hunt: Math.min(1, p.hunt + 0.12 * season),
  };
}

/** Rally mode's partner reaches nearly everything, and asks a little more of you every shot. */
export function partner(shots: number): Person {
  const k = 1 - Math.exp(-shots / 14);
  return {
    name: 'The rally', kind: 'All-round', power: 'nap', hat: 'cap', habit: '', tip: '', surface: 'hard', shirt: '#f2a33a', shorts: '#22304a', build: 'woman', skin: '#a8704a', hair: '#1c1310', tall: 1, legs: 7.5, react: 0.05, stray: 0.12,
    pace: 17 + 17 * k, serve: 20, spin: 90 + 160 * k, wide: 0.15 + 0.76 * k, deep: 0.55 + 0.3 * k, drop: 0.16 * k, lob: 0.05, hunt: 0.95 * k,
  };
}

/** Everyone you can play as: the heroes, then each rival you have beaten. */
export const roster = (beaten: number): Character[] => [...HEROES, ...PEOPLE.slice(0, beaten)];
