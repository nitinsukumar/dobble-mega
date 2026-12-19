import { dt, newGame, rail, startingState, step, type State } from '../../../shared/bellwether-physics.ts';
import { ATTEMPT_TICKS, HZ, advance, command, newAttempt, waitTick, type Attempt, type Input, type Puzzle, type Strike } from '../../../shared/bellwether.ts';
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
  /** the pointer is down, before it has moved */
  prepareDrag?(): void;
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
  /** A hint or manually entered keyboard swipe goes through the same attempt as a drag. */
  private script: { inputs: Input[]; k: number; wait: number; demo: boolean; until: number } | null = null;
  holding = false;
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
  get demoing() { return this.script?.demo ?? false; }
  target() { return this.pending ?? this.a.sim.target; }

  /** Back to the puzzle's rest state (Reset, or a new drag after a slide). */
  reset() {
    this.a = newAttempt(this.puzzle);
    this.pending = null;
    this.inputs = [];
    this.script = null;
    this.holding = false;
    this.tower.clearTrail();
    this.tower.draw(this.a.sim);
    this.ev.change?.();
  }

  prepareDrag() {
    if (!this.puzzle.conditions || this.locked) return;
    this.reset();
    this.holding = true;
    this.ev.change?.();
  }

  beginDrag() {
    if (this.locked) return null;
    if (this.a.status !== 'ready' || this.script) this.reset();
    this.dragging = true;
    return this.a.sim.target;
  }

  override aim(x: number) {
    super.aim(x);
    if (this.pending !== null && this.pending !== this.a.sim.target) this.holding = false;
  }

  override endDrag() {
    if (this.holding) this.reset();
    super.endDrag();
  }

  /** A demonstration moves the handle and rings the bells without recording a solve. */
  demonstrate(inputs: Input[], wait = 0) {
    this.startScript(inputs, wait, true);
  }

  launch(inputs: Input[], wait: number) {
    this.startScript(inputs, wait, false);
  }

  private startScript(inputs: Input[], wait: number, demo: boolean) {
    if (this.locked) return;
    this.reset();
    const until = demo ? Math.min(ATTEMPT_TICKS, (inputs.at(-1)?.[0] ?? 0) + 4 * HZ) : ATTEMPT_TICKS;
    this.script = { inputs, k: 0, wait, demo, until };
    this.holding = wait > 0;
    this.ev.change?.();
  }

  private applyInput(x: number, demo: boolean) {
    const a = this.a;
    const starting = a.status === 'ready';
    if (starting && !demo) {
      this.n++;
      this.inputs = [];
      this.ev.attempt?.(this.n);
    }
    const live = starting || a.status === 'live';
    command(a, x);
    if (live && !demo) {
      const input: Input = [a.tick, x];
      this.inputs.push(input);
      this.ev.input?.(this.n, input);
    }
    if (starting || a.status !== 'live') this.ev.change?.();
  }

  protected tick() {
    const a = this.a;
    const script = this.script;
    const demo = script?.demo ?? false;
    if (script) {
      if (a.waitTicks < script.wait) {
        waitTick(a);
        return;
      }
      this.holding = false;
      while (script.inputs[script.k]?.[0] === a.tick) this.applyInput(script.inputs[script.k++][1], demo);
    } else if (this.pending !== null && this.pending !== a.sim.target && !(this.locked && a.status === 'ready')) {
      this.applyInput(this.pending, false);
    } else if (this.holding) {
      waitTick(a);
    }
    this.pending = null;
    if (a.status === 'ready') return;
    const was = a.status;
    const before = a.strikes.length;
    advance(a, (i, scored) => {
      ring(i);
      if (!demo) this.ev.ring?.(i, scored);
    });
    if (a.status !== was || a.strikes.length !== before) {
      if (!demo && a.status !== was && a.status === 'won') this.ev.solved?.(a, this.n);
      this.ev.change?.();
    }
    if (script && a.tick >= script.until) {
      if (demo) this.reset();
      else this.script = null;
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
