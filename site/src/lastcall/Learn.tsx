import { useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { boardAt, checkWord } from '../../../shared/lastcall.ts';
import type { Ack } from '../../../shared/lastcall-match.ts';
import { getPack } from './content.ts';
import { PlaySurface, type Lock } from './PlaySurface.tsx';
import { useViewport } from './useViewport.ts';

/** An untimed two-beat rehearsal. Its words and state never touch scored runs or storage. */
const STREAM = 'HSTAREDXXXXXXXXXXXX';

const EXAMPLES: Record<string, string> = {
  STAR: 'STAR is 4 letters: 4 points.',
  RASH: 'RASH is 4 letters, plus 2 for using the leaving H: 6 points.',
  TRASH: 'TRASH is 5 letters, plus 2 for the leaving H: 7 points.',
};

function explain(board: string, word: string, points: number) {
  if (board === 'HSTAR' && EXAMPLES[word]) return EXAMPLES[word];
  const bonus = points > word.length;
  return `${word} is ${word.length} letters${bonus ? `, plus 2 for using the leaving ${board[0]}` : ''}: ${points} points.`;
}

export function LearnPage() {
  useViewport();
  const [, go] = useLocation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [beat, setBeat] = useState(0);
  const [started, setStarted] = useState(false);
  const [locks, setLocks] = useState<(Lock | null)[]>([null, null]);
  const used = useRef(new Set<string>());
  const lock = locks[beat];
  const board = boardAt(STREAM, beat);

  function submit(text: string, b: number): Ack {
    if (locks[b]) return { attemptId: 'learn', beat: b, ok: false, error: 'locked' };
    const r = checkWord(boardAt(STREAM, b), text, used.current, getPack().words);
    if (!r.ok) return { attemptId: 'learn', beat: b, ok: false, error: r.error };
    used.current.add(r.word);
    setLocks((l) => l.map((x, i) => (i === b ? { word: r.word, points: r.points } : x)));
    return { attemptId: 'learn', beat: b, ok: true, word: r.word, points: r.points };
  }

  let card: ReactNode;
  if (!started) {
    card = (
      <div className="lc-card lc-learn">
        <p className="lc-start-title">How to play</p>
        <p>Five letters sit on the rail. Every 4 seconds the left one leaves and the small one on the right slides in.</p>
        <p>Make one word of 3 to 5 letters from the rail each time. No clock in this practice.</p>
        <button
          type="button"
          className="lc-btn lc-btn-main"
          onClick={() => {
            inputRef.current?.focus({ preventScroll: true });
            setStarted(true);
          }}
        >
          Try it
        </button>
        <button type="button" className="lc-btn lc-btn-quiet" onClick={() => go('/')}>
          Skip
        </button>
      </div>
    );
  } else if (!lock) {
    card = (
      <div className="lc-card lc-learn lc-learn-tip">
        <p>{beat === 0 ? 'Make a word from H S T A R. Try STAR, RASH or TRASH, or any word you see.' : 'The H slid off and E came in. Try STARE for 7: it uses the leaving S.'}</p>
        <button type="button" className="lc-linkbtn" onClick={() => go('/')}>
          Skip
        </button>
      </div>
    );
  } else {
    const missed = beat === 1 && lock.word !== 'STARE' ? ' STARE would have scored 7.' : beat === 0 ? ' STAR earns 4, RASH 6 and TRASH 7.' : '';
    card = (
      <div className="lc-card lc-learn lc-learn-tip">
        <p>
          <b>{explain(board, lock.word, lock.points)}</b>
          {missed}
        </p>
        {beat === 0 ? (
          <p>The letter on the left is leaving. Words that use it score 2 more. Watch the small next letter to plan ahead.</p>
        ) : (
          <p>In a real run the letters move on their own every 4 seconds, 15 times. Words can’t be repeated within a run.</p>
        )}
        {beat === 0 ? (
          <button
            type="button"
            className="lc-btn lc-btn-main"
            onClick={() => {
              inputRef.current?.focus({ preventScroll: true });
              setBeat(1);
            }}
          >
            Next letter
          </button>
        ) : (
          <>
            <Link href="/practice/easy" className="lc-btn lc-btn-main">
              Play an Easy run
            </Link>
            <Link href="/" className="lc-btn lc-btn-quiet">
              Last Call menu
            </Link>
          </>
        )}
      </div>
    );
  }

  return (
    <PlaySurface
      stream={STREAM}
      beat={beat}
      playing={started}
      countdown={null}
      inBeat={0}
      untimed
      inputRef={inputRef}
      canGrace={() => false}
      lockOf={(b) => locks[b] ?? null}
      onDraft={() => {}}
      onSubmit={submit}
      top={
        <div className="lc-bar">
          <Link href="/" className="lc-back" aria-label="Leave the tutorial">
            ✕
          </Link>
          <div className="lc-bar-mid">
            <span className="lc-bar-title">How to play</span>
          </div>
          <div className="lc-score">{locks.reduce((s, l) => s + (l?.points ?? 0), 0)}</div>
        </div>
      }
      below={card}
    />
  );
}
