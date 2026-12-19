/**
 * The chimes, exactly as the reference demo makes them: bell IDs C/E/G play 392, 493.88 and
 * 587.33 Hz (concert G4, B4, D5), three sine partials at ratios 1, 2.71 and 4.13. The opponent's
 * bells in Versus use the same pitches through a softer, duller voice, and can be turned off.
 */

const FREQ = [392, 493.88, 587.33, 659.25, 440];
const PARTIALS: [ratio: number, gain: number, decay: number][] = [[1, 0.14, 0.84], [2.71, 0.035, 0.38], [4.13, 0.018, 0.19]];
const MUTE_KEY = 'bellwether.muted';
const OPP_KEY = 'bellwether.oppChime';

let audio: AudioContext | null = null;
let muted = typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
let oppChime = typeof localStorage === 'undefined' || localStorage.getItem(OPP_KEY) !== '0';
const listeners = new Set<() => void>();

/** Create or resume the audio context. Call from a user gesture. */
export function wake() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!audio && Ctx) audio = new Ctx();
    if (audio?.state === 'suspended') audio.resume().catch(() => {});
  } catch {
    /* no audio */
  }
}

export const isMuted = () => muted;
export const oppChimeOn = () => oppChime;
export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  if (!m) wake();
  listeners.forEach((f) => f());
}
export function setOppChime(on: boolean) {
  oppChime = on;
  localStorage.setItem(OPP_KEY, on ? '1' : '0');
  listeners.forEach((f) => f());
}
export function onSoundChange(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

function voice(freq: number, partials: [number, number, number][], type: OscillatorType, delay = 0) {
  if (!audio || muted || audio.state !== 'running') return;
  const now = audio.currentTime + delay;
  for (const [ratio, vol, duration] of partials) {
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = type;
    osc.frequency.value = freq * ratio;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(audio.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
    osc.onended = () => { osc.disconnect(); gain.disconnect(); };
  }
}

export const ring = (i: number, delay = 0) => voice(FREQ[i], PARTIALS, 'sine', delay);

/** The opponent's bell: same pitch, one octave down, a short muted triangle tap. */
export function ringOpp(i: number) {
  if (oppChime) voice(FREQ[i] / 2, [[1, 0.06, 0.3], [3, 0.012, 0.12]], 'triangle');
}

/** A phrase of notes, for the win flourish. */
export function phrase(bells: number[], gap = 0.16) {
  bells.forEach((b, k) => ring(b, 0.25 + k * gap));
}
