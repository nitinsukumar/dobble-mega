/**
 * Drives a game on a real clock: runs tick() at each deadline and plays the
 * bots. Used by the server for rooms and by the browser for solo games.
 */
import { claim, nextDeadline, tick, useFreeze, FREEZE_MS, type GameState, type ClaimResult } from './game.ts';
import { planBotMove } from './bots.ts';
import { rng } from './rng.ts';

export type GameEvent =
  | { t: 'phase'; phase: GameState['phase'] }
  | { t: 'win'; playerId: string; symbol: number; reactionMs: number; earnedFreeze: boolean; bonusMs: number }
  | { t: 'wrong'; playerId: string; symbol: number; lockMs: number; penaltyMs: number }
  | { t: 'freeze'; by: string; ms: number };

export interface RunnerOptions {
  now?: () => number;
  onEvent: (event: GameEvent, state: GameState) => void;
}

export class GameRunner {
  readonly state: GameState;
  private readonly now: () => number;
  private readonly onEvent: RunnerOptions['onEvent'];
  private readonly random: () => number;
  private clock: ReturnType<typeof setTimeout> | null = null;
  private botTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private stopped = false;

  constructor(state: GameState, opts: RunnerOptions) {
    this.state = state;
    this.now = opts.now ?? Date.now;
    this.onEvent = opts.onEvent;
    this.random = rng(state.config.seed ^ 0x5bd1e995);
  }

  start() {
    this.schedule();
  }

  stop() {
    this.stopped = true;
    if (this.clock) clearTimeout(this.clock);
    for (const t of this.botTimers.values()) clearTimeout(t);
    this.botTimers.clear();
  }

  claim(playerId: string, symbol: number, round: number, rtMs?: number): ClaimResult {
    // Bring the game up to now first, so a tap after the deadline finds it over.
    this.onClock();
    const res = claim(this.state, playerId, symbol, round, this.now(), rtMs);
    if (res.kind === 'win') {
      this.onEvent({ t: 'win', playerId, symbol, reactionMs: res.reactionMs, earnedFreeze: res.earnedFreeze, bonusMs: res.bonusMs }, this.state);
      this.clearBots();
      this.schedule();
    } else if (res.kind === 'wrong') {
      this.onEvent({ t: 'wrong', playerId, symbol, lockMs: res.lockMs, penaltyMs: res.penaltyMs }, this.state);
      // A solo Sprint penalty moves the deadline earlier.
      if (res.penaltyMs > 0) this.schedule();
      const p = this.state.players.find((x) => x.id === playerId);
      if (p?.bot) this.planBot(playerId);
    }
    return res;
  }

  freeze(playerId: string): boolean {
    if (!useFreeze(this.state, playerId, this.now())) return false;
    this.onEvent({ t: 'freeze', by: playerId, ms: FREEZE_MS }, this.state);
    // Frozen bots re-plan from when they thaw.
    for (const p of this.state.players) if (p.bot && p.id !== playerId) this.planBot(p.id);
    return true;
  }

  private schedule() {
    if (this.stopped) return;
    if (this.clock) clearTimeout(this.clock);
    this.clock = null;
    const deadline = nextDeadline(this.state);
    if (deadline !== null) {
      this.clock = setTimeout(() => this.onClock(), Math.max(0, deadline - this.now()));
    }
  }

  private onClock() {
    if (this.stopped) return;
    this.advance();
    this.schedule();
  }

  private advance() {
    const before = this.state.phase;
    const round = this.state.round;
    if (tick(this.state, this.now())) {
      if (this.state.phase !== before || this.state.round !== round) {
        this.onEvent({ t: 'phase', phase: this.state.phase }, this.state);
      }
      if (this.state.phase === 'playing') this.planAllBots();
      if (this.state.phase === 'over') this.clearBots();
    }
  }

  private clearBots() {
    for (const t of this.botTimers.values()) clearTimeout(t);
    this.botTimers.clear();
  }

  private planAllBots() {
    for (const p of this.state.players) if (p.bot) this.planBot(p.id);
  }

  private planBot(botId: string) {
    if (this.stopped || this.state.phase !== 'playing') return;
    const existing = this.botTimers.get(botId);
    if (existing) clearTimeout(existing);
    const p = this.state.players.find((x) => x.id === botId)!;
    const from = Math.max(this.now(), p.lockedUntil, p.frozenUntil);
    const move = planBotMove(this.state, botId, from, this.random);
    const round = this.state.round;
    this.botTimers.set(
      botId,
      setTimeout(() => {
        this.botTimers.delete(botId);
        if (this.state.round !== round || this.state.phase !== 'playing') return;
        const res = this.claim(botId, move.symbol, round);
        if (res.kind === 'ignored' && (res.reason === 'frozen' || res.reason === 'locked')) this.planBot(botId);
      }, Math.max(0, move.at - this.now())),
    );
  }
}
