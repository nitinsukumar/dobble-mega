import { useCallback, useEffect, useRef, useState } from 'react';
import { rejectText, type IsFit, type Lexicon, type Move } from '../../../shared/pocket.ts';
import type { DuelView, ServerMsg } from '../../../shared/pocket-duel.ts';
import { fitTester, loadLexicon } from './api.ts';
import type { Shake } from './game.ts';
import { openDuelSocket, type DuelSocket, type LinkState } from './duelSocket.ts';
import { predictTap, rebase, type PendingTap } from './duelModel.ts';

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
  /** the swap that was just refused */
  shake: Shake | null;
  /** a short line for errors that are not a rejected swap */
  note: { n: number; text: string } | null;
  /** your own swaps the server has not folded into a view yet: shown at once, rebased on every view */
  pending: PendingTap[];
  /** the play dictionary, once loaded: needed to predict swaps */
  lex: Lexicon | null;
  /** a bid locked on this device that the server has not confirmed */
  bidPending: { n: number } | null;
}

const NOTES: Partial<Record<Extract<ServerMsg, { t: 'error' }>['code'], string>> = {
  'not-yet': 'Hold on: the clock has not started yet',
  'not-your-turn': "That's not your board",
  stale: 'That round already moved on',
  server: 'Something went wrong. Try again.',
};
const OFFLINE_NOTE = 'Reconnecting… try that again in a moment';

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
  /** false when nothing was locked (a bid is already in) */
  bid(n: number): boolean;
  tap(row: number, col: number): void;
  concede(): void;
  rematch(): void;
  /** take the seat back from another tab */
  retake(): void;
}

interface BidRec { n: number; round: number; id: string | null }

