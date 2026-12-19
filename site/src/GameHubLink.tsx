import type { MouseEventHandler } from 'react';
import './game-hub-link.css';

export function GameHubLink({ compact = false, onClick }: {
  compact?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  return (
    <a
      href="/"
      className={`game-hub-link${compact ? ' game-hub-link-compact' : ''}`}
      aria-label="Game Hub"
      title="Game Hub"
      onClick={onClick && ((event) => {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onClick(event);
      })}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3 11 9-8 9 8M5 10v10h5v-5h4v5h5V10" />
      </svg>
      <span>Game Hub</span>
    </a>
  );
}
