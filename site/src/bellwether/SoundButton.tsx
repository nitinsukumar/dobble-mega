import { useEffect, useState } from 'react';
import { isMuted, onSoundChange, setMuted } from './sound.ts';

export function SoundButton() {
  const [muted, set] = useState(isMuted());
  useEffect(() => onSoundChange(() => set(isMuted())), []);
  return (
    <button type="button" className="bw-btn" aria-pressed={muted} aria-label={muted ? 'Turn bell sounds on' : 'Mute bell sounds'} onClick={() => setMuted(!muted)}>
      {muted ? 'Sound off' : 'Sound on'}
    </button>
  );
}
