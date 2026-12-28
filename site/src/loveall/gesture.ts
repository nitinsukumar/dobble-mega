import type { Swing } from '../../../shared/loveall/match.ts';

export interface Dot {
  x: number;
  y: number;
  /** milliseconds */
  t: number;
}

/** Shorter than this is a tap, not a swing. */
const SHORTEST = 22;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Reads a thumb's path as a racket's: up drives, pulling back first brushes up the ball for topspin,
 * and down cuts under it for slice. Length is depth, speed is pace, and a curved path bends the ball.
 * `scale` is how big the screen is next to a 390 px phone.
 */
export function read(dots: readonly Dot[], scale = 1): (Swing & { up: boolean }) | null {
  if (dots.length < 2) return null;
  const end = dots[dots.length - 1];
  let low = 0;
  dots.forEach((d, i) => {
    if (d.y >= dots[low].y) low = i;
  });
  const rise = (dots[low].y - end.y) / scale;
  const pull = (dots[low].y - dots[0].y) / scale;
  const up = rise >= SHORTEST && rise >= pull * 0.35;
  const path = up ? dots.slice(low) : dots;
  const from = path[0];
  const dx = (end.x - from.x) / scale;
  const dy = (end.y - from.y) / scale;
  const long = Math.hypot(dx, dy);
  if (long < SHORTEST || path.length < 2) return null;

  // The fastest 50 ms: hanging on at the bottom, or slowing at the end, doesn't soften the shot.
  let fast = 0;
  for (let i = 1, j = 0; i < path.length; i++) {
    while (path[i].t - path[j + 1].t >= 50 && j + 1 < i) j++;
    const ms = Math.max(16, path[i].t - path[j].t);
    fast = Math.max(fast, (Math.hypot(path[i].x - path[j].x, path[i].y - path[j].y) / scale / ms) * 1000);
  }
  // Thumbs swing in an arc by nature, so only a clear curve counts.
  let bulge = 0;
  for (const d of path) {
    const off = (((d.x - from.x) / scale) * dy - ((d.y - from.y) / scale) * dx) / long;
    if (Math.abs(off) > Math.abs(bulge)) bulge = off;
  }
  // Positive when the path bows to the right of a stroke up the screen.
  const bow = (up ? -1 : 1) * (bulge / long);
  const bend = Math.abs(bow) < 0.12 ? 0 : -Math.sign(bow) * clamp((Math.abs(bow) - 0.12) / 0.18, 0, 1);
  // An ordinary flick is 1,500 to 2,500 px a second: full power has to be meant.
  const pace = clamp((fast - 400) / 3600, 0, 1);
  const forward = Math.max(Math.abs(dy), long * 0.35);
  // Length levels off just inside the baseline, so only power and timing send a drive long.
  if (up) return { up, aim: dx / forward, depth: 0.5 + 0.55 * (1 - Math.exp(-long / 130)), pace, spin: pull > 14 ? clamp((pull - 14) / 60, 0.15, 1) : 0, bend };
  // A short chop is a drop shot; a long one floats deep.
  return { up, aim: dx / forward, depth: clamp((long - 30) / 150, 0.05, 1.15), pace: pace * 0.55, spin: -clamp(0.5 + long / 300, 0, 1), bend };
}
