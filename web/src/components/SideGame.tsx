import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GameHubLink } from '../../../site/src/GameHubLink.tsx';
import { DECKS, type DeckId } from '../../../shared/deck.ts';
import { api, useSession, type Stats } from '../api.ts';
import { sfx } from '../sound.ts';

/** The solo modes with their own rules, saved with their best score only. */
export type SideMode = 'hattrick' | 'oddone' | 'shrink';

const BEST_KEY = { hattrick: 'hattrickBest', oddone: 'oddoneBest', shrink: 'shrinkBest' } as const satisfies Record<SideMode, keyof Stats>;

export interface SideRecord {
  score: number;
  /** what the mode counts as a round (deals, puzzles, matches) */
  rounds: number;
  bestStreak: number;
  times: number[];
  wrong: number;
}

interface Base {
  phase: 'countdown' | 'playing' | 'over';
  seed: number;
  startedAt: number;
}

/**
 * Runs a side game: ticks its clock, plays the countdown, saves the result
 * once, and keeps the player's best for the results screen.
 */
export function useSideGame<S extends Base>(opts: {
  mode: SideMode;
  deck: DeckId;
  mono: boolean;
  create(now: number): S;
  tick(s: S, now: number): void;
  record(s: S): SideRecord;
}) {
  const session = useSession();
  const game = useRef<S | null>(null);
  if (!game.current) game.current = opts.create(Date.now());
  const [, setTick] = useState(0);
  const [saved, setSaved] = useState<'idle' | 'saved' | 'failed'>('idle');
  const [best, setBest] = useState<number | null>(null);
  const lastCount = useRef<number | null>(null);
  const done = useRef(false);
  const s = game.current;
  const now = Date.now();
  const refresh = () => setTick((x) => x + 1);

  useEffect(() => {
    api.me().then((r) => setBest(r.stats[BEST_KEY[opts.mode]] ?? 0)).catch(() => {});
  }, [opts.mode]);

  useEffect(() => {
    if (s.phase === 'over') return;
    const id = setInterval(() => {
      opts.tick(game.current!, Date.now());
      refresh();
    }, 100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.phase, s.seed]);

  const count = s.phase === 'countdown' ? Math.max(1, Math.ceil((s.startedAt - now) / 1000)) : null;
  useEffect(() => {
    if (count !== null && count !== lastCount.current) sfx.count(false);
    if (count === null && lastCount.current !== null) sfx.count(true);
    lastCount.current = count;
  }, [count]);

  useEffect(() => {
    if (s.phase !== 'over' || done.current) return;
    done.current = true;
    const r = opts.record(s);
    const t = r.times;
    api
      .saveGame({
        mode: opts.mode,
        deck: opts.deck,
        modifiers: { mono: opts.mono, spin: false },
        rounds: r.rounds,
        startedAt: s.startedAt,
        seed: s.seed,
        log: [],
        standings: [
          {
            id: 'you', name: session?.user.name ?? 'You', rank: 1, score: r.score, bestStreak: r.bestStreak,
            avgReactionMs: t.length ? Math.round(t.reduce((a, b) => a + b, 0) / t.length) : 0,
            fastestMs: t.length ? Math.min(...t) : 0, wrong: r.wrong,
          },
        ],
      })
      .then(() => setSaved('saved'))
      .catch(() => setSaved('failed'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.phase, s]);

  const score = s.phase === 'over' ? opts.record(s).score : 0;
  const newBest = best !== null && s.phase === 'over' && score > best && best > 0;

  const again = () => {
    if (score > (best ?? 0)) setBest(score);
    game.current = opts.create(Date.now());
    done.current = false;
    setSaved('idle');
    refresh();
  };

  return { s, now, count, saved, best, newBest, again, refresh };
}

export function LeaveButton({ onExit }: { onExit(): void }) {
  return (
    <button className="iconbtn" onClick={onExit} aria-label="Leave game" title="Leave game">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
    </button>
  );
}

export function Countdown({ count }: { count: number | null }) {
  if (count === null) return null;
  return (
    <div className="countdown" aria-live="assertive">
      <span key={count}>{count}</span>
    </div>
  );
}

export function SideResults(props: {
  name: string;
  deck: DeckId;
  mono: boolean;
  heading: string;
  score: number;
  /** what follows the big number, as a sentence */
  line: ReactNode;
  best: number | null;
  newBest: boolean;
  saved: 'idle' | 'saved' | 'failed';
  onAgain(): void;
  onExit(): void;
}) {
  const { best, newBest } = props;
  return (
    <div className="results" role="dialog" aria-label="Results">
      <div className="results-inner">
        <p className="muted" style={{ margin: 0 }}>{props.name}, {DECKS[props.deck].name} deck{props.mono ? ', greyscale' : ''}</p>
        <h1 style={{ marginTop: 6 }}>{newBest ? 'A new best' : props.heading}</h1>
        <div style={{ margin: '22px 0' }}>
          <div className="bigscore">{props.score}</div>
          <p className="lede" style={{ marginTop: 6 }}>
            {props.line}
            {best !== null && !newBest && best > 0 ? ` Your best is ${best}.` : ''}
          </p>
        </div>
        {props.saved === 'failed' && <p className="error-text">Couldn’t save this game. Check your connection.</p>}
        <div className="row" style={{ marginTop: 18 }}>
          <button className="btn btn-primary" onClick={props.onAgain} autoFocus>
            Play again
          </button>
          <button className="btn btn-ghost" onClick={props.onExit}>
            Change settings
          </button>
          <GameHubLink />
        </div>
      </div>
    </div>
  );
}
