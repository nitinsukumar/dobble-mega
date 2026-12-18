import { fitHash, type IsFit, type Lexicon } from '../../../shared/pocket.ts';
import type { CreateRes, JoinRes } from '../../../shared/pocket-duel.ts';
import type { ArchiveEntry, BoardView, DailyView, DictionaryView, ExampleView, Reveal, Season } from '../../../shared/pocket-api.ts';

export type * from '../../../shared/pocket-api.ts';

export class PocketError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const DUEL_ERRORS: Record<string, string> = {
  'no-content': 'Pocket Letter has no boards loaded yet.',
  unavailable: 'Duels are not available right now.',
  'not-found': 'No duel has that code.',
  full: 'That duel already has two players.',
  expired: 'That duel has expired.',
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/pocket/api${path}`, { ...init, headers: init.body ? { 'content-type': 'application/json' } : {} });
  } catch {
    throw new PocketError(0, 'You appear to be offline.');
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new PocketError(res.status, DUEL_ERRORS[body.error ?? ''] ?? body.error ?? 'Something went wrong. Try again.');
  return body as T;
}

export const pl = {
  season: () => call<Season>('/season'),
  dictionary: (version?: number) => call<DictionaryView>(`/dictionary${version === undefined ? '' : `?v=${version}`}`),
  example: (id: string) => call<ExampleView>(`/examples/${encodeURIComponent(id)}`),
  daily: () => call<DailyView>('/daily'),
  day: (date: string, version?: number) => call<BoardView>(`/daily/${date}${version === undefined ? '' : `?v=${version}`}`),
  archive: (difficulty?: string) => call<ArchiveEntry[]>(`/archive${difficulty ? `?difficulty=${difficulty}` : ''}`),
  reveal: (body: { id: string; version: number; taps: { row: number; col: number }[] }) =>
    call<Reveal>('/reveal', { method: 'POST', body: JSON.stringify(body) }),
  createDuel: (name: string) => call<CreateRes>('/duel', { method: 'POST', body: JSON.stringify({ name }) }),
  joinDuel: (code: string, name: string, seatToken?: string) =>
    call<JoinRes>(`/duel/${encodeURIComponent(code)}/join`, { method: 'POST', body: JSON.stringify({ name, seatToken }) }),
};

const lexicons = new Map<number, Promise<Lexicon>>();
/** The play dictionary for a pack version, fetched once and kept for the session. */
export function loadLexicon(version: number): Promise<Lexicon> {
  let p = lexicons.get(version);
  if (!p) {
    p = pl.dictionary(version).then((d) => new Set(d.words));
    p.catch(() => lexicons.delete(version));
    lexicons.set(version, p);
  }
  return p;
}

/** A board's fit test, from its salted hashes. The theme's real answers never reach the client. */
export function fitTester(fit: BoardView['fit']): IsFit {
  const hashes = new Set(fit.hashes);
  return (w) => hashes.has(fitHash(fit.salt, w));
}
