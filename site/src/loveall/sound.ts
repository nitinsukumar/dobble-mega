const KEY = 'loveall.muted';
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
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
    if (!noise) {
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
  } catch {
    /* no audio */
  }
}

function tone(freq: number, to: number, secs: number, volume: number, type: OscillatorType = 'sine') {
  if (muted || !ctx) return;
  const o = ctx.createOscillator();
  const a = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, ctx.currentTime);
  o.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + secs);
  a.gain.setValueAtTime(volume, ctx.currentTime);
  a.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + secs);
  o.connect(a).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + secs);
}

function hiss(freq: number, secs: number, volume: number, rise = 0) {
  if (muted || !ctx || !noise) return;
  const s = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const a = ctx.createGain();
  s.buffer = noise;
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 0.8;
  a.gain.setValueAtTime(rise ? 0.001 : volume, ctx.currentTime);
  if (rise) a.gain.linearRampToValueAtTime(volume, ctx.currentTime + rise);
  a.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + secs);
  s.connect(f).connect(a).connect(ctx.destination);
  s.start();
  s.stop(ctx.currentTime + secs);
}

export const sounds = {
  /** harder is lower and louder; a clean hit rings, a poor one thuds; slice hisses off the strings */
  hit(kmh: number, clean: boolean, slice: boolean, far: boolean) {
    const v = (0.12 + Math.min(1, kmh / 160) * 0.22) * (far ? 0.5 : 1);
    tone(clean ? 420 : 210, clean ? 190 : 110, 0.09, v, 'triangle');
    hiss(slice ? 3200 : 1500, slice ? 0.14 : 0.05, v * 0.8);
  },
  star: () => {
    tone(660, 990, 0.16, 0.08, 'triangle');
    tone(990, 1480, 0.3, 0.06, 'triangle');
  },
  power: () => {
    tone(120, 620, 0.35, 0.16, 'sawtooth');
    hiss(900, 0.6, 0.25);
  },
  bounce: () => tone(170, 90, 0.06, 0.12),
  net: () => hiss(500, 0.16, 0.2),
  won: () => hiss(1300, 0.9, 0.07, 0.15),
  lost: () => tone(200, 140, 0.18, 0.06),
  over: (won: boolean) => {
    if (won) hiss(1300, 2.2, 0.12, 0.3);
    tone(won ? 392 : 262, won ? 784 : 196, 0.4, 0.09, 'triangle');
  },
};
