/**
 * Procedural music for the site's games: Web Audio only, no files, so it works offline.
 * One lazily created AudioContext. The engine owns the master fade, the limiter, the reverb,
 * the look-ahead scheduler and the rules (unlock on a real gesture, tab visibility, the saved
 * switch, the Glint mute). A score (see music-scores.ts) only decides which sounds to schedule.
 */
import { loadToggle, makeImpulse, mulberry32, saveToggle, type KV } from './music-core.ts';

type Src = OscillatorNode | AudioBufferSourceNode;

/** What a score gets to build with. */
export interface Env {
  ac: BaseAudioContext;
  rng: () => number;
  /** the ambient bed: the part that thins out after a solve */
  bed: GainNode;
  /** stingers go here, so they stay clear of the bed's thinning */
  stingers: GainNode;
  /** send a node into the reverb; `bus` picks whether the bed's thinning also thins this send. Returns the send gain. */
  send(src: AudioNode, amount: number, bus?: 'bed' | 'sting'): GainNode;
  noise: AudioBuffer;
  /** 0..1, set by the game */
  intensity(): number;
  /** start a source at `t` and stop it at `t + dur`, and keep count of it */
  run(src: Src, t: number, dur: number): void;
  /** pan a node a little, if the browser can; returns the panner (or `to`) */
  pan(src: AudioNode, to: AudioNode, p: number): AudioNode;
  /** turn the bed down for a while, then bring it back */
  duck(level: number, hold: number, recover: number): void;
  /** disconnect these per-event nodes once audio time `t` has passed */
  free(t: number, ...nodes: AudioNode[]): void;
}

export interface Instance<N extends string> {
  /** schedule everything that falls before `to` (`now` is the current audio time) */
  tick(now: number, to: number): void;
  onIntensity?(i: number): void;
  stinger(name: N, at: number): void;
}
export type Score<N extends string> = (env: Env) => Instance<N>;

export interface Graph {
  master: GainNode;
  inst: Instance<string>;
  nodes: AudioNode[];
  srcs: Set<Src>;
  analyser: AnalyserNode | null;
  setIntensity(i: number): void;
  stats: { live: number; events: number };
}

/** Build a score's whole graph on any context (the page's, or an OfflineAudioContext for measuring). */
export function buildGraph(a: BaseAudioContext, score: Score<string>, rng: () => number, opts: { analyser?: boolean; intensity?: number } = {}): Graph {
  const nodes: AudioNode[] = [];
  const srcs = new Set<Src>();
  const stats = { live: 0, events: 0 };
  let intensity = opts.intensity ?? 0.3;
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
  master.connect(limiter);
  let analyser: AnalyserNode | null = null;
  if (opts.analyser) {
    analyser = mk(a.createAnalyser());
    analyser.fftSize = 32768;
    limiter.connect(analyser).connect(a.destination);
  } else limiter.connect(a.destination);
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

  const disconnect = (n: AudioNode) => {
    try {
      n.disconnect();
    } catch {
      /* already gone */
    }
  };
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
      return g;
    },
    run(src, t, dur) {
      stats.live++;
      stats.events++;
      srcs.add(src);
      src.onended = () => {
        stats.live--;
        srcs.delete(src);
        disconnect(src);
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
        return sp;
      }
      src.connect(to);
      return to;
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
    free(t, ...ns) {
      // a silent, unconnected oscillator is the audio-time alarm clock: when it ends, the event's nodes are let go
      const o = a.createOscillator();
      o.onended = () => ns.forEach(disconnect);
      o.start(Math.max(a.currentTime, t - 0.05));
      o.stop(Math.max(a.currentTime, t) + 0.05);
    },
  };
  const inst = score(env);
  inst.onIntensity?.(intensity);
  return {
    master,
    inst,
    nodes,
    srcs,
    analyser,
    stats,
    setIntensity(i) {
      intensity = i;
      inst.onIntensity?.(i);
    },
  };
}

export interface MusicOptions {
  /** the localStorage key for the on/off switch, e.g. case.music */
  key: string;
  /** master gain at full level */
  level: number;
  seed?: number;
}

