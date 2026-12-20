import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { PuzzleScreen } from './PuzzleScreen.tsx';
import { findPuzzle, usePack } from './pack.ts';
import { recordSolve, setTutorialDone } from './progress.ts';
import { Loading } from './Loading.tsx';
import { reportPlay } from '../activity.ts';

/**
 * The opening: the original tower, played twice. A quick full slide rings E then G; the very
 * same tower, slid evenly over about a second, rings G on the way out and E coming back.
 */
const STEPS = [
  { id: 'E001', intro: 'Slide right, lift, and let it swing.', coach: 'Quick and all the way: slide to the right end in about half a second, then let go.' },
  { id: 'M001', intro: 'Same tower. Now reverse it: G on the way out, E coming back.', coach: 'All the way right again, but slower and even: take about a second, then let go and wait for the swing back.' },
];

export function LearnPage({ onDone }: { onDone?: () => void }) {
  const pack = usePack();
  const [step, setStep] = useState(0);
  const [tries, setTries] = useState(0);
  const [, go] = useLocation();
  if (!pack) return <Loading />;
  const s = STEPS[step];
  const finish = () => {
    setTutorialDone();
    if (onDone) onDone();
    else go('/towers');
  };
  return (
    <PuzzleScreen
      key={s.id}
      puzzle={findPuzzle(pack, s.id)!}
      heading={<><b>Bellwether</b><span>Lesson {step + 1} of 2</span></>}
      intro={s.intro}
      coach={tries >= 2 ? s.coach : undefined}
      hints={false}
      onSolved={(r) => {
        recordSolve(s.id, r);
        reportPlay({ game: 'bellwether', mode: 'learn', label: `Lesson ${step + 1}`, score: r.attempts, result: 'solved' });
      }}
      events={{ attempt: (n) => setTries(n) }}
      solvedActions={() =>
        step === 0 ? (
          <button type="button" className="bw-btn bw-primary" onClick={() => { setTries(0); setStep(1); }}>Now reverse it</button>
        ) : (
          <>
            <button type="button" className="bw-btn bw-primary" onClick={finish}>Play the collection</button>
            <Link href="/storm" className="bw-btn" onClick={setTutorialDone}>Storm Towers</Link>
          </>
        )
      }
      replaceOnBack={!!onDone}
    />
  );
}
