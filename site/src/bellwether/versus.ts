import { HZ, advance, command, newAttempt, type Attempt, type Input, type Puzzle } from '../../../shared/bellwether.ts';
import type { ClientMsg, RoomView, Seat, ServerMsg } from '../../../shared/bellwether-proto.ts';

/**
 * The Versus connection: one WebSocket, a clock offset from ping samples (the lowest round trip
 * wins), automatic reconnects with the seat token kept in sessionStorage, and a ghost simulation
 * of the opponent built from their relayed inputs.
 */

const seatKey = (code: string) => `bellwether.seat.${code}`;
export const savedSeat = (code: string) => sessionStorage.getItem(seatKey(code));
export const NAME_KEY = 'bellwether.name';

export interface VersusState {
  status: 'connecting' | 'open' | 'closed';
  view: RoomView | null;
  error: string | null;
  /** the server answered a claim: accepted at this round tick, or refused */
  claim: { n: number; ok: boolean; at?: number } | null;
}

type Opening = { t: 'create'; name: string } | { t: 'join'; code: string; name: string } | { t: 'resume'; code: string; token: string };

export class VersusClient {
  state: VersusState = { status: 'connecting', view: null, error: null, claim: null };
  code: string | null = null;
  seat: Seat | null = null;
  private ws: WebSocket | null = null;
  private offset = 0;
  private bestRtt = Infinity;
  private timers: number[] = [];
  private retry = 0;
  private closedForGood = false;
  private outbox: Input[] = [];
  private outboxFor: { round: number; n: number } | null = null;
  /** attempts this phone has announced this round; resynced to the server's count after a reconnect */
  private sent = 0;
  private resync = false;
  readonly listeners = new Set<() => void>();
  onOpp: ((m: Extract<ServerMsg, { t: 'opp' }>) => void) | null = null;
  /** called after a reconnect: the local attempt in flight is no longer known to the server */
  onReconnect: (() => void) | null = null;

  private opening: Opening;
  constructor(opening: Opening) {
    this.opening = opening;
    this.connect();
  }

  private set(patch: Partial<VersusState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((f) => f());
  }

  /** Server time now, from the best ping sample. */
  serverNow() {
    return performance.now() + this.offset;
  }
  /** The round tick now (negative during the countdown). */
  roundTick() {
    const v = this.state.view;
    return v?.startAt == null ? -Infinity : Math.floor(((this.serverNow() - v.startAt) * HZ) / 1000);
  }

