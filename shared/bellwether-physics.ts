/**
 * Bellwether physics, physics version 1.
 *
 * A line-for-line port of bellwether-kit/reference/physics.js (source revision 82a6085). Keep the
 * arithmetic, the update order and the bell array order exactly as they are: every puzzle in the
 * pack, every replay and the Versus authority depend on bit-identical results. Any change here
 * must bump PHYSICS_VERSION and revalidate the whole pack (npm test runs it).
 */

export const PHYSICS_VERSION = 1;
export const dt = 1 / 180;
export const rail: readonly [number, number] = [86, 236];
const length = 131, gravity = 920, hanger = 31, bellMass = .17;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export interface Bell { x: number; y: number; a: number; w: number; touching: boolean; last: number }
export interface State { x: number; v: number; target: number; angle: number; omega: number; time: number; bells: Bell[] }

export function newGame(): State {
  return {x:86, v:0, target:86, angle:0, omega:0, time:0,
    bells:[[44,181],[183,160],[320,169]].map(([x,y]) => ({x,y,a:0,w:0,touching:false,last:-10}))};
}
export function bob(s: State) { return {x:s.x+length*Math.sin(s.angle),y:95+length*Math.cos(s.angle)}; }
export function bellCenter(b: Bell) { return {x:b.x+hanger*Math.sin(b.a),y:b.y+hanger*Math.cos(b.a)}; }
export function step(s: State, onHit: (bell: number) => void) {
  s.time+=dt;
  const acceleration=clamp(170*(s.target-s.x)-25*s.v,-2400,2400);
  s.v+=acceleration*dt; s.x+=s.v*dt;
  s.omega+=((-gravity*Math.sin(s.angle)-acceleration*Math.cos(s.angle))/length-.22*s.omega)*dt;
  s.angle+=s.omega*dt;
  const p=bob(s), tx=Math.cos(s.angle), ty=-Math.sin(s.angle);
  for (const b of s.bells) {
    b.w+=(-gravity/hanger*Math.sin(b.a)-2.9*b.w)*dt; b.a+=b.w*dt;
    const q=bellCenter(b), dx=q.x-p.x, dy=q.y-p.y, distance=Math.hypot(dx,dy);
    if (distance>25) { b.touching=false; continue; }
    if (distance<.001 || b.touching) continue;
    const nx=dx/distance, ny=dy/distance, along=tx*nx+ty*ny;
    const bellAlong=Math.cos(b.a)*nx-Math.sin(b.a)*ny;
    const approach=s.v*nx+length*s.omega*along-hanger*b.w*bellAlong;
    if(approach<=0) continue;
    const impulse=1.45*approach/Math.max(.01,along*along+bellAlong*bellAlong/bellMass);
    s.omega-=impulse*along/length; b.w+=impulse*bellAlong/(bellMass*hanger);
    b.touching=true;
    if(approach>10 && s.time-b.last>.16){b.last=s.time;onHit(s.bells.indexOf(b));}
  }
}

/** World units: the pendulum, the hanger and the scene, for drawing. */
export const geometry = { length, hanger, pivotY: 95, bobRadius: 10, width: 400, height: 278 } as const;

/** Rail position (world x) for an absolute track percentage, exactly as the kit's replay tool computes it. */
export const railX = (pct: number) => rail[0] + pct / 100 * (rail[1] - rail[0]);

/** The rest state of a tower: the trolley at its start, the bells on the puzzle's anchors (C, E, G in array order). */
export function startingState(tower: { anchors: readonly (readonly [number, number])[]; startPct: number }): State {
  const s = newGame();
  s.x = s.target = railX(tower.startPct);
  tower.anchors.forEach(([x, y], i) => Object.assign(s.bells[i], { x, y }));
  return s;
}
