import { useEffect, useRef } from 'react';
import type { Card } from '../../../shared/case.ts';
import { CardView } from './CardView.tsx';
import { Text } from './Text.tsx';

/** What the game says back when the player taps something. */
export interface Pop {
  tone?: 'ok' | 'no' | 'neutral';
  /** a small heading, e.g. the question asked or "Hint 2" */
  title?: string;
  /** the reply itself */
  text?: string;
  /** evidence shown in full */
  cards?: string[];
  /** what just went into the notebook */
  added?: string[];
  /** what to do next, e.g. "Now tap the record it agrees with." */
  after?: string;
}

/** The reply to a tap, over the page so it can't be missed. Closing it never undoes anything. */
export function Popup({ pop, card, onClose }: { pop: Pop; card(id: string): Card; onClose(): void }) {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ok.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  const tone = pop.tone ?? 'neutral';
  return (
    <div className="cc-pop-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`cc-pop ${tone}`} role="dialog" aria-modal="true" aria-label={pop.title ?? 'What you found'}>
        <div className="cc-pop-body">
          {pop.title && <h3 className="cc-pop-title">{pop.title}</h3>}
          {pop.text && (
            <div className="cc-pop-text">
              <Text text={pop.text} block />
            </div>
          )}
          {pop.cards?.map((id) => <CardView key={id} card={card(id)} />)}
          {pop.added && pop.added.length > 0 && (
            <div className="cc-pop-added">
              <span>Added to notebook</span>
              <ul>
                {pop.added.map((a) => (
                  <li key={a}>
                    <Text text={a} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {pop.after && <p className="cc-pop-after">{pop.after}</p>}
        </div>
        <div className="cc-pop-foot">
          <button ref={ok} className="btn btn-primary" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
