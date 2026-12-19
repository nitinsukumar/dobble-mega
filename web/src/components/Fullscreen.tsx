import { useState, useSyncExternalStore } from 'react';
import { canFullscreen, enterFullscreen } from '../fullscreen.ts';

const subscribe = (notify: () => void) => {
  document.addEventListener('fullscreenchange', notify);
  return () => document.removeEventListener('fullscreenchange', notify);
};
const canEnter = () => canFullscreen() && !document.fullscreenElement;

export function FullscreenButton({ inCountdown = false }: { inCountdown?: boolean }) {
  if (!useSyncExternalStore(subscribe, canEnter)) return null;
  return inCountdown ? (
    <button type="button" className="btn btn-primary countdown-fullscreen" onClick={enterFullscreen}>Full screen</button>
  ) : (
    <button type="button" className="iconbtn" onClick={enterFullscreen} aria-label="Full screen" title="Full screen">
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />
      </svg>
    </button>
  );
}

const TIP_KEY = 'glint.fsTip';
let tipDismissed = false;

function showHomeScreenTip() {
  const { userAgent, standalone } = navigator as Navigator & { standalone?: boolean };
  if (tipDismissed || !/iPhone/.test(userAgent) || !/Version\/.*Safari\//.test(userAgent) ||
      /CriOS|FxiOS|EdgiOS|OPiOS/.test(userAgent) || canFullscreen() || standalone ||
      window.matchMedia('(display-mode: standalone)').matches) return false;
  try { return localStorage.getItem(TIP_KEY) !== '1'; } catch { return true; }
}

export function HomeScreenTip() {
  const [visible, setVisible] = useState(showHomeScreenTip);
  if (!visible) return null;
  return (
    <aside className="banner homescreen-tip">
      <p>Add Glint to your home screen for full-screen play. In Safari, tap Share, then Add to Home Screen.</p>
      <button type="button" className="btn btn-ghost btn-small" onClick={() => {
        tipDismissed = true;
        try { localStorage.setItem(TIP_KEY, '1'); } catch { /* still hide for this visit */ }
        setVisible(false);
      }}>Dismiss</button>
    </aside>
  );
}
