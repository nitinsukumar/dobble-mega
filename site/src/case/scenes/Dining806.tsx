import { Hot } from './index.tsx';

/**
 * Joseph's photo, 8:06 pm: the dining room from the pantry door, looking north.
 * Seven chairs (Dev's carved one at the far end, three each side), seven places,
 * an eighth place with no chair at the near-right corner, a maroon shawl with a
 * gold peacock border over the near-right chair, the clock between two grilled
 * windows, candles lit, and the waiter's tray and sleeve at the bottom edge.
 */

const FAR = { y: 128, l: 166, r: 234 };
const NEAR = { y: 272, l: 92, r: 308 };
const edge = (side: 'l' | 'r', t: number) => ({
  x: FAR[side] + (NEAR[side] - FAR[side]) * t,
  y: FAR.y + (NEAR.y - FAR.y) * t,
  s: 0.55 + 0.6 * t,
});

function Chair({ x, y, s, side }: { x: number; y: number; s: number; side: 'l' | 'r' }) {
  const dir = side === 'l' ? -1 : 1;
  const bx = x + dir * 16 * s;
  return (
    <g>
      <rect x={bx - 4 * s} y={y - 34 * s} width={8 * s} height={46 * s} rx={2 * s} fill="#3a2a1f" />
      <rect x={bx - 5 * s} y={y - 38 * s} width={10 * s} height={8 * s} rx={3 * s} fill="#4a3627" />
      <rect x={Math.min(bx, x) - 2 * s} y={y + 6 * s} width={Math.abs(bx - x) + 6 * s} height={5 * s} fill="#2f2219" />
    </g>
  );
}

function Plate({ x, y, s, card = true }: { x: number; y: number; s: number; card?: boolean }) {
  return (
    <g>
      <ellipse cx={x} cy={y} rx={13 * s} ry={6 * s} fill="#ffffff" stroke="#c9c3b3" strokeWidth={0.8} />
      <ellipse cx={x} cy={y} rx={8 * s} ry={3.6 * s} fill="none" stroke="#d9d2bf" strokeWidth={0.6} />
      <rect x={x + 15 * s} y={y - 6 * s} width={1.6 * s} height={11 * s} fill="#b8b2a3" />
      <rect x={x - 17 * s} y={y - 6 * s} width={1.6 * s} height={11 * s} fill="#b8b2a3" />
      <path d={`M${x + 9 * s} ${y - 13 * s} h${5 * s} l-${1 * s} ${7 * s} h-${3 * s}Z`} fill="#dfe8ea" opacity={0.85} />
      {card && <path d={`M${x - 5 * s} ${y - 7 * s} l${5 * s} -${4 * s} l${5 * s} ${4 * s}Z`} fill="#f7f4ea" stroke="#cfc8b6" strokeWidth={0.5} />}
    </g>
  );
}

