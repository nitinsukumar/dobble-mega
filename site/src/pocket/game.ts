import { fits, rejectText, startOf, step, won, type IsFit, type Lexicon, type Move, type State, type Tap } from '../../../shared/pocket.ts';

export type TapResult =
  | { ok: true; move: Move; state: State; won: boolean }
  | { ok: false; reason: 'outside' | 'unchanged' | 'not-a-word' | 'solved'; text: string };

/** What the Board animates: the rejected tap, with a counter so the same tile can shake twice in a row. */
export interface Shake { row: number; col: number; n: number; text: string }

export interface Snapshot {
  state: State;
  moves: Move[];
  taps: Tap[];
  fit: [boolean, boolean, boolean];
  won: boolean;
  lastMove: Move | null;
  shake: Shake | null;
  undos: number;
}

/**
 * One solo attempt at a board. Every operation reads and writes `this.state` directly, so two taps in
 * the same frame are applied one after the other and never interleave; React only renders snapshots.
 */
export class PocketGame {
  private readonly first: State;
  private state: State;
  private moves: Move[] = [];
  private lastMove: Move | null = null;
  private shake: Shake | null = null;
  private shakes = 0;
  private undos = 0;

  private readonly lex: Lexicon;
  private readonly isFit: IsFit;

  /** `taps` restores a saved attempt: they replay without animation, and a tap that no longer applies ends the replay. */
  constructor(start: { words: string[]; pocket: string }, lex: Lexicon, isFit: IsFit, taps: Tap[] = []) {
    this.lex = lex;
    this.isFit = isFit;
    this.first = startOf(start);
    this.state = this.first;
    for (const t of taps) if (!this.tap(t.row, t.col).ok) break;
    this.lastMove = null;
    this.shake = null;
  }

  tap(row: number, col: number): TapResult {
    // The class enforces this itself: a finished board takes no more swaps.
    if (won(this.state, this.isFit)) return { ok: false, reason: 'solved', text: 'Already solved' };
    const r = step(this.state, row, col, this.lex);
    if (!r.ok) {
      const text = rejectText(r);
      this.shake = { row, col, n: ++this.shakes, text };
      return { ok: false, reason: r.reason, text };
    }
    this.state = r.state;
    this.moves.push(r.move);
    this.lastMove = r.move;
    this.shake = null;
    return { ok: true, move: r.move, state: r.state, won: won(r.state, this.isFit) };
  }

  /** Takes back the last swap. Counted, because a win with undo is an assisted one. */
  undo(): boolean {
    const m = this.moves.pop();
    if (!m) return false;
    this.undos++;
    const prev: [string, string, string, string] = [this.state[0], this.state[1], this.state[2], m.in];
    prev[m.row] = m.from;
    this.state = prev;
    this.lastMove = null;
    this.shake = null;
    return true;
  }

  /** Keeps the undo count on purpose: a win after an undo stays assisted. Restarting after a legal move is a practice attempt. */
  reset(): void {
    this.state = this.first;
    this.moves = [];
    this.lastMove = null;
    this.shake = null;
  }

  snapshot(): Snapshot {
    return {
      state: this.state,
      moves: [...this.moves],
      taps: this.moves.map((m) => ({ row: m.row, col: m.col })),
      fit: fits(this.state, this.isFit),
      won: won(this.state, this.isFit),
      lastMove: this.lastMove,
      shake: this.shake,
      undos: this.undos,
    };
  }
}
