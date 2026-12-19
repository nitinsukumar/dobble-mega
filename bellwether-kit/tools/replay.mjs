import {newGame, step, bob, dt, rail} from '../reference/physics.js';

export const notes = ['C','E','G'];
export const bounds = [12,388];
export const horizon = 6;
export function startingState(puzzle) {
  const s = newGame();
  s.x = s.target = rail[0] + puzzle.startPct / 100 * (rail[1]-rail[0]);
  puzzle.anchors.forEach(([x,y],i) => Object.assign(s.bells[i],{x,y}));
  return s;
}
// Tick 0 is the first input sample. Apply captured targets before stepping.
export function replay(puzzle, recipe, {hz=60, curve='linear'}={}) {
  const s=startingState(puzzle), hits=[], seen=new Set();
  const swipeSign=Math.sign(recipe.endPct-puzzle.startPct);
  let previousX=bob(s).x, minX=previousX, maxX=previousX;
  for(let tick=0;tick<Math.round(horizon/dt);tick++){
    const sampleTime=Math.floor(tick*hz/180+1e-9)/hz;
    let u=Math.min(1,sampleTime*1000/recipe.ms);
    if(curve==='smooth')u=u*u*(3-2*u);
    const pct=puzzle.startPct+(recipe.endPct-puzzle.startPct)*u;
    s.target=rail[0]+pct/100*(rail[1]-rail[0]);
    step(s,i=>{
      if(seen.has(i))return;
      seen.add(i);
      const x=bob(s).x;
      hits.push({note:notes[i],travel:(x-previousX)*swipeSign>=0?'out':'back',
        tick:tick+1,inFrame:Math.min(minX,x)>=bounds[0] && Math.max(maxX,x)<=bounds[1]});
    });
    const x=bob(s).x;minX=Math.min(minX,x);maxX=Math.max(maxX,x);previousX=x;
    if(hits.length===3)break;
  }
  return hits;
}
export function solves(p, hits) {
  return p.goal.every(({note,travel},i)=>hits[i]?.note===note && hits[i].inFrame &&
    (travel==='either'||travel===hits[i].travel));
}
// Eight corners at slower/faster durations and shorter/longer endpoints, sampled
// at two common input rates. Also measure eased motion at nominal distance/time.
export function variants(p) {
  const {endPct,ms}=p.solution, list=[];
  for(const offset of [-2,2])for(const scale of [.93,1.07])for(const hz of [30,120]){
    list.push([{endPct:Math.max(0,Math.min(100,endPct+offset)),ms:Math.round(ms*scale)},{hz}]);
  }
  list.push([{endPct,ms},{hz:60,curve:'smooth'}]);
  return list;
}
export function trace(p,recipe=p.solution,sampling={}) {
  return replay(p,recipe,sampling).slice(0,p.goal.length).map(({note,travel,tick})=>({note,travel,tick}));
}
