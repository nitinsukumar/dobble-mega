import { useEffect, useState } from 'react';

const SCREENS: { title: string; text: string }[] = [
  { title: 'Read the file', text: 'Each chapter starts with what the police believe. Read it the way a detective would: slowly, and without trusting it.' },
  { title: 'Tap what doesn’t sit right', text: 'Words with an amber underline, details in a picture, people’s answers and pieces of evidence can all be tapped. What you learn opens in a card in front of you.' },
  { title: 'Your Notebook keeps everything', text: 'Every fact and piece of evidence you find goes into the Notebook at the top right. The number on it goes up each time; tap it to look back.' },
  { title: 'Stuck?', text: 'Hint gives you a nudge and costs a little of the chapter’s rating. Skip shows you the answer and costs a bit more. Tap ? at the top to see this again.' },
];
export const GUIDE_KEY = 'cc.guide.seen';

/** How to play, in four short screens. */
export function Guide({ onClose }: { onClose(): void }) {
  const [i, setI] = useState(0);
  const last = i === SCREENS.length - 1;
  const close = () => {
    try {
      localStorage.setItem(GUIDE_KEY, '1');
    } catch {
      /* private mode: show again next time */
    }
    onClose();
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const s = SCREENS[i]!;
  return (
    <div className="cc-pop-back">
      <div className="cc-pop cc-guide" role="dialog" aria-modal="true" aria-labelledby="cc-guide-title">
        <div className="cc-pop-body">
          <p className="cc-guide-step">How to play · {i + 1} of {SCREENS.length}</p>
          <h3 id="cc-guide-title" className="cc-pop-title">{s.title}</h3>
          <p className="cc-pop-text">{s.text}</p>
          <div className="cc-guide-dots" aria-hidden="true">
            {SCREENS.map((_, k) => <i key={k} className={k === i ? 'on' : ''} />)}
          </div>
        </div>
        <div className="cc-pop-foot">
          {i > 0 && (
            <button className="btn btn-ghost" onClick={() => setI(i - 1)}>
              Back
            </button>
          )}
          <button className="btn btn-primary" autoFocus onClick={() => (last ? close() : setI(i + 1))}>
            {last ? 'Start playing' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
