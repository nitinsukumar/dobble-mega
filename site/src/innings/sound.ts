const KEY = 'innings.muted';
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
function tone(from: number, to: number, secs: number, volume: number, type: OscillatorType = 'sine') {
  if (muted || !ctx) return;
  const o = ctx.createOscillator();
  const a = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, ctx.currentTime);
  o.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + secs);
  a.gain.setValueAtTime(volume, ctx.currentTime);
  a.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + secs);
  o.connect(a).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + secs);
}
function hiss(freq: number, secs: number, volume: number, rise = 0, q = 0.8) {
  if (muted || !ctx || !noise) return;
  const s = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const a = ctx.createGain();
  s.buffer = noise;
  s.loop = true;
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  a.gain.setValueAtTime(rise ? 0.001 : volume, ctx.currentTime);
  if (rise) a.gain.linearRampToValueAtTime(volume, ctx.currentTime + rise);
  a.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + secs);
  s.connect(f).connect(a).connect(ctx.destination);
  s.start();
  s.stop(ctx.currentTime + secs);
}

export const sounds = {
  /** The middle of the bat is a deep crack; an edge is a thin click. */
  bat(how: string, soft: boolean) {
    if (how === 'edge') {
      tone(1900, 1300, 0.03, 0.12, 'triangle');
      hiss(4200, 0.03, 0.2);
      return;
    }
    const v = soft ? 0.14 : how === 'middle' ? 0.42 : how === 'good' ? 0.32 : 0.2;
    tone(how === 'mistimed' ? 240 : 520, how === 'mistimed' ? 130 : 210, how === 'middle' ? 0.12 : 0.07, v, 'triangle');
    hiss(how === 'mistimed' ? 700 : 1900, 0.045, v);
  },
  pitch: () => {
    tone(130, 70, 0.05, 0.14);
    hiss(420, 0.05, 0.1);
  },
  step: () => hiss(240, 0.06, 0.07),
  wicket: () => {
    for (const f of [760, 980, 1240]) tone(f, f * 0.8, 0.16, 0.13, 'triangle');
    hiss(2600, 0.12, 0.25);
    hiss(700, 1.6, 0.12, 0.2, 0.5);
  },
  pad: () => tone(150, 80, 0.1, 0.25),
  gloves: () => hiss(600, 0.06, 0.16),
  crowd: (big: boolean) => hiss(900, big ? 3 : 1.6, big ? 0.22 : 0.1, 0.25, 0.4),
};
