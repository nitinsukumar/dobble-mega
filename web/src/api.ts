import { useSyncExternalStore } from 'react';
import type { Standing, RoundEntry } from '../../shared/game.ts';
import type { Coach } from '../../shared/coach.ts';
import type { ActivityEvent, ActivitySummary, AnyGame } from '../../shared/activity.ts';

export type { Coach };

declare const __BASE__: string;
export const BASE = __BASE__;
const API = `${BASE}/api`;

export interface SessionUser {
  id: number;
  name: string;
  isAdmin?: boolean;
}
export interface Session {
  token: string;
  user: SessionUser;
}

const KEY = 'glint.session';
let session: Session | null = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
})();
const listeners = new Set<() => void>();

export function setSession(s: Session | null) {
  session = s;
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else localStorage.removeItem(KEY);
  listeners.forEach((l) => l());
}
export const getSession = () => session;
export function useSession() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => session,
  );
}

export class ApiError extends Error {
  readonly status: number;
  /** the whole error body, for responses that carry more than a message */
  readonly body: Record<string, unknown>;
  constructor(status: number, message: string, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.body ? { 'content-type': 'application/json' } : {}) };
  if (session) headers.authorization = `Bearer ${session.token}`;
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...headers, ...(init.headers as object) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Signed out elsewhere or removed from the circle: forget this device's sign-in.
    if (res.status === 401 && session && path !== '/session' && path !== '/users' && path !== '/auth/google') setSession(null);
    throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body);
  }
  return body as T;
}

/** What signing in with Google can come back with. */
export type GoogleResult =
  | { user: SessionUser; token: string }
  | { needName: true; suggested: string; email: string };

export interface Daily {
  day: string;
  played: boolean;
  score: number | null;
  avgMs: number | null;
  board: { name: string; score: number | null; avgMs: number | null }[];
  streak: number;
  deck: string;
  ms: number;
}

export const api = {
  config: () => call<{ googleClientId: string | null }>('/config'),
  google: (credential: string, extra: { name?: string; invite?: string } = {}) =>
    call<GoogleResult>('/auth/google', { method: 'POST', body: JSON.stringify({ credential, ...extra }) }),
  daily: () => call<Daily>('/daily'),
  dailyStart: () => call<{ day: string; seed: number; deck: string; ms: number }>('/daily/start', { method: 'POST', body: '{}' }),
  createUser: (name: string, invite: string) =>
    call<{ user: SessionUser; token: string; recoveryCode: string }>('/users', { method: 'POST', body: JSON.stringify({ name, invite }) }),
  invite: (code: string) => call<{ invitedBy: string }>(`/invites/${encodeURIComponent(code)}`),
  signOut: () => call<{ ok: true }>('/signout', { method: 'POST', body: '{}' }),
  coach: () => call<Coach>('/me/coach'),
  circle: () => call<Circle>('/admin/circle'),
  memberActivity: (id: number) => call<{ events: ActivityEvent[] }>(`/admin/members/${id}/activity`),
  recentActivity: () => call<{ events: (ActivityEvent & { userId: number; name: string })[] }>('/admin/activity'),
  createInvite: (note: string) => call<{ code: string; expiresAt: number }>('/admin/invites', { method: 'POST', body: JSON.stringify({ note }) }),
  revokeInvite: (code: string) => call<{ ok: true }>(`/admin/invites/${code}`, { method: 'DELETE' }),
  setMemberDisabled: (id: number, disabled: boolean) =>
    call<{ ok: true }>(`/admin/members/${id}`, { method: 'POST', body: JSON.stringify({ disabled }) }),
  setMemberInnings: (id: number, allowed: boolean) =>
    call<{ ok: true }>(`/admin/members/${id}/innings`, { method: 'POST', body: JSON.stringify({ allowed }) }),
  signIn: (name: string, recoveryCode: string) =>
    call<{ user: SessionUser; token: string }>('/session', { method: 'POST', body: JSON.stringify({ name, recoveryCode }) }),
  me: () => call<{ user: SessionUser; stats: Stats }>('/me'),
  profile: (name: string) => call<{ user: SessionUser & { createdAt: number }; stats: Stats }>(`/users/${encodeURIComponent(name)}`),
  leaderboard: (deck: string) => call<Leaderboard>(`/leaderboard?deck=${deck}`),
  saveGame: (g: { mode: string; deck: string; modifiers: object; rounds: number; startedAt: number; standings: Standing[]; seed: number; log: RoundEntry[]; day?: string }) =>
    call<{ id: number }>('/games', { method: 'POST', body: JSON.stringify(g) }),
};

export interface Stats {
  rating: number;
  ratedGames: number;
  hattrickBest: number;
  oddoneBest: number;
  shrinkBest: number;
  games: number;
  rushGames: number;
  wins: number;
  matches: number;
  bestStreak: number;
  fastestMs: number;
  avgReactionMs: number;
  trainingSessions: number;
  sprintBest: Record<string, number>;
  recent: {
    id: number;
    mode: 'rush' | 'sprint' | 'training' | 'daily' | 'hattrick' | 'oddone' | 'shrink';
    deck: string;
    modifiers: { mono: boolean; spin: boolean; flash?: boolean };
    players: number;
    ratingDelta: number | null;
    endedAt: number;
    rank: number;
    score: number;
    bestStreak: number;
    avgReactionMs: number;
    opponents: string | null;
  }[];
}

export interface Leaderboard {
  deck: string;
  sprint: { name: string; score: number }[];
  wins: { name: string; wins: number; games: number }[];
  ratings: { name: string; rating: number; games: number }[];
  hattrick: { name: string; score: number }[];
  oddone: { name: string; score: number }[];
  shrink: { name: string; score: number }[];
}

export function wsUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}${API}/ws?token=${encodeURIComponent(session?.token ?? '')}`;
}

export interface Circle {
  members: {
    id: number;
    name: string;
    email: string | null;
    createdAt: number;
    lastSeen: number | null;
    lastActive: number | null;
    isAdmin: boolean;
    /** let into The Long Innings */
    innings: boolean;
    disabled: boolean;
    invitedBy: string | null;
    counts: Record<AnyGame, number>;
    plays: number;
  }[];
  summary: ActivitySummary;
  invites: { code: string; note: string | null; createdAt: number; expiresAt: number; usesLeft: number }[];
  google: boolean;
}

export const inviteLink = (code: string) => `${location.origin}${BASE}/join/${code}`;
