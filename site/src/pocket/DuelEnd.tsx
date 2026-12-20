import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { startOf, type State } from '../../../shared/pocket.ts';
import type { PlayView, Seat } from '../../../shared/pocket-duel.ts';
import { sfx } from '../../../web/src/sound.ts';
import { reportPlay } from '../activity.ts';
import type { BoardView } from './api.ts';
import { Board } from './Board.tsx';
import { NextIn } from './DuelBits.tsx';
import { fitMarks, outcomeOf, roundReason, routeWords, scoredBy } from './duelModel.ts';
import { oppName, otherSeat, ThemeHead, type PhaseProps } from './DuelPhases.tsx';

/** Steps through a route on a board you only watch: no sound, no haptics. */
const NOOP = () => {};
function RouteReplay({ board, play, restartKey }: { board: BoardView; play: PlayView; restartKey: string }) {
  const start = startOf(board);
  const [i, setI] = useState(0);
  const total = play.moves.length;
  useEffect(() => {
    setI(0);
    if (total === 0) return;
    const gap = Math.min(520, Math.max(240, 2400 / total));
    const id = window.setInterval(() => setI((n) => (n >= total ? n : n + 1)), gap);
    return () => clearInterval(id);
  }, [restartKey, total]);
  // The state after i swaps: the start with each move applied in order.
  let state: State = start;
  for (const m of play.moves.slice(0, i)) {
    const w = [state[0], state[1], state[2]];
    w[m.row] = m.to;
    state = [w[0], w[1], w[2], m.out];
  }
  return <Board state={state} fit={fitMarks(board, state)} onTap={NOOP} disabled quiet lastMove={i > 0 ? play.moves[i - 1] : null} label="Replay of the route" />;
}

function Route({ who, play }: { who: string; play: PlayView | null }) {
  if (!play || play.moves.length === 0) {
    return (
      <li>
        <b>{who}</b> <span className="pl-muted">made no swaps</span>
      </li>
    );
  }
  return (
    <li>
      <b>{who}</b> <span className="pl-muted">in {play.swaps}</span>
      <ol className="pl-route">
        {routeWords(play).map((w, k) => (
          <li key={k}>{w}</li>
        ))}
      </ol>
    </li>
  );
}

export function RoundEnd({ view, board, receivedAt }: PhaseProps) {
  const r = view.results.find((x) => x.round === view.round) ?? view.results[view.results.length - 1];
  const me = view.you;
  const them = otherSeat(me);
  const last = view.round >= view.rounds - 1;
  useEffect(() => {
    if (!r) return;
    if (scoredBy(r, me)) sfx.win();
    else if (scoredBy(r, them)) sfx.lose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r?.round]);
  if (!r) return null;
  const replay = r.mode === 'single' ? r.plays[r.prover!] : (r.plays[me] ?? r.plays[them]);
  const won = scoredBy(r, me);
  const point = won ? 'You score' : scoredBy(r, them) ? `${oppName(view)} scores` : 'No points';
  const bid = (s: Seat) => (r.bids[s] === null ? '\u2013' : r.bids[s]);
  const who = (s: Seat) => (s === me ? 'You' : (view.names[s] ?? 'Friend'));
  return (
    <section className="pl-play" aria-label={`Round ${view.round + 1} result`}>
      <div className={`pl-roundend${won ? ' won' : ''}`}>
        <p className="pl-kicker">
          Round {view.round + 1} of {view.rounds}
        </p>
        <p className="pl-result-line">
          <span className="pl-r1">{point}</span>
          {(won || scoredBy(r, them)) && <b className="pl-plus">+1</b>}
        </p>
        <p className="pl-reason-line" role="status">
          {roundReason(r, me, view.names)}
        </p>
        <p className="pl-bids">
          Bids: You <b>{bid(me)}</b> · {who(them)} <b>{bid(them)}</b>
        </p>
        <Score view={view} />
      </div>
      <ThemeHead board={board} />
      {replay && <RouteReplay board={board} play={replay} restartKey={`${view.code}:${view.round}`} />}
      <ul className="pl-routes" aria-label="Routes">
        {r.mode === 'single' ? (
          <Route who={who(r.prover!)} play={r.plays[r.prover!]} />
        ) : r.mode === 'equal' ? (
          <>
            <Route who={who(me)} play={r.plays[me]} />
            <Route who={who(them)} play={r.plays[them]} />
          </>
        ) : null}
      </ul>
      <NextIn deadline={view.deadline} serverNow={view.serverNow} receivedAt={receivedAt} last={last} />
    </section>
  );
}

