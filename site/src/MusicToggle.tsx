import { useSyncExternalStore } from 'react';
import type { Music } from './music.ts';

/** A small ♪ switch for a game's header. The choice is saved by the music engine. */
export function MusicToggle({ music, label, className = '' }: { music: Music<never>; label: string; className?: string }) {
  const on = useSyncExternalStore(music.subscribe, music.enabled, music.enabled);
  return (
    <button type="button" className={`music-toggle ${on ? 'on' : 'off'} ${className}`} aria-pressed={on} aria-label={label} title={`${label}: ${on ? 'on' : 'off'}`} onClick={() => music.setEnabled(!on)}>
      <span aria-hidden="true">♪</span>
    </button>
  );
}
