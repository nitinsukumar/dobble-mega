import { Hot } from './index.tsx';

/** Silverpine House from above: lake to the north, drive to the south. */
export function FloorPlan() {
  const room = (x: number, y: number, w: number, h: number, label: string, sub?: string) => (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#eef0e8" stroke="#1f2628" strokeWidth={2} />
      <text x={x + w / 2} y={y + h / 2 - (sub ? 4 : -4)} textAnchor="middle" className="plan-label">
        {label}
      </text>
      {sub && (
        <text x={x + w / 2} y={y + h / 2 + 11} textAnchor="middle" className="plan-sub">
          {sub}
        </text>
      )}
    </g>
  );
  return (
    <svg viewBox="0 0 400 250" role="img" aria-label="Floor plan of Silverpine House">
      <rect width="400" height="250" fill="#dfe6dc" />
      {/* lake */}
      <path d="M0 0 H400 V34 q-50 10 -100 0 q-50 -10 -100 0 q-50 10 -100 0 q-50 -10 -100 0Z" fill="#9fc0c4" />
      <text x={200} y={20} textAnchor="middle" className="plan-sub">
        Silverpine Lake (north)
      </text>
      <rect x={360} y={8} width={8} height={34} fill="#8a6a44" />
      <text x={372} y={20} className="plan-sub">
        jetty
      </text>
      <text x={18} y={150} className="plan-sub">
        west lawn
      </text>
      <text x={352} y={150} className="plan-sub">
        east lawn
      </text>
      <text x={200} y={242} textAnchor="middle" className="plan-sub">
        front drive (south)
      </text>

      <Hot id="terrace" area={{ x: 168, y: 46, w: 104, h: 18 }}>
        <rect x={170} y={48} width={100} height={14} fill="#c9c2ad" stroke="#1f2628" strokeDasharray="3 2" />
        <text x={220} y={58} textAnchor="middle" className="plan-sub">
          covered terrace
        </text>
      </Hot>

      <Hot id="lakeRoom" area={{ x: 50, y: 64, w: 60, h: 152 }}>{room(50, 64, 60, 152, 'Lake Room', 'Sethis')}</Hot>
      <Hot id="dining" area={{ x: 110, y: 64, w: 60, h: 90 }}>{room(110, 64, 60, 90, 'Dining')}</Hot>
      <Hot id="pantry" area={{ x: 110, y: 154, w: 60, h: 62 }}>{room(110, 154, 60, 62, 'Pantry', 'kitchen')}</Hot>
      <Hot id="drawing" area={{ x: 170, y: 64, w: 100, h: 90 }}>{room(170, 64, 100, 90, 'Drawing room')}</Hot>
      <Hot id="hall" area={{ x: 170, y: 154, w: 60, h: 62 }}>{room(170, 154, 60, 62, 'Hall', 'bar')}</Hot>
      <Hot id="corridor" area={{ x: 230, y: 180, w: 60, h: 36 }}>{room(230, 180, 60, 36, 'Corridor')}</Hot>
      <rect x={230} y={154} width={60} height={26} fill="#d4d8cc" stroke="#1f2628" strokeWidth={2} />
      <Hot id="study" area={{ x: 270, y: 64, w: 70, h: 152 }}>{room(290, 64, 50, 152, 'Study')}</Hot>
      <rect x={270} y={64} width={20} height={90} fill="#d4d8cc" stroke="#1f2628" strokeWidth={2} />

      {/* doors and windows */}
      <Hot id="gardenDoor" area={{ x: 40, y: 120, w: 18, h: 30 }}>
        <rect x={46} y={124} width={8} height={22} fill="#c9412f" />
      </Hot>
      <Hot id="studyWindow" area={{ x: 334, y: 110, w: 18, h: 40 }}>
        <rect x={336} y={114} width={8} height={30} fill="#2a6fdb" />
      </Hot>
      <rect x={196} y={60} width={48} height={8} fill="#2a6fdb" />
      <rect x={124} y={60} width={32} height={6} fill="#7c8a8c" />
      <rect x={286} y={190} width={8} height={16} fill="#f2b84b" />
      <rect x={140} y={150} width={14} height={8} fill="#f2b84b" />
      <rect x={166} y={100} width={8} height={18} fill="#f2b84b" />
      <rect x={106} y={100} width={8} height={18} fill="#f2b84b" />
      <rect x={190} y={212} width={20} height={8} fill="#f2b84b" />
      <g className="plan-key">
        <rect x={8} y={222} width={10} height={6} fill="#f2b84b" />
        <text x={22} y={228}>inside door</text>
        <rect x={84} y={222} width={10} height={6} fill="#2a6fdb" />
        <text x={98} y={228}>glass doors</text>
        <rect x={166} y={222} width={10} height={6} fill="#c9412f" />
        <text x={180} y={228}>garden door</text>
      </g>
    </svg>
  );
}
