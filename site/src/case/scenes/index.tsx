import { createContext, useContext, type ReactNode } from 'react';
import type { Hotspot } from '../../../../shared/case.ts';
import { Dining806 } from './Dining806.tsx';
import { Drawing1125 } from './Drawing1125.tsx';
import { FloorPlan } from './FloorPlan.tsx';
import { SeatingPlan } from './SeatingPlan.tsx';

interface HotCtx {
  interactive: boolean;
  hot: string[];
  picked?: string | null;
  good: string[];
  onHot?(id: string): void;
  labels?: Record<string, Hotspot>;
}
const Ctx = createContext<HotCtx>({ interactive: false, hot: [], good: [] });

/**
 * A tappable part of a drawn scene. Outside a puzzle it's just drawing.
 * `area` is an invisible, larger hit box so small details are easy to tap.
 */
export function Hot({ id, children, area }: { id: string; children: ReactNode; area?: { x: number; y: number; w: number; h: number } }) {
  const c = useContext(Ctx);
  if (!c.interactive || !c.hot.includes(id)) return <g>{children}</g>;
  const label = c.labels?.[id]?.label ?? id;
  return (
    <g
      className={`hot ${c.picked === id ? 'picked' : ''} ${c.good.includes(id) ? 'good' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={() => c.onHot?.(id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          c.onHot?.(id);
        }
      }}
    >
      {children}
      {area && <rect className="hot-area" x={area.x} y={area.y} width={area.w} height={area.h} rx={6} />}
    </g>
  );
}

const SCENES: Record<string, { draw: () => ReactNode; alt: string; ratio: string }> = {
  'dining-806': { draw: Dining806, alt: 'Photo of the dining table at 8:06 pm', ratio: '4 / 3' },
  'drawing-1125': { draw: Drawing1125, alt: 'Photo of the drawing room at 11:25 pm', ratio: '4 / 3' },
  floorplan: { draw: FloorPlan, alt: 'Floor plan of Silverpine House', ratio: '8 / 5' },
  'seating-plan': { draw: SeatingPlan, alt: 'Dev’s handwritten seating plan', ratio: '4 / 3' },
};

export function Scene({ id, interactive = false, hot = [], picked, good = [], onHot, labels }: { id: string } & Partial<HotCtx>) {
  const s = SCENES[id];
  if (!s) return <div className="cc-scene-missing">[{id}]</div>;
  return (
    <Ctx.Provider value={{ interactive, hot, picked, good, onHot, labels }}>
      <figure className={`cc-art ${interactive ? 'interactive' : ''}`} style={{ aspectRatio: s.ratio }}>
        <s.draw />
        <figcaption className="sr-only">{s.alt}</figcaption>
      </figure>
    </Ctx.Provider>
  );
}
