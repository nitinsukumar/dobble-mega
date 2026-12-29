import type { ActivityEvent, AnyGame } from '../../../shared/activity.ts';

export const GAME_NAME: Record<AnyGame, string> = {
  glint: 'Glint',
  handoff: 'Word Handoff',
  case: 'Case Closed?',
  pocket: 'Pocket Letter',
  bellwether: 'Bellwether',
  lastcall: 'Last Call',
  excuse: 'Excuse Me',
  badly: 'Badly Put',
  loveall: 'Love All',
  stack: 'Color Stack',
};

const MODE_NAME: Record<string, string> = {
  sprint: 'Sprint',
  rush: 'Rush',
  training: 'Training',
  daily: 'Daily',
  hattrick: 'Hat-trick',
  oddone: 'Odd one out',
  shrink: 'Shrink',
  practice: 'Practice',
  duel: 'Duel',
  versus: 'Versus',
  learn: 'Tutorial',
  storm: 'Storm Towers',
  solo: 'Solo',
  together: 'Two players',
  room: 'With friends',
  match: 'Match',
  rally: 'Long rally',
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(', ');

const RESULT: Record<string, string> = { won: 'Won', lost: 'Lost', draw: 'Draw', solved: 'Solved' };

/** One activity row as words for the host: which game, what was played, how it went. */
export function describeEvent(e: ActivityEvent): { game: string; what: string; outcome: string } {
  const game = GAME_NAME[e.game] ?? e.game;
  const mode = MODE_NAME[e.mode] ?? cap(e.mode);
  switch (e.game) {
    case 'glint': {
      const room = (e.players ?? 1) > 1 && e.rank != null;
      return {
        game,
        what: `${mode}${e.detail ? ` · ${cap(e.detail)} deck` : ''}`,
        outcome: join(room && e.rank === 1 && 'Won', room && `${ordinal(e.rank!)} of ${e.players}`, e.score != null && plural(e.score, 'point')),
      };
    }
    case 'handoff':
      return {
        game,
        what: `${mode}${e.detail ? ` · ${cap(e.detail)}` : ''}`,
        outcome: e.result === 'done' ? 'Finished' : e.result === 'abandoned' ? 'Gave up' : 'In progress',
      };
    case 'case':
      return {
        game,
        what: `Episode ${e.detail ?? ''}`.trim(),
        outcome: e.result === 'solved' ? 'Solved the case' : plural(e.score ?? 0, 'chapter') + ' done',
      };
    default: {
      const what = e.game === 'pocket' && e.mode === 'path' ? 'Puzzle path' : mode;
      // Pocket sends swaps; Bellwether sends tries, or seconds to solve in Versus; Last Call sends points.
      const amount =
        e.score == null ? null
        : e.game === 'pocket' ? plural(e.score, 'swap')
        : e.game === 'bellwether' ? (e.mode === 'versus' ? `solved in ${e.score}s` : plural(e.score, 'try', 'tries'))
        : e.game === 'badly' && e.mode === 'solo' ? plural(e.score, 'film')
        : e.game === 'loveall' ? (e.mode === 'match' ? null : plural(e.score, 'shot'))
        : e.game === 'stack' ? plural(e.score, 'move')
        : e.game === 'excuse' ? plural(e.score, 'crossing')
        : plural(e.score, 'point');
      return {
        game,
        what: `${what}${e.detail ? ` · ${e.detail}` : ''}`,
        outcome: join(e.result ? RESULT[e.result] ?? cap(e.result) : null, amount),
      };
    }
  }
}

/** "Today", "Yesterday", or a short date, for grouping a player's plays. */
export function dayHeading(at: number, now = Date.now()): string {
  const day = (t: number) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const diff = Math.round((day(now) - day(at)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return new Date(at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
