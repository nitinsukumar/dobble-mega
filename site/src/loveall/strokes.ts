/**
 * How a racket moves through each stroke. Written for a right-hander, measured from the point on
 * the ground under the body: r is to the player's right, f is forward, u is up, all in metres.
 * Time is in seconds from contact.
 */
export type Kind = 'forehand' | 'backhand' | 'fslice' | 'bslice' | 'fvolley' | 'bvolley' | 'overhead';
export type V3 = readonly [r: number, f: number, u: number];

export interface Key {
  t: number;
  /** the grip */
  hand: V3;
  /** from the grip to the tip */
  dir: V3;
  /** how far the shoulders and hips are turned to the player's right, radians */
  chest: number;
  hips: number;
  /** forward bend and knee bend */
  lean: number;
  crouch: number;
  /** the other hand: a place, or on the handle */
  off: V3 | 'handle' | 'throat';
}

export const GRIP_TO_HEAD = 0.5;
export const READY: Omit<Key, 't'> = { hand: [0.14, 0.42, 0.98], dir: [-0.42, 0.55, 0.72], chest: 0, hips: 0, lean: 0.3, crouch: 0.12, off: 'throat' };

const at = (t: number, k: Partial<Omit<Key, 't'>>): Key => ({ ...READY, ...k, t });

