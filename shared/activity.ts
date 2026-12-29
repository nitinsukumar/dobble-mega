/** Games that keep progress on the phone report finished plays so the host can see them. */
export type ActivityGame = 'pocket' | 'bellwether' | 'lastcall' | 'excuse' | 'badly' | 'loveall' | 'stack';

export const ACTIVITY_MODES: Record<ActivityGame, readonly string[]> = {
  pocket: ['path', 'duel'],
  bellwether: ['daily', 'path', 'learn', 'storm', 'versus'],
  lastcall: ['daily', 'practice', 'versus'],
  excuse: ['solo', 'together'],
  badly: ['solo', 'room'],
  loveall: ['match', 'rally'],
  stack: ['solo', 'room', 'together'],
};

export const ACTIVITY_RESULTS: readonly string[] = ['won', 'lost', 'draw', 'solved'];

/** Every game on the site, in the order the host's page lists them. */
export const ALL_GAMES = ['glint', 'handoff', 'case', 'pocket', 'bellwether', 'lastcall', 'excuse', 'badly', 'loveall', 'stack'] as const;
export type AnyGame = (typeof ALL_GAMES)[number];

/** One thing a player did, from any game. */
export interface ActivityEvent {
  game: AnyGame;
  mode: string;
  /** Glint: deck; Handoff: difficulty; Case: episode; others: a short label from the game */
  detail: string | null;
  /** Glint and the phone games: points or swaps; Case: chapters done */
  score: number | null;
  /** Glint room games: finishing place */
  rank: number | null;
  /** Glint: how many played */
  players: number | null;
  /** won / lost / draw / solved; Handoff: done / abandoned / playing; Case: solved / playing */
  result: string | null;
  at: number;
}

export interface GameTally {
  total: number;
  week: number;
  players: number;
}

export interface ActivitySummary {
  activeDay: number;
  activeWeek: number;
  games: Record<AnyGame, GameTally>;
}
