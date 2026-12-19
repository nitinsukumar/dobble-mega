export const dt = 1 / 180;
export const rail = [86, 236];
const length = 131, gravity = 920, hanger = 31, bellMass = .17;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export function newGame() {
  return {x:86, v:0, target:86, angle:0, omega:0, time:0,
    bells:[[44,181],[183,160],[320,169]].map(([x,y]) => ({x,y,a:0,w:0,touching:false,last:-10}))};
}
export function bob(s) { return {x:s.x+length*Math.sin(s.angle),y:95+length*Math.cos(s.angle)}; }
export function bellCenter(b) { return {x:b.x+hanger*Math.sin(b.a),y:b.y+hanger*Math.cos(b.a)}; }
export function step(s, onHit) {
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
