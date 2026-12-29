import { useEffect, useMemo, useState } from 'react';
import { randomSeed } from '../../../shared/rng.ts';
import { LEVEL, deal, homes, isSorted, isStuck, move, replay, type Cols, type Level, type Move } from '../../../shared/stack/game.ts';
import { reportPlay } from '../activity.ts';
import { Board } from './Board.tsx';
import { useCountdown } from './bits.tsx';
import { sounds } from './sound.ts';

/** Room for two across the table when the screen is taller than wide; side by side otherwise. */
function useTall() {
  const q = '(max-aspect-ratio: 1/1)';
  const [tall, setTall] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setTall(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return tall;
}

function Side({ start, level, who, flip, count, result, onWin }: {
  start: Cols;
  level: Level;
  who: string;
  flip: boolean;
  count: number;
  result: 'won' | 'lost' | null;
  onWin(): void;
}) {
  const [log, setLog] = useState<Move[]>([]);
  const cols = useMemo(() => replay(start, log), [start, log]);
  const { colours } = LEVEL[level];
  const play = (from: number, to: number) => {
    const after = move(cols, from, to);
    setLog([...log, [from, to]]);
    if (isSorted(after)) onWin();
    else if (homes(after) > homes(cols)) sounds.home();
  };
  return (
    <section className={`cs-side${flip ? ' cs-turned' : ''}${result ? ` cs-${result}` : ''}`} aria-label={who}>
      <Board cols={cols} colours={colours} label={`${who}, board`} onMove={play} disabled={count > 0 || !!result} flip={flip} />
      <div className="cs-side-foot">
        <p role="status">{result ? (result === 'won' ? 'You win!' : `Beaten with ${homes(cols)} of ${colours} home`) : isStuck(cols) ? 'No moves left. Undo.' : `${homes(cols)} of ${colours} home`}</p>
        <button className="cs-second" disabled={!log.length || !!result} onClick={() => setLog(log.slice(0, -1))}>Undo</button>
      </div>
      {count > 0 && <p className="cs-count" aria-hidden="true">{count}</p>}
    </section>
  );
}

/** Two players, one phone: the same board at each end, and the first to sort it wins. */
export function Table({ level, onQuit }: { level: Level; onQuit(): void }) {
  const tall = useTall();
  const fresh = () => ({ seed: randomSeed(), from: performance.now() + 3000 });
  const [race, setRace] = useState(fresh);
  const [wins, setWins] = useState<[number, number]>([0, 0]);
  const [winner, setWinner] = useState<number | null>(null);
  const start = useMemo(() => deal(level, race.seed).cols, [level, race.seed]);
  const count = useCountdown(race.from);

  const won = (i: number) => {
    if (winner !== null) return;
    sounds.win();
    setWinner(i);
    setWins(i ? [wins[0], wins[1] + 1] : [wins[0] + 1, wins[1]]);
    reportPlay({ game: 'stack', mode: 'together', label: LEVEL[level].name });
  };
  const side = (i: number, flip: boolean) => (
    <Side key={`${race.seed}-${i}`} start={start} level={level} who={`Player ${i + 1}`} flip={flip} count={count} result={winner === null ? null : winner === i ? 'won' : 'lost'} onWin={() => won(i)} />
  );
  return (
    <main className="cs-table">
      {side(1, tall)}
      <div className="cs-net">
        <button className="cs-quiet" onClick={onQuit}>Quit</button>
        {winner === null ? <p>{LEVEL[level].name}</p> : <button className="cs-go" onClick={() => { setWinner(null); setRace(fresh()); }}>Race again</button>}
        <p className="cs-tally" aria-label={`Player 1 has ${wins[0]} wins, player 2 has ${wins[1]}`}>
          <span className={tall ? 'cs-turned' : ''}>{wins[1]}</span><i>–</i><span>{wins[0]}</span>
        </p>
      </div>
      {side(0, false)}
    </main>
  );
}
