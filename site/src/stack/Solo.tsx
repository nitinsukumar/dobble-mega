import { useEffect, useMemo, useRef, useState } from 'react';
import { LEVEL, homes, isSorted, isStuck, move, numbered, replay, solve, type Level, type Move } from '../../../shared/stack/game.ts';
import { reportPlay } from '../activity.ts';
import { Board } from './Board.tsx';
import { sounds } from './sound.ts';
import { loadDone, loadLog, saveDone, saveLog } from './store.ts';

export function Solo({ level, onQuit }: { level: Level; onQuit(): void }) {
  const [n, setN] = useState(() => loadDone(level) + 1);
  const [log, setLog] = useState<Move[]>(() => loadLog(level, n));
  const [hint, setHint] = useState<Move | null>(null);
  const [note, setNote] = useState('');
  const next = useRef<HTMLButtonElement>(null);
  const { colours, name } = LEVEL[level];
  const deal = useMemo(() => numbered(level, n), [level, n]);
  const cols = useMemo(() => replay(deal.cols, log), [deal, log]);
  const done = isSorted(cols);
  const stuck = !done && isStuck(cols);

  const change = (l: Move[]) => {
    setLog(l);
    setHint(null);
    setNote('');
    saveLog(level, n, l);
  };
  const play = (from: number, to: number) => {
    const after = move(cols, from, to);
    const l: Move[] = [...log, [from, to]];
    change(l);
    if (isSorted(after)) {
      sounds.win();
      // Playing a board again doesn't count twice.
      if (n > loadDone(level)) {
        saveDone(level, n);
        reportPlay({ game: 'stack', mode: 'solo', label: `${name} ${n}`, score: l.length, result: 'solved' });
      }
      saveLog(level, n, []);
    } else if (homes(after) > homes(cols)) sounds.home();
  };
  const ask = () => {
    const way = solve(cols, colours, 400);
    setHint(way?.[0] ?? null);
    setNote(way ? '' : 'I can’t see a way from here. Undo a few moves and try again.');
  };
  const open = (board: number) => {
    setN(board);
    setLog([]);
    setHint(null);
    setNote('');
  };

  useEffect(() => {
    if (done) next.current?.focus({ preventScroll: true });
  }, [done]);

  const over = log.length - deal.par;
  return (
    <main className="cs-play">
      <div className="cs-bar">
        <button className="cs-quiet" onClick={onQuit}>Back</button>
        <h1>{name} {n}</h1>
        <p className="cs-moves" aria-label={`${log.length} moves, target ${deal.par}`}>{log.length}<small>Target {deal.par}</small></p>
      </div>
      <div className="cs-middle">
        <Board key={n} cols={cols} colours={colours} label={`${name} board ${n}`} onMove={play} onRefuse={() => setNote('Coins go on their own colour, or in an empty column.')} disabled={done} hint={hint} />
        <p className="cs-say" role="status">
          {done ? '' : stuck ? 'No moves left. Undo, or start again.' : note || (hint ? 'Try the glowing coins.' : log.length === 0 ? 'Tap a column to lift its top coins, then tap where they go.' : '')}
        </p>
      </div>
      {done ? (
        <div className="cs-done" role="status">
          <h2>{over <= 0 ? 'Perfect!' : 'Sorted!'}</h2>
          <p>{over <= 0 ? `${log.length} moves. I don’t know a shorter way.` : `${log.length} moves, ${over} more than the target.`}</p>
          <button className="cs-go" ref={next} onClick={() => open(n + 1)}>Next board</button>
          <button className="cs-second" onClick={() => open(n)}>{over <= 0 ? 'Play it again' : `Try for ${deal.par}`}</button>
        </div>
      ) : (
        <div className="cs-tools">
          <button className="cs-second" disabled={!log.length} onClick={() => change(log.slice(0, -1))}>Undo</button>
          <button className="cs-second" onClick={ask}>Hint</button>
          <button className="cs-second" disabled={!log.length} onClick={() => change([])}>Start again</button>
        </div>
      )}
    </main>
  );
}
