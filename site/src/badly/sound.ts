const KEY = 'badly.muted';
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

function tone(freq: number, secs: number, type: OscillatorType, volume: number) {
  if (muted || !ctx) return;
  const o = ctx.createOscillator();
  const a = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  a.gain.setValueAtTime(volume, ctx.currentTime);
  a.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + secs);
  o.connect(a).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + secs);
}

export const sounds = {
  /** the pip of a film countdown, with each new clue */
  clue: () => tone(1000, 0.07, 'sine', 0.07),
  right: (points: number) => tone(440 * 2 ** (points / 4), 0.22, 'triangle', 0.13),
  wrong: () => tone(140, 0.32, 'sawtooth', 0.1),
};
