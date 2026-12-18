/**
 * Turns on offline play for whichever game imports this: registers the site's
 * service worker (/sw.js), asks it to send held saves when the network returns,
 * and shows a small "Offline" note while there's no connection.
 */

let waiting = 0;
const listeners = new Set<() => void>();
export const online = () => navigator.onLine;
export function onConnectivity(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function badge() {
  let el = document.getElementById('offline-badge');
  const show = !navigator.onLine || waiting > 0;
  if (!show) return el?.remove();
  if (!el) {
    el = document.createElement('div');
    el.id = 'offline-badge';
    el.setAttribute('role', 'status');
    el.style.cssText =
      'position:fixed;left:50%;bottom:calc(12px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:100;' +
      'padding:8px 14px;border-radius:999px;background:#1b2224;color:#fff;font:600 13px/1.2 system-ui,sans-serif;' +
      'box-shadow:0 4px 16px rgba(0,0,0,.25);pointer-events:none;max-width:calc(100vw - 24px);text-align:center';
    document.body.appendChild(el);
  }
  el.textContent = !navigator.onLine
    ? `Offline. ${waiting ? `${waiting} ${waiting === 1 ? 'save' : 'saves'} will sync later.` : 'Saves will sync when you’re back online.'}`
    : `Syncing ${waiting} ${waiting === 1 ? 'save' : 'saves'}…`;
}

export function enableOffline() {
  const changed = () => {
    badge();
    listeners.forEach((l) => l());
  };
  window.addEventListener('online', () => {
    navigator.serviceWorker?.controller?.postMessage('flush');
    changed();
  });
  window.addEventListener('offline', changed);
  if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) return;
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'queue') {
      waiting = e.data.left;
      changed();
    }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(() => navigator.serviceWorker.ready)
      .then((r) => {
        r.active?.postMessage('count');
        if (navigator.onLine) r.active?.postMessage('flush');
      })
      .catch(() => {});
  });
  if (document.readyState !== 'loading') badge();
  else document.addEventListener('DOMContentLoaded', badge);
}
