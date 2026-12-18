import { Hot } from './index.tsx';

/** Dev's handwritten seating plan, drawn as a little map of the table. */
export function SeatingPlan() {
  const seat = (id: string, x: number, y: number, name: string) => (
    <Hot id={id} area={{ x: x - 40, y: y - 16, w: 80, h: 26 }}>
      <text x={x} y={y} textAnchor="middle" className="hand">
        {name}
      </text>
    </Hot>
  );
  return (
    <svg viewBox="0 0 400 300" role="img" aria-label="Dev’s handwritten seating plan">
      <rect width="400" height="300" fill="#f7f4ea" />
      {Array.from({ length: 14 }, (_, i) => (
        <line key={i} x1={0} y1={30 + i * 20} x2={400} y2={30 + i * 20} stroke="#b9cbe0" strokeWidth={0.6} />
      ))}
      <line x1={40} y1={0} x2={40} y2={300} stroke="#e0a0a0" strokeWidth={0.8} />
      <text x={60} y={28} className="hand small">
        Fri 14th — dinner 8 pm — seven
      </text>
      <rect x={150} y={70} width={100} height={190} rx={6} fill="none" stroke="#2147a8" strokeWidth={2} />
      <text x={200} y={250} textAnchor="middle" className="hand small">
        (pantry door this end)
      </text>
      {seat('head', 200, 60, 'Me')}
      {seat('W3', 100, 104, 'Tara')}
      {seat('W2', 100, 168, 'Kabir')}
      {seat('W1', 100, 232, 'Sameer')}
      {seat('E3', 300, 104, 'Priya')}
      {seat('E2', 300, 168, 'Ishaan')}
      {seat('E1', 300, 232, 'Rhea')}
    </svg>
  );
}
