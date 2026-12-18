/** The two scores. Everything here is synthesised from oscillators and filtered noise. */
import type { Env, Instance, Score } from './music.ts';
import { BOX_SETS, beatsDue, between, gapFor, makePhrase, pick, runScheduler } from './music-core.ts';

/** 0 -> peak -> 0 over `dur`, linear in and out (a swell). */
function swell(g: AudioParam, t: number, peak: number, attack: number, dur: number, release = attack) {
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(peak, t + attack);
  g.setValueAtTime(peak, Math.max(t + attack, t + dur - release));
  g.linearRampToValueAtTime(0, t + dur);
}
/** a fast attack and an exponential fall: struck sounds */
function strike(g: AudioParam, t: number, peak: number, dur: number, attack = 0.005) {
  g.setValueAtTime(0.0001, t);
  g.linearRampToValueAtTime(peak, t + attack);
  g.exponentialRampToValueAtTime(0.0001, t + dur);
}
function osc(env: Env, type: OscillatorType, freq: number, cents = 0): OscillatorNode {
  const o = env.ac.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.detune.value = cents;
  return o;
}
function filter(env: Env, type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
  const f = env.ac.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}
function noiseSrc(env: Env): AudioBufferSourceNode {
  const n = env.ac.createBufferSource();
  n.buffer = env.noise;
  n.loop = true;
  return n;
}

export type EerieName = 'wrong' | 'right' | 'solved';

/**
 * Case Closed?: a tense dinner party. A drone under a slowly opening filter, a pad that swells and
 * fades, a music box far away in a big room, and now and then a creak or a heartbeat.
 */
