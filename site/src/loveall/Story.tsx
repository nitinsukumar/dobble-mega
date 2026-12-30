import { useEffect, useRef, useState } from 'react';
import type { Character } from '../../../shared/loveall/people.ts';
import type { Line } from '../../../shared/loveall/story.ts';

/** One line at a time, with whoever is speaking standing over it. Tap to go on. */
export function Story({ lines, title, you, faces, onDone }: { lines: Line[]; title: string; you: Character; faces: Record<string, string>; onDone: () => void }) {
  const [at, setAt] = useState(0);
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => next.current?.focus({ preventScroll: true }), [at]);
  const line = lines[at];
  const who = line.who === 'you' ? you.name : line.who;
  const mine = line.who === 'you';
  return (
    <section className={`la-story${mine ? ' la-mine' : ''}${who ? '' : ' la-told'}`} aria-label="Story">
      <header>
        <p>{title}</p>
        <button className="la-quit" onClick={onDone}>Skip</button>
      </header>
      {who ? faces[who] && <img key={who + at} src={faces[who]} alt="" /> : <span className="la-sunball" aria-hidden="true" />}
      <div className="la-speech" aria-live="polite">
        {who && <h2>{who}</h2>}
        <p>{line.text}</p>
        <button ref={next} className="la-go" onClick={() => (at + 1 < lines.length ? setAt(at + 1) : onDone())}>{at + 1 < lines.length ? 'Next' : 'Continue'}</button>
      </div>
    </section>
  );
}
