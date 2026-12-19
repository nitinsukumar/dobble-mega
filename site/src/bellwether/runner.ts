import { dt, newGame, rail, startingState, step, type State } from '../../../shared/bellwether-physics.ts';
import { advance, command, newAttempt, type Attempt, type Input, type Puzzle, type Strike } from '../../../shared/bellwether.ts';
import type { Tower } from './tower.ts';
import { ring } from './sound.ts';

/**
 * The play loop. requestAnimationFrame draws; the physics steps at a fixed 1/180 s with each
 * frame's contribution capped at 0.07 s, and accumulated time is dropped when the tab hides, as
 * in the reference. The thumb only writes a pending target; the loop applies it before the next
 * step and records it as [tick, target], so any attempt can be replayed exactly.
 */

/** What the slider talks to. */
export interface Driver {
  /** the commanded rail x right now (for the knob) */
  target(): number;
  /** a drag passed the 3 px threshold; returns the rail x the drag is relative to, or null to ignore it */
  beginDrag(): number | null;
  aim(x: number): void;
  endDrag(): void;
  key(dir: -1 | 0 | 1): void;
}

const KEY_SPEED = 210;
export const clampRail = (x: number) => Math.max(rail[0], Math.min(rail[1], x));
export const round2 = (x: number) => Math.round(x * 100) / 100;
export const toPct = (x: number) => ((x - rail[0]) / (rail[1] - rail[0])) * 100;

abstract class Loop implements Driver {
  protected pending: number | null = null;
  protected keyDir: -1 | 0 | 1 = 0;
  protected dragging = false;
  private raf = 0;
  private previous = 0;
  private acc = 0;
  private readonly onVis = () => { this.previous = 0; this.acc = 0; this.key(0); };
  /** called after each drawn frame (e.g. to move the knob) */
  onFrame: (() => void) | null = null;

  readonly tower: Tower;
  constructor(tower: Tower) {
    this.tower = tower;
  }

  abstract get sim(): State;
  abstract target(): number;
  abstract beginDrag(): number | null;
  protected abstract tick(): void;

  aim(x: number) {
    if (!this.dragging && !this.keyDir) return;
    this.pending = round2(clampRail(x));
  }
  endDrag() {
    this.dragging = false;
  }
  key(dir: -1 | 0 | 1) {
    if (dir === this.keyDir) return;
    if (dir) {
      if (this.beginDrag() === null) return;
    } else this.dragging = false;
    this.keyDir = dir;
  }

  start() {
    document.addEventListener('visibilitychange', this.onVis);
    const frame = (now: number) => {
      if (this.previous) this.acc += Math.min(0.07, (now - this.previous) / 1000);
      this.previous = now;
      while (this.acc >= dt) {
        if (this.keyDir) this.aim((this.pending ?? this.target()) + this.keyDir * KEY_SPEED * dt);
        this.tick();
        this.acc -= dt;
      }
      this.tower.draw(this.sim);
      this.onFrame?.();
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }
  stop() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.onVis);
  }
}

// ---- puzzle mode ----

export interface PuzzleEvents {
  /** anything the screen shows changed: status, strikes, attempt count */
  change?(): void;
  ring?(bell: number, scored: Strike | null): void;
  /** attempt n began: its first command is being applied at attempt tick 0 */
  attempt?(n: number): void;
  input?(n: number, input: Input): void;
  solved?(a: Attempt, n: number): void;
}

export class PuzzleRunner extends Loop {
  a: Attempt;
  /** attempts started (demonstrations do not count) */
  n = 0;
  /** the inputs of the current attempt */
  inputs: Input[] = [];
  /** a demonstration plays these inputs instead of the thumb */
  private demo: { inputs: Input[]; k: number; until: number } | null = null;
  /** no new attempts (Versus before the start or after the result) */
  locked = false;

  readonly puzzle: Puzzle;
  private readonly ev: PuzzleEvents;
  constructor(puzzle: Puzzle, tower: Tower, ev: PuzzleEvents = {}) {
    super(tower);
    this.puzzle = puzzle;
    this.ev = ev;
    this.a = newAttempt(puzzle);
    tower.setAnchors(puzzle.anchors);
    tower.draw(this.a.sim);
  }

