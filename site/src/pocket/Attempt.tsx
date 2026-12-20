import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { sfx } from '../../../web/src/sound.ts';
import { pl, prefetchBoard, type BoardView, type PathEntry } from './api.ts';
import { LEVEL } from './Path.tsx';
import { requestHint } from './hint.ts';
import { PlayView } from './Play.tsx';
import { Result, type RevealState } from './Result.tsx';
import { appStorage, writeSave, type Opened } from './save.ts';
import { loadProgress, nextUnsolved, recordFinish, recordPar, saveProgress, tally } from './progress.ts';
import { usePocketGame } from './useGame.ts';
import { reportPlay } from '../activity.ts';

const WIN_BEAT_MS = 900;

type Ask = null | 'hint' | 'restart';

interface RunProps {
  opened: Opened;
  /** the whole path, in order: for the board's number and for what comes next */
  path: PathEntry[];
  onAgain(): void;
}

/** Plays one attempt at a board: saves after every legal move, owns the hint, and shows the result after the win beat. */
function Run({ opened, path, onAgain }: RunProps) {
  const { board, lexicon } = opened;
  const store = appStorage();
  const g = usePocketGame(board, lexicon, opened.taps);
  const startedWon = useRef(g.won).current;

  const [assisted, setAssisted] = useState(opened.assisted);
  const [practice, setPractice] = useState(opened.practice);
  const [ask, setAsk] = useState<Ask>(null);
  const [menu, setMenu] = useState(false);
  const [hint, setHint] = useState<{ used: boolean; row: number | null; at: string; text: string }>({ used: false, row: null, at: '', text: '' });
  const [showResult, setShowResult] = useState(false);
  const [reveal, setReveal] = useState<RevealState>({ status: 'loading' });
  const [progress, setProgress] = useState(() => loadProgress(store));
  const [newBest, setNewBest] = useState(false);
  const [firstSolve, setFirstSolve] = useState(false);
  const finishedAt = useRef(opened.finishedAt ?? 0);
  const timer = useRef(0);
  const tapsKey = JSON.stringify(g.taps);
  const stateKey = g.state.join('|');

  const persist = () =>
    writeSave(store, {
      schema: 2, version: board.version, id: board.id, date: board.date ?? '', taps: g.taps, assisted, practice,
      ...(finishedAt.current ? { finishedAt: finishedAt.current } : {}),
    });

  const fetchReveal = (taps = g.taps) => {
    setReveal({ status: 'loading' });
    pl.reveal({ id: board.id, version: board.version, taps })
      .then((data) => {
        setReveal({ status: 'ok', data });
        // Par is known only now: keep it so the path can mark a perfect board.
        const cur = loadProgress(store);
        const next = recordPar(cur, board.id, data.par);
        if (next !== cur) {
          saveProgress(store, next);
          setProgress(next);
        }
      })
      .catch(() => setReveal({ status: 'offline' }));
  };

  // The win beat: rows bounce and the pocket letters burst, then the result lands.
  useEffect(() => {
    if (!g.won) return;
    if (!finishedAt.current) {
      finishedAt.current = Date.now();
      persist();
      const cur = loadProgress(store);
      const next = recordFinish(cur, { id: board.id, swaps: g.moves.length, assisted, at: finishedAt.current });
      if (next !== cur) saveProgress(store, next);
      setProgress(next);
      setFirstSolve(!cur.solved[board.id]);
      setNewBest(next.bestUnassisted[board.id] !== cur.bestUnassisted[board.id]);
      if (!startedWon) reportPlay({ game: 'pocket', mode: 'path', label: `Puzzle ${board.n ?? board.id}`.slice(0, 60), score: g.moves.length, result: 'solved' });
    }
    fetchReveal();
    timer.current = window.setTimeout(() => {
      setShowResult(true);
      if (!startedWon) sfx.win();
    }, startedWon ? 0 : WIN_BEAT_MS);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.won]);

  // Save after every legal move, undo and restart. Declared after the win effect so a winning move saves its finish time.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    persist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tapsKey, assisted, practice]);

  const undo = () => {
    if (g.moves.length === 0 || g.won) return;
    g.undo();
    setAssisted(true);
  };

  const restart = () => {
    setAsk(null);
    setMenu(false);
    if (g.moves.length === 0) return;
    g.reset();
    setPractice(true);
    setHint({ used: false, row: null, at: '', text: '' });
  };

  const runHint = async () => {
    setAsk(null);
    setHint({ used: true, row: null, at: '', text: 'Looking…' });
    try {
      const r = await requestHint(g.state, lexicon, board.fit);
      if (r.kind === 'row') {
        setAssisted(true); // only a row actually marked counts as help
        setHint({ used: true, row: r.row, at: stateKey, text: `Try row ${r.row + 1}.` });
      } else setHint({ used: true, row: null, at: '', text: 'No hint needed' });
    } catch {
      setHint({ used: true, row: null, at: '', text: "Couldn't work out a hint here." });
    }
  };

  const hintRow = hint.row !== null && hint.at === stateKey && !g.won ? hint.row : null;
  const hintText = g.won ? '' : hint.row !== null && hint.at !== stateKey ? '' : hint.text;
  const here = path.find((e) => e.id === board.id);
  const level = board.difficulty ?? here?.difficulty;
  const number = here?.n ?? board.n;
  // What the result offers: the next unsolved board after this one, warmed up as soon as the win is known.
  const next = g.won ? nextUnsolved(path, progress, board.id) : null;
  const nextId = next?.id;
  useEffect(() => {
    if (nextId) prefetchBoard(nextId);
  }, [nextId]);
  const section = level ? tally(path, progress, level) : null;
  const total = tally(path, progress);

  const meta = (
    <div className="pl-meta">
      {level && (
        <span className={`pl-chip ${level}`}>
          {number !== undefined ? `#${number} · ` : ''}
          {LEVEL[level]}
        </span>
      )}
      {practice && <span className="pl-chip practice">Practice</span>}
    </div>
  );

  const tools = () => (
    <>
      <div className="pl-tools">
        <span className="pl-count" aria-live="off">
          Swaps <b>{g.moves.length}</b>
        </span>
        <button type="button" className="pl-link" onClick={() => setAsk('hint')} disabled={g.won || hint.used || ask !== null}>
          Hint
        </button>
        <button type="button" className="pl-link" onClick={undo} disabled={g.moves.length === 0 || g.won}>
          Undo
        </button>
        <button type="button" className="pl-link pl-more" aria-label="More" aria-expanded={menu} onClick={() => setMenu((m) => !m)} disabled={g.won}>
          …
        </button>
      </div>
      {menu && !g.won && (
        <div className="pl-menu" role="group" aria-label="Game menu">
          <button type="button" className="pl-link" onClick={() => (g.moves.length ? setAsk('restart') : restart())} disabled={g.moves.length === 0}>
            Restart
          </button>
          <Link href="/help" className="pl-link">
            Help
          </Link>
        </div>
      )}
      {ask === 'hint' && (
        <div className="pl-confirm" role="alertdialog" aria-label="Confirm hint">
          <p>Mark a row that helps? This marks the result as assisted.</p>
          <button type="button" className="pl-btn primary" onClick={runHint}>
            Mark a row
          </button>
          <button type="button" className="pl-btn" onClick={() => setAsk(null)}>
            Cancel
          </button>
        </div>
      )}
      {ask === 'restart' && (
        <div className="pl-confirm" role="alertdialog" aria-label="Confirm restart">
          <p>Restart this board? The new attempt is practice and won't count.</p>
          <button type="button" className="pl-btn primary" onClick={restart}>
            Restart
          </button>
          <button type="button" className="pl-btn" onClick={() => setAsk(null)}>
            Cancel
          </button>
        </div>
      )}
    </>
  );

  return (
    <PlayView
      g={g}
      board={board}
      lexicon={lexicon}
      meta={meta}
      tools={tools}
      hintRow={() => hintRow}
      above={() => (
        <>
          {opened.notice && g.moves.length === 0 && <p className="pl-prompt quiet">{opened.notice}</p>}
          {hintText && (
            <p key={hintText} className="pl-prompt quiet" role="status">
              {hintText}
            </p>
          )}
        </>
      )}
      below={() =>
        showResult && (
          <Result
            board={board}
            swaps={g.moves.length}
            assisted={assisted}
            practice={practice}
            rows={[g.state[0], g.state[1], g.state[2]]}
            pockets={[board.pocket, ...g.moves.map((m) => m.out)]}
            reveal={reveal}
            best={progress.bestUnassisted[board.id] ?? null}
            newBest={newBest}
            next={next}
            celebrate={
              firstSolve && total.total > 0 && total.solved === total.total
                ? `All ${total.total} solved!`
                : firstSolve && section && level && section.solved === section.total
                  ? `${LEVEL[level]} complete!`
                  : null
            }
            onRetry={() => fetchReveal()}
            onAgain={onAgain}
          />
        )
      }
    />
  );
}

export interface AttemptProps {
  opened: Opened;
  path: PathEntry[];
}

/** Wraps Run so "Play again" can start a fresh practice attempt from the original board. */
export function Attempt({ opened, path }: AttemptProps) {
  const [run, setRun] = useState({ n: 0, opened });
  const again = () => {
    const b: BoardView = run.opened.board;
    const fresh: Opened = { ...run.opened, taps: [], assisted: false, practice: true, finishedAt: undefined, notice: undefined };
    writeSave(appStorage(), { schema: 2, version: b.version, id: b.id, date: b.date ?? '', taps: [], assisted: false, practice: true });
    setRun((r) => ({ n: r.n + 1, opened: fresh }));
    window.scrollTo?.({ top: 0 });
  };
  // Keyed by board id, version and run: a new board, or a replay, is a new game.
  return <Run key={`${opened.board.id}:${opened.board.version}:${run.n}`} opened={run.opened} path={path} onAgain={again} />;
}
