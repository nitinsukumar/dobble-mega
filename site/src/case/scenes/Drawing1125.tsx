import { Hot } from './index.tsx';

/**
 * Rhea's photo, 11:25 pm, posted to the group chat. Kabir asleep in an armchair
 * by the fire; Sameer standing by the fire in tan suede loafers; an empty
 * armchair; the card table by the French doors with Priya and Ishaan
 * and Rhea's empty chair, her cards face down; through the open double doors,
 * Joseph and Mala at the bar in the hall. Rain beyond the lamplit terrace.
 */

function Person({ x, y, s = 1, shirt, skin = '#8a5a3c', hair = '#1d1512', seated = false, children }: {
  x: number; y: number; s?: number; shirt: string; skin?: string; hair?: string; seated?: boolean; children?: React.ReactNode;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x={-11} y={-4} width={22} height={seated ? 26 : 44} rx={8} fill={shirt} />
      <circle cx={0} cy={-14} r={9} fill={skin} />
      <path d="M-9 -16 q9 -12 18 0 q-4 -5 -9 -5 q-5 0 -9 5Z" fill={hair} />
      {children}
    </g>
  );
}

export function Drawing1125() {
  return (
    <svg viewBox="0 0 400 300" role="img" aria-label="The drawing room at 11:25 pm">
      <defs>
        <linearGradient id="d1125-night" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b161b" />
          <stop offset="1" stopColor="#1a2c33" />
        </linearGradient>
        <radialGradient id="d1125-fire" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffb347" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ffb347" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="400" height="300" fill="#5b5446" />
      <rect y="196" width="400" height="104" fill="#3a2f25" />
      <rect x="10" y="214" width="250" height="72" rx="6" fill="#6b3b33" opacity="0.6" />

      {/* French doors to the lamplit terrace, rain beyond */}
      <Hot id="doors" area={{ x: 214, y: 30, w: 120, h: 120 }}>
        <rect x={220} y={34} width={108} height={162} fill="url(#d1125-night)" stroke="#e6dfcd" strokeWidth={4} />
        <line x1={274} y1={34} x2={274} y2={196} stroke="#e6dfcd" strokeWidth={3} />
        <circle cx={248} cy={56} r={5} fill="#ffd98a" />
        <circle cx={248} cy={56} r={18} fill="#ffd98a" opacity={0.18} />
        {Array.from({ length: 14 }, (_, i) => (
          <line key={i} x1={226 + i * 7.5} y1={40 + (i % 4) * 9} x2={222 + i * 7.5} y2={60 + (i % 4) * 9} stroke="#8fb3c0" strokeWidth={0.8} opacity={0.6} />
        ))}
      </Hot>

      {/* fireplace */}
      <rect x={28} y={110} width={92} height={90} fill="#2b2520" />
      <rect x={20} y={102} width={108} height={12} fill="#cfc6b3" />
      <rect x={44} y={150} width={60} height={50} fill="#130f0c" />
      <path d="M58 200 q8 -26 16 -6 q6 -22 14 -2 q6 -14 10 8Z" fill="#ff9d3a" />
      <circle cx={74} cy={178} r={50} fill="url(#d1125-fire)" />

      {/* card table by the doors: Priya, Ishaan, Rhea's empty chair with her cards face down */}
      <Hot id="cards" area={{ x: 216, y: 150, w: 150, h: 92 }}>
        <ellipse cx={290} cy={206} rx={52} ry={14} fill="#2f5a3e" stroke="#1d3a27" strokeWidth={2} />
        <rect x={286} y={210} width={8} height={36} fill="#2b2017" />
        <Person x={246} y={196} s={0.95} shirt="#191a1f" seated />
        <Person x={334} y={196} s={0.95} shirt="#3f6b45" skin="#9a6a48" seated />
        {[0, 1, 2].map((k) => (
          <rect key={k} x={262 + k * 6} y={200} width={8} height={11} rx={1} fill="#f2efe6" stroke="#999" strokeWidth={0.4} transform={`rotate(${-12 + k * 9} ${266 + k * 6} 205)`} />
        ))}
      </Hot>
      <Hot id="cardChair" area={{ x: 270, y: 214, w: 48, h: 50 }}>
        <rect x={278} y={222} width={26} height={36} rx={4} fill="#4a3627" />
        {[0, 1, 2, 3].map((k) => (
          <rect key={k} x={282 + k * 3} y={212} width={9} height={12} rx={1} fill="#7b2230" stroke="#f2efe6" strokeWidth={0.8} />
        ))}
      </Hot>

      {/* Kabir asleep in the armchair by the fire */}
      <Hot id="kabir" area={{ x: 112, y: 150, w: 70, h: 84 }}>
        <rect x={116} y={168} width={62} height={56} rx={14} fill="#7a4a3a" />
        <rect x={112} y={160} width={18} height={60} rx={8} fill="#6a3e30" />
        <g transform="rotate(-18 150 186)">
          <Person x={148} y={190} shirt="#3c5a8a" seated />
        </g>
        <text x={168} y={160} fontFamily="Kalam, cursive" fontSize={11} fill="#efe9da">
          z z
        </text>
      </Hot>

      {/* Sameer by the fire with a glass, in tan suede loafers */}
      <Hot id="sameer" area={{ x: 120, y: 96, w: 40, h: 92 }}>
        <Person x={140} y={128} shirt="#2b2d33" skin="#7a5236">
          <rect x={10} y={8} width={6} height={9} rx={1} fill="#e9d9a8" opacity={0.9} />
        </Person>
        <rect x={132} y={168} width={6} height={18} fill="#1f2024" />
        <rect x={142} y={168} width={6} height={18} fill="#1f2024" />
      </Hot>
      <Hot id="shoes" area={{ x: 122, y: 180, w: 38, h: 16 }}>
        <ellipse cx={134} cy={188} rx={7} ry={3.4} fill="#c49a64" />
        <ellipse cx={147} cy={188} rx={7} ry={3.4} fill="#c49a64" />
      </Hot>

      {/* an empty armchair */}
      <Hot id="armchair" area={{ x: 180, y: 204, w: 66, h: 66 }}>
        <rect x={186} y={214} width={56} height={50} rx={14} fill="#7a4a3a" />
        <rect x={232} y={208} width={16} height={56} rx={8} fill="#6a3e30" />
        <rect x={198} y={220} width={20} height={14} rx={4} fill="#c8a66a" />
        <rect x={206} y={236} width={16} height={9} rx={2} fill="#bfe3c5" opacity={0.9} />
      </Hot>

      {/* through the open double doors: the hall, Joseph and Mala at the bar */}
      <Hot id="bar" area={{ x: 334, y: 92, w: 66, h: 120 }}>
        <rect x={340} y={98} width={60} height={112} fill="#8a7f69" />
        <rect x={336} y={94} width={6} height={118} fill="#e6dfcd" />
        <rect x={350} y={172} width={46} height={10} fill="#5a4330" />
        {[0, 1, 2, 3].map((k) => (
          <rect key={k} x={354 + k * 9} y={158} width={5} height={14} rx={1.5} fill={['#3d6b4f', '#8a3b2b', '#c9a24a', '#2f4a6b'][k]} />
        ))}
        <Person x={364} y={140} s={0.7} shirt="#121417" skin="#8a5a3c">
          <rect x={-14} y={6} width={8} height={14} fill="#f7f6f2" />
        </Person>
        <Person x={386} y={146} s={0.7} shirt="#c4612e" skin="#7a4d33" seated />
      </Hot>
    </svg>
  );
}