  private connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/bellwether/ws`);
    this.ws = ws;
    this.set({ status: 'connecting' });
    ws.onopen = () => {
      this.retry = 0;
      this.set({ status: 'open' });
      ws.send(JSON.stringify(this.opening));
      for (let i = 0; i < 6; i++) this.timers.push(window.setTimeout(() => this.ping(), i * 200));
      this.timers.push(window.setInterval(() => this.ping(), 8000));
    };
    ws.onmessage = (e) => this.receive(JSON.parse(String(e.data)) as ServerMsg);
    ws.onclose = () => {
      this.timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
      this.timers = [];
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.closedForGood) return this.set({ status: 'closed' });
      this.set({ status: 'connecting' });
      const wait = Math.min(5000, 400 * 2 ** this.retry++);
      this.timers.push(window.setTimeout(() => this.connect(), wait));
    };
  }

  private ping() {
    this.send({ t: 'ping', c: performance.now() });
  }

  private receive(m: ServerMsg) {
    switch (m.t) {
      case 'pong': {
        const t1 = performance.now();
        const rtt = t1 - m.c;
        if (rtt <= this.bestRtt * 1.2 || rtt < 40) {
          this.bestRtt = Math.min(this.bestRtt, rtt);
          this.offset = m.s + rtt / 2 - t1;
        }
        return;
      }
      case 'seated': {
        const resumed = this.code === m.code;
        this.code = m.code;
        this.seat = m.seat;
        sessionStorage.setItem(seatKey(m.code), m.token);
        this.opening = { t: 'resume', code: m.code, token: m.token };
        if (resumed) {
          this.resync = true;
          this.onReconnect?.();
        }
        return;
      }
      case 'room':
        if (this.state.view && m.view.rev < this.state.view.rev && m.view.round === this.state.view.round) return;
        if (this.state.view?.round !== m.view.round) {
          this.outbox = [];
          this.sent = 0;
        }
        if (this.resync) {
          this.sent = m.view.players[m.view.you]?.attempts ?? 0;
          this.resync = false;
        }
        return this.set({ view: m.view, error: null, claim: this.state.view?.round === m.view.round ? this.state.claim : null });
      case 'opp':
        return this.onOpp?.(m);
      case 'claimed':
        return this.set({ claim: { n: m.n, ok: m.ok, at: m.at } });
      case 'error':
        if (m.code === 'invalid' || m.code === 'expired' || m.code === 'full' || m.code === 'taken') {
          this.closedForGood = true;
          if (this.code) sessionStorage.removeItem(seatKey(this.code));
        }
        return this.set({ error: m.message });
    }
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  // ---- the local player's attempts ----

  /** Announces a new attempt and returns its number as the server counts it. */
  attempt(round: number, at: number) {
    const n = ++this.sent;
    this.flush();
    this.outbox = [];
    this.outboxFor = { round, n };
    if (this.state.claim) this.set({ claim: null });
    this.send({ t: 'attempt', round, n, at });
    return n;
  }
  input(input: Input) {
    this.outbox.push(input);
    if (this.outbox.length === 1) this.timers.push(window.setTimeout(() => this.flush(), 80));
  }
  flush() {
    if (!this.outbox.length || !this.outboxFor) return;
    this.send({ t: 'in', ...this.outboxFor, k: this.outbox });
    this.outbox = [];
  }
  claim(round: number, n: number, tick: number) {
    this.flush();
    this.send({ t: 'claim', round, n, tick });
  }

  leave() {
    this.send({ t: 'leave' });
    if (this.code) sessionStorage.removeItem(seatKey(this.code));
    this.close();
  }

  close() {
    this.closedForGood = true;
    this.timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
    this.ws?.close();
  }
}

/**
 * The opponent's current attempt, simulated from their inputs a little behind real time (so
 * inputs in flight usually arrive before they are needed). An input that arrives late rebuilds
 * the attempt from its rest state, silently, up to where it was.
 */
export const GHOST_DELAY = Math.round(0.3 * HZ);

export class Ghost {
  a: Attempt | null = null;
  at = 0;
  n = 0;
  private inputs: Input[] = [];
  private k = 0;

  private readonly puzzle: Puzzle;
  constructor(puzzle: Puzzle) {
    this.puzzle = puzzle;
  }

  start(n: number, at: number) {
    this.n = n;
    this.at = at;
    this.inputs = [];
    this.k = 0;
    this.a = newAttempt(this.puzzle);
  }

  add(n: number, k: Input[]) {
    if (n !== this.n || !this.a) return;
    this.inputs.push(...k);
    if (k.length && k[0][0] < this.a.tick) {
      const upTo = this.a.tick;
      this.a = newAttempt(this.puzzle);
      this.k = 0;
      this.run(upTo, null);
    }
  }

  /** Simulates up to the attempt tick that corresponds to a round tick, reporting rings. */
  advanceTo(roundTick: number, onRing: ((bell: number) => void) | null) {
    if (!this.a) return;
    this.run(Math.min(6 * HZ + 2 * HZ, roundTick - GHOST_DELAY - this.at), onRing);
  }

  private run(upTo: number, onRing: ((bell: number) => void) | null) {
    const a = this.a!;
    let guard = 0;
    while (a.tick < upTo && guard++ < 2000) {
      while (this.k < this.inputs.length && this.inputs[this.k][0] === a.tick) command(a, this.inputs[this.k++][1]);
      if (a.status === 'ready') return;
      advance(a, onRing ? (i) => onRing(i) : undefined);
    }
  }
}
