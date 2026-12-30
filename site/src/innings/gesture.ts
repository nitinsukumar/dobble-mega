export interface Dot { x: number; y: number; t: number }
export interface Flick {
  /** degrees from straight up the screen, right positive */
  aim: number;
  /** 0 to 1 */
  force: number;
  loft: boolean;
  /** when the thumb set off, which is what the timing is judged on */
  since: number;
}
/** Hold this long before flicking to hit it in the air, ms. */
export const HOLD = 220;
const FAR = 34;
const TAP = 14;

/** A flick, as soon as the thumb has gone far enough to know which way; null until then. `scale` is the screen next to a 390 px phone. */
export function flickOf(dots: readonly Dot[], scale: number, ended = false): Flick | null {
  if (dots.length < 2) return null;
  const end = dots[dots.length - 1];
  // Measured from where the quick part began, so a thumb that drifts while waiting doesn't bend the shot.
  let k = dots.length - 1;
  while (k > 0 && end.t - dots[k - 1].t <= 140) k--;
  const from = dots[k];
  const [dx, dy] = [(end.x - from.x) / scale, (end.y - from.y) / scale];
  const long = Math.hypot(dx, dy);
  if (long < (ended ? TAP + 4 : FAR)) return null;
  const speed = long / Math.max(16, end.t - from.t);
  return { aim: (Math.atan2(dx, -dy) * 180) / Math.PI, force: Math.max(0.35, Math.min(1, 0.45 + speed * 0.35)), loft: from.t - dots[0].t >= HOLD, since: from.t };
}
/** A touch that went nowhere. */
export const isTap = (dots: readonly Dot[], scale: number) => dots.length > 0 && dots.every((d) => Math.hypot(d.x - dots[0].x, d.y - dots[0].y) / scale < TAP);

/** The quick part of a touch just before it ended, for a bowler's fingers: which way and how hard, and when it began. */
export function fingersOf(dots: readonly Dot[], scale: number): { way: 'left' | 'right' | 'up' | 'down'; force: number; since: number } | null {
  if (dots.length < 2) return null;
  const end = dots[dots.length - 1];
  let k = dots.length - 1;
  while (k > 0 && end.t - dots[k - 1].t <= 120) k--;
  // A thumb at rest sends nothing, so the flick starts from where it was resting.
  if (k > 0) k--;
  const t0 = Math.max(dots[k].t, end.t - 120);
  const [dx, dy] = [(end.x - dots[k].x) / scale, (end.y - dots[k].y) / scale];
  const long = Math.hypot(dx, dy);
  const speed = long / Math.max(16, end.t - t0);
  // Slower than this is still aiming.
  if (long < 26 || speed < 0.3) return null;
  return { way: Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down', force: Math.max(0.3, Math.min(1, speed / 1.4)), since: t0 };
}
