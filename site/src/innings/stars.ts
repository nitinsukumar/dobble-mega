import type { FamousRow } from '../../../shared/innings/famous.ts';
import { getSession } from '../../../web/src/api.ts';
import { Refused } from './refused.ts';
import { ask } from './load.ts';

/** Stars won in famous matches: kept here first, and sent to the account when there's a way through. */
type Won = Record<string, number>;
const key = (what: 'seen' | 'won') => `innings.stars.${what}.${getSession()?.user.id ?? 0}`;
const read = (what: 'seen' | 'won'): Won => { try { return JSON.parse(localStorage.getItem(key(what)) ?? '{}') as Won; } catch { return {}; } };
const write = (what: 'seen' | 'won', w: Won) => { try { localStorage.setItem(key(what), JSON.stringify(w)); } catch { /* private mode */ } };
const best = (a: Won, b: Won): Won => { const out = { ...a }; for (const [k, n] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, n); return out; };

export function win(id: string, n: number) {
  write('won', best(read('won'), { [id]: n }));
  void sendStars().catch(() => {});
}
/** The list with every star there is: the account's, and any it hasn't heard about. */
export function withStars(rows: FamousRow[]): FamousRow[] {
  const all = best(best(Object.fromEntries(rows.map((r) => [r.id, r.stars])), read('seen')), read('won'));
  write('seen', best(read('seen'), Object.fromEntries(rows.filter((r) => r.stars).map((r) => [r.id, r.stars]))));
  return rows.map((r) => ({ ...r, stars: all[r.id] ?? 0 }));
}
export async function sendStars() {
  for (const [id, stars] of Object.entries(read('won'))) {
    await ask(`famous/${encodeURIComponent(id)}/stars`, { method: 'POST', body: { stars }, wait: 15_000 }).catch((e: unknown) => { if (!(e instanceof Refused && e.status === 400)) throw e; });
    write('seen', best(read('seen'), { [id]: stars }));
    const left = read('won');
    if (left[id] === stars) delete left[id];
    write('won', left);
  }
}
