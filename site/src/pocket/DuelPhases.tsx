import { useEffect, useRef, useState } from 'react';
import { startOf } from '../../../shared/pocket.ts';
import type { DuelView, Seat } from '../../../shared/pocket-duel.ts';
import { MAX_BID, MIN_BID } from '../../../shared/pocket-duel.ts';
import { sfx } from '../../../web/src/sound.ts';
import type { BoardView } from './api.ts';
import { Board } from './Board.tsx';
import { BidCard, Pips, Ring, useDeadline, useTicks } from './DuelBits.tsx';
import { fitMarks, swapsLeft } from './duelModel.ts';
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
function UntouchedBoard({ board, label }: { board: BoardView; label: string }) {
  return <Board state={startOf(board)} fit={NONE} onTap={() => {}} disabled quiet label={label} />;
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
  const { ms, total } = useDeadline(view.deadline, view.serverNow, receivedAt);
  useTicks(ms, view.yourBid === null);
  const locked = view.yourBid !== null;
  const theyLocked = view.opponentBid === 'submitted';
  const lock = () => {
    sfx.unlock();
    sfx.lock();
    api.bid(pick);
  };
  return (
    <section className="pl-play pl-compact" aria-label={`Round ${view.round + 1}: bidding`}>
      <div className="pl-duel-top">
        <Ring ms={ms} total={total} label="Time to bid" />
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
            <span aria-hidden="true">✓</span> Locked at <b>{view.yourBid}</b>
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
  const { ms } = useDeadline(rv.startsAt, view.serverNow, receivedAt);
  const n = ms === null ? 0 : Math.ceil(ms / 1000);
  const heard = useRef(0);
  useEffect(() => {
    sfx.reveal();
    const id = window.setTimeout(() => setFlipped(true), 60);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    if (n >= 1 && n <= 3 && n !== heard.current) {
      heard.current = n;
      sfx.count(n === 1);
    }
  }, [n]);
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
        {n >= 1 && n <= 3 && (
          <div className="pl-overlay" aria-hidden="true">
            <p className="pl-overlay-sub">{rv.mode === 'equal' ? 'Same bid — race on your own boards!' : rv.prover === me ? 'Prove it!' : 'Get ready to watch'}</p>
            <b key={n} className="pl-count-n">
              {n}
            </b>
          </div>
        )}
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
  return ask ? (
    <div className="pl-confirm" role="alertdialog" aria-label="Concede this round">
      <p>Give this round to your friend?</p>
      <button type="button" className="pl-btn primary" onClick={onConcede}>
        Yes, concede
      </button>
      <button type="button" className="pl-btn" onClick={() => setAsk(false)}>
        Keep playing
      </button>
    </div>
  ) : (
    <button type="button" className="pl-link pl-concede" onClick={() => setAsk(true)}>
      Concede
    </button>
  );
}

export function Proving({ view, board, receivedAt, api }: PhaseProps) {
  const pv = view.prove!;
  const { shake, lastMove, note } = api.state;
  const { ms, total } = useDeadline(view.deadline, view.serverNow, receivedAt);
  const playing = pv.play.status === 'playing';
  useTicks(ms, playing);
  const watcher = pv.role === 'watcher';
  const left = swapsLeft(pv.limit, pv.play);
  // The prove clock reads from startsAt, so a late view still shows the flash only at the very start.
  const fresh = pv.play.swaps === 0;
  // A note from before this screen (a tap refused during the 3-2-1) is old news.
  const stale = useRef(note);
  const [shown, setShown] = useState<typeof note>(null);
  useEffect(() => {
    if (note === stale.current) return;
    setShown(note);
    const id = window.setTimeout(() => setShown(null), 2200);
    return () => clearTimeout(id);
  }, [note]);
  const opp = oppName(view);
  let status: string;
  if (watcher) status = `${opp} has ${left} ${left === 1 ? 'swap' : 'swaps'} left`;
  else if (pv.role === 'solo') {
    status = !playing
      ? pv.play.status === 'solved'
        ? 'You solved it!'
        : pv.play.status === 'conceded'
          ? 'You conceded'
          : 'Out of swaps'
      : `${left} ${left === 1 ? 'swap' : 'swaps'} left`;
  } else status = `${left} ${left === 1 ? 'swap' : 'swaps'} left`;
  return (
    <section className="pl-play" aria-label={watcher ? `Watching ${opp}` : 'Prove it'}>
      <div className="pl-duel-top">
        <Ring ms={ms} total={total} label="Time to prove it" />
        <div className="pl-duel-top-text">
          <p className="pl-kicker">
            {watcher ? `Watching ${opp}` : pv.role === 'solo' ? 'Race! Your own board' : 'Prove it!'}
          </p>
          <Pips limit={pv.limit} used={pv.play.swaps} />
          <p className="pl-status" role="status">
            {status}
          </p>
        </div>
      </div>
      <ThemeHead board={board} />
      <div className="pl-stage">
        <Board
          key={view.round}
          state={pv.play.state}
          fit={fitMarks(board, pv.play.state)}
          onTap={api.tap}
          disabled={watcher || !playing}
          quiet={watcher}
          lastMove={lastMove}
          shake={watcher ? null : shake}
          label={watcher ? `${opp}'s board` : `${board.theme.name} board`}
        />
        {fresh && !watcher && <GoFlash key={view.round} />}
      </div>
      {pv.role === 'solo' && (
        <p className={`pl-opp${pv.opponentDone ? ' locked' : ''}`} role="status">
          {pv.opponentDone ? <>{opp} finished <span aria-hidden="true">✓</span></> : <>{opp} is still playing<span className="pl-dots">…</span></>}
        </p>
      )}
      {shown && <p className="pl-note" role="status">{shown.text}</p>}
      {!watcher && playing && <Concede onConcede={api.concede} />}
    </section>
  );
}