  get sim() { return this.a.sim; }
  get demoing() { return !!this.demo; }
  target() { return this.pending ?? this.a.sim.target; }

  /** Back to the puzzle's rest state (Reset, or a new drag after a slide). */
  reset() {
    this.a = newAttempt(this.puzzle);
    this.pending = null;
    this.inputs = [];
    this.demo = null;
    this.tower.clearTrail();
    this.tower.draw(this.a.sim);
    this.ev.change?.();
  }

  beginDrag() {
    if (this.locked) return null;
    if (this.a.status !== 'ready' || this.demo) this.reset();
    this.dragging = true;
    return this.a.sim.target;
  }

  /** Plays inputs from the rest state as a demonstration (the hint ghost). */
  demonstrate(inputs: Input[]) {
    this.reset();
    this.demo = { inputs, k: 0, until: Math.min(6 * 180, (inputs.at(-1)?.[0] ?? 0) + 4 * 180) };
    this.ev.change?.();
  }

  protected tick() {
    const a = this.a;
    const demo = this.demo;
    if (demo) {
      while (demo.k < demo.inputs.length && demo.inputs[demo.k][0] === a.tick) command(a, demo.inputs[demo.k++][1]);
      const before = a.strikes.length;
      if (a.status !== 'ready') advance(a, (i) => ring(i));
      if (a.strikes.length !== before) this.ev.change?.();
      if (a.tick >= demo.until) this.reset();
      return;
    }
    if (this.pending !== null && this.pending !== a.sim.target) {
      const x = this.pending;
      const starting = a.status === 'ready';
      if (starting) {
        if (this.locked) return void (this.pending = null);
        this.n++;
        this.inputs = [];
        this.ev.attempt?.(this.n);
      }
      const live = a.status === 'ready' || a.status === 'live';
      command(a, x);
      if (live) {
        const input: Input = [a.tick, x];
        this.inputs.push(input);
        this.ev.input?.(this.n, input);
      }
      if (starting || a.status !== 'live') this.ev.change?.();
    }
    this.pending = null;
    if (a.status === 'ready') return;
    const was = a.status;
    advance(a, (i, scored) => {
      ring(i);
      this.ev.ring?.(i, scored);
    });
    if (a.status !== was) {
      if (a.status === 'won') this.ev.solved?.(a, this.n);
      this.ev.change?.();
    }
  }
}

// ---- free play: the original tower, continuing from wherever it is, as in the reference ----

export class FreeRunner extends Loop {
  s: State = newGame();
  /** bells rung by the current move */
  played = new Set<number>();
  private dir = 0;
  private extreme = rail[0];

  private readonly change: () => void;
  constructor(tower: Tower, change: () => void) {
    super(tower);
    this.change = change;
    tower.setAnchors(this.s.bells.map((b) => [b.x, b.y] as const));
    tower.draw(this.s);
  }

  get sim() { return this.s; }
  target() { return this.pending ?? this.s.target; }

  private begin() {
    this.played.clear();
    this.dir = 0;
    this.extreme = this.s.target;
    this.change();
  }
  beginDrag() {
    this.dragging = true;
    this.begin();
    return this.s.target;
  }
  reset() {
    this.s = newGame();
    this.pending = null;
    this.played.clear();
    this.tower.clearTrail();
    this.tower.draw(this.s);
    this.change();
  }
  protected tick() {
    const v = this.pending;
    this.pending = null;
    if (v !== null && Math.abs(v - this.s.target) >= 0.01) {
      if (this.dir && (v - this.extreme) * this.dir < -4) this.begin();
      if (!this.dir) this.dir = Math.sign(v - this.s.target);
      this.extreme = this.dir > 0 ? Math.max(this.extreme, v) : Math.min(this.extreme, v);
      this.s.target = v;
    }
    step(this.s, (i) => {
      ring(i);
      if (!this.played.has(i)) {
        this.played.add(i);
        this.change();
      }
    });
  }
}

/** A puzzle's starting state, for the ghost of an opponent or a static preview. */
export const restState = (p: Puzzle) => startingState(p);
