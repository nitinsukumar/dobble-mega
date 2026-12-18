/** The pure parts of the music engine: no Web Audio, so they can be unit tested in node. */

/** A small seeded random generator (mulberry32): same seed, same sequence. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const between = (rng: () => number, lo: number, hi: number) => lo + (hi - lo) * rng();
export const pick = <T>(rng: () => number, xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))]!;
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** Semitones above A5 (880 Hz) for the two note sets of the music box: a dark minor set and a whole-tone set. */
export const BOX_SETS = {
  minor: [0, 1, 3, 6, 7, 8, 12],
  wholeTone: [0, 2, 4, 6, 8, 10, 12],
} as const;

export interface PhraseNote {
  /** seconds after the start of the phrase */
  at: number;
  freq: number;
  /** 0..1 */
  vel: number;
}

/**
 * A short music-box phrase: 2 to 5 notes that wander a step or two through a note set,
 * a little uneven in time and fading as they go.
 */
export function makePhrase(rng: () => number, set: readonly number[] = pick(rng, [BOX_SETS.minor, BOX_SETS.wholeTone]), base = 880): PhraseNote[] {
  const n = 2 + Math.floor(rng() * 4);
  let deg = Math.floor(rng() * set.length);
  let at = 0;
  const out: PhraseNote[] = [];
  for (let i = 0; i < n; i++) {
    const semis = set[deg]! - (rng() < 0.15 ? 12 : 0);
    out.push({ at, freq: base * 2 ** (semis / 12), vel: clamp01(1 - i * 0.14 - rng() * 0.15) });
    const step = (rng() < 0.5 ? -1 : 1) * (rng() < 0.7 ? 1 : 2);
    deg = Math.min(set.length - 1, Math.max(0, deg + step));
    at += between(rng, 0.42, 0.95);
  }
  return out;
}

/** The silence before the next event, shorter as intensity rises (density = 1 + k * intensity). */
export function gapFor(rng: () => number, lo: number, hi: number, intensity: number, k = 1): number {
  return between(rng, lo, hi) / (1 + k * clamp01(intensity));
}

/**
 * Run a look-ahead scheduler: fire every event due before `horizon`.
 * `fire(t)` schedules the event at time t and returns when the next one is due.
 */
export function runScheduler(next: number, horizon: number, fire: (t: number) => number, now = -Infinity): number {
  // after a stall (a throttled tab), don't fire a backlog: pick the schedule up from now
  if (next < now - 0.05) next = now;
  let guard = 0;
  while (next < horizon && guard++ < 64) {
    const after = fire(next);
    next = after > next ? after : next + 0.05;
  }
  return next;
}

/** The beats of a steady pulse (anchored at `anchor`) that start before `horizon`, from beat index `nextIndex`. */
export function beatsDue(anchor: number, period: number, nextIndex: number, horizon: number, now = -Infinity): { beats: { index: number; time: number }[]; nextIndex: number } {
  const beats: { index: number; time: number }[] = [];
  let i = nextIndex;
  // beats that are already more than 50 ms past are skipped, but the index still moves on (so tick and tock stay in step)
  if (anchor + i * period < now - 0.05) i = Math.ceil((now - 0.05 - anchor) / period);
  while (anchor + i * period < horizon && beats.length < 64) {
    beats.push({ index: i, time: anchor + i * period });
    i++;
  }
  return { beats, nextIndex: i };
}

/** A decaying-noise impulse response for a reverb: [left, right] sample arrays. */
export function makeImpulse(rate: number, seconds: number, rng: () => number, decay = 3): [Float32Array, Float32Array] {
  const len = Math.max(1, Math.floor(rate * seconds));
  const chans: [Float32Array, Float32Array] = [new Float32Array(len), new Float32Array(len)];
  for (const c of chans) {
    for (let i = 0; i < len; i++) {
      const x = i / len;
      // a short fade-in keeps the first reflections soft; the tail falls off as (1-x)^decay
      c[i] = (rng() * 2 - 1) * (1 - x) ** decay * Math.min(1, i / (rate * 0.02));
    }
  }
  return chans;
}

/** The part of Storage the toggle needs. */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** The saved on/off switch: on unless the player turned it off. A broken store counts as on. */
export function loadToggle(store: KV | null | undefined, key: string): boolean {
  try {
    return store?.getItem(key) !== '0';
  } catch {
    return true;
  }
}
export function saveToggle(store: KV | null | undefined, key: string, on: boolean): void {
  try {
    store?.setItem(key, on ? '1' : '0');
  } catch {
    /* private mode: the switch just won't persist */
  }
}

/** A three-note motif that comes back through the score: semitones above A5, from the dark set. */
export function makeMotif(rng: () => number): number[] {
  const set = BOX_SETS.minor;
  const first = Math.floor(rng() * 4);
  return [set[first]!, set[Math.min(set.length - 1, first + 1 + Math.floor(rng() * 2))]!, set[Math.floor(rng() * 4)]!];
}
/** The motif again: moved up or down a little, or with one note changed. Always three notes, never far from the original. */
export function varyMotif(rng: () => number, motif: readonly number[]): number[] {
  if (rng() < 0.5) {
    const by = pick(rng, [-5, -2, 3, 5, 7]);
    return motif.map((m) => m + by);
  }
  const out = [...motif];
  const k = Math.floor(rng() * 3);
  out[k] = out[k]! + pick(rng, [-2, -1, 1, 2]);
  return out;
}
/** Turn motif semitones into a played phrase (a little slower and plainer than a wandering phrase). */
export function motifPhrase(semis: readonly number[], base = 880): PhraseNote[] {
  return semis.map((m, i) => ({ at: [0, 0.8, 1.7][i]!, freq: base * 2 ** (m / 12), vel: [1, 0.85, 0.95][i]! }));
}
