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

function tone(freq: number, secs: number, type: OscillatorType, volume: number, wait = 0) {
  if (muted || !ctx) return;
  const at = ctx.currentTime + wait;
  const o = ctx.createOscillator();
  const a = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  a.gain.setValueAtTime(volume, at);
  a.gain.exponentialRampToValueAtTime(0.001, at + secs);
  o.connect(a).connect(ctx.destination);
  o.start(at);
  o.stop(at + secs);
}

export const sounds = {
  lift: () => tone(1250, 0.05, 'triangle', 0.07),
  /** one clack per coin, higher as the column fills */
  drop: (coins: number, height: number) => {
    for (let i = 0; i < coins; i++) {
      tone(620 + 70 * (height + i), 0.07, 'triangle', 0.16, i * 0.05);
      tone(2300, 0.025, 'square', 0.025, i * 0.05);
    }
  },
  no: () => tone(150, 0.12, 'triangle', 0.14),
  home: () => [659, 988].forEach((f, i) => tone(f, 0.3, 'sine', 0.12, 0.1 + i * 0.09)),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.4, 'triangle', 0.13, 0.15 + i * 0.11)),
  lose: () => [392, 330].forEach((f, i) => tone(f, 0.35, 'sine', 0.1, i * 0.16)),
  tick: () => tone(880, 0.08, 'sine', 0.1),
};
