import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { sfx } from '../../../web/src/sound.ts';
import { msLeft } from './duelModel.ts';

/**
 * Milliseconds to a server deadline, re-read ten times a second from the server clock at receipt.
 * `total` is what was left when this deadline first showed up, so the ring knows how full it started.
 */
export function useDeadline(deadline: number | null, serverNow: number, receivedAt: number): { ms: number | null; total: number } {
  const [ms, setMs] = useState<number | null>(() => (deadline === null ? null : msLeft(deadline, serverNow, receivedAt, performance.now())));
  const total = useRef({ deadline, ms: ms ?? 0 });
  if (total.current.deadline !== deadline) total.current = { deadline, ms: deadline === null ? 0 : Math.max(0, msLeft(deadline, serverNow, receivedAt, performance.now())) };
  useEffect(() => {
    if (deadline === null) return setMs(null);
    const read = () => setMs(Math.max(0, msLeft(deadline, serverNow, receivedAt, performance.now())));
    read();
    const id = window.setInterval(read, 100);
    return () => clearInterval(id);
  }, [deadline, serverNow, receivedAt]);
  return { ms, total: total.current.ms };
}

/** One tick per whole second for the last five, a higher one on the last. */
export function useTicks(ms: number | null, on: boolean) {
  const last = useRef(99);
  useEffect(() => {
    if (!on || ms === null) return;
    const s = Math.ceil(ms / 1000);
    if (s !== last.current && s >= 1 && s <= 5) sfx.count(s === 1);
    last.current = s;
  }, [ms, on]);
}

const R = 26;
const C = 2 * Math.PI * R;

export interface ClockProps {
  deadline: number | null;
  serverNow: number;
  receivedAt: number;
}

/**
 * The ring timer: drains as time goes, turns warm red under 10 s and pulses for the last 5.
 * It owns the 10 Hz clock, so the screen around it (and the board) never re-renders on a tick.
 */
export function Ring({ deadline, serverNow, receivedAt, phaseMs, label, ticks }: ClockProps & { phaseMs: number | null; label: string; ticks: boolean }) {
  const { ms, total: seen } = useDeadline(deadline, serverNow, receivedAt);
  useTicks(ms, ticks);
  if (ms === null) return null;
  // The phase's own length, so a ring rejoined mid-phase starts part drained; else what was left when it first showed.
  const total = phaseMs ?? seen;
  const secs = Math.ceil(ms / 1000);
  const frac = total > 0 ? Math.min(1, ms / total) : 0;
  const cls = `pl-ring${ms < 10_000 ? ' hot' : ''}${ms < 5_000 && ms > 0 ? ' tick' : ''}`;
  return (
    <div className={cls} role="timer" aria-label={`${label}: ${secs} seconds left`}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className="pl-ring-track" cx="32" cy="32" r={R} />
        <circle className="pl-ring-arc" cx="32" cy="32" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - frac)} transform="rotate(-90 32 32)" />
      </svg>
      <span key={ms < 5_000 ? secs : 'rest'} className="pl-ring-num" aria-hidden="true">
        {secs}
      </span>
    </div>
  );
}

/** The 3-2-1 over the board until proving opens. */
export function Countdown({ startsAt, serverNow, receivedAt, caption }: { startsAt: number; serverNow: number; receivedAt: number; caption: string }) {
  const { ms } = useDeadline(startsAt, serverNow, receivedAt);
  const n = ms === null ? 0 : Math.ceil(ms / 1000);
  const heard = useRef(0);
  useEffect(() => {
    if (n >= 1 && n <= 3 && n !== heard.current) {
      heard.current = n;
      sfx.count(n === 1);
    }
  }, [n]);
  if (n < 1 || n > 3) return null;
  return (
    <div className="pl-overlay" aria-hidden="true">
      <p className="pl-overlay-sub">{caption}</p>
      <b key={n} className="pl-count-n">
        {n}
      </b>
    </div>
  );
}

/** "Next round in 3…" */
export function NextIn({ deadline, serverNow, receivedAt, last }: ClockProps & { last: boolean }) {
  const { ms } = useDeadline(deadline, serverNow, receivedAt);
  return (
    <p className="pl-next" role="status">
      {ms === null ? '' : last ? `Final result in ${Math.ceil(ms / 1000)}…` : `Next round in ${Math.ceil(ms / 1000)}…`}
    </p>
  );
}

/** The bid limit as pips that empty with each swap. */
export function Pips({ limit, used }: { limit: number; used: number }) {
  return (
    <div className="pl-pips" role="img" aria-label={`${Math.max(0, limit - used)} of ${limit} swaps left`}>
      {Array.from({ length: limit }, (_, i) => (
        <span key={i} className={`pl-pip${i < used ? ' gone' : ''}`} />
      ))}
    </div>
  );
}

/** A bid card that flips from its back to the number. */
export function BidCard({ who, value, flipped, mine, delay = 0 }: { who: string; value: number | null; flipped: boolean; mine?: boolean; delay?: number }) {
  return (
    <div className={`pl-bidcard${flipped ? ' flipped' : ''}${mine ? ' mine' : ''}`} style={{ '--d': `${delay}ms` } as CSSProperties}>
      <div className="pl-bidcard-in">
        <div className="pl-bidcard-back" aria-hidden="true">
          ?
        </div>
        <div className="pl-bidcard-front">
          <b>{value ?? '\u2013'}</b>
          <small>{value === null ? 'no bid' : value === 1 ? 'swap' : 'swaps'}</small>
        </div>
      </div>
      <span className="pl-bidcard-who">{who}</span>
    </div>
  );
}
