const KEY = 'stack.muted';
let ctx: AudioContext | null = null;
let muted = false;
try {
  muted = localStorage.getItem(KEY) === '1';
} catch {
  /* private mode */
}

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem(KEY, m ? '1' : '0');
  } catch {
    /* private mode */
  }
}

/** Call from a tap: phones only start audio then. */
export function unlock() {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
  } catch {
    /* no audio */
  }
}

function tone(freq: number, secs: number, type: OscillatorType, volume: number, wait = 0, to = freq) {
  if (muted || !ctx) return;
  const at = ctx.currentTime + wait;
  const o = ctx.createOscillator();
  const a = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, at + secs * 0.7);
  a.gain.setValueAtTime(volume, at);
  a.gain.exponentialRampToValueAtTime(0.001, at + secs);
  o.connect(a).connect(ctx.destination);
  o.start(at);
  o.stop(at + secs);
}

/** A tiny tap you can feel, on phones that have one (Android). */
export function buzz(ms: number) {
  try {
    if (!muted) navigator.vibrate?.(ms);
  } catch {
    /* not allowed here */
  }
}

export const sounds = {
  /** a hoop sliding up its post */
  lift: () => tone(420, 0.1, 'sine', 0.12, 0, 820),
  /** and away across the board */
  send: () => tone(700, 0.16, 'sine', 0.05, 0.02, 520),
  /** a soft, hollow plop, a little higher for each hoop already there */
  land: (level: number) => {
    const f = 300 * 2 ** ((level * 2.4) / 12);
    tone(f * 2.1, 0.13, 'sine', 0.24, 0, f);
    tone(f * 5, 0.03, 'triangle', 0.06);
  },
  no: () => tone(190, 0.14, 'triangle', 0.14, 0, 140),
  home: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.32, 'sine', 0.1, i * 0.055)),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.5, 'triangle', 0.12, 0.35 + i * 0.1)),
  lose: () => [392, 330].forEach((f, i) => tone(f, 0.35, 'sine', 0.1, i * 0.16)),
  tick: () => tone(880, 0.08, 'sine', 0.1),
};
