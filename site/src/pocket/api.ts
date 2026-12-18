import { fitHash, type IsFit, type Lexicon } from '../../../shared/pocket.ts';
import type { CreateRes, JoinRes } from '../../../shared/pocket-duel.ts';
import type { BoardView, DictionaryView, ExampleView, PathView, Reveal } from '../../../shared/pocket-api.ts';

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
  dictionary: (version?: number) => call<DictionaryView>(`/dictionary${version === undefined ? '' : `?v=${version}`}`),
  example: (id: string) => call<ExampleView>(`/examples/${encodeURIComponent(id)}`),
  path: () => call<PathView>('/path'),
  board: (id: string, version?: number) => call<BoardView>(`/board/${encodeURIComponent(id)}${version === undefined ? '' : `?v=${version}`}`),
  reveal: (body: { id: string; version: number; taps: { row: number; col: number }[] }) =>
    call<Reveal>('/reveal', { method: 'POST', body: JSON.stringify(body) }),
  createDuel: (name: string) => call<CreateRes>('/duel', { method: 'POST', body: JSON.stringify({ name }) }),
  joinDuel: (code: string, name: string, seatToken?: string) =>
    call<JoinRes>(`/duel/${encodeURIComponent(code)}/join`, { method: 'POST', body: JSON.stringify({ name, seatToken }) }),
};

// Resolved values sit next to the promises, so a screen can render on its first frame when it was prefetched.
let pathDone: PathView | undefined;
const boardsDone = new Map<string, BoardView>();
const lexiconsDone = new Map<number, Lexicon>();
export const peekPath = (): PathView | undefined => pathDone;
export const peekBoard = (id: string): BoardView | undefined => boardsDone.get(id);
export const peekLexicon = (version: number): Lexicon | undefined => lexiconsDone.get(version);

let pathP: Promise<PathView> | undefined;
/** The path, fetched once and kept for the session. */
export function loadPath(): Promise<PathView> {
  if (!pathP) {
    pathP = pl.path();
    pathP.then((v) => (pathDone = v), () => (pathP = undefined));
  }
  return pathP;
}

const boards = new Map<string, Promise<BoardView>>();
/** A path board at the current pack version, fetched once; prefetch fills this so the next tap is instant. */
export function loadBoard(id: string): Promise<BoardView> {
  let p = boards.get(id);
  if (!p) {
    p = pl.board(id);
    p.then((b) => boardsDone.set(id, b), () => boards.delete(id));
    boards.set(id, p);
  }
  return p;
}

/** Warms a board and its dictionary in the background; failures are silent (the real load will retry). */
export function prefetchBoard(id: string): void {
  loadBoard(id)
    .then((b) => loadLexicon(b.version))
    .catch(() => {});
}

const lexicons = new Map<number, Promise<Lexicon>>();
/** The play dictionary for a pack version, fetched once and kept for the session. */
export function loadLexicon(version: number): Promise<Lexicon> {
  let p = lexicons.get(version);
  if (!p) {
    p = pl.dictionary(version).then((d) => new Set(d.words));
    p.then((l) => lexiconsDone.set(version, l), () => lexicons.delete(version));
    lexicons.set(version, p);
  }
  return p;
}

/** A board's fit test, from its salted hashes. The theme's real answers never reach the client. */
export function fitTester(fit: BoardView['fit']): IsFit {
  const hashes = new Set(fit.hashes);
  return (w) => hashes.has(fitHash(fit.salt, w));
}
