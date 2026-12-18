import { useEffect, useMemo, useRef, useState } from 'react';
import { startOf } from '../../../shared/pocket.ts';
import type { DuelView, Seat } from '../../../shared/pocket-duel.ts';
import { MAX_BID, MIN_BID } from '../../../shared/pocket-duel.ts';
import { sfx } from '../../../web/src/sound.ts';
import type { BoardView } from './api.ts';
import { Board } from './Board.tsx';
import { BidCard, Countdown, Pips, Ring } from './DuelBits.tsx';
import { fitMarks, rebase } from './duelModel.ts';
import type { DuelApi } from './useDuel.ts';

export interface PhaseProps {
  view: DuelView;
  board: BoardView;
  receivedAt: number;
  api: DuelApi;
}

export const otherSeat = (s: Seat): Seat => (s === 0 ? 1 : 0);
export const oppName = (v: DuelView) => v.names[otherSeat(v.you)] ?? 'Your friend';

const NONE: [boolean, boolean, boolean] = [false, false, false];

/** The theme and its clue: the only hint a duel gives. */
export function ThemeHead({ board }: { board: BoardView }) {
  return (
    <header className="pl-theme">
      <p className="pl-theme-name">{board.theme.name}</p>
      <p className="pl-theme-clue">{board.theme.clue}</p>
    </header>
  );
}

/** The board as dealt, with nothing marked: bidding and the reveal never show whether a row fits. */
const NOOP = () => {};
function UntouchedBoard({ board, label }: { board: BoardView; label: string }) {
  const state = useMemo(() => startOf(board), [board.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Board state={state} fit={NONE} onTap={NOOP} disabled quiet label={label} />;
}

// ---------------------------------------------------------------- bidding

function Stepper({ value, onChange }: { value: number; onChange(n: number): void }) {
  const set = (n: number) => onChange(Math.min(MAX_BID, Math.max(MIN_BID, n)));
  return (
    <div
      className="pl-stepper"
      role="spinbutton"
      tabIndex={0}
      aria-label="Your bid, in swaps"
      aria-valuemin={MIN_BID}
      aria-valuemax={MAX_BID}
      aria-valuenow={value}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') (e.preventDefault(), set(value + 1));
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') (e.preventDefault(), set(value - 1));
      }}
    >
      <button type="button" className="pl-step" aria-label="One fewer swap" disabled={value <= MIN_BID} onClick={() => set(value - 1)} tabIndex={-1}>
        &minus;
      </button>
      <div className="pl-step-n">
        <b key={value} className="pl-step-num">
          {value}
        </b>
        <small>{value === 1 ? 'swap' : 'swaps'}</small>
      </div>
      <button type="button" className="pl-step" aria-label="One more swap" disabled={value >= MAX_BID} onClick={() => set(value + 1)} tabIndex={-1}>
        +
      </button>
    </div>
  );
}

export function Bidding({ view, board, receivedAt, api }: PhaseProps) {
  const [pick, setPick] = useState(5);
  const mine = view.yourBid ?? api.state.bidPending?.n ?? null;
  const locked = mine !== null;
  const theyLocked = view.opponentBid === 'submitted';
  const lock = () => {
    sfx.unlock();
    sfx.lock();
    api.bid(pick);
  };
  return (
    <section className="pl-play pl-compact" aria-label={`Round ${view.round + 1}: bidding`}>
      <div className="pl-duel-top">
        <Ring deadline={view.deadline} serverNow={view.serverNow} receivedAt={receivedAt} phaseMs={view.phaseMs} label="Time to bid" ticks={!locked} />
        <div className="pl-duel-top-text">
          <p className="pl-kicker">Round {view.round + 1} of {view.rounds}</p>
          <p className={`pl-opp${theyLocked ? ' locked' : ''}`} role="status">
            {theyLocked ? <>{oppName(view)} locked <span aria-hidden="true">✓</span></> : <>{oppName(view)} is thinking<span className="pl-dots">…</span></>}
          </p>
        </div>
      </div>
      <ThemeHead board={board} />
      <UntouchedBoard board={board} label={`${board.theme.name} board, not started`} />
      {locked ? (
        <div className="pl-locked" role="status">
          <p className="pl-locked-n">
            <span aria-hidden="true">✓</span> Locked at <b>{mine}</b>
          </p>
          <p className="pl-muted">{theyLocked ? 'Revealing…' : `Waiting for ${oppName(view)}…`}</p>
        </div>
      ) : (
        <div className="pl-bid">
          <p className="pl-bid-ask">How few swaps can you solve it in?</p>
          <Stepper value={pick} onChange={setPick} />
          <button type="button" className="pl-btn primary pl-lock" onClick={lock}>
            Lock bid
          </button>
          <p className="pl-fine">Lowest bid has to prove it. Solve it in time and you score; same bid, you both race.</p>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ reveal

export function Reveal({ view, board, receivedAt }: PhaseProps) {
  const rv = view.reveal!;
  const [flipped, setFlipped] = useState(false);
  useEffect(() => {
    sfx.reveal();
    const id = window.setTimeout(() => setFlipped(true), 60);
    return () => clearTimeout(id);
  }, []);
  const me = view.you;
  const them = otherSeat(me);
  const mine = view.yourBid;
  const theirs = typeof view.opponentBid === 'number' ? view.opponentBid : null;
  const line =
    rv.mode === 'equal'
      ? `Same bid, so race on your own boards! ${rv.limit} swaps each.`
      : rv.prover === me
        ? `Lowest bid: you prove it in ${rv.limit}.`
        : `${oppName(view)} bid lowest and proves it in ${rv.limit}. You watch.`;
  return (
    <section className="pl-play pl-compact" aria-label="Bids revealed">
      <div className="pl-reveal">
        <BidCard who="You" value={mine} flipped={flipped} mine delay={0} />
        <span className="pl-vs" aria-hidden="true">
          vs
        </span>
        <BidCard who={view.names[them] ?? 'Friend'} value={theirs} flipped={flipped} delay={220} />
      </div>
      <p className="pl-reveal-line" role="status">
        {line}
      </p>
      <ThemeHead board={board} />
      <div className="pl-stage">
        <UntouchedBoard board={board} label={`${board.theme.name} board, about to start`} />
        <Countdown
          startsAt={rv.startsAt}
          serverNow={view.serverNow}
          receivedAt={receivedAt}
          caption={rv.mode === 'equal' ? 'Same bid — race on your own boards!' : rv.prover === me ? 'Prove it!' : 'Get ready to watch'}
        />
      </div>
    </section>
  );
}

// ----------------------------------------------------------------- proving

function GoFlash() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    sfx.go();
    const id = window.setTimeout(() => setOn(false), 750);
    return () => clearTimeout(id);
  }, []);
  return on ? (
    <div className="pl-overlay go" aria-hidden="true">
      <b className="pl-go">Prove it!</b>
    </div>
  ) : null;
}

function Concede({ onConcede }: { onConcede(): void }) {
  const [ask, setAsk] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const was = useRef(false);
  // Focus moves into the dialog when it opens and back to Concede when it closes without conceding.
  useEffect(() => {
    if (ask) first.current?.focus();
    else if (was.current) opener.current?.focus();
    was.current = ask;
  }, [ask]);
  return ask ? (
    <div
      className="pl-confirm"
      role="alertdialog"
      aria-label="Concede this round"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          setAsk(false);
        }
      }}
    >
      <p>Give this round to your friend?</p>
      <button type="button" ref={first} className="pl-btn primary" onClick={onConcede}>
        Yes, concede
      </button>
      <button type="button" className="pl-btn" onClick={() => setAsk(false)}>
        Keep playing
      </button>
    </div>
  ) : (
    <button type="button" ref={opener} className="pl-link pl-concede" onClick={() => setAsk(true)}>
      Concede
    </button>
  );
}

