import type { AnyGame } from '../../shared/activity.ts';
import './game-hub-link.css';

/** Opens the high scores page at this game. */
export function HighScoresLink({ game }: { game?: AnyGame }) {
  return (
    <a href={`/scores/${game ? `#${game}` : ''}`} className="game-hub-link">
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 4h10v5a5 5 0 0 1-10 0V4ZM7 5H4a3 3 0 0 0 3 5M17 5h3a3 3 0 0 1-3 5M12 14v4M8 20h8" />
      </svg>
      <span>High scores</span>
    </a>
  );
}
