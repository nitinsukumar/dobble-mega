/** Tiny synthesised sound effects and haptics: no audio files to load. */
let ctx: AudioContext | null = null;
let muted = localStorage.getItem('glint.muted') === '1';

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem('glint.muted', m ? '1' : '0');
}

function audio(): AudioContext | null {
  if (muted) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, at: number, dur: number, type: OscillatorType = 'sine', gain = 0.16) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const buzz = (pattern: number | number[]) => {
  if (!muted) navigator.vibrate?.(pattern);
};

export const sfx = {
  win() {
    tone(880, 0, 0.12, 'triangle');
    tone(1318.5, 0.07, 0.22, 'triangle');
    buzz(18);
  },
  streak() {
    tone(1046.5, 0, 0.1, 'triangle');
    tone(1318.5, 0.06, 0.1, 'triangle');
    tone(1568, 0.12, 0.25, 'triangle');
  },
  lose() {
    tone(392, 0, 0.12, 'sine', 0.08);
  },
  wrong() {
    tone(150, 0, 0.18, 'square', 0.06);
    buzz([30, 40, 30]);
  },
  freeze() {
    tone(2093, 0, 0.3, 'sine', 0.07);
    tone(2637, 0.05, 0.35, 'sine', 0.05);
  },
  count(last: boolean) {
    tone(last ? 1046.5 : 659.3, 0, last ? 0.3 : 0.1, 'triangle', 0.12);
  },
  /** Pocket Letter: a soft pop as a letter swaps in. */
  swap() {
    tone(520, 0, 0.07, 'triangle', 0.11);
    tone(780, 0.04, 0.09, 'sine', 0.08);
    buzz(8);
  },
  /** Pocket Letter: a row now fits the theme. */
  fit() {
    tone(784, 0, 0.1, 'triangle', 0.13);
    tone(1175, 0.07, 0.2, 'triangle', 0.13);
    buzz([14, 30, 14]);
  },
  /** Pocket Letter: a tap that is not a word. */
  invalid() {
    tone(110, 0, 0.16, 'sawtooth', 0.07);
    buzz([26, 30, 26]);
  },
  /** Pocket Letter duels: the bid is locked in. */
  lock() {
    tone(330, 0, 0.07, 'square', 0.07);
    tone(660, 0.05, 0.12, 'triangle', 0.12);
    buzz(16);
  },
  /** Pocket Letter duels: the bids flip over. */
  reveal() {
    tone(440, 0, 0.08, 'triangle', 0.12);
    tone(587, 0.08, 0.08, 'triangle', 0.12);
    tone(880, 0.16, 0.22, 'triangle', 0.14);
    buzz([10, 20, 18]);
  },
  /** Pocket Letter duels: the 3-2-1 is over and the clock is running. */
  go() {
    tone(1046.5, 0, 0.32, 'triangle', 0.14);
    tone(1568, 0.04, 0.34, 'sine', 0.08);
    buzz(24);
  },
  /** Pocket Letter duels: a soft tick for a swap on a board you are watching (no haptics). */
  softTick() {
    tone(520, 0, 0.06, 'triangle', 0.045);
  },
  /** Pocket Letter duels: a soft chime for a row fitting, or the other player finishing, on a board you are watching. */
  softChime() {
    tone(784, 0, 0.09, 'triangle', 0.05);
    tone(1175, 0.07, 0.16, 'triangle', 0.05);
  },
  /** Browsers only allow audio after a user gesture: call from a click. */
  unlock() {
    audio();
  },
};
