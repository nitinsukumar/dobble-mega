import type { CSSProperties, ReactNode } from 'react';

interface Props {
  clues: string[];
  /** the number in the film-leader circle, and what it means aloud */
  count: number;
  countLabel: string;
  /** share of the clock used, 0 to 1; leave out when there is no clock */
  used?: number;
  /** asks for another clue, when there is one to ask for */
  onMore?(): void;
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

/** The cinema screen: a film-leader countdown, the clues so far, and four titles. */
export function Screen({ clues, count, countLabel, used, onMore, id, options, answer, picked, disabled, onPick, verdict }: Props) {
  return (
    <>
      <section className="bp-screen" aria-label="Clues">
        <div className="bp-leader">
          {answer ? (
            <div className="bp-verdict" role="status">{verdict}</div>
          ) : (
            <div className="bp-count" role="img" aria-label={countLabel}>
              {used !== undefined && <i style={{ '--sweep': `${used * 360}deg` } as CSSProperties} />}
              <b className={count > 99 ? 'bp-long' : undefined}>{count}</b>
            </div>
          )}
        </div>
        <ol className="bp-clues" aria-live="polite">
          {clues.map((c, i) => (
            <li key={`${id}-${i}`} className={i === clues.length - 1 ? 'bp-now' : undefined}>{c}</li>
          ))}
        </ol>
        {onMore && <button className="bp-more" onClick={onMore}>Another clue</button>}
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
