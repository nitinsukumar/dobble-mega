import type { Shot, Swing } from '../../../shared/loveall/match.ts';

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

export interface Flick {
  shot: Shot;
  aim: number;
  depth: number;
  /** the whole touch was one stroke, with no aiming first */
  quick: boolean;
  /** the last dot before the stroke: whatever was aimed at then is still the target */
  from: number;
}

/** How a touch ended: a flick up is power, pulling back first is topspin, down is slice. Null for simply letting go. */
export function flickOf(dots: readonly Dot[], scale = 1): Flick | null {
  if (dots.length < 3) return null;
  const last = dots.length - 1;
  const end = dots[last];
  const speed = (a: Dot, b: Dot) => Math.hypot(b.x - a.x, b.y - a.y) / scale / Math.max(8, b.t - a.t);
  let k = last;
  while (k > 0 && end.t - dots[k - 1].t < 60) k--;
  if (speed(dots[k], end) < 0.8) return null;
  // Back to where the quick part began, allowing for the turn at the bottom of a pull.
  let from = last;
  for (let i = last; i > 0 && end.t - dots[i - 1].t < 500; i--) {
    if (speed(dots[i - 1], dots[i]) > 0.4) from = i - 1;
    else if (dots[from].t - dots[i - 1].t > 90) break;
  }
  const s = read(dots.slice(from), scale);
  if (!s) return null;
  // Mostly sideways is still aiming.
  if (Math.abs(s.aim) > 1.6) return null;
  return { shot: s.up ? (s.spin > 0 ? 'topspin' : 'power') : 'slice', aim: s.aim, depth: s.depth, quick: from === 0 || dots[from].t - dots[0].t < 60, from: Math.max(0, from - 1) };
}
