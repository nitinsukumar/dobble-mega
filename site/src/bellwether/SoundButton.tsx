import { useEffect, useState } from 'react';
import { isMuted, onSoundChange, setMuted } from './sound.ts';

export function SoundButton({ compact = false }: { compact?: boolean }) {
  const [muted, set] = useState(isMuted());
  useEffect(() => onSoundChange(() => set(isMuted())), []);
  const label = muted ? 'Turn bell sounds on' : 'Mute bell sounds';
  return (
    <button type="button" className={`bw-btn${compact ? ' bw-sound-compact' : ''}`} aria-pressed={muted} aria-label={label} title={label} onClick={() => setMuted(!muted)}>
      {compact ? <span aria-hidden="true">♪</span> : muted ? 'Sound off' : 'Sound on'}
    </button>
  );
}
