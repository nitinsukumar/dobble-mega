/**
 * Procedural music for the site's games: Web Audio only, no files, so it works offline.
 * One lazily created AudioContext. The engine owns the master fade, the limiter, the reverb,
 * the look-ahead scheduler and the rules (first gesture, tab visibility, the saved switch, the
 * Glint mute). A score (see music-scores.ts) only decides which sounds to schedule.
 */
import { isMuted } from '../../web/src/sound.ts';
import { loadToggle, makeImpulse, mulberry32, saveToggle, type KV } from './music-core.ts';

/** What a score gets to build with. */
export interface Env {
  ac: AudioContext;
  rng: () => number;
  /** the ambient bed: the part that thins out after a solve */
  bed: GainNode;
  /** stingers go here, so they stay clear of the bed's thinning */
  stingers: GainNode;
  /** send a node into the reverb; `bus` picks whether the bed's thinning also thins this send */
  send(src: AudioNode, amount: number, bus?: 'bed' | 'sting'): void;
  noise: AudioBuffer;
  /** 0..1, set by the game */
  intensity(): number;
  /** start a source at `t` and stop it at `t + dur`, and keep count of it */
  run(src: OscillatorNode | AudioBufferSourceNode, t: number, dur: number): void;
  /** pan a node a little, if the browser can */
  pan(src: AudioNode, to: AudioNode, p: number): void;
  /** turn the bed down for a while, then bring it back */
  duck(level: number, hold: number, recover: number): void;
}

export interface Instance<N extends string> {
  /** schedule everything that falls before `to` */
  tick(now: number, to: number): void;
  onIntensity?(i: number): void;
  stinger(name: N, at: number): void;
}
export type Score<N extends string> = (env: Env) => Instance<N>;

export interface MusicOptions {
  /** the localStorage key for the on/off switch, e.g. case.music */
  key: string;
  /** master gain at full level (the score sets the loudness; ambient is about -18 dBFS) */
  level: number;
  seed?: number;
}

export interface Music<N extends string> {
  /** the game wants music now; it plays once the first tap or key has happened */
  start(): void;
  stop(): void;
  setIntensity(i: number): void;
  stinger(name: N): void;
  enabled(): boolean;
  setEnabled(on: boolean): void;
  subscribe(fn: () => void): () => void;
  /** for the localhost test hook */
  debug(): Record<string, unknown>;
}

const FADE_IN = 2.5;
const FADE_OUT = 1;
const LOOKAHEAD = 1.4;
const TICK_MS = 200;

interface Session {
  ac: AudioContext;
  master: GainNode;
  bed: GainNode;
  stingers: GainNode;
  bedWet: GainNode;
  stingWet: GainNode;
  nodes: AudioNode[];
  srcs: Set<OscillatorNode | AudioBufferSourceNode>;
  inst: Instance<string>;
  timer: number;
  analyser: AnalyserNode;
}

