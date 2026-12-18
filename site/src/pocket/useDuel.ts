import { useCallback, useEffect, useRef, useState } from 'react';
import { rejectText, type Move } from '../../../shared/pocket.ts';
import type { DuelView, ServerMsg } from '../../../shared/pocket-duel.ts';
import type { Shake } from './game.ts';
import { openDuelSocket, type DuelSocket, type LinkState } from './duelSocket.ts';

export interface DuelState {
  view: DuelView | null;
  /** performance.now() when the view arrived: the deadline clock counts on from here */
  receivedAt: number;
  link: LinkState;
  /** another tab took this seat */
  taken: boolean;
  expired: boolean;
  /** the move that was just played on the board in play, for the Board's flip and arc */
  lastMove: Move | null;
  /** the swap the server just refused */
  shake: Shake | null;
  /** a short line for errors that are not a rejected swap */
  note: { n: number; text: string } | null;
}

const NOTES: Partial<Record<Extract<ServerMsg, { t: 'error' }>['code'], string>> = {
  'not-yet': 'Hold on: the clock has not started yet',
  'not-your-turn': "That's not your board",
  server: 'Something went wrong. Try again.',
};

export interface DuelOptions {
  code: string;
  token: string;
  /** both players land in the rematch room */
  onRematch(code: string): void;
  /** the seat token is no good */
  onAuthFail(): void;
}

export interface DuelApi {
  state: DuelState;
  bid(n: number): void;
  tap(row: number, col: number): void;
  concede(): void;
  rematch(): void;
  /** take the seat back from another tab */
  retake(): void;
}

/** One duel room: the socket, the latest view with its arrival time, and the animation cues derived from it. */
export function useDuel({ code, token, onRematch, onAuthFail }: DuelOptions): DuelApi {
  const [state, setState] = useState<DuelState>({ view: null, receivedAt: 0, link: 'connecting', taken: false, expired: false, lastMove: null, shake: null, note: null });
  const sock = useRef<DuelSocket | null>(null);
  const viewRef = useRef<DuelView | null>(null);
  const pending = useRef(new Map<string, { row: number; col: number }>());
  const prev = useRef({ round: -1, swaps: 0 });
  const counters = useRef({ shake: 0, note: 0 });
  const cbs = useRef({ onRematch, onAuthFail });
  cbs.current = { onRematch, onAuthFail };

  useEffect(() => {
    const patch = (p: Partial<DuelState> | ((s: DuelState) => Partial<DuelState>)) => setState((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }));
    const s = openDuelSocket({
      code,
      token,
      onLink: (link) => patch({ link }),
      onAuthFail: () => cbs.current.onAuthFail(),
      onMsg: (m) => {
        if (m.t === 'view') {
          const v = m.view;
          viewRef.current = v;
          const p = v.prove?.play;
          const last = prev.current;
          // A new swap on the board in play (yours, or the prover's that you watch) drives the animation; a fresh view alone never does.
          const grew = p && last.round === v.round && p.swaps > last.swaps && p.moves.length > 0;
          prev.current = { round: v.round, swaps: p?.swaps ?? 0 };
          patch((cur) => ({
            view: v, receivedAt: performance.now(), taken: false, expired: false,
            lastMove: grew ? p!.moves[p!.moves.length - 1] : p && last.round === v.round ? cur.lastMove : null,
            shake: grew || last.round !== v.round ? null : cur.shake,
          }));
        } else if (m.t === 'reject') {
          const at = pending.current.get(m.actionId);
          pending.current.delete(m.actionId);
          if (at) patch({ shake: { ...at, n: ++counters.current.shake, text: rejectText(m) } });
        } else if (m.t === 'error') {
          if (m.actionId) pending.current.delete(m.actionId);
          const text = NOTES[m.code];
          if (text) patch({ note: { n: ++counters.current.note, text } });
        } else if (m.t === 'ack') {
          pending.current.delete(m.actionId);
        } else if (m.t === 'taken') patch({ taken: true });
        else if (m.t === 'expired') patch({ expired: true });
        else if (m.t === 'rematch') cbs.current.onRematch(m.code);
      },
    });
    sock.current = s;
    return () => {
      s.close();
      sock.current = null;
    };
  }, [code, token]);

  const bid = useCallback((n: number) => {
    const v = viewRef.current;
    if (v) sock.current?.send({ t: 'bid', roundId: v.round, bid: n });
  }, []);
  const tap = useCallback((row: number, col: number) => {
    const v = viewRef.current;
    if (!v) return;
    const id = sock.current?.send({ t: 'tap', roundId: v.round, row, col });
    if (id) pending.current.set(id, { row, col });
  }, []);
  const concede = useCallback(() => {
    const v = viewRef.current;
    if (v) sock.current?.send({ t: 'concede', roundId: v.round });
  }, []);
  const rematch = useCallback(() => void sock.current?.send({ t: 'rematch' }), []);
  const retake = useCallback(() => {
    setState((s) => ({ ...s, taken: false }));
    sock.current?.reconnect();
  }, []);

  return { state, bid, tap, concede, rematch, retake };
}