export function Score({ view }: { view: PhaseProps['view'] }) {
  const me = view.you;
  const them = otherSeat(me);
  return (
    <p className="pl-score" aria-label={`Score: you ${view.scores[me]}, ${oppName(view)} ${view.scores[them]}`}>
      <span>You</span>
      <b>{view.scores[me]}</b>
      <i aria-hidden="true">–</i>
      <b>{view.scores[them]}</b>
      <span>{oppName(view)}</span>
    </p>
  );
}

const FRESH_FINISH_MS = 2000;
/** Duel rooms already reported (a rematch is a new room code), so a re-render or remount never reports twice. */
const reported = new Set<string>();

export function Finished({ view, api }: PhaseProps) {
  const out = outcomeOf(view) ?? 'draw';
  const [asked, setAsked] = useState(false);
  // The cue belongs to the moment the duel ends, not to a reload or a late visit.
  const fresh = view.finishedAt !== null && view.serverNow - view.finishedAt < FRESH_FINISH_MS;
  useEffect(() => {
    if (!fresh) return;
    if (out === 'win') sfx.streak();
    else if (out === 'lose') sfx.lose();
    else sfx.fit();
  }, [out]);
  // Once per finished match, and only when it ends in front of us, not on a reload into an old result.
  useEffect(() => {
    if (!fresh || !out || reported.has(view.code)) return;
    reported.add(view.code);
    reportPlay({ game: 'pocket', mode: 'duel', label: `vs ${oppName(view)}`.slice(0, 60), result: out === 'win' ? 'won' : out === 'lose' ? 'lost' : 'draw' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.code]);
  const them = otherSeat(view.you);
  const ask = () => {
    sfx.unlock();
    setAsked(true);
    api.rematch();
  };
  return (
    <section className="pl-play pl-finished" aria-label="Duel finished">
      <h1 className={`pl-final ${out}`}>{out === 'win' ? 'You win!' : out === 'lose' ? 'You lose' : 'Draw'}</h1>
      <Score view={view} />
      <ol className="pl-recap" aria-label="Rounds">
        {view.results.map((r) => (
          <li key={r.round}>
            <span>Round {r.round + 1}</span>
            <span>
              {r.bids[view.you] ?? '\u2013'} vs {r.bids[them] ?? '\u2013'}
            </span>
            <b>{r.scored[view.you] > r.scored[them] ? 'You +1' : r.scored[them] > r.scored[view.you] ? `${oppName(view)} +1` : r.scored[view.you] + r.scored[them] > 0 ? 'Both +1' : 'No points'}</b>
          </li>
        ))}
      </ol>
      {view.rematch && (
        <div className="pl-banner" role="status">
          <span>{view.rematchBy ? `${view.rematchBy} wants a rematch.` : 'Rematch ready.'}</span>
          <button type="button" className="pl-btn primary" onClick={ask}>
            Join
          </button>
        </div>
      )}
      <div className="pl-result-actions">
        {!view.rematch && (
          <button type="button" className="pl-btn primary" onClick={ask} disabled={asked}>
            {asked ? 'Starting…' : 'Rematch'}
          </button>
        )}
        <Link href="/" className={`pl-btn${view.rematch ? ' pl-wide' : ''}`}>
          Home
        </Link>
      </div>
    </section>
  );
}
