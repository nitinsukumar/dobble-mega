import { useEffect, useState } from 'react';
import { LEVEL, LEVELS, type Level } from '../../../shared/stack/game.ts';
import { sounds } from './sound.ts';

export function Levels({ value, onChange }: { value: Level; onChange(l: Level): void }) {
  return (
    <fieldset className="cs-levels">
      <legend>Level</legend>
      {LEVELS.map((l) => (
        <label key={l}>
          <input type="radio" name="level" checked={value === l} onChange={() => onChange(l)} />
          <span>{LEVEL[l].name}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** Counts 3, 2, 1 to a moment on the page's clock, then 0. */
export function useCountdown(until: number): number {
  const left = () => Math.max(0, Math.ceil((until - performance.now()) / 1000 - 0.05));
  const [n, setN] = useState(left);
  useEffect(() => {
    setN(left());
    if (left() === 0) return;
    const t = setInterval(() => setN(left()), 60);
    return () => clearInterval(t);
  }, [until]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (n > 0) sounds.tick();
  }, [n]);
  return n;
}
