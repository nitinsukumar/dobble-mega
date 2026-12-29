import { getSession } from '../../../web/src/api.ts';
import { allMarks } from '../bellwether/progress.ts';
import { loadStore } from '../lastcall/store.ts';

const OWNER = 'scores.owner';

/** What this phone remembers, for the games that keep progress on it. */
export function phoneBests(): Record<string, number> {
  const out: Record<string, number> = {};
  const put = (id: string, n: number) => {
    if (n > 0) out[id] = n;
  };
  const lc = loadStore();
  for (const [tier, n] of Object.entries(lc.best)) put(`lastcall.${tier}`, n);
  put('lastcall.daily', Math.max(0, ...Object.values(lc.daily).map((d) => d.score)));
  // Storm Towers and lessons are marked too; the board counts the numbered towers.
  put('bellwether.solved', Object.keys(allMarks()).filter((k) => /^\d+:[EMH]\d+$/.test(k)).length);
  try {
    const pocket = JSON.parse(localStorage.getItem('pocket.progress.v1') ?? '{}') as { solved?: object };
    put('pocket.solved', Object.keys(pocket.solved ?? {}).length);
    for (const c of [60, 120]) put(`badly.${c}`, Number(localStorage.getItem(`badly.best.${c}`)) || 0);
    put('loveall.ladder', Number(localStorage.getItem('loveall.ladder')) || 0);
    put('loveall.rally', Number(localStorage.getItem('loveall.rally')) || 0);
    for (const l of ['easy', 'medium', 'hard']) put(`stack.${l}`, Number(localStorage.getItem(`stack.done.${l}`)) || 0);
    put('excuse.solo', Number(localStorage.getItem('excuse.best')) || 0);
  } catch {
    /* unreadable progress: leave it out */
  }
  return out;
}

/**
 * Sends this phone's bests to the signed-in player's account. Progress on a phone doesn't say who
 * made it, so a phone belongs to the first player who syncs it; anyone else signing in there is
 * scored only from plays made while signed in.
 */
export async function syncBests(): Promise<void> {
  const s = getSession();
  if (!s) return;
  try {
    const owner = localStorage.getItem(OWNER);
    if (owner && owner !== String(s.user.id)) return;
    const bests = phoneBests();
    if (!Object.keys(bests).length) return;
    const res = await fetch('/scores/api/bests', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${s.token}` },
      body: JSON.stringify(bests),
    });
    if (res.ok) localStorage.setItem(OWNER, String(s.user.id));
  } catch {
    /* offline or storage blocked: next time */
  }
}
