import { rail } from '../../../shared/bellwether-physics.ts';
import { toPct, type Driver } from './runner.ts';
import { wake } from './sound.ts';

/**
 * The thumb control, as in the reference: a drag starts after 3 CSS px, displacement is relative
 * to the touch-down point, full travel is the pad's inner width minus 46 px, and pointer capture
 * keeps the gesture alive outside the pad. Release holds the last command. Left and Right move
 * the target at 210 world units a second while held.
 */
export function attachSlider(pad: HTMLElement, driver: () => Driver | null): () => void {
  let pointer: number | null = null, startX = 0, base: number | null = null, started = false, key: string | null = null;

  const down = (e: PointerEvent) => {
    if (pointer !== null || e.button !== 0) return;
    wake();
    pointer = e.pointerId;
    startX = e.clientX;
    started = false;
    base = null;
    try { pad.setPointerCapture(pointer); } catch { /* synthetic pointer */ }
    pad.focus({ preventScroll: true });
    driver()?.prepareDrag?.();
  };
  const move = (e: PointerEvent) => {
    if (pointer !== e.pointerId) return;
    const d = driver();
    if (!d) return;
    const dx = e.clientX - startX;
    if (!started) {
      if (Math.abs(dx) < 3) return;
      started = true;
      base = d.beginDrag();
    }
    if (base === null) return;
    d.aim(base + (dx * (rail[1] - rail[0])) / Math.max(1, pad.clientWidth - 46));
  };
  const up = (e: PointerEvent) => {
    wake(); // iOS unlocks audio on the release of a touch
    move(e);
    if (e.pointerId !== pointer) return;
    pointer = null;
    driver()?.endDrag();
  };
  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    driver()?.endDrag();
  };
  const keydown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    wake();
    if (key === e.key) return;
    key = e.key;
    driver()?.key(e.key === 'ArrowRight' ? 1 : -1);
  };
  const keyup = (e: KeyboardEvent) => {
    if (key !== e.key) return;
    key = null;
    driver()?.key(0);
  };
  const blur = () => {
    if (key) driver()?.key(0);
    key = null;
  };
  pad.addEventListener('pointerdown', down);
  pad.addEventListener('pointermove', move);
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', cancel);
  pad.addEventListener('lostpointercapture', cancel);
  pad.addEventListener('keydown', keydown);
  pad.addEventListener('keyup', keyup);
  pad.addEventListener('blur', blur);
  return () => {
    pad.removeEventListener('pointerdown', down);
    pad.removeEventListener('pointermove', move);
    pad.removeEventListener('pointerup', up);
    pad.removeEventListener('pointercancel', cancel);
    pad.removeEventListener('lostpointercapture', cancel);
    pad.removeEventListener('keydown', keydown);
    pad.removeEventListener('keyup', keyup);
    pad.removeEventListener('blur', blur);
  };
}

/** Moves the knob and the slider's accessible value to a rail x. */
export function placeKnob(pad: HTMLElement, knob: HTMLElement, x: number) {
  const pct = toPct(x);
  knob.style.left = `${pct}%`;
  const v = String(Math.round(pct));
  if (pad.getAttribute('aria-valuenow') !== v) {
    pad.setAttribute('aria-valuenow', v);
    pad.setAttribute('aria-valuetext', `${v}% along the rail`);
  }
}
