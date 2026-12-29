import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { COLOURS, canMove, hue, isDone, type Cols, type Move } from '../../../shared/stack/game.ts';
import type { Layout } from './hoops.ts';
import { Stage } from './stage.ts';
import { buzz, sounds } from './sound.ts';
import { loadShapes } from './store.ts';

type Pointer = globalThis.PointerEvent;

interface Props {
  cols: Cols;
  /** what the board is called aloud */
  label: string;
  onMove?(from: number, to: number): void;
  /** a hoop was sent somewhere it can't go */
  onRefuse?(): void;
  disabled?: boolean;
  /** drawn upside down, for the player across the table */
  flip?: boolean;
  /** makes no sound: someone else's board */
  quiet?: boolean;
  hint?: Move | null;
}

const describe = (cols: Cols, i: number) => {
  const what = cols[i].length ? [...cols[i]].reverse().map((c) => COLOURS[hue(c)]).join(', ') : 'empty';
  return `Post ${i + 1}: ${isDone(cols, i) ? `done, ${COLOURS[hue(cols[i][0])]}` : what}`;
};

/** Tap a post to lift its top hoop and tap another to send it there, or drag it across. */
export function Board({ cols, label, onMove, onRefuse, disabled = false, flip = false, quiet = false, hint = null }: Props) {
  const [held, setHeld] = useState<number | null>(null);
  const [lay, setLay] = useState<Layout | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const press = useRef<{ id: number; x: number; y: number; fresh: boolean; moved: boolean } | null>(null);
  /** when a finger or mouse last did something, so the click that follows isn't taken for the keyboard */
  const touched = useRef(-1e9);

  useEffect(() => {
    const el = box.current!;
    const s = new Stage(canvas.current!, {
      shapes: loadShapes(),
      ...(!quiet && {
        land: (level) => {
          sounds.land(level);
          buzz(7);
        },
        done: () => {
          sounds.home();
          buzz(25);
        },
      }),
    });
    stage.current = s;
    const fit = () => {
      const [w, h] = [el.clientWidth, el.clientHeight];
      if (w && h) setLay(s.resize(w, h, cols.length));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => {
      watch.disconnect();
      s.stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Undo, a new board or a reconnect can move the hoops from under a held one.
  useEffect(() => {
    setHeld(null);
    press.current = null;
  }, [cols, disabled]);
  useEffect(() => {
    stage.current?.set(cols, held !== null && cols[held].length ? held : null, hint);
  }, [cols, held, hint, lay]);

  const lift = (i: number) => {
    if (!cols[i].length || isDone(cols, i)) return false;
    setHeld(i);
    sounds.lift();
    buzz(4);
    return true;
  };
  const put = (from: number, to: number, orLift: boolean) => {
    if (canMove(cols, from, to)) {
      setHeld(null);
      sounds.send();
      return onMove?.(from, to);
    }
    sounds.no();
    onRefuse?.();
    if (!orLift || !lift(to)) setHeld(null);
    else stage.current?.refuse(to);
  };
  /** A tap, or Enter on the keyboard. True when it lifted something. */
  const tap = (i: number): boolean => {
    if (held === null) return lift(i);
    if (held !== i) put(held, i, true);
    return false;
  };

  /** Where a finger is on the board, whichever way up it is. */
  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return flip ? { x: r.right - e.clientX, y: r.bottom - e.clientY } : { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (i: number, e: PointerEvent) => {
    touched.current = performance.now();
    if (disabled || press.current || e.button > 0) return;
    const again = held === i;
    const lifted = tap(i);
    if (lifted || again) press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, fresh: lifted, moved: false };
  };
  const slide = (e: Pointer) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId || !lay) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 10) return;
    p.moved = true;
    const at = local(e);
    // Above the finger, so you can see it.
    stage.current?.pull({ x: at.x, y: at.y - lay.r * 0.9 });
  };
  const up = (e: Pointer) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    touched.current = performance.now();
    press.current = null;
    if (p.moved) stage.current?.pull(null);
    const at = local(e);
    const to = lay ? lay.spots.findIndex((s) => at.x >= s.left && at.x < s.left + s.w && at.y >= s.top && at.y < s.top + s.h) : -1;
    if (held === null) return;
    if (to === held || to < 0) {
      if (p.moved || !p.fresh) setHeld(null);
    } else put(held, to, false);
  };
  const cancel = (e: Pointer) => {
    if (press.current?.id !== e.pointerId) return;
    if (press.current.moved) stage.current?.pull(null);
    press.current = null;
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

  return (
    <div className="cs-board" ref={box} role="group" aria-label={label}>
      <canvas ref={canvas} aria-hidden="true" />
      {lay?.spots.map((s, i) => (
        <button
          key={i}
          type="button"
          className="cs-post"
          style={{ left: s.left, top: s.top, width: s.w, height: s.h }}
          aria-label={describe(cols, i)}
          aria-pressed={held === i}
          aria-disabled={disabled || undefined}
          data-hint={hint?.[0] === i ? 'from' : hint?.[1] === i ? 'to' : undefined}
          onPointerDown={(e) => {
            // Let the finger leave this post: touch would otherwise hold on to it.
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
            down(i, e);
          }}
          onClick={() => {
            if (performance.now() - touched.current > 400 && !disabled) tap(i);
          }}
        />
      ))}
    </div>
  );
}
