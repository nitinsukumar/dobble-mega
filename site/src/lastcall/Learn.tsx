import { useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { BEAT_MS, boardAt, checkWord } from '../../../shared/lastcall.ts';
import type { Ack } from '../../../shared/lastcall-match.ts';
import { getPack } from './content.ts';
import { PlaySurface } from './PlaySurface.tsx';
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
  const [played, setPlayed] = useState<{ word: string; points: number }[][]>([[], []]);
  const used = useRef(new Set<string>());
  const last = played[beat].at(-1);
  const board = boardAt(STREAM, beat);

  function submit(text: string, b: number): Ack {
    const r = checkWord(boardAt(STREAM, b), text, used.current, getPack().words);
    if (!r.ok) return { attemptId: 'learn', beat: b, ok: false, error: r.error };
    used.current.add(r.word);
    setPlayed((boards) => boards.map((list, i) => i === b ? [...list, { word: r.word, points: r.points }] : list));
    return { attemptId: 'learn', beat: b, ok: true, word: r.word, points: r.points };
  }

  let card: ReactNode;
  if (!started) {
    card = (
      <div className="lc-card lc-learn">
        <p className="lc-start-title">How to play</p>
        <p>Five letters sit on the rail. Every {BEAT_MS / 1000} seconds the left one leaves and the small one on the right slides in.</p>
        <p>Make as many 3- to 5-letter words as you can from each board. Take your time in this rehearsal.</p>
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
  } else if (!last) {
    card = (
      <div className="lc-card lc-learn lc-learn-tip">
        <p>{beat === 0 ? 'Make a word from H S T A R. Try STAR, RASH or TRASH, or any word you see.' : 'The H slid off and E came in. Try STARE for 7: it uses the leaving S.'}</p>
        <button type="button" className="lc-linkbtn" onClick={() => go('/')}>
          Skip
        </button>
      </div>
    );
  } else {
    card = (
      <div className="lc-card lc-learn lc-learn-tip">
        <p>
          <b>{explain(board, last.word, last.points)}</b>
        </p>
        {beat === 0 ? (
          <p>Try another word on this board, or advance. Each word that uses the leaving letter scores 2 extra points.</p>
        ) : (
          <p>Try another word here too. In a timed run each board stays for {BEAT_MS / 1000} seconds, and each word counts once per run.</p>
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
          <div className="lc-score">{played.flat().reduce((s, word) => s + word.points, 0)}</div>
        </div>
      }
      below={card}
    />
  );
}
