let pending: Promise<void> | null = null;

export function canFullscreen(): boolean {
  return document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function';
}

export function enterFullscreen(): void {
  if (!canFullscreen() || document.fullscreenElement || pending) return;
  pending = document.documentElement.requestFullscreen().catch(() => {}).finally(() => { pending = null; });
}

export function exitFullscreen(): void {
  if (pending) {
    void pending.then(exitFullscreen);
  } else if (document.fullscreenElement === document.documentElement) {
    void document.exitFullscreen().catch(() => {});
  }
}
