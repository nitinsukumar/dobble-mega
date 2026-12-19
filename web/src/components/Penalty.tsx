import { useEffect, useRef, useState } from 'react';

export interface PenaltyPoint { x: number; y: number }

export function penaltyPoint(target: Element): PenaltyPoint {
  const bounds = target.getBoundingClientRect();
  return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
}

export function usePenalty() {
  const [penalty, setPenalty] = useState<(PenaltyPoint & { clock: boolean }) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current); }, []);

  function showPenalty(point: PenaltyPoint, clock: boolean) {
    if (timer.current !== null) clearTimeout(timer.current);
    setPenalty({ ...point, clock });
    timer.current = setTimeout(() => setPenalty(null), 700);
  }

  return { penalty, showPenalty };
}

export function PenaltyPop({ point }: { point: PenaltyPoint | null }) {
  if (!point) return null;
  return <span className="penalty-pop" aria-hidden="true" style={{ left: point.x, top: point.y }}>−1s</span>;
}
