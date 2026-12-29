import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { COLOURS, DEEP, canMove, hue, isHome, topRun, type Cols, type Move } from '../../../shared/stack/game.ts';
import { sounds } from './sound.ts';

/** One mark per colour, so the coins can be told apart without seeing colour. */
const MARKS = [
  'M20 29C12 23 10 18 12.5 14.5S18.5 12.5 20 16C21.5 12.5 25 11 27.5 14.5S28 23 20 29Z', // heart
  'M20 10.5 22.7 17 29.5 17.4 24.3 21.8 26 28.5 20 24.8 14 28.5 15.7 21.8 10.5 17.4 17.3 17Z', // star
  'M12 28C11 17 17 11 29 11C29 23 23 29 12 28Z', // leaf
  'M20 9.5C24.5 16 27 19.5 27 23A7 7 0 0 1 13 23C13 19.5 15.5 16 20 9.5Z', // drop
  'M20 10 28.5 20 20 30 11.5 20Z', // diamond
  'M20 11 29.5 27.5H10.5Z', // triangle
  'M24.5 11.5A9.5 9.5 0 1 0 29 24.5 8 8 0 0 1 24.5 11.5Z', // moon
];
const Mark = ({ c }: { c: number }) => <path d={MARKS[c]} />;

type Pointer = globalThis.PointerEvent;

interface Props {
  cols: Cols;
  colours: number;
  /** what the board is called aloud */
  label: string;
  onMove?(from: number, to: number): void;
  /** a coin was put somewhere it can't go */
  onRefuse?(): void;
  disabled?: boolean;
  /** drawn upside down, for the player across the table */
  flip?: boolean;
  hint?: Move | null;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const describe = (cols: Cols, i: number, colours: number) => {
  const name = i < colours ? `${cap(COLOURS[i])} column` : `Spare column ${i - colours + 1}`;
  if (isHome(cols, i)) return `${name}: done`;
  return `${name}: ${cols[i].length ? [...cols[i]].reverse().map((c) => COLOURS[hue(c)]).join(', ') : 'empty'}`;
};

/** Tap a column to lift its top coins and tap another to put them down, or drag them across. */
export function Board({ cols, colours, label, onMove, onRefuse, disabled = false, flip = false, hint }: Props) {
  const [held, setHeld] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [wrong, setWrong] = useState<{ lane: number; n: number } | null>(null);
  const tray = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: number; x: number; y: number; fresh: boolean } | null>(null);
  /** when a finger or mouse last did something, so the click that follows isn't taken for the keyboard */
  const touched = useRef(-1e9);

  // Undo, a new board or a reconnect can move the coins from under a held pile.
  useEffect(() => {
    setHeld(null);
    setDragging(false);
    press.current = null;
  }, [cols, disabled]);

  const lift = (i: number) => {
    if (!cols[i].length || isHome(cols, i)) return false;
    setHeld(i);
    sounds.lift();
    return true;
  };
  const put = (from: number, to: number, orLift: boolean) => {
    const n = canMove(cols, from, to);
    if (n) {
      setHeld(null);
      sounds.drop(n, cols[to].length);
      return onMove?.(from, to);
    }
    setWrong({ lane: to, n: (wrong?.n ?? 0) + 1 });
    sounds.no();
    onRefuse?.();
    if (!orLift || !lift(to)) setHeld(null);
  };
  /** A tap, or Enter on the keyboard. True when it lifted something. */
  const tap = (i: number): boolean => {
    if (held === null) return lift(i);
    if (held !== i) put(held, i, true);
    return false;
  };

  const down = (i: number, e: PointerEvent) => {
    touched.current = performance.now();
    if (disabled || press.current || e.button > 0) return;
    const again = held === i;
    const lifted = tap(i);
    if (lifted || again) press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, fresh: lifted };
  };
  const slide = (e: Pointer) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    if (!dragging && Math.hypot(dx, dy) < 8) return;
    if (!dragging) setDragging(true);
    tray.current?.style.setProperty('--dx', `${flip ? -dx : dx}px`);
    tray.current?.style.setProperty('--dy', `${flip ? -dy : dy}px`);
  };
  const up = (e: Pointer) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    touched.current = performance.now();
    press.current = null;
    setDragging(false);
    const lane = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-lane]');
    const to = lane && tray.current?.contains(lane) ? Number(lane.dataset.lane) : null;
    if (held === null) return;
    if (to === held) {
      if (!p.fresh && !dragging) setHeld(null);
    } else if (to !== null) put(held, to, false);
    else if (dragging) setHeld(null);
  };
  const cancel = (e: Pointer) => {
    if (press.current?.id !== e.pointerId) return;
    press.current = null;
    setDragging(false);
    setHeld(null);
  };

  // On the window, so a drag that wanders off the board still ends.
  const on = useRef({ slide, up, cancel });
  on.current = { slide, up, cancel };
  useEffect(() => {
    const move = (e: Pointer) => on.current.slide(e);
    const end = (e: Pointer) => on.current.up(e);
    const stop = (e: Pointer) => on.current.cancel(e);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', stop);
    };
  }, []);

  const lifted = held === null ? 0 : topRun(cols[held]);
  // Coins keep their place in the page, so moving one slides it instead of redrawing it.
  const coins = cols.flatMap((col, x) => col.map((id, y) => ({ id, x, y, up: x === held && y >= col.length - lifted, nth: col.length - 1 - y }))).sort((a, b) => a.id - b.id);

  return (
    <div
      className={`cs-tray${dragging ? ' cs-dragging' : ''}`}
      ref={tray}
      role="group"
      aria-label={label}
      style={{ '--lanes': cols.length } as CSSProperties}
    >
      <div className="cs-lanes">
        {cols.map((_, i) => (
          <button
            key={i}
            type="button"
            data-lane={i}
            className={`cs-lane${i < colours ? ` cs-c${i}` : ' cs-spare'}${isHome(cols, i) ? ' cs-home' : ''}${held === i ? ' cs-from' : ''}${hint?.[0] === i ? ' cs-hint-from' : ''}${hint?.[1] === i ? ' cs-hint-to' : ''}`}
            aria-label={describe(cols, i, colours)}
            aria-pressed={held === i}
            aria-disabled={disabled || undefined}
            onPointerDown={(e) => {
              // Let the finger leave this column: touch would otherwise hold on to it.
              if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
              down(i, e);
            }}
            onClick={() => {
              if (performance.now() - touched.current > 400 && !disabled) tap(i);
            }}
          >
            <span key={wrong?.lane === i ? wrong.n : 0} className={wrong?.lane === i ? 'cs-well cs-wrong' : 'cs-well'} />
            <span className="cs-foot">
              {i < colours && (
                <svg viewBox="8 8 24 24" aria-hidden="true">{isHome(cols, i) ? <path className="cs-tick" d="m12 20 6 6 11-12" /> : <Mark c={i} />}</svg>
              )}
            </span>
          </button>
        ))}
      </div>
      <div className="cs-coins" aria-hidden="true">
        {coins.map(({ id, x, y, up: isUp, nth }) => (
          <span
            key={id}
            className={`cs-coin cs-c${hue(id)}${isUp ? ' cs-up' : ''}`}
            style={{ '--x': x, '--y': DEEP - 1 - y, '--nth': nth } as CSSProperties}
          >
            <svg viewBox="0 0 40 40">
              <circle cx="20" cy="20" r="19" />
              <circle className="cs-ring" cx="20" cy="20" r="14.5" />
              <Mark c={hue(id)} />
            </svg>
          </span>
        ))}
      </div>
    </div>
  );
}