/** One duel room: the socket, the latest view with its arrival time, and the animation cues derived from it. */
export function useDuel({ code, token, onRematch, onAuthFail }: DuelOptions): DuelApi {
  const [state, setState] = useState<DuelState>({
    view: null, receivedAt: 0, link: 'connecting', taken: false, expired: false, lastMove: null, shake: null, note: null, pending: [], lex: null, bidPending: null,
  });
  const sock = useRef<DuelSocket | null>(null);
  const viewRef = useRef<DuelView | null>(null);
  const lexRef = useRef<Lexicon | null>(null);
  const fitRef = useRef<{ id: string; isFit: IsFit } | null>(null);
  const pend = useRef<PendingTap[]>([]);
  const bidRef = useRef<BidRec | null>(null);
  /** where each sent tap landed, to shake the right tile if the server refuses it */
  const coords = useRef(new Map<string, { row: number; col: number }>());
  /** swaps on show (committed plus pending) the last time anything changed: a rise is what animates */
  const prev = useRef({ round: -1, shown: 0 });
  const counters = useRef({ shake: 0, note: 0 });
  const cbs = useRef({ onRematch, onAuthFail });
  cbs.current = { onRematch, onAuthFail };
  const patchRef = useRef<(p: Partial<DuelState> | ((s: DuelState) => Partial<DuelState>)) => void>(() => {});
  patchRef.current = (p) => setState((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }));

  /** after a pending tap is rolled back, the ones behind it move up: re-index them against the last view */
  const reflow = () => {
    const pv = viewRef.current?.prove;
    if (pv && lexRef.current) pend.current = rebase(pv.play, pend.current, lexRef.current, pv.limit).kept;
  };
  const note = (text: string) => patchRef.current({ note: { n: ++counters.current.note, text } });
  /** a send found the socket closed: say so, and connect now */
  const offline = () => {
    patchRef.current({ link: 'reconnecting', note: { n: ++counters.current.note, text: OFFLINE_NOTE } });
    sock.current?.nudge();
  };

  useEffect(() => {
    const patch = (p: Partial<DuelState> | ((s: DuelState) => Partial<DuelState>)) => patchRef.current(p);
    const s = openDuelSocket({
      code,
      token,
      onLink: (link) => {
        patch({ link });
        // a bid locked while offline goes out as soon as the socket is back
        const b = bidRef.current;
        if (link === 'open' && b && b.id === null) b.id = s.send({ t: 'bid', roundId: b.round, bid: b.n });
        // Swaps whose answer was lost with a dropped socket go again, in order, with their own ids: the server counts each id once.
        if (link === 'open') for (const p of pend.current) if (!p.acked) s.resend({ t: 'tap', roundId: p.round, actionId: p.id, row: p.row, col: p.col });
      },
      onAuthFail: () => cbs.current.onAuthFail(),
      onMsg: (m) => {
        if (m.t === 'view') {
          const v = m.view;
          viewRef.current = v;
          const last = prev.current;
          const sameRound = last.round === v.round;
          const p = v.prove?.play;
          // taps the server has now answered are in this view; the ones still on the wire go on top of it
          pend.current = v.phase === 'proving' && sameRound ? pend.current.filter((x) => !x.acked) : [];
          let shown = p?.swaps ?? 0;
          let top: Move | null = p && p.moves.length > 0 ? p.moves[p.moves.length - 1] : null;
          if (p && v.prove!.role !== 'watcher' && lexRef.current && pend.current.length > 0) {
            const r = rebase(p, pend.current, lexRef.current, v.prove!.limit);
            pend.current = r.kept;
            shown = r.moves.length;
            top = r.moves.length > 0 ? r.moves[r.moves.length - 1] : null;
          }
          prev.current = { round: v.round, shown };
          if (v.yourBid !== null || bidRef.current?.round !== v.round || v.phase !== 'bidding') bidRef.current = null;
          // A new swap on show animates (a watched prover's; yours already did when you tapped); a fresh view alone never does.
          const grew = Boolean(p) && sameRound && shown > last.shown && top !== null;
          patch((cur) => ({
            view: v, receivedAt: performance.now(), taken: false, expired: false, pending: [...pend.current], bidPending: bidRef.current && { n: bidRef.current.n },
            lastMove: grew ? top : p && sameRound && shown >= last.shown ? cur.lastMove : null,
            shake: grew || !sameRound ? null : cur.shake,
          }));
        } else if (m.t === 'reject') {
          const at = coords.current.get(m.actionId);
          coords.current.delete(m.actionId);
          const was = pend.current.length;
          pend.current = pend.current.filter((x) => x.id !== m.actionId);
          if (pend.current.length !== was) (prev.current.shown = Math.max(0, prev.current.shown - 1), reflow());
          patch({ pending: [...pend.current], lastMove: null, ...(at ? { shake: { ...at, n: ++counters.current.shake, text: rejectText(m) } } : {}) });
        } else if (m.t === 'error') {
          if (m.actionId) {
            coords.current.delete(m.actionId);
            const was = pend.current.length;
            pend.current = pend.current.filter((x) => x.id !== m.actionId);
            if (pend.current.length !== was) (prev.current.shown = Math.max(0, prev.current.shown - 1), reflow());
            if (bidRef.current?.id === m.actionId) bidRef.current = null;
            patch({ pending: [...pend.current], bidPending: bidRef.current && { n: bidRef.current.n }, lastMove: null });
          }
          const text = NOTES[m.code];
          if (text) note(text);
        } else if (m.t === 'ack') {
          coords.current.delete(m.actionId);
          const hit = pend.current.find((x) => x.id === m.actionId);
          if (hit) hit.acked = true;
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

  // the dictionary for the board's pack version, fetched once (needed to predict swaps)
  const version = state.view?.board?.version;
  useEffect(() => {
    if (version === undefined) return;
    let live = true;
    loadLexicon(version).then((l) => {
      if (!live) return;
      lexRef.current = l;
      patchRef.current({ lex: l });
    }, () => {});
    return () => {
      live = false;
    };
  }, [version]);

  const bid = useCallback((n: number) => {
    const v = viewRef.current;
    if (!v || v.yourBid !== null || bidRef.current) return false; // a second tap on Lock bid sends nothing
    const rec: BidRec = { n, round: v.round, id: null };
    bidRef.current = rec;
    patchRef.current({ bidPending: { n } });
    rec.id = sock.current?.send({ t: 'bid', roundId: v.round, bid: n }) ?? null;
    if (rec.id === null) offline(); // stays locked here; it goes out when the socket opens
    return true;
  }, []);

  const tap = useCallback((row: number, col: number) => {
    const v = viewRef.current;
    if (!v) return;
    const pv = v.prove;
    const lex = lexRef.current;
    if (v.phase === 'proving' && pv && pv.role !== 'watcher' && pv.play.status === 'playing' && lex && v.board) {
      if (fitRef.current?.id !== v.board.id) fitRef.current = { id: v.board.id, isFit: fitTester(v.board.fit) };
      const r = predictTap(pv.play, pend.current, row, col, lex, pv.limit, fitRef.current.isFit);
      if (!r.ok) {
        // The server would refuse it too, so nothing is sent; the clock runs on either way.
        if (r.reason === 'rejected') patchRef.current({ shake: { row, col, n: ++counters.current.shake, text: r.text } });
        return;
      }
      const id = sock.current?.send({ t: 'tap', roundId: v.round, row, col });
      if (!id) return offline(); // not applied: it was never sent
      pend.current = [...pend.current, { id, row, col, acked: false, round: v.round, at: r.moves.length - 1 }];
      coords.current.set(id, { row, col });
      prev.current.shown = r.moves.length;
      patchRef.current({ pending: [...pend.current], lastMove: r.move, shake: null });
      return;
    }
    const id = sock.current?.send({ t: 'tap', roundId: v.round, row, col });
    if (id) coords.current.set(id, { row, col });
    else offline();
  }, []);

  const concede = useCallback(() => {
    const v = viewRef.current;
    if (v && sock.current?.send({ t: 'concede', roundId: v.round }) === null) offline();
  }, []);
  const rematch = useCallback(() => {
    if (sock.current?.send({ t: 'rematch' }) === null) offline();
  }, []);
  const retake = useCallback(() => {
    setState((s) => ({ ...s, taken: false }));
    sock.current?.reconnect();
  }, []);

  return { state, bid, tap, concede, rematch, retake };
}
