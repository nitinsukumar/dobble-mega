import { useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { chooseSlideDirection, decoyBell, recipeInputs, ticksForMs } from '../../../shared/bellwether.ts';
import { STORM_TOWERS } from '../../../shared/bellwether-storm.ts';
import { GameHubLink } from '../GameHubLink.tsx';
import { PuzzleScreen } from './PuzzleScreen.tsx';
import { SoundButton } from './SoundButton.tsx';
import type { PuzzleRunner } from './runner.ts';
import { wake } from './sound.ts';
import { allMarks, markKey, recordSolve } from './progress.ts';
import { reportPlay } from '../activity.ts';

const groups = [
  { title: 'Timing', towers: STORM_TOWERS.filter((p) => !p.conditions.breeze && !p.conditions.gust && !decoyBell(p)) },
  { title: 'Wind', towers: STORM_TOWERS.filter((p) => (p.conditions.breeze || p.conditions.gust) && !decoyBell(p)) },
  { title: 'The quiet bell', towers: STORM_TOWERS.filter((p) => decoyBell(p)) },
];

export function StormCollection() {
  const marks = allMarks();
  return (
    <div className="bw-page bw-storm-page">
      <header className="bw-home-top">
        <Link href="/towers" className="bw-link">‹ Bellwether</Link>
        <GameHubLink />
        <SoundButton />
      </header>
      <h1>Storm Towers</h1>
      <p className="bw-lede">Hold the handle to start the pendulum, then slide and lift. Ring the four notes in order.</p>
      <aside className="bw-wind-guide">
        <p>The wind arrow shows which way the air pushes the ball. More bars mean a stronger push. In a gust, the arrow can flip while the ball is swinging.</p>
        <Link href="/storm/practice" className="bw-link">Try the wind</Link>
      </aside>
      {groups.map(({ title, towers }) => (
        <section key={title} className="bw-storm-group">
          <h2>{title}</h2>
          <ol className="bw-storm-list">
            {towers.map((puzzle) => {
              const mark = marks[markKey(puzzle.id)];
              const quiet = decoyBell(puzzle);
              const air = puzzle.conditions.gust ? 'Shifting wind' : puzzle.conditions.breeze ? 'Steady wind' : 'Still air';
              return (
                <li key={puzzle.id}>
                  <Link href={`/storm/${puzzle.id}`} className="bw-storm-tower">
                    <span className="bw-storm-number">{puzzle.id.slice(1).padStart(2, '0')}</span>
                    <span><b>{puzzle.title}</b><small>{chooseSlideDirection(puzzle) ? 'Slide either way' : air}{quiet && ` · Keep ${quiet} quiet`}</small></span>
                    {mark && <span className="bw-storm-mark" aria-label={mark.assisted ? 'Solved with a hint' : 'Solved'}>{mark.assisted ? '✓' : '★'}</span>}
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

const practiceTower = STORM_TOWERS[2];
const winds = [
  { label: 'Still air', breeze: 0, gust: 0 },
  { label: 'Steady wind', breeze: -100, gust: 0 },
  { label: 'Gusts', breeze: -60, gust: 210 },
];

export function WindPractice() {
  const [preset, setPreset] = useState(0);
  const runner = useRef<PuzzleRunner | null>(null);
  const puzzle = useMemo(() => {
    const { breeze, gust } = winds[preset];
    return { ...practiceTower, conditions: { ...practiceTower.conditions, breeze, gust } };
  }, [preset]);
  const replay = () => {
    wake();
    runner.current?.demonstrate(recipeInputs(puzzle, puzzle.solution), ticksForMs(puzzle.solution.waitMs));
  };
  return (
    <PuzzleScreen
      puzzle={puzzle}
      heading={<><b>Practice</b><span>Storm Towers</span></>}
      back="/storm"
      hints={false}
      onRunner={(current) => { runner.current = current; }}
      info={
        <div className="bw-info bw-wind-practice">
          <p>Try the same slide in different wind, or drag the handle yourself.</p>
          <div className="bw-row" role="group" aria-label="Wind conditions">
            {winds.map(({ label }, i) => (
              <button key={label} type="button" className="bw-btn" aria-pressed={i === preset} onClick={() => setPreset(i)}>{label}</button>
            ))}
          </div>
          <button type="button" className="bw-link" onClick={replay}>Replay the same slide</button>
        </div>
      }
    />
  );
}

export function StormPage({ id }: { id: string }) {
  const index = STORM_TOWERS.findIndex((puzzle) => puzzle.id === id.toUpperCase());
  const puzzle = STORM_TOWERS[index];
  if (!puzzle) return <StormCollection />;
  const next = STORM_TOWERS[index + 1];
  return (
    <PuzzleScreen
      key={puzzle.id}
      puzzle={puzzle}
      heading={<><b>{puzzle.title}</b><span>Tower {index + 1} of {STORM_TOWERS.length}</span></>}
      back="/storm"
      onSolved={(solve) => {
        recordSolve(puzzle.id, solve);
        reportPlay({ game: 'bellwether', mode: 'storm', label: puzzle.title.slice(0, 60), score: solve.attempts, result: 'solved' });
      }}
      solvedActions={(solve, replay) => (
        <>
          <button type="button" className="bw-btn" onClick={replay}>Replay</button>
          <Link href={next ? `/storm/${next.id}` : '/storm'} className="bw-btn bw-primary">
            {next ? 'Next tower' : 'All Storm Towers'}
          </Link>
          {solve.assisted && <span className="bw-muted small">Solved with a hint</span>}
        </>
      )}
    />
  );
}
