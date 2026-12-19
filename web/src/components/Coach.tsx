import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { api, type Coach as CoachData } from '../api.ts';
import { COACH_READY_ROUNDS, type Bucket, type SymbolScore } from '../../../shared/coach.ts';
import { SYMBOL_LABELS } from '../../../shared/symbols.ts';
import { DECKS, type DeckId } from '../../../shared/deck.ts';
import { ms } from '../ui.ts';

/** Diverging colours, validated for colour-blind separation on the lapis surface. */
const SLOWER = '#e07a2e';
const FASTER = '#4a9ff0';

const pct = (f: number) => `${Math.round(Math.abs(f) * 100)}%`;
const describe = (f: number) => (Math.abs(f) < 0.03 ? 'about usual' : f > 0 ? `${pct(f)} slower` : `${pct(f)} faster`);

function Glyph({ symbol, size = 34 }: { symbol: number; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flex: 'none' }}>
      <use href={`#g${symbol}`} />
    </svg>
  );
}

/** A bar from a centre line: right and orange for slower, left and blue for faster. */
function Diverge({ value, max = 0.6 }: { value: number; max?: number }) {
  const w = Math.min(1, Math.abs(value) / max) * 50;
  return (
    <div className="dvg" aria-hidden="true">
      <span className="dvg-axis" />
      <span
        className="dvg-bar"
        style={{
          width: `${Math.max(w, 1.5)}%`,
          background: value > 0 ? SLOWER : FASTER,
          left: value > 0 ? '50%' : `${50 - Math.max(w, 1.5)}%`,
          borderRadius: value > 0 ? '0 4px 4px 0' : '4px 0 0 4px',
        }}
      />
    </div>
  );
}

function SymbolRows({ items }: { items: SymbolScore[] }) {
  return (
    <ul className="coach-rows">
      {items.map((s) => (
        <li key={s.symbol} title={`${SYMBOL_LABELS[s.symbol]}: ${describe(s.slower)} than your usual, from ${s.n} matches (avg ${ms(s.avgMs)})`}>
          <Glyph symbol={s.symbol} />
          <div className="coach-label">
            <strong>{SYMBOL_LABELS[s.symbol]}</strong>
            <span className="muted small">
              {describe(s.slower)}, {s.n} matches
            </span>
          </div>
          <Diverge value={s.slower} />
        </li>
      ))}
    </ul>
  );
}

function BucketRows({ items }: { items: Bucket[] }) {
  return (
    <ul className="coach-rows">
      {items.map((b) => (
        <li key={b.key} title={`${b.label}: ${describe(b.slower)} than your usual, from ${b.n} matches`}>
          <div className="coach-label">
            <strong>{b.label}</strong>
            <span className="muted small">{b.n < 5 ? 'not enough yet' : describe(b.slower)}</span>
          </div>
          <Diverge value={b.n < 5 ? 0 : b.slower} max={0.3} />
        </li>
      ))}
    </ul>
  );
}

/** Last games, as speed against your usual. Up is faster. */
function Trend({ points }: { points: CoachData['trend'] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 3) return <p className="muted">Play a few more sprints or drills to see a trend.</p>;
  // Draw at roughly the size it shows, so labels stay readable on a phone.
  const narrow = typeof window !== 'undefined' && window.innerWidth < 600;
  const W = narrow ? 330 : 600;
  const H = narrow ? 150 : 160;
  const pad = { l: 46, r: 10, t: 14, b: 14 };
  const vals = points.map((p) => -p.slower);
  const lim = Math.max(0.15, ...vals.map(Math.abs)) * 1.15;
  const x = (i: number) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + ((lim - v) / (2 * lim)) * (H - pad.t - pad.b);
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const h = hover !== null ? { i: hover, v: vals[hover] } : null;
  return (
    <div className="trend">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your speed in recent games compared with your usual">
        {[lim * 0.66, 0, -lim * 0.66].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'trend-zero' : 'trend-grid'} />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="trend-tick">
              {v === 0 ? 'usual' : v > 0 ? `+${Math.round(v * 100)}%` : `−${Math.round(-v * 100)}%`}
            </text>
          </g>
        ))}
        <path d={d} className="trend-line" />
        {vals.map((v, i) => (
          <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 6 : 4} className="trend-dot" />
        ))}
        {/* generous hover targets, one per game */}
        {vals.map((_, i) => (
          <rect
            key={`h${i}`}
            x={x(i) - (W - pad.l - pad.r) / (points.length - 1) / 2}
            y={0}
            width={(W - pad.l - pad.r) / (points.length - 1)}
            height={H}
            fill="transparent"
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
          />
        ))}
        {h && <line x1={x(h.i)} x2={x(h.i)} y1={pad.t} y2={H - pad.b} className="trend-cross" />}
      </svg>
      <p className="muted small" style={{ margin: '4px 0 0' }}>
        {h
          ? `Game ${h.i + 1} of the last ${points.length}: ${describe(-h.v)} than your usual.`
          : `Your last ${points.length} sprints and drills. Higher is faster than your usual.`}
      </p>
    </div>
  );
}