export function createMusic<N extends string>(score: Score<N>, opts: MusicOptions): Music<N> {
  const store: KV | null = typeof localStorage === 'undefined' ? null : localStorage;
  let on = loadToggle(store, opts.key);
  let wanted = false;
  let gestured = false;
  let hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  let intensity = 0.3;
  let ac: AudioContext | null = null;
  let session: Session | null = null;
  let watcher = 0;
  let live = 0;
  let events = 0;
  let peak = 0;
  const listeners = new Set<() => void>();
  const rng = mulberry32(opts.seed ?? (Date.now() & 0xffffff));
  const debugOn = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

  const wantPlaying = () => wanted && on && gestured && !isMuted();

  function build(): Session | null {
    try {
      ac ??= new AudioContext();
    } catch {
      return null;
    }
    const a = ac;
    const nodes: AudioNode[] = [];
    const srcs = new Set<OscillatorNode | AudioBufferSourceNode>();
    const mk = <T extends AudioNode>(n: T): T => (nodes.push(n), n);
    const master = mk(a.createGain());
    master.gain.value = 0;
    // a fast limiter on the way out, so layers stacking up can never clip
    const limiter = mk(a.createDynamicsCompressor());
    limiter.threshold.value = -8;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    const analyser = mk(a.createAnalyser());
    analyser.fftSize = 32768;
    master.connect(limiter).connect(analyser).connect(a.destination);
    const bed = mk(a.createGain());
    const stingers = mk(a.createGain());
    bed.connect(master);
    stingers.connect(master);

    const rev = mk(a.createConvolver());
    const [l, r] = makeImpulse(a.sampleRate, 3.6, rng, 3);
    const ir = a.createBuffer(2, l.length, a.sampleRate);
    ir.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
    ir.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
    rev.buffer = ir;
    const revIn = mk(a.createGain());
    const revOut = mk(a.createGain());
    revOut.gain.value = 0.8;
    revIn.connect(rev).connect(revOut).connect(master);
    const bedWet = mk(a.createGain());
    const stingWet = mk(a.createGain());
    bedWet.connect(revIn);
    stingWet.connect(revIn);

    const noise = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = rng() * 2 - 1;

    const env: Env = {
      ac: a,
      rng,
      bed,
      stingers,
      noise,
      intensity: () => intensity,
      send(src, amount, bus = 'bed') {
        const g = a.createGain();
        g.gain.value = amount;
        src.connect(g).connect(bus === 'bed' ? bedWet : stingWet);
      },
      run(src, t, dur) {
        live++;
        events++;
        srcs.add(src);
        src.onended = () => {
          live--;
          srcs.delete(src);
          try {
            src.disconnect();
          } catch {
            /* already gone */
          }
        };
        if ('loop' in src) src.start(t, rng() * 1.5);
        else src.start(t);
        src.stop(t + dur + 0.05);
      },
      pan(src, to, p) {
        if (a.createStereoPanner) {
          const sp = a.createStereoPanner();
          sp.pan.value = p;
          src.connect(sp).connect(to);
        } else src.connect(to);
      },
      duck(level, hold, recover) {
        const t = a.currentTime;
        for (const g of [bed.gain, bedWet.gain]) {
          g.cancelScheduledValues(t);
          g.setValueAtTime(g.value, t);
          g.linearRampToValueAtTime(level, t + 0.5);
          g.setValueAtTime(level, t + 0.5 + hold);
          g.linearRampToValueAtTime(1, t + 0.5 + hold + recover);
        }
      },
    };
    bed.gain.value = 1;
    bedWet.gain.value = 1;
    stingWet.gain.value = 1;
    stingers.gain.value = 1;

    const inst = score(env);
    inst.onIntensity?.(intensity);
    const s: Session = { ac: a, master, bed, stingers, bedWet, stingWet, nodes, srcs, inst, timer: 0, analyser };
    s.timer = window.setInterval(() => {
      inst.tick(a.currentTime, a.currentTime + LOOKAHEAD);
      if (debugOn) {
        const buf = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(buf);
        for (const x of buf) peak = Math.max(peak, Math.abs(x));
      }
    }, TICK_MS);
    inst.tick(a.currentTime, a.currentTime + LOOKAHEAD);
    const t = a.currentTime;
    master.gain.setValueAtTime(0, t);
    master.gain.linearRampToValueAtTime(opts.level, t + FADE_IN);
    return s;
  }

  function end(s: Session) {
    window.clearInterval(s.timer);
    const t = s.ac.currentTime;
    s.master.gain.cancelScheduledValues(t);
    s.master.gain.setValueAtTime(s.master.gain.value, t);
    s.master.gain.linearRampToValueAtTime(0, t + FADE_OUT);
    window.setTimeout(() => {
      // anything still scheduled (a long drone or tone) is stopped now, so nothing runs on unheard
      for (const src of s.srcs) {
        try {
          src.stop();
        } catch {
          /* already stopped */
        }
      }
      for (const n of s.nodes) {
        try {
          n.disconnect();
        } catch {
          /* already gone */
        }
      }
      // a suspended page never plays out the fade, so only park the context when nothing else is playing
      if (!session && ac && !hidden) void ac.suspend().catch(() => {});
    }, FADE_OUT * 1000 + 150);
  }

  function sync() {
    const should = wantPlaying();
    if (should && !session) {
      session = build();
      if (session && !hidden) void session.ac.resume().catch(() => {});
    } else if (!should && session) {
      const s = session;
      session = null;
      end(s);
    }
    for (const fn of listeners) fn();
  }

  if (typeof window !== 'undefined') {
    const gesture = () => {
      gestured = true;
      window.removeEventListener('pointerdown', gesture, true);
      window.removeEventListener('keydown', gesture, true);
      sync();
    };
    window.addEventListener('pointerdown', gesture, true);
    window.addEventListener('keydown', gesture, true);
    document.addEventListener('visibilitychange', () => {
      hidden = document.visibilityState === 'hidden';
      if (!ac) return;
      if (hidden) void ac.suspend().catch(() => {});
      else if (session) void ac.resume().catch(() => {});
    });
    // the Glint mute can change in another tab
    window.addEventListener('storage', (e) => (e.key === 'glint.muted' || e.key === opts.key) && sync());
  }

  const api: Music<N> = {
    start() {
      wanted = true;
      window.clearInterval(watcher);
      // the Glint mute is read now and then, so turning it on silences the music too
      watcher = window.setInterval(sync, 1000);
      sync();
    },
    stop() {
      wanted = false;
      window.clearInterval(watcher);
      sync();
    },
    setIntensity(i) {
      intensity = Math.min(1, Math.max(0, i));
      session?.inst.onIntensity?.(intensity);
    },
    stinger(name) {
      if (!session || hidden) return;
      session.inst.stinger(name, session.ac.currentTime + 0.02);
    },
    enabled: () => on,
    setEnabled(v) {
      on = v;
      saveToggle(store, opts.key, v);
      sync();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    debug: () => ({
      enabled: on,
      wanted,
      gestured,
      running: !!session,
      hidden,
      ctx: ac?.state ?? 'none',
      intensity,
      live,
      events,
      muted: isMuted(),
      peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
      resetPeak: () => void (peak = 0),
    }),
  };
  if (debugOn) (window as unknown as { __music: unknown }).__music = api;
  return api;
}