export const eerie: Score<EerieName> = (env): Instance<EerieName> => {
  const { ac, rng } = env;
  const now = ac.currentTime;
  let nextDrone = now + 0.05;
  let nextPad = now + 2;
  let nextBox = now + between(rng, 3.5, 5.5);
  let nextCreak = now + between(rng, 22, 50);
  let nextBeat = now + between(rng, 15, 40);

  const padBus = filter(env, 'lowpass', 800, 0.4);
  padBus.connect(env.bed);
  const boxBus = ac.createGain();
  boxBus.gain.value = 1;
  boxBus.connect(env.bed);

  const bright = (i: number) => 600 + 2600 * i;

  function drone(t: number): number {
    const dur = between(rng, 30, 42);
    const fade = 8;
    const lp = filter(env, 'lowpass', 150 + 150 * env.intensity(), 0.8);
    const out = ac.createGain();
    swell(out.gain, t, 1, fade, dur, fade);
    lp.connect(out).connect(env.bed);
    // A1 to D2, two or three voices, a few cents apart so they beat slowly
    const roots = pick(rng, [[55, 55, 73.4], [55, 58.3], [55, 55, 65.4], [49, 55, 73.4]]);
    roots.forEach((f, i) => {
      const o = osc(env, i === roots.length - 1 ? 'sine' : 'triangle', f, between(rng, -9, 9) + (i === 1 ? 7 : 0));
      const g = ac.createGain();
      g.gain.value = 0.2;
      o.connect(g).connect(lp);
      env.run(o, t, dur);
    });
    // the filter breathes: a slow LFO, 20 to 40 seconds a cycle
    const lfo = osc(env, 'sine', 1 / between(rng, 20, 40));
    const depth = ac.createGain();
    depth.gain.value = 90;
    lfo.connect(depth).connect(lp.frequency);
    env.run(lfo, t, dur);
    return t + dur - fade;
  }

  function pad(t: number): number {
    const dur = between(rng, 10, 20);
    const root = pick(rng, [110, 87.3, 98, 130.8]);
    // a minor second or a tritone, with now and then a fifth above for a hollow ring
    const shape = pick(rng, [[0, 1], [0, 6], [0, 1, 6], [0, 6, 13], [0, 1, 7]]);
    const lp = filter(env, 'lowpass', 900, 0.6);
    const g = ac.createGain();
    swell(g.gain, t, 0.07, dur * 0.4, dur, dur * 0.4);
    lp.connect(g).connect(padBus);
    for (const s of shape) {
      const o = osc(env, 'triangle', root * 2 ** (s / 12), between(rng, -7, 7));
      o.connect(lp);
      env.run(o, t, dur);
    }
    // breath: noise through a band that wanders
    const n = noiseSrc(env);
    const bp = filter(env, 'bandpass', between(rng, 500, 900), 1.1);
    bp.frequency.setValueAtTime(bp.frequency.value, t);
    bp.frequency.exponentialRampToValueAtTime(between(rng, 900, 1700), t + dur);
    const ng = ac.createGain();
    swell(ng.gain, t, 0.05 * (1 + 0.8 * env.intensity()), dur * 0.5, dur, dur * 0.4);
    n.connect(bp).connect(ng).connect(padBus);
    env.run(n, t, dur);
    return t + dur * between(rng, 0.62, 0.82);
  }

  function boxNote(t: number, freq: number, vel: number, p: number) {
    const dry = ac.createGain();
    strike(dry.gain, t, 0.085 * vel, 3.4);
    const tine = ac.createGain();
    strike(tine.gain, t, 0.025 * vel, 1.0);
    const o = osc(env, 'sine', freq);
    const o2 = osc(env, 'sine', freq * 4.01);
    o.connect(dry);
    o2.connect(tine).connect(dry);
    env.pan(dry, boxBus, p);
    env.send(dry, 0.9);
    env.run(o, t, 3.5);
    env.run(o2, t, 3.5);
  }
  function box(t: number): number {
    const set = pick(rng, [BOX_SETS.minor, BOX_SETS.wholeTone]);
    const phrase = makePhrase(rng, set);
    const p = between(rng, -0.6, 0.6);
    for (const n of phrase) boxNote(t + n.at, n.freq, n.vel, p);
    return t + phrase[phrase.length - 1]!.at + gapFor(rng, 4, 12, env.intensity(), 0.9);
  }

  function creak(t: number): number {
    const dur = between(rng, 1.3, 2.8);
    const n = noiseSrc(env);
    const bp = filter(env, 'bandpass', 200, 5);
    const f0 = between(rng, 170, 260);
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f0 * pick(rng, [1.8, 0.6]), t + dur);
    // a rasp: the amplitude is chopped by a fast, uneven oscillator
    const chop = ac.createGain();
    chop.gain.value = 0.5;
    const lfo = osc(env, 'square', between(rng, 14, 32));
    const depth = ac.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(chop.gain);
    const g = ac.createGain();
    swell(g.gain, t, 0.22, dur * 0.35, dur, dur * 0.5);
    n.connect(bp).connect(chop).connect(g);
    env.pan(g, env.bed, between(rng, -0.8, 0.8));
    env.send(g, 0.5);
    env.run(n, t, dur);
    env.run(lfo, t, dur);
    return t + gapFor(rng, 30, 90, env.intensity(), 1);
  }

  function thump(t: number, level: number) {
    const o = osc(env, 'sine', 72);
    o.frequency.setValueAtTime(72, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.14);
    const g = ac.createGain();
    strike(g.gain, t, level, 0.28, 0.008);
    o.connect(g).connect(env.bed);
    env.run(o, t, 0.3);
  }
  function beat(t: number): number {
    const i = env.intensity();
    if (i >= 0.85) {
      // the accusation: a steady, quiet pulse underneath
      thump(t, 0.34);
      thump(t + 0.27, 0.24);
      return t + 1.15;
    }
    const pairs = i < 0.5 ? 1 : 3 + Math.floor(i * 4);
    for (let k = 0; k < pairs; k++) {
      thump(t + k * 1.1, 0.36);
      thump(t + k * 1.1 + 0.27, 0.26);
    }
    return t + pairs * 1.1 + gapFor(rng, 30, 90, i, 2);
  }

  return {
    tick(_now, to) {
      nextDrone = runScheduler(nextDrone, to, drone);
      nextPad = runScheduler(nextPad, to, pad);
      nextBox = runScheduler(nextBox, to, box);
      nextCreak = runScheduler(nextCreak, to, creak);
      nextBeat = runScheduler(nextBeat, to, beat);
    },
    onIntensity(i) {
      padBus.frequency.setTargetAtTime(bright(i), ac.currentTime, 1.5);
      // a rise in tension brings the next event forward
      const soon = ac.currentTime + between(rng, 2, 6);
      if (i >= 0.85) nextBeat = Math.min(nextBeat, soon);
    },
    stinger(name, t) {
      if (name === 'wrong') {
        // a low dissonant swell: a minor second and a tritone, opening and closing
        const lp = filter(env, 'lowpass', 300, 1.2);
        lp.frequency.setValueAtTime(300, t);
        lp.frequency.exponentialRampToValueAtTime(1100, t + 0.9);
        lp.frequency.exponentialRampToValueAtTime(250, t + 2.4);
        const g = ac.createGain();
        swell(g.gain, t, 0.2, 0.8, 2.4, 1.5);
        lp.connect(g).connect(env.stingers);
        env.send(g, 0.4, 'sting');
        for (const f of [110, 116.5, 155.6, 58]) {
          const o = osc(env, 'sawtooth', f, between(rng, -5, 5));
          o.connect(lp);
          env.run(o, t, 2.4);
        }
      } else if (name === 'right') {
        // stacked fourths climbing, left hanging
        [220, 293.7, 392, 523.3].forEach((f, i) => {
          const g = ac.createGain();
          strike(g.gain, t + i * 0.11, 0.1, 1.9, 0.02);
          const o = osc(env, 'sine', f);
          const o2 = osc(env, 'triangle', f * 2);
          const g2 = ac.createGain();
          g2.gain.value = 0.25;
          o.connect(g);
          o2.connect(g2).connect(g);
          g.connect(env.stingers);
          env.send(g, 0.8, 'sting');
          env.run(o, t + i * 0.11, 1.95);
          env.run(o2, t + i * 0.11, 1.95);
        });
      } else {
        // a tritone gives way to A minor, and the bed thins
        const chord = (freqs: number[], at: number, dur: number, peak: number) => {
          for (const f of freqs) {
            const g = ac.createGain();
            swell(g.gain, t + at, peak, 0.35, dur, dur * 0.7);
            const o = osc(env, 'triangle', f, between(rng, -4, 4));
            const lp = filter(env, 'lowpass', 1800, 0.5);
            o.connect(lp).connect(g).connect(env.stingers);
            env.send(g, 0.8, 'sting');
            env.run(o, t + at, dur);
          }
        };
        chord([233.1, 329.6], 0, 0.7, 0.07);
        chord([110, 220, 261.6, 329.6, 440], 0.6, 5, 0.075);
        env.duck(0.3, 5.5, 3);
      }
    },
  };
};

