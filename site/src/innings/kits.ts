import { hash } from '../../../shared/innings/eleven.ts';
import { surname, type Cricketer, type Match } from '../../../shared/innings/match.ts';
import type { FaceId, Kit } from './people.ts';

interface Colors { shirt: string; trousers: string; trim: string; cap: string }
const SIDES: Record<string, Colors> = {
  India: { shirt: '#1f6fd0', trousers: '#1f5fb8', trim: '#ff9a2e', cap: '#16305f' }, Australia: { shirt: '#f2c21c', trousers: '#e9b90f', trim: '#0b5b36', cap: '#0b5b36' }, England: { shirt: '#1d3f8a', trousers: '#1b3a80', trim: '#e3434c', cap: '#14285a' },
  Pakistan: { shirt: '#17703f', trousers: '#13633a', trim: '#e9e29a', cap: '#0f4a2b' }, 'South Africa': { shirt: '#0f6a4b', trousers: '#0d5c41', trim: '#f4c430', cap: '#0b4a35' }, 'New Zealand': { shirt: '#23262b', trousers: '#1c1f23', trim: '#d9dde2', cap: '#111316' },
  'Sri Lanka': { shirt: '#20409a', trousers: '#1b3785', trim: '#f4c430', cap: '#152a63' }, 'West Indies': { shirt: '#7c1733', trousers: '#6d142d', trim: '#f0c64a', cap: '#54102a' }, Bangladesh: { shirt: '#0c6b4f', trousers: '#0a5c44', trim: '#e2483d', cap: '#08432f' },
  Zimbabwe: { shirt: '#c8322d', trousers: '#ad2a26', trim: '#f4c430', cap: '#7d1e1b' }, Afghanistan: { shirt: '#2461c4', trousers: '#1f55ac', trim: '#e2483d', cap: '#173d7c' }, Ireland: { shirt: '#2d9a58', trousers: '#27864d', trim: '#20304f', cap: '#1d6338' },
  'Mumbai Indians': { shirt: '#14509e', trousers: '#124589', trim: '#d9b45a', cap: '#0e356a' }, 'Chennai Super Kings': { shirt: '#f6cd2a', trousers: '#ecc01c', trim: '#1f4fa3', cap: '#e0b413' }, 'Kolkata Knight Riders': { shirt: '#43246f', trousers: '#3a1f60', trim: '#e2b64c', cap: '#2b1748' },
  'Rajasthan Royals': { shirt: '#e0468c', trousers: '#c93b7b', trim: '#1f3f8f', cap: '#1f3f8f' }, 'Royal Challengers Bangalore': { shirt: '#b8232c', trousers: '#201c1e', trim: '#e2b64c', cap: '#201c1e' }, 'Royal Challengers Bengaluru': { shirt: '#b8232c', trousers: '#201c1e', trim: '#e2b64c', cap: '#201c1e' },
  'Sunrisers Hyderabad': { shirt: '#ef6b27', trousers: '#d95d1e', trim: '#1c1c1c', cap: '#1c1c1c' }, 'Delhi Capitals': { shirt: '#1d4fae', trousers: '#1a4697', trim: '#e2483d', cap: '#133370' }, 'Punjab Kings': { shirt: '#c62f36', trousers: '#ad282f', trim: '#d9dde2', cap: '#7f1d22' }, 'Gujarat Titans': { shirt: '#1e2b45', trousers: '#19243a', trim: '#d2b06a', cap: '#121a2b' },
};
const MORE: Colors[] = [SIDES.India!, SIDES.Zimbabwe!, SIDES.Ireland!, SIDES['West Indies']!, { shirt: '#4fa3dc', trousers: '#3f93cf', trim: '#14264a', cap: '#14264a' }, SIDES['Kolkata Knight Riders']!, SIDES['Sunrisers Hyderabad']!, SIDES['New Zealand']!, { shirt: '#0f7f86', trousers: '#0d6e74', trim: '#f4d35e', cap: '#0a5156' }, SIDES.England!];
export const colorsOf = (team: string): Colors => SIDES[team] ?? MORE[hash(team) % MORE.length]!;
const far = (a: string, b: string) => {
  const rgb = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(...x.map((n, i) => n - y[i]!));
};
/** Both sides' clothes; the visitors change if they'd look alike. */
export function clothes(m: Match): [Colors, Colors] {
  const [a, b] = m.setup.teams.map((t) => colorsOf(t.name)) as [Colors, Colors];
  if (m.setup.kind === 'test') {
    const white = (c: Colors): Colors => ({ shirt: '#f2f1ea', trousers: '#efeee6', trim: c.cap, cap: c.cap });
    return [white(a), white(b)];
  }
  return far(a.shirt, b.shirt) > 70 ? [a, b] : [a, far(a.shirt, '#f6cd2a') > 120 ? { ...b, shirt: '#f1efe6', trousers: '#e4e1d5' } : { ...b, shirt: '#33406b', trousers: '#2b365a' }];
}
const FACE: Record<string, FaceId[]> = {
  asia: ['arjun', 'dev', 'imran', 'rohan'], africa: ['jack', 'marlon', 'tom', 'will', 'kemar'], indies: ['marlon', 'andre', 'kemar'], other: ['jack', 'tom', 'ben', 'will'],
};
const WHERE: Record<string, keyof typeof FACE> = { India: 'asia', Pakistan: 'asia', 'Sri Lanka': 'asia', Bangladesh: 'asia', Afghanistan: 'asia', Nepal: 'asia', 'United Arab Emirates': 'asia', Oman: 'asia', 'West Indies': 'indies', 'South Africa': 'africa', Zimbabwe: 'africa', Namibia: 'africa', Kenya: 'indies' };
/** Nobody's real face: one of ours, always the same one for the same player. */
export function faceOf(p: Pick<Cricketer, 'id'> & { country?: string | null }, team: string): FaceId {
  const list = FACE[WHERE[p.country ?? team] ?? 'other']!;
  return list[hash(p.id) % list.length]!;
}
export const kit = (c: Colors, p?: Cricketer, more: Partial<Kit> = {}): Kit => ({
  shirt: c.shirt, sleeve: c.shirt, trousers: c.trousers, trim: c.trim, shoe: '#f2f2f2', ...(p ? { name: surname(p.name).slice(0, 13), number: String(1 + (hash(p.id) % 99)) } : {}), ...more,
});
