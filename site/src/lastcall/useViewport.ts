import { useEffect } from 'react';

/**
 * Keeps --vvh / --vvtop in step with the visual viewport, so the play frame sits right
 * above an open software keyboard. Falls back to 100dvh where visualViewport is missing.
 */
export function useViewport() {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    if (!vv) return;
    let raf = 0;
    const apply = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        root.style.setProperty('--vvh', `${vv.height}px`);
        root.style.setProperty('--vvtop', `${vv.offsetTop}px`);
      });
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
      root.style.removeProperty('--vvh');
      root.style.removeProperty('--vvtop');
    };
  }, []);
}
