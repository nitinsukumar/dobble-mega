import { Hot } from './index.tsx';

/**
 * Silverpine House from above: lake to the north, front drive to the south.
 * West to east: Lake Room · dining room (pantry and kitchen below) · drawing
 * room (hall below) · corridor · study. Dotted lines are the two ways to the
 * study's French window from outside.
 */
export function FloorPlan() {
  const room = (x: number, y: number, w: number, h: number, label: string, sub?: string) => (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#f3f4ee" stroke="#1f2628" strokeWidth={2} />
      <text x={x + w / 2} y={y + h / 2 + (sub ? -3 : 4)} textAnchor="middle" className="plan-label">
        {label}
      </text>
      {sub && (
        <text x={x + w / 2} y={y + h / 2 + 10} textAnchor="middle" className="plan-sub">
          {sub}
        </text>
      )}
    </g>
  );
  // a gap in a wall, drawn as a short coloured bar
  const door = (x: number, y: number, w: number, h: number, kind: 'in' | 'glass' | 'out' = 'in') => (
    <rect x={x} y={y} width={w} height={h} fill={kind === 'in' ? '#f2b84b' : kind === 'glass' ? '#2a6fdb' : '#c9412f'} />
  );
  return (
    <svg viewBox="0 0 400 250" role="img" aria-label="Floor plan of Silverpine House">
      <rect width="400" height="250" fill="#dfe8d8" />
      <path d="M0 0 H400 V26 q-50 9 -100 0 q-50 -9 -100 0 q-50 9 -100 0 q-50 -9 -100 0Z" fill="#9fc0c4" />
      <text x={150} y={16} textAnchor="middle" className="plan-sub">
        Silverpine Lake (north)
      </text>
      <rect x={330} y={4} width={7} height={30} fill="#8a6a44" />
      <text x={341} y={16} className="plan-sub">
        jetty
      </text>
      <text x={6} y={128} className="plan-sub">
        west
      </text>
      <text x={6} y={138} className="plan-sub">
        lawn
      </text>
      <text x={357} y={200} className="plan-sub">
        east
      </text>
      <text x={357} y={210} className="plan-sub">
        lawn
      </text>
      <rect x={0} y={222} width={400} height={28} fill="#d4cdbb" />
      <text x={120} y={240} textAnchor="middle" className="plan-sub">
        front drive (south)
      </text>

      {/* the two routes from outside to the study window */}
      <path d="M44 150 H22 V232 H382 V108 H352" fill="none" stroke="#c9412f" strokeWidth={1.6} strokeDasharray="4 3" />
      <path d="M220 46 H362 V108" fill="none" stroke="#c9412f" strokeWidth={1.6} strokeDasharray="1.5 3" />
      <text x={262} y={248} className="plan-route">
        round the house · 110 m · 90 s
      </text>
      <text x={262} y={42} className="plan-route">
        over the terrace · 1 min
      </text>

      <Hot id="terrace" area={{ x: 166, y: 44, w: 108, h: 16 }}>
        <rect x={168} y={46} width={104} height={13} fill="#cfc8b1" stroke="#1f2628" strokeDasharray="3 2" />
        <text x={186} y={56} className="plan-sub">
          terrace (lamps)
        </text>
      </Hot>

      <Hot id="lakeRoom" area={{ x: 44, y: 60, w: 60, h: 150 }}>{room(44, 60, 60, 150, 'Lake Room', 'Sethis')}</Hot>
      <Hot id="dining" area={{ x: 104, y: 60, w: 64, h: 88 }}>{room(104, 60, 64, 88, 'Dining')}</Hot>
      <Hot id="pantry" area={{ x: 104, y: 148, w: 64, h: 62 }}>{room(104, 148, 64, 62, 'Pantry', 'kitchen')}</Hot>
      <Hot id="drawing" area={{ x: 168, y: 60, w: 106, h: 88 }}>{room(168, 60, 106, 88, 'Drawing room')}</Hot>
      <Hot id="hall" area={{ x: 168, y: 148, w: 106, h: 62 }}>{room(168, 148, 106, 62, 'Hall')}</Hot>
      <Hot id="corridor" area={{ x: 274, y: 166, w: 78, h: 26 }}>{room(274, 166, 78, 26, 'Corridor')}</Hot>
      <Hot id="study" area={{ x: 290, y: 60, w: 62, h: 106 }}>{room(290, 60, 62, 106, 'Study')}</Hot>

      {/* inside doors */}
      {door(101, 96, 6, 18)}
      {door(165, 92, 6, 18)}
      {door(126, 145, 18, 6)}
      {door(165, 176, 6, 14)}
      {door(200, 145, 42, 6)}
      {door(271, 172, 6, 14)}
      {door(312, 163, 18, 6)}

      <Hot id="frenchDoors" area={{ x: 196, y: 52, w: 50, h: 16 }}>{door(198, 57, 46, 6, 'glass')}</Hot>
      <Hot id="studyWindow" area={{ x: 342, y: 92, w: 20, h: 34 }}>{door(349, 96, 6, 26, 'glass')}</Hot>
      <Hot id="gardenDoor" area={{ x: 34, y: 136, w: 18, h: 28 }}>{door(41, 140, 6, 20, 'out')}</Hot>
      <Hot id="kitchenDoor" area={{ x: 116, y: 202, w: 30, h: 16 }}>{door(122, 207, 18, 6, 'out')}</Hot>
      <Hot id="frontDoor" area={{ x: 204, y: 202, w: 34, h: 16 }}>{door(208, 207, 26, 6, 'out')}</Hot>
      <Hot id="windows" area={{ x: 106, y: 52, w: 60, h: 14 }}>
        <rect x={112} y={57} width={18} height={5} fill="#6b7a7c" />
        <rect x={142} y={57} width={18} height={5} fill="#6b7a7c" />
      </Hot>

      {/* the bar in the hall, facing the double doors */}
      <Hot id="bar" area={{ x: 196, y: 168, w: 52, h: 24 }}>
        <rect x={200} y={176} width={42} height={8} rx={2} fill="#5a4330" />
        <text x={221} y={198} textAnchor="middle" className="plan-sub">
          bar
        </text>
      </Hot>

      <g className="plan-key">
        <rect x={6} y={30} width={10} height={5} fill="#f2b84b" />
        <text x={19} y={35}>inside door</text>
        <rect x={6} y={39} width={10} height={5} fill="#2a6fdb" />
        <text x={19} y={44}>glass door</text>
        <rect x={6} y={48} width={10} height={5} fill="#c9412f" />
        <text x={19} y={53}>outside door</text>
      </g>
    </svg>
  );
}