/** Contact keys have no hand: it goes wherever the ball needs it. */
const STROKES: Record<Kind, Key[]> = {
  forehand: [
    at(-0.75, {}),
    at(-0.46, { hand: [0.5, 0.0, 1.32], dir: [0.12, -0.3, 0.95], chest: 1.25, hips: 0.7, lean: 0.16, crouch: 0.14, off: [0.42, 0.42, 1.25] }),
    at(-0.24, { hand: [0.62, -0.36, 1.12], dir: [0.45, -0.75, 0.35], chest: 1.3, hips: 0.62, lean: 0.18, crouch: 0.17, off: [0.36, 0.52, 1.2] }),
    at(-0.11, { hand: [0.62, -0.28, 0.82], dir: [0.5, -0.82, -0.28], chest: 0.95, hips: 0.2, lean: 0.18, crouch: 0.14, off: [0.02, 0.5, 1.25] }),
    at(0, { hand: [0.5, 0.28, 0.98], dir: [0.95, 0.22, 0.02], chest: 0.12, hips: -0.1, lean: 0.14, crouch: 0.07, off: [-0.32, 0.22, 1.2] }),
    at(0.09, { hand: [0.28, 0.62, 1.28], dir: [0.42, 0.72, 0.5], chest: -0.35, hips: -0.3, lean: 0.12, crouch: 0.05, off: [-0.34, 0.12, 1.2] }),
    at(0.24, { hand: [-0.3, 0.34, 1.5], dir: [-0.55, -0.62, 0.2], chest: -0.85, hips: -0.45, lean: 0.1, crouch: 0.05, off: [-0.3, 0.2, 1.3] }),
    at(0.42, { hand: [-0.3, 0.26, 1.38], dir: [-0.45, -0.75, -0.1], chest: -0.7, hips: -0.35, lean: 0.14, crouch: 0.08, off: [-0.26, 0.26, 1.24] }),
    at(0.75, {}),
  ],
  backhand: [
    at(-0.75, {}),
    at(-0.46, { hand: [-0.26, 0.12, 1.12], dir: [-0.42, -0.35, 0.82], chest: -1.2, hips: -0.7, lean: 0.18, crouch: 0.14, off: 'handle' }),
    at(-0.24, { hand: [-0.42, -0.12, 0.98], dir: [-0.42, -0.85, 0.28], chest: -1.35, hips: -0.65, lean: 0.2, crouch: 0.18, off: 'handle' }),
    at(-0.11, { hand: [-0.4, -0.04, 0.78], dir: [-0.6, -0.72, -0.32], chest: -0.95, hips: -0.25, lean: 0.2, crouch: 0.14, off: 'handle' }),
    at(0, { hand: [-0.36, 0.4, 0.94], dir: [-0.95, 0.2, 0], chest: -0.62, hips: -0.1, lean: 0.14, crouch: 0.07, off: 'handle' }),
    at(0.09, { hand: [-0.08, 0.6, 1.2], dir: [-0.45, 0.72, 0.48], chest: 0.2, hips: 0.2, lean: 0.1, crouch: 0.05, off: 'handle' }),
    at(0.24, { hand: [0.32, 0.3, 1.46], dir: [0.5, -0.62, 0.35], chest: 0.8, hips: 0.4, lean: 0.08, crouch: 0.05, off: 'handle' }),
    at(0.42, { hand: [0.32, 0.26, 1.36], dir: [0.42, -0.7, 0.2], chest: 0.65, hips: 0.3, lean: 0.14, crouch: 0.08, off: 'handle' }),
    at(0.75, {}),
  ],
  fslice: [
    at(-0.7, {}),
    at(-0.3, { hand: [0.52, -0.08, 1.5], dir: [0.3, -0.3, 0.9], chest: 1.05, hips: 0.55, lean: 0.14, crouch: 0.12, off: [0.2, 0.5, 1.25] }),
    at(-0.1, { hand: [0.6, 0.02, 1.3], dir: [0.7, -0.35, 0.6], chest: 0.7, hips: 0.3, lean: 0.2, crouch: 0.15, off: [-0.1, 0.4, 1.2] }),
    at(0, { hand: [0.5, 0.3, 1.0], dir: [0.92, 0.2, 0.25], chest: 0.35, hips: 0.1, lean: 0.24, crouch: 0.16, off: [-0.3, 0.2, 1.15] }),
    at(0.14, { hand: [0.3, 0.68, 0.82], dir: [0.6, 0.75, 0.15], chest: 0, hips: 0, lean: 0.26, crouch: 0.14, off: [-0.36, 0.1, 1.1] }),
    at(0.32, { hand: [0.05, 0.62, 1.02], dir: [0.1, 0.85, 0.5], chest: -0.25, hips: -0.1, lean: 0.2, crouch: 0.1, off: [-0.25, 0.28, 1.1] }),
    at(0.65, {}),
  ],
  bslice: [
    at(-0.7, {}),
    at(-0.3, { hand: [-0.28, -0.02, 1.46], dir: [-0.25, -0.45, 0.86], chest: -1.3, hips: -0.75, lean: 0.16, crouch: 0.13, off: 'throat' }),
    at(-0.1, { hand: [-0.36, 0.1, 1.26], dir: [-0.62, -0.5, 0.58], chest: -1.1, hips: -0.6, lean: 0.22, crouch: 0.16, off: [-0.5, -0.12, 1.2] }),
    at(0, { hand: [-0.42, 0.4, 0.98], dir: [-0.92, 0.2, 0.24], chest: -0.75, hips: -0.45, lean: 0.24, crouch: 0.17, off: [-0.5, -0.4, 1.1] }),
    at(0.14, { hand: [-0.02, 0.74, 0.86], dir: [-0.35, 0.9, 0.2], chest: -0.45, hips: -0.35, lean: 0.24, crouch: 0.14, off: [-0.45, -0.52, 1.1] }),
    at(0.32, { hand: [0.32, 0.6, 1.12], dir: [0.35, 0.7, 0.6], chest: -0.2, hips: -0.2, lean: 0.18, crouch: 0.1, off: [-0.4, -0.2, 1.1] }),
    at(0.65, {}),
  ],
  fvolley: [
    at(-0.5, {}),
    at(-0.2, { hand: [0.4, 0.22, 1.24], dir: [0.4, -0.1, 0.9], chest: 0.6, hips: 0.3, lean: 0.24, crouch: 0.15, off: [0.05, 0.48, 1.2] }),
    at(0, { hand: [0.42, 0.42, 1.12], dir: [0.82, 0.2, 0.52], chest: 0.3, hips: 0.12, lean: 0.24, crouch: 0.14, off: [-0.2, 0.34, 1.15] }),
    at(0.12, { hand: [0.34, 0.66, 1.0], dir: [0.7, 0.5, 0.45], chest: 0.1, hips: 0, lean: 0.26, crouch: 0.13, off: [-0.24, 0.3, 1.15] }),
    at(0.5, {}),
  ],
  bvolley: [
    at(-0.5, {}),
    at(-0.2, { hand: [-0.2, 0.2, 1.28], dir: [-0.35, -0.15, 0.92], chest: -0.8, hips: -0.4, lean: 0.24, crouch: 0.15, off: 'throat' }),
    at(0, { hand: [-0.34, 0.46, 1.12], dir: [-0.84, 0.18, 0.5], chest: -0.7, hips: -0.25, lean: 0.24, crouch: 0.14, off: [-0.4, -0.05, 1.15] }),
    at(0.12, { hand: [-0.12, 0.7, 1.02], dir: [-0.6, 0.62, 0.45], chest: -0.35, hips: -0.2, lean: 0.26, crouch: 0.13, off: [-0.42, -0.1, 1.15] }),
    at(0.5, {}),
  ],
  overhead: [
    at(-0.95, { hand: [0.12, 0.42, 1.05], dir: [-0.1, 0.85, 0.4], chest: 0.85, hips: 0.8, lean: 0.06, crouch: 0.02, off: [-0.02, 0.45, 1.1] }),
    at(-0.62, { hand: [0.48, -0.1, 1.05], dir: [0.3, -0.75, 0.1], chest: 1.0, hips: 0.85, lean: -0.02, crouch: 0.08, off: [-0.06, 0.46, 1.62] }),
    at(-0.34, { hand: [0.44, -0.22, 1.56], dir: [-0.12, -0.05, 0.98], chest: 1.15, hips: 0.8, lean: -0.2, crouch: 0.2, off: [-0.1, 0.3, 2.05] }),
    at(-0.14, { hand: [0.3, -0.22, 1.76], dir: [0.12, -0.42, -0.88], chest: 0.75, hips: 0.4, lean: -0.18, crouch: 0.05, off: [-0.16, 0.36, 1.6] }),
    at(-0.06, { hand: [0.27, -0.02, 2.02], dir: [0.3, -0.62, 0.3], chest: 0.3, hips: 0.1, lean: -0.02, crouch: -0.08, off: [-0.16, 0.3, 1.25] }),
    at(0, { hand: [0.24, 0.2, 2.2], dir: [0.03, 0.12, 1], chest: 0.05, hips: -0.05, lean: 0.1, crouch: -0.12, off: [-0.14, 0.26, 1.14] }),
    at(0.09, { hand: [0.1, 0.62, 1.7], dir: [-0.08, 0.88, -0.25], chest: -0.4, hips: -0.2, lean: 0.36, crouch: 0.02, off: [-0.16, 0.24, 1.12] }),
    at(0.24, { hand: [-0.3, 0.38, 0.86], dir: [-0.42, -0.3, -0.82], chest: -0.8, hips: -0.4, lean: 0.46, crouch: 0.12, off: [-0.24, 0.24, 1.1] }),
    at(0.45, { hand: [-0.24, 0.36, 0.9], dir: [-0.5, 0.1, -0.5], chest: -0.55, hips: -0.3, lean: 0.36, crouch: 0.12, off: [-0.26, 0.28, 1.1] }),
    at(0.85, {}),
  ],
};