export interface Music<N extends string> {
  /** the game wants music now; it plays once the page has been unlocked by a tap or key */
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
const GESTURES = ['pointerup', 'click', 'touchend', 'keydown'] as const;

const muted = () => {
  try {
    return localStorage.getItem('glint.muted') === '1';
  } catch {
    return false;
  }
};

interface Session {
  g: Graph;
  timer: number;
}

export function createMusic<N extends string>(score: Score<N>, opts: MusicOptions): Music<N> {
  const store: KV | null = typeof localStorage === 'undefined' ? null : localStorage;
  let on = loadToggle(store, opts.key);
  let wanted = false;
  let hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  let intensity = 0.3;
  let ac: AudioContext | null = null;
  let session: Session | null = null;
  let watcher = 0;
  let peak = 0;
  let armed = false;
  /** we suspended the context ourselves, so its statechange is no cause to wake it */
  let parked = false;
  let live = 0;
  let events = 0;
  const listeners = new Set<() => void>();
  const rng = mulberry32(opts.seed ?? (Date.now() & 0xffffff));
  const debugOn = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

  const running = () => ac?.state === 'running';
  const wantPlaying = () => wanted && on && !!ac && !muted();

  /** The shared context is made on a real gesture (even with the music off) and nudged awake while it isn't running. */
  function unlock() {
    if (!ac) {
      try {
        ac = new AudioContext();
      } catch {
        return;
      }
      ac.addEventListener('statechange', () => {
        if (parked) return;
        // iOS parks the context as 'interrupted' (a call, the lock screen): ask again, and wait for the next tap
        if (ac && ac.state !== 'running' && !hidden) {
          void ac.resume().catch(() => {});
          arm();
        } else disarm();
        sync();
      });
    }
    parked = false;
    if (ac.state !== 'running' && !hidden) void ac.resume().then(() => running() && disarm()).catch(() => {});
    else if (running()) disarm();
  }
  const onGesture = () => {
    unlock();
    sync();
  };
  function arm() {
    if (armed || typeof window === 'undefined') return;
    armed = true;
    for (const e of GESTURES) window.addEventListener(e, onGesture, true);
  }
  function disarm() {
    if (!armed) return;
    armed = false;
    for (const e of GESTURES) window.removeEventListener(e, onGesture, true);
  }

  function build(): Session | null {
    if (!ac) return null;
    const a = ac;
    const g = buildGraph(a, score as Score<string>, rng, { analyser: debugOn, intensity });
    const timer = window.setInterval(() => {
      g.inst.tick(a.currentTime, a.currentTime + LOOKAHEAD);
      live = g.stats.live;
      events = g.stats.events;
      if (g.analyser) {
        const buf = new Float32Array(g.analyser.fftSize);
        g.analyser.getFloatTimeDomainData(buf);
        for (const x of buf) peak = Math.max(peak, Math.abs(x));
      }
    }, TICK_MS);
    g.inst.tick(a.currentTime, a.currentTime + LOOKAHEAD);
    const t = a.currentTime;
    g.master.gain.setValueAtTime(0, t);
    g.master.gain.linearRampToValueAtTime(opts.level, t + FADE_IN);
    return { g, timer };
  }

  function end(s: Session) {
    window.clearInterval(s.timer);
    const a = ac!;
    const t = a.currentTime;
    s.g.master.gain.cancelScheduledValues(t);
    s.g.master.gain.setValueAtTime(s.g.master.gain.value, t);
    s.g.master.gain.linearRampToValueAtTime(0, t + FADE_OUT);
    window.setTimeout(() => {
      // anything still scheduled (a long drone or tone) is stopped now, so nothing runs on unheard
      for (const src of s.g.srcs) {
        try {
          src.stop();
        } catch {
          /* already stopped */
        }
      }
      for (const n of s.g.nodes) {
        try {
          n.disconnect();
        } catch {
          /* already gone */
        }
      }
      // a suspended page never plays out the fade, so only park the context when nothing else is playing
      if (!session && ac && !hidden && !armed) {
        parked = true;
        void ac.suspend().catch(() => {});
      }
    }, FADE_OUT * 1000 + 150);
  }

  function sync() {
    const should = wantPlaying();
    if (should && !session) {
      parked = false;
      // a session may only start on a context that is awake, or it would fade in against a stopped clock
      if (!running() && !hidden) {
        void ac!.resume().catch(() => {});
        arm();
      }
      session = build();
    } else if (!should && session) {
      const s = session;
      session = null;
      end(s);
    }
    for (const fn of listeners) fn();
  }

  if (typeof window !== 'undefined') {
    arm();
    document.addEventListener('visibilitychange', () => {
      hidden = document.visibilityState === 'hidden';
      if (!ac) return;
      if (hidden) void ac.suspend().catch(() => {});
      else if (session || armed || !running()) {
        void ac.resume().catch(() => {});
        // a lock screen can leave iOS refusing the resume: wait for the next tap
        if (!running()) arm();
      }
    });
    // the Glint mute, or this game's switch, can change in another tab
    window.addEventListener('storage', (e) => {
      if (e.key === opts.key) on = loadToggle(store, opts.key);
      if (e.key === 'glint.muted' || e.key === opts.key) sync();
    });
  }

  const api: Music<N> = {
    start() {
      wanted = true;
      window.clearInterval(watcher);
      // the Glint mute is read now and then, so turning it on silences the music too
      watcher = window.setInterval(sync, 1000);
      if (ac && !running()) unlock();
      sync();
    },
    stop() {
      wanted = false;
      window.clearInterval(watcher);
      sync();
    },
    setIntensity(i) {
      intensity = Math.min(1, Math.max(0, i));
      session?.g.setIntensity(intensity);
    },
    stinger(name) {
      // never queue them: a stinger that waits on a sleeping context would all fire at once on wake
      if (!session || hidden || !running()) return;
      session.g.inst.stinger(name, ac!.currentTime + 0.02);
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
      gestured: !!ac,
      running: !!session,
      hidden,
      ctx: ac?.state ?? 'none',
      intensity,
      live,
      events,
      muted: muted(),
      armed,
      peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
      resetPeak: () => void (peak = 0),
    }),
  };
  if (debugOn) (window as unknown as { __music: unknown }).__music = api;
  return api;
}