export function Coach() {
  const [data, setData] = useState<CoachData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.coach().then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="error-text">{error}</p>;
  if (!data) return <p className="muted">Reading your games…</p>;

  const paces = (Object.keys(DECKS) as DeckId[]).filter((d) => data.pace[d]);

  if (!data.ready) {
    const have = data.currentSpeedRounds;
    return (
      <section className="panel stack">
        <h2>Your coach is warming up</h2>
        <p className="muted" style={{ margin: 0 }}>
          It learns from Sprint and Training matches: which symbols slow you down, and whether small symbols or ones near the rim
          catch you out. It has {have} of the {COACH_READY_ROUNDS} matches it needs.
        </p>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={COACH_READY_ROUNDS} aria-valuenow={have}>
          <span style={{ width: `${Math.min(100, (have / COACH_READY_ROUNDS) * 100)}%` }} />
        </div>
        <div className="row">
          <Link href="/solo?mode=sprint" className="btn btn-primary">
            Play a sprint
          </Link>
          <Link href="/solo?mode=training" className="btn btn-ghost">
            Start a drill
          </Link>
        </div>
      </section>
    );
  }

  // Lead with the single most useful thing to work on.
  const worstBucket = [...data.size, ...data.position].filter((b) => b.n >= 10).sort((a, b) => b.slower - a.slower)[0];
  const headline = data.weakest[0]
    ? `${SYMBOL_LABELS[data.weakest[0].symbol]} slows you down most: ${describe(data.weakest[0].slower)} than usual.`
    : 'No symbol stands out as a weak spot. Nicely even.';

  return (
    <div className="stack" style={{ gap: 22 }}>
      <section className="panel stack" style={{ gap: 10 }}>
        <h2>{headline}</h2>
        {worstBucket && worstBucket.slower > 0.05 && (
          <p className="muted" style={{ margin: 0 }}>
            You also lose time on {worstBucket.label.toLowerCase()}: {describe(worstBucket.slower)}.
          </p>
        )}
        {paces.length > 0 && (
          <p className="muted" style={{ margin: 0 }}>
            Your usual pace: {paces.map((d) => `${ms(data.pace[d]!)} on ${DECKS[d].name}`).join(', ')}.
          </p>
        )}
        <div className="row">
          <Link href="/solo?mode=training" className="btn btn-primary">
            Drill my weak symbols
          </Link>
        </div>
      </section>

      <div className="coach-grid">
        <section className="panel">
          <h3 style={{ marginBottom: 6 }}>Slowest for you</h3>
          {data.weakest.length ? <SymbolRows items={data.weakest} /> : <p className="muted">Nothing stands out yet.</p>}
        </section>
        <section className="panel">
          <h3 style={{ marginBottom: 6 }}>Quickest for you</h3>
          {data.strongest.length ? <SymbolRows items={data.strongest} /> : <p className="muted">Nothing stands out yet.</p>}
        </section>
        <section className="panel">
          <h3 style={{ marginBottom: 6 }}>By symbol size</h3>
          <BucketRows items={data.size} />
        </section>
        <section className="panel">
          <h3 style={{ marginBottom: 6 }}>By where it sits</h3>
          <BucketRows items={data.position} />
        </section>
      </div>

      {data.confusions.length > 0 && (
        <section className="panel">
          <h3 style={{ marginBottom: 10 }}>Mix-ups</h3>
          <ul className="coach-rows">
            {data.confusions.map((c) => (
              <li key={`${c.target}:${c.tapped}`}>
                <Glyph symbol={c.tapped} />
                <div className="coach-label">
                  <strong>
                    You tapped {SYMBOL_LABELS[c.tapped]} when it was {SYMBOL_LABELS[c.target]}
                  </strong>
                  <span className="muted small">{c.count} times</span>
                </div>
                <Glyph symbol={c.target} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <h3 style={{ marginBottom: 10 }}>Recent form</h3>
        <Trend points={data.trend} />
      </section>
    </div>
  );
}
