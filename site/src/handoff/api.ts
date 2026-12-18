import { getSession, setSession } from '../../../web/src/api.ts';
import type {
  Boards, CatalogEntry, CheckResult, Difficulty, DuelView, PuzzleBoard, PuzzleInfo, Results, RunView, Today,
} from '../../../shared/handoff-api.ts';

export type * from '../../../shared/handoff-api.ts';

export class HandoffError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, message: string, body: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** Guests practise under a random key kept on this device. */
function guestKey(): string {
  let k = localStorage.getItem('wh.guest');
  if (!k) {
    const b = crypto.getRandomValues(new Uint8Array(18));
    k = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem('wh.guest', k);
  }
  return k;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const s = getSession();
  const headers: Record<string, string> = { ...(init.body ? { 'content-type': 'application/json' } : {}) };
  if (s) headers.authorization = `Bearer ${s.token}`;
  else headers['x-handoff-guest'] = guestKey();
  const res = await fetch(`/handoff/api${path}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && s) setSession(null);
    throw new HandoffError(res.status, (body as { error?: string }).error ?? 'Something went wrong. Try again.', body as Record<string, unknown>);
  }
  return body as T;
}

const post = <T>(path: string, body: unknown = {}) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

/** A fresh id per deliberate Check, reused if the same request is retried. */
export const newSubId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const wh = {
  today: () => call<Today>('/today'),
  catalog: (difficulty?: Difficulty) => call<{ tutorialId: string | null; puzzles: CatalogEntry[] }>(`/catalog${difficulty ? `?difficulty=${difficulty}` : ''}`),
  puzzle: (id: string) => call<PuzzleInfo>(`/puzzles/${encodeURIComponent(id)}`),
  start: (id: string, kind: 'daily' | 'practice', fresh = false) => post<RunView>(`/puzzles/${encodeURIComponent(id)}/start`, { kind, fresh }),
  run: (id: number) => call<RunView>(`/runs/${id}`),
  check: (id: number, body: { subId: string; rev: number; row: number; word: string }) => post<CheckResult>(`/runs/${id}/check`, body),
  showBank: (id: number) => post<RunView>(`/runs/${id}/bank`),
  hint: (id: number) => post<{ row: number; letter: string; offRoute: boolean; run: RunView }>(`/runs/${id}/hint`),
  reveal: (id: number) => post<Results>(`/runs/${id}/reveal`),
  abandon: (id: number) => post<RunView>(`/runs/${id}/abandon`),
  results: (id: number) => call<Results>(`/runs/${id}/results`),
  duels: () => call<DuelView[]>('/duels'),
  duel: (code: string) => call<DuelView>(`/duels/${encodeURIComponent(code)}`),
  createDuel: (difficulty: Difficulty) => post<DuelView>('/duels', { difficulty }),
  joinDuel: (code: string, difficulty?: Difficulty) => post<DuelView>(`/duels/${encodeURIComponent(code)}/join`, difficulty ? { difficulty } : {}),
  startDuel: (code: string) => post<RunView>(`/duels/${encodeURIComponent(code)}/start`),
  rematch: (code: string, difficulty?: Difficulty) => post<DuelView>(`/duels/${encodeURIComponent(code)}/rematch`, difficulty ? { difficulty } : {}),
  boards: (q: { difficulty: Difficulty; period: 'daily' | 'weekly'; scope: 'everyone' | 'friends'; day?: string }) =>
    call<Boards>(`/boards?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`),
  puzzleBoard: (id: string, scope: 'everyone' | 'friends') => call<PuzzleBoard>(`/boards/puzzle/${encodeURIComponent(id)}?scope=${scope}`),
  friends: () => call<{ id: number; name: string }[]>('/friends'),
  addFriend: (name: string) => post<{ id: number; name: string }>('/friends', { name }),
  removeFriend: (id: number) => call<{ ok: true }>(`/friends/${id}`, { method: 'DELETE' }),
};