export const endOf = (kind: Kind) => STROKES[kind].at(-1)!.t;
export const startOf = (kind: Kind) => STROKES[kind][0].t;

/** A smooth curve through uneven keys that never overshoots a turning point by much. */
function curve(keys: readonly Key[], i: number, k: number, of: (x: Key) => number): number {
  const p1 = keys[i];
  const p2 = keys[i + 1];
  const p0 = keys[i - 1] ?? p1;
  const p3 = keys[i + 2] ?? p2;
  const h = p2.t - p1.t;
  const slope = (a: Key, b: Key, c: Key) => {
    if (a === b || b === c) return 0;
    const s1 = (of(b) - of(a)) / (b.t - a.t);
    const s2 = (of(c) - of(b)) / (c.t - b.t);
    // the gentler side wins when they disagree, so the racket doesn't loop past its marks
    return s1 * s2 <= 0 ? 0.25 * (s1 + s2) : (s1 * (c.t - b.t) + s2 * (b.t - a.t)) / (c.t - a.t);
  };
  const m1 = slope(p0, p1, p2) * h;
  const m2 = slope(p1, p2, p3) * h;
  const k2 = k * k;
  const k3 = k2 * k;
  return (2 * k3 - 3 * k2 + 1) * of(p1) + (k3 - 2 * k2 + k) * m1 + (-2 * k3 + 3 * k2) * of(p2) + (k3 - k2) * m2;
}

