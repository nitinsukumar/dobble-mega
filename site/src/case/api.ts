import { getSession, setSession } from '../../../web/src/api.ts';
import type { AccuseResult, Accusation, CaseProgress, Chapter } from '../../../shared/case.ts';

export interface EpisodeSummary {
  id: string;
  title: string;
  blurb: string;
  chapters: { n: number; title: string; soon?: boolean }[];
  progress: CaseProgress;
}

export class CaseError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const s = getSession();
  const headers: Record<string, string> = { ...(init.body ? { 'content-type': 'application/json' } : {}) };
  if (s) headers.authorization = `Bearer ${s.token}`;
  const res = await fetch(`/case/api${path}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && s) setSession(null);
    throw new CaseError(res.status, (body as { error?: string }).error ?? 'Something went wrong. Try again.');
  }
  return body as T;
}

export const caseApi = {
  episodes: () => call<EpisodeSummary[]>('/episodes'),
  chapter: (ep: string, n: number) => call<Chapter>(`/episodes/${ep}/chapters/${n}`),
  save: (ep: string, p: Partial<CaseProgress>) => call<CaseProgress>(`/episodes/${ep}/progress`, { method: 'PUT', body: JSON.stringify(p) }),
  accuse: (ep: string, a: Accusation) => call<AccuseResult & { tries: number }>(`/episodes/${ep}/accuse`, { method: 'POST', body: JSON.stringify(a) }),
  board: (ep: string) => call<{ name: string; done: number; solved: boolean; tries: number; stars: number }[]>(`/episodes/${ep}/board`),
};
