import { useRef, useState } from 'react';
import { PITCH, ROPE } from '../../../shared/innings/flight.ts';
import { illegal, placeName, type Spot } from '../../../shared/innings/field.ts';
import { canBowl, declare, man, need, now, oversOf, quota, team, waiting, type Match } from '../../../shared/innings/match.ts';
import { limited } from '../../../shared/innings/match.ts';
import { spinner, standardSpots } from '../../../shared/innings/middle.ts';
import type { Seat } from '../../../shared/innings/seat.ts';
import { bestBowler, ringLimit } from '../../../shared/innings/simulate.ts';

const at = (p: Spot) => ({ x: 50 + (p.x / ROPE.across) * 47, y: 50 - ((p.y - PITCH / 2) / ROPE.along) * 47 });
const PLANS = [[1, 'All-out attack'], [0.5, 'Attacking'], [0, 'Balanced'], [-0.6, 'Defensive'], [-1, 'Everyone back']] as const;

/** The ground from above, with nine people to move. Dragging and arrow keys both work. */
export function FieldMap({ spots, onMove, onDrop, lines = [] }: { spots: Spot[]; onMove: (s: Spot[]) => void; onDrop: (s: Spot[]) => void; lines?: { x: number; y: number; kind: string }[] }) {
  const [held, setHeld] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const move = (e: React.PointerEvent) => {
    if (held === null || !svg.current) return;
    const b = svg.current.getBoundingClientRect();
    const [u, v] = [((e.clientX - b.left) / b.width) * 100, ((e.clientY - b.top) / b.height) * 100];
    let [x, y] = [((u - 50) / 47) * ROPE.across, PITCH / 2 - ((v - 50) / 47) * ROPE.along];
    // Nobody stands beyond the rope.
    const far = Math.hypot(x / (ROPE.across - 3), (y - PITCH / 2) / (ROPE.along - 3));
    if (far > 1) { x /= far; y = PITCH / 2 + (y - PITCH / 2) / far; }
    onMove(spots.map((p, k) => (k === held ? { x, y } : p)));
  };
  const used = new Set<string>();
  const names = spots.map((s) => { const n = placeName(s, used); used.add(n); return n; });
  const nudge = (k: number, e: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, 2], ArrowDown: [0, -2] }[e.key];
    if (!d) return;
    e.preventDefault();
    const next = spots.map((p, n) => (n === k ? { x: p.x + d[0]!, y: p.y + d[1]! } : p));
    onMove(next);
    onDrop(next);
  };
  const bat = at({ x: 0, y: 1 });
  return (
    <svg ref={svg} viewBox="0 0 100 100" className="in-place" onPointerMove={move} onPointerUp={() => { if (held !== null) onDrop(spots); setHeld(null); }} onPointerCancel={() => setHeld(null)}>
      <ellipse cx="50" cy="50" rx="48.5" ry="48.5" className="in-rope" />
      <path d={ring()} className="in-circle" />
      {lines.map((l, k) => { const c = at(l); return <line key={k} x1={bat.x} y1={bat.y} x2={c.x} y2={c.y} className={`in-h-${l.kind}`} />; })}
      <rect x="48.6" y={at({ x: 0, y: PITCH }).y} width="2.8" height={at({ x: 0, y: 0 }).y - at({ x: 0, y: PITCH }).y} className="in-strip-pitch" />
      {spots.map((p, k) => {
        const c = at(p);
        return (
          <g key={k} tabIndex={0} role="button" aria-label={`${names[k]}. Use the arrow keys to move.`} className={held === k ? 'in-held' : ''} onKeyDown={(e) => nudge(k, e)}
            onPointerDown={(e) => { svg.current?.setPointerCapture(e.pointerId); setHeld(k); }}>
            <circle cx={c.x} cy={c.y} r="7" className="in-grab" /><circle cx={c.x} cy={c.y} r="2.4" />
            <text x={c.x} y={c.y + (c.y > 90 ? -4 : 6.2)} textAnchor={c.x > 82 ? 'end' : c.x < 18 ? 'start' : 'middle'}>{names[k]}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** Set the field: pick a ready-made one, or drag anyone anywhere the rules allow. */
export function FieldEditor({ m, seat, onChange }: { m: Match; seat: Seat; onChange: () => void }) {
  const i = now(m);
  const bowler = i?.bowler ?? null;
  const plan = m.field[seat.side];
  const spin = spinner(man(m, bowler));
  const limit = ringLimit(m);
  const own = bowler ? plan.own[bowler] : undefined;
  const [spots, setSpots] = useState<Spot[]>(() => (own ? own.map((s) => ({ ...s })) : standardSpots(plan.attack, limit, spin)));
  const wrong = illegal(spots, limit, limited(m));
  const keep = (next: Spot[]) => {
    if (!bowler || illegal(next, limit, limited(m))) return;
    plan.own[bowler] = next;
    seat.ownField = true;
    onChange();
  };
  return (
    <section className="in-fieldset" aria-label="Field">
      <div className="in-chips">
        {PLANS.map(([a, name]) => (
          <button key={name} type="button" aria-pressed={!own && Math.abs(plan.attack - a) < 0.2} onClick={() => {
            plan.attack = a;
            if (bowler) delete plan.own[bowler];
            seat.ownField = true;
            setSpots(standardSpots(a, limit, spin));
            onChange();
          }}>{name}</button>
        ))}
      </div>
      <FieldMap spots={spots} onMove={setSpots} onDrop={keep} />
      <p className="in-note" role="status">{wrong ?? (bowler ? `Drag anyone to move them. This field is kept for ${man(m, bowler)!.name}. ${limited(m) ? `${limit} may stand outside the circle.` : ''}` : 'Choose who bowls first, then drag to set their field.')}</p>
      <p className="in-note">Shown for a right-hander. It swaps over for a left-hander.</p>
    </section>
  );
}
const ring = () => {
  const [a, b] = [at({ x: -27.43, y: 0 }), at({ x: 27.43, y: PITCH })];
  const rx = (27.43 / ROPE.across) * 47;
  const ry = (27.43 / ROPE.along) * 47;
  return `M${a.x} ${a.y}V${b.y}A${rx} ${ry} 0 0 1 ${b.x} ${b.y}V${a.y}A${rx} ${ry} 0 0 1 ${a.x} ${a.y}Z`;
};

/** Everyone who can bowl the next over, with the vice-captain's pick marked. */
export function BowlerList({ m, onPick, best = bestOf(m) }: { m: Match; onPick: (id: string) => void; best?: string }) {
  const i = now(m)!;
  const side = team(m, i.side ? 0 : 1);
  const list = side.players.filter((p) => p.id !== side.keeper).sort((a, b) => Number(!!b.style) - Number(!!a.style) || b.bowl - a.bowl);
  return (
    <ul className="in-rows in-bowlers">
      {list.map((p) => {
        const b = i.bowl.find((x) => x.id === p.id);
        const ok = canBowl(m, p.id);
        const tired = m.tired[p.id] ?? 0;
        const spare = quota(m) - Math.floor((b?.balls ?? 0) / 6);
        return (
          <li key={p.id}>
            <button type="button" disabled={!ok} onClick={() => onPick(p.id)}>
              <span><strong>{p.name}</strong><small>{p.style ? { fast: 'Fast', swing: 'Swing', offspin: p.arm === -1 ? 'Left-arm spin' : 'Off spin', legspin: p.arm === -1 ? 'Left-arm wrist spin' : 'Leg spin' }[p.style] : 'Doesn’t usually bowl'}{p.id === best ? ', vice-captain’s choice' : ''}{!ok ? (i.last === p.id ? ', just bowled' : ', bowled out') : tired > 0.55 ? ', tired' : ''}</small></span>
              <b>{b ? `${oversOf(b.balls)}-${b.maidens}-${b.runs}-${b.wickets}` : '–'}<small>{Number.isFinite(spare) ? `${spare} left` : `rated ${p.bowl}`}</small></b>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
const bestOf = (m: Match) => {
  // Looking mustn't use up any of the match's luck.
  const dice = m.dice;
  const b = bestBowler(m);
  m.dice = dice;
  return b;
};
export const viceSays = bestOf;

/** Everything a captain can change between balls. */
export function Captain({ m, seat, onChange, onClose, onDeclare }: { m: Match; seat: Seat; onChange: () => void; onClose: () => void; onDeclare: () => void }) {
  const i = now(m);
  const batting = i?.side === seat.side;
  const [sure, setSure] = useState(false);
  const [, again] = useState(0);
  const touch = () => { again((n) => n + 1); onChange(); };
  return (
    <div className="in-card in-menu" role="dialog" aria-label="Captain">
      <button type="button" className="in-quiet in-back" onClick={onClose}>Back to the match</button>
      <h1 className="in-h">You’re captain</h1>
      {i && !i.why && batting && (
        <>
          <section>
            <h2>Next in</h2>
            <ul className="in-rows">
              {waiting(m).map((p, k) => (
                <li key={p.id}><button type="button" aria-pressed={i.next ? i.next === p.id : k === 0} onClick={() => { i.next = p.id; touch(); }}><span><strong>{p.name}</strong><small>{(i.next ? i.next === p.id : k === 0) ? 'Padded up' : 'Send in next'}</small></span><b /><b>{p.bat}</b></button></li>
              ))}
            </ul>
          </section>
          {!limited(m) && i.target === null && need(m).what !== 'done' && (sure
            ? <button type="button" className="in-go" onClick={() => { declare(m); onDeclare(); }}>Yes, declare on {i.runs}</button>
            : <button type="button" className="in-second" onClick={() => setSure(true)}>Declare the innings</button>)}
        </>
      )}
      {i && !i.why && !batting && (
        <>
          <FieldEditor key={i.bowler ?? ''} m={m} seat={seat} onChange={touch} />
          <label className="in-check"><input type="checkbox" checked={seat.ask} onChange={(e) => { seat.ask = e.target.checked; touch(); }} />Ask me who bowls every over</label>
          <label className="in-check"><input type="checkbox" checked={!seat.ownField} onChange={(e) => { seat.ownField = !e.target.checked; if (e.target.checked) m.field[seat.side].own = {}; touch(); }} />Let the vice-captain change the field</label>
        </>
      )}
    </div>
  );
}