export function Dining806() {
  const W = [0.2, 0.5, 0.82].map((t) => edge('l', t));
  const E = [0.2, 0.5, 0.82].map((t) => edge('r', t));
  const e1 = E[2]!;
  return (
    <svg viewBox="0 0 400 300" role="img" aria-label="The dining table at 8:06 pm">
      <defs>
        <radialGradient id="d806-glow" cx="50%" cy="58%" r="60%">
          <stop offset="0" stopColor="#ffd98a" stopOpacity="0.35" />
          <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="d806-glass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0d1a22" />
          <stop offset="1" stopColor="#1b2f38" />
        </linearGradient>
      </defs>
      {/* wall and floor */}
      <rect width="400" height="124" fill="#6d6352" />
      <rect y="120" width="400" height="180" fill="#3f3226" />
      <path d="M0 120 H400" stroke="#2c241b" strokeWidth="3" />

      {/* windows with grilles, dry glass */}
      <Hot id="windows">
        {[70, 270].map((x) => (
          <g key={x}>
            <rect x={x - 12} y={14} width={14} height={92} fill="#2f4a3a" />
            <rect x={x + 60} y={14} width={14} height={92} fill="#2f4a3a" />
            <rect x={x} y={18} width={60} height={84} fill="url(#d806-glass)" stroke="#e6dfcd" strokeWidth={3} />
            {[12, 24, 36, 48].map((dx) => (
              <line key={dx} x1={x + dx} y1={18} x2={x + dx} y2={102} stroke="#1a1a1a" strokeWidth={1.6} />
            ))}
            <line x1={x} y1={60} x2={x + 60} y2={60} stroke="#1a1a1a" strokeWidth={1.6} />
            <path d={`M${x + 6} ${26} l14 -4`} stroke="#5f7b86" strokeWidth={1} opacity={0.6} />
          </g>
        ))}
      </Hot>

      {/* clock at 8:06 */}
      <Hot id="clock" area={{ x: 176, y: 22, w: 48, h: 48 }}>
        <circle cx={200} cy={46} r={19} fill="#efe9da" stroke="#3a2a1f" strokeWidth={3} />
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i * Math.PI) / 6;
          return <line key={i} x1={200 + 15 * Math.sin(a)} y1={46 - 15 * Math.cos(a)} x2={200 + 17 * Math.sin(a)} y2={46 - 17 * Math.cos(a)} stroke="#3a2a1f" strokeWidth={1.2} />;
        })}
        {/* hour hand at 8:06 (243 deg), minute hand at 6 min (36 deg) */}
        <line x1={200} y1={46} x2={200 + 9 * Math.sin((243 * Math.PI) / 180)} y2={46 - 9 * Math.cos((243 * Math.PI) / 180)} stroke="#1f1a15" strokeWidth={2.4} strokeLinecap="round" />
        <line x1={200} y1={46} x2={200 + 14 * Math.sin((36 * Math.PI) / 180)} y2={46 - 14 * Math.cos((36 * Math.PI) / 180)} stroke="#1f1a15" strokeWidth={1.6} strokeLinecap="round" />
        <circle cx={200} cy={46} r={1.6} fill="#1f1a15" />
      </Hot>

      {/* chairs: Dev's carved chair at the far end, three down each side */}
      <Hot id="chairs" area={{ x: 60, y: 92, w: 280, h: 30 }}>
        <g>
          <path d="M186 128 V96 q14 -16 28 0 V128Z" fill="#4a3627" stroke="#2c1f16" strokeWidth={1.5} />
          <path d="M192 104 q8 -8 16 0" fill="none" stroke="#7a5a3e" strokeWidth={1.4} />
        </g>
        {W.map((p, i) => <Chair key={`w${i}`} {...p} side="l" />)}
        {E.slice(0, 2).map((p, i) => <Chair key={`e${i}`} {...p} side="r" />)}
      </Hot>

      {/* the table */}
      <path d={`M${FAR.l} ${FAR.y} H${FAR.r} L${NEAR.r} ${NEAR.y} H${NEAR.l}Z`} fill="#f1eee4" stroke="#d6cfbd" strokeWidth={1.2} />
      <path d={`M${NEAR.l} ${NEAR.y} H${NEAR.r} v6 H${NEAR.l}Z`} fill="#ddd7c6" />
      <rect width="400" height="300" fill="url(#d806-glow)" pointerEvents="none" />

      {/* seven places */}
      <Plate x={200} y={136} s={0.55} />
      {W.map((p, i) => <Plate key={`pw${i}`} x={p.x + 22 * p.s} y={p.y} s={p.s} />)}
      {E.map((p, i) => <Plate key={`pe${i}`} x={p.x - 22 * p.s} y={p.y} s={p.s} />)}

      {/* candles */}
      <Hot id="candles" area={{ x: 180, y: 150, w: 44, h: 62 }}>
        {[
          { x: 192, y: 196, h: 26 },
          { x: 208, y: 168, h: 22 },
        ].map((c, i) => (
          <g key={i}>
            <ellipse cx={c.x} cy={c.y} rx={6} ry={2.4} fill="#a88a4a" />
            <rect x={c.x - 2} y={c.y - c.h} width={4} height={c.h} fill="#f6f1e3" />
            <path d={`M${c.x} ${c.y - c.h - 9} q3.5 5 0 8 q-3.5 -3 0 -8Z`} fill="#ffc65a" />
            <circle cx={c.x} cy={c.y - c.h - 4} r={7} fill="#ffd98a" opacity={0.25} />
          </g>
        ))}
      </Hot>

      {/* the near-right chair, with the shawl over it */}
      <Hot id="shawl" area={{ x: e1.x + 4, y: e1.y - 46, w: 40, h: 64 }}>
        <Chair {...e1} side="r" />
        <path
          d={`M${e1.x + 10} ${e1.y - 40} q10 -6 22 0 l3 34 q-4 10 -12 6 q-6 8 -14 0 q-6 -4 -4 -12Z`}
          fill="#6e1f2e"
          stroke="#4b1420"
          strokeWidth={0.8}
        />
        <path d={`M${e1.x + 8} ${e1.y - 12} q6 8 14 0 q6 6 12 -2`} fill="none" stroke="#d7a93a" strokeWidth={2.2} />
        {[0, 1, 2, 3].map((k) => (
          <circle key={k} cx={e1.x + 12 + k * 6} cy={e1.y - 9 + (k % 2) * 2} r={1.1} fill="#f0cf6a" />
        ))}
      </Hot>

      {/* the eighth place: no chair, card flat on the plate */}
      <Hot id="eighth" area={{ x: 236, y: 246, w: 54, h: 32 }}>
        <Plate x={262} y={262} s={1.05} card={false} />
        <g transform="rotate(-6 262 262)">
          <rect x={250} y={257} width={24} height={9} fill="#fbf8ee" stroke="#cfc8b6" strokeWidth={0.6} />
          <text x={262} y={264} textAnchor="middle" fontFamily="Kalam, cursive" fontSize={6.4} fill="#2147a8">
            Leela
          </text>
        </g>
      </Hot>

      {/* the waiter's tray and sleeve at the bottom edge */}
      <Hot id="tray" area={{ x: 0, y: 262, w: 190, h: 38 }}>
        <path d="M-10 300 L40 262 L70 270 L30 300Z" fill="#14171a" />
        <path d="M18 286 q18 -14 40 -10 l-8 14 q-18 0 -30 8Z" fill="#f7f6f2" stroke="#d9d6cc" strokeWidth={0.8} />
        <ellipse cx={120} cy={298} rx={92} ry={22} fill="#b9c0c4" stroke="#8d969b" strokeWidth={2} />
        <ellipse cx={120} cy={298} rx={80} ry={16} fill="#cfd5d8" />
        {[
          [92, 292],
          [116, 288],
          [140, 292],
          [104, 300],
          [130, 300],
          [154, 297],
        ].map(([x, y], i) => (
          <ellipse key={i} cx={x} cy={y} rx={9} ry={5} fill="#a0612f" stroke="#7a451f" strokeWidth={0.8} />
        ))}
      </Hot>
    </svg>
  );
}
