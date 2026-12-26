const KEY = 'excuse.muted';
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
  phew: () => tone(900, 0.05, 'triangle', 0.1),
  /** climbs a semitone with every crossing */
  crossed: (n: number) => tone(330 * 2 ** (Math.min(n, 24) / 12), 0.16, 'triangle', 0.12),
  bump: () => tone(130, 0.35, 'sawtooth', 0.14),
};