export interface Pose {
  hand: [number, number, number];
  dir: [number, number, number];
  chest: number;
  hips: number;
  lean: number;
  crouch: number;
  off: { on: number; place: [number, number, number]; hold: 'handle' | 'throat' };
}

/** Where everything should be `t` seconds from contact, when the ball is met at `ball`. */
export function pose(kind: Kind, t: number, ball: V3 | null): Pose {
  const base = STROKES[kind];
  let keys: readonly Key[] = base;
  if (ball) {
    const c = base.findIndex((k) => k.t === 0);
    // The racket head drops for a low ball and lifts for a high one.
    const tip = kind === 'overhead' ? 0 : (ball[2] - 1) * 0.8;
    const d: V3 = [base[c].dir[0], base[c].dir[1], base[c].dir[2] + tip];
    const n = Math.hypot(...d);
    const hand = [0, 1, 2].map((j) => ball[j] - (d[j] / n) * GRIP_TO_HEAD) as unknown as V3;
    // The keys either side follow the ball's height, so low balls are dug out and high ones reached for.
    const up = hand[2] - base[c].hand[2];
    const out = hand[0] - base[c].hand[0];
    keys = base.map((k, i) => {
      if (i === c) return { ...k, hand, dir: d, crouch: k.crouch + Math.max(0, -up) * 0.55, lean: k.lean + Math.max(0, -up) * 0.4 };
      if (Math.abs(i - c) !== 1) return k;
      return { ...k, hand: [k.hand[0] + out * 0.4, k.hand[1], k.hand[2] + up * 0.6], crouch: k.crouch + Math.max(0, -up) * 0.4 };
    });
  }
  const last = keys.length - 1;
  const tt = Math.max(keys[0].t, Math.min(keys[last].t, t));
  let i = 0;
  while (i < last - 1 && keys[i + 1].t <= tt) i++;
  const k = (tt - keys[i].t) / (keys[i + 1].t - keys[i].t);
  const v = (of: (x: Key) => V3) => [0, 1, 2].map((j) => curve(keys, i, k, (x) => of(x)[j])) as [number, number, number];
  const n = (of: (x: Key) => number) => curve(keys, i, k, of);
  const dir = v((x) => x.dir);
  const len = Math.hypot(...dir) || 1;
  const [a, b] = [keys[i].off, keys[i + 1].off];
  const ease = k * k * (3 - 2 * k);
  const place = (o: Key['off']): V3 | null => (typeof o === 'string' ? null : o);
  const [pa, pb] = [place(a) ?? place(b), place(b) ?? place(a)];
  const on = (typeof a === 'string' ? 1 - ease : 0) + (typeof b === 'string' ? ease : 0);
  return {
    hand: v((x) => x.hand),
    dir: dir.map((x) => x / len) as [number, number, number],
    chest: n((x) => x.chest),
    hips: n((x) => x.hips),
    lean: n((x) => x.lean),
    crouch: n((x) => x.crouch),
    off: { on, place: pa && pb ? ([0, 1, 2].map((j) => pa[j] + (pb[j] - pa[j]) * ease) as [number, number, number]) : [0, 0, 0], hold: a === 'handle' || b === 'handle' ? 'handle' : 'throat' },
  };
}
