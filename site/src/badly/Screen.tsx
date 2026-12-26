import type { ReactNode } from 'react';

interface Props {
  clues: string[];
  /** what a right answer is worth now */
  worth: number;
  step: number;
  /** ms into this clue when it appeared, so the sweep starts in the right place */
  into?: number;
  /** changes with every question */
  id: string | number;
  options: string[];
  /** set once the question is over */
  answer: { title: string; year: number } | null;
  /** the title you picked, right or not */
  picked: string | null;
  disabled: boolean;
  onPick(title: string): void;
  /** shown on the screen in place of the countdown once the question is over */
  verdict: ReactNode;
}

/** The cinema screen: a film-leader countdown (3, 2, 1 is also the points on offer), the clues so far, and four titles. */
export function Screen({ clues, worth, step, into = 0, id, options, answer, picked, disabled, onPick, verdict }: Props) {
  return (
    <>
      <section className="bp-screen" aria-label="Clues">
        <div className="bp-leader">
          {answer ? (
            <div className="bp-verdict" role="status">{verdict}</div>
          ) : (
            <div className="bp-count" role="img" aria-label={`Worth ${worth} now`}>
              <i key={`${id}-${clues.length}`} style={{ animationDuration: `${step}ms`, animationDelay: `${-into}ms` }} />
              <b>{worth}</b>
            </div>
          )}
        </div>
        <ol className="bp-clues" aria-live="polite">
          {clues.map((c, i) => (
            <li key={`${id}-${i}`} className={i === clues.length - 1 ? 'bp-now' : undefined}>{c}</li>
          ))}
        </ol>
      </section>
      <div className="bp-options" role="group" aria-label="Which film is it?">
        {options.map((o) => {
          const state = answer ? (o === answer.title ? 'right' : o === picked ? 'wrong' : 'dim') : o === picked ? 'picked' : '';
          return (
            <button key={`${id}-${o}`} className={state ? `bp-${state}` : undefined} aria-disabled={disabled || undefined} onClick={() => !disabled && onPick(o)}>
              <span>{o}</span>
              {state === 'right' && <small>{answer!.year}</small>}
              {state === 'wrong' && <small>Your guess</small>}
            </button>
          );
        })}
      </div>
    </>
  );
}
