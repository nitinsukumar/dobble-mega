import { getSession } from '../../web/src/api.ts';
import type { ActivityGame } from '../../shared/activity.ts';

export interface Play {
  game: ActivityGame;
  /** must be one of ACTIVITY_MODES[game] in shared/activity.ts */
  mode: string;
  /** short, human: "Puzzle 12", "Medium tier", "vs Bo" (60 chars max) */
  label?: string;
  score?: number | null;
  result?: 'won' | 'lost' | 'draw' | 'solved' | null;
}

/**
 * Tells the host's page that a signed-in player finished a play. Guests aren't
 * counted. Fire and forget: the service worker holds it while offline.
 */
export function reportPlay(p: Play) {
  const s = getSession();
  if (!s) return;
  void fetch('/glint/api/activity', {
    method: 'POST',
    keepalive: true,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${s.token}` },
    body: JSON.stringify({ ...p, at: Date.now() }),
  }).catch(() => {});
}