export type ClockName = 'correct' | 'wrong';

/**
 * Word Handoff: a clock on the wall. A tick and a tock at 1 Hz, a soft low pulse every four beats and a faint
 * held tone under them. Past a minute of play the ticks brighten and a quiet off-beat tick joins in.
 */
export const clock: Score<ClockName> = (env): Instance<ClockName> => {
  const { ac, rng } = env;
  const anchor = ac.currentTime + 0.25;
  let nextIndex = 0;
  let nextTone = ac.currentTime + 0.05;
  const mix = ac.createGain();
  mix.connect(env.bed);

  function wood(t: number, freq: number, level: number, p: number, bright: number, dur = 0.075) {
    const g = ac.createGain();
    strike(g.gain, t, level, dur, 0.002);
    const o = osc(env, 'sine', freq);
    o.frequency.setValueAtTime(freq * 1.06, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.86, t + dur);
    o.connect(g);
    // a short burst of noise gives the click its wood
    const n = noiseSrc(env);
    const bp = filter(env, 'bandpass', 2600 + 1800 * bright, 1.6);
    const ng = ac.createGain();
    strike(ng.gain, t, level * 0.55, 0.022, 0.001);
    n.connect(bp).connect(ng).connect(g);
    env.pan(g, mix, p);
    env.run(o, t, dur);
    env.run(n, t, 0.03);
  }
  function pulse(t: number, level: number) {
    const o = osc(env, 'sine', 55);
    const g = ac.createGain();
    strike(g.gain, t, level, 0.75, 0.02);
    o.connect(g).connect(mix);
    env.run(o, t, 0.8);
  }
  function tone(t: number): number {
    const dur = between(rng, 16, 24);
    const g = ac.createGain();
    swell(g.gain, t, 0.022, 5, dur, 5);
    g.connect(env.bed);
    for (const [f, c] of [[220, 0], [329.6, 6]] as const) {
      const o = osc(env, 'sine', f, c);
      o.connect(g);
      env.run(o, t, dur);
    }
    return t + dur - 5;
  }

  return {
    tick(_now, to) {
      const due = beatsDue(anchor, 1, nextIndex, to);
      nextIndex = due.nextIndex;
      const i = env.intensity();
      for (const b of due.beats) {
        const tock = b.index % 2 === 1;
        wood(b.time, tock ? 1300 : 1800, 0.42 + 0.14 * i, tock ? 0.18 : -0.18, i);
        if (b.index % 4 === 0) pulse(b.time, 0.2 + 0.1 * i);
        // after a minute: a faint second tick on the off-beat
        if (i > 0.05) wood(b.time + 0.5, tock ? 2300 : 2700, 0.12 * i, 0, 1, 0.04);
      }
      nextTone = runScheduler(nextTone, to, tone);
    },
    stinger(name, t) {
      if (name === 'correct') {
        // a ding that resolves: the seventh falls onto the tonic
        [[987.8, 0], [1318.5, 0.13]].forEach(([f, at]) => {
          const g = ac.createGain();
          strike(g.gain, t + at!, 0.2, at ? 0.9 : 0.35, 0.004);
          const o = osc(env, 'sine', f!);
          const o2 = osc(env, 'sine', f! * 2.76);
          const g2 = ac.createGain();
          g2.gain.value = 0.12;
          o.connect(g);
          o2.connect(g2).connect(g);
          g.connect(env.stingers);
          env.send(g, 0.35, 'sting');
          env.run(o, t + at!, 1);
          env.run(o2, t + at!, 1);
        });
      } else {
        // a dull thunk
        const o = osc(env, 'sine', 150);
        o.frequency.setValueAtTime(150, t);
        o.frequency.exponentialRampToValueAtTime(62, t + 0.14);
        const g = ac.createGain();
        strike(g.gain, t, 0.5, 0.3, 0.004);
        o.connect(g).connect(env.stingers);
        const n = noiseSrc(env);
        const lp = filter(env, 'lowpass', 420, 0.7);
        const ng = ac.createGain();
        strike(ng.gain, t, 0.25, 0.09, 0.002);
        n.connect(lp).connect(ng).connect(env.stingers);
        env.run(o, t, 0.32);
        env.run(n, t, 0.1);
      }
    },
  };
};