/** Proving opened just now by the server clock, so this is the moment (not a reload or a reconnect long after). */
const JUST_STARTED_MS = 1500;

export function Proving({ view, board, receivedAt, api }: PhaseProps) {
  const pv = view.prove!;
  const { shake, lastMove, note, pending, lex } = api.state;
  const playing = pv.play.status === 'playing';
  const watcher = pv.role === 'watcher';
  // What the player sees: the server's attempt with their own unanswered swaps on top.
  const shown = useMemo(() => (watcher || !lex || pending.length === 0 ? pv.play : rebase(pv.play, pending, lex, pv.limit)), [pv.play, pending, lex, watcher, pv.limit]);
  const used = shown.moves.length;
  const left = Math.max(0, pv.limit - used);
  const fit = useMemo(() => fitMarks(board, shown.state), [board.id, shown.state]); // eslint-disable-line react-hooks/exhaustive-deps
  // The GoFlash and its sound belong to the start of proving only.
  const [flash] = useState(() => used === 0 && view.phaseMs !== null && view.deadline !== null && view.serverNow - (view.deadline - view.phaseMs) < JUST_STARTED_MS);
  // A note from before this screen (a tap refused during the 3-2-1) is old news.
  const stale = useRef(note);
  const [shown2, setShown2] = useState<typeof note>(null);
  useEffect(() => {
    if (note === stale.current) return;
    setShown2(note);
    const id = window.setTimeout(() => setShown2(null), 2200);
    return () => clearTimeout(id);
  }, [note]);
  const opp = oppName(view);
  let status: string;
  if (pv.role === 'solo' && !playing) status = pv.play.status === 'solved' ? 'You solved it!' : pv.play.status === 'conceded' ? 'You conceded' : 'Out of swaps';
  else status = watcher ? `${opp} has ${left} ${left === 1 ? 'swap' : 'swaps'} left` : `${left} ${left === 1 ? 'swap' : 'swaps'} left`;
  return (
    <section className="pl-play" aria-label={watcher ? `Watching ${opp}` : 'Prove it'}>
      <div className="pl-duel-top">
        <Ring deadline={view.deadline} serverNow={view.serverNow} receivedAt={receivedAt} phaseMs={view.phaseMs} label="Time to prove it" ticks={playing} />
        <div className="pl-duel-top-text">
          <p className="pl-kicker">{watcher ? `Watching ${opp}` : pv.role === 'solo' ? 'Race! Your own board' : 'Prove it!'}</p>
          <Pips limit={pv.limit} used={used} />
          <p className="pl-status" role="status">
            {status}
          </p>
        </div>
      </div>
      <ThemeHead board={board} />
      <div className="pl-stage">
        <Board
          key={view.round}
          state={shown.state}
          fit={fit}
          onTap={api.tap}
          disabled={watcher || !playing}
          quiet={watcher}
          lastMove={lastMove}
          shake={watcher ? null : shake}
          label={watcher ? `${opp}'s board` : `${board.theme.name} board`}
        />
        {flash && used === 0 && !watcher && <GoFlash key={view.round} />}
      </div>
      {pv.role === 'solo' && (
        <p className={`pl-opp${pv.opponentDone ? ' locked' : ''}`} role="status">
          {pv.opponentDone ? <>{opp} finished <span aria-hidden="true">✓</span></> : <>{opp} is still playing<span className="pl-dots">…</span></>}
        </p>
      )}
      {shown2 && <p className="pl-note" role="status">{shown2.text}</p>}
      {!watcher && playing && <Concede onConcede={api.concede} />}
    </section>
  );
}
