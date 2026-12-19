import {writeFileSync} from 'node:fs';
import {replay,solves,variants,trace} from './replay.mjs';
let seed=527038;
function random(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;}
function choose(xs){return xs[Math.floor(random()*xs.length)];}
function integer(lo,hi){return lo+Math.floor(random()*(hi-lo+1));}
const required={Easy:250,Medium:250,Hard:100},count={Easy:0,Medium:0,Hard:0};
const puzzles=[], layouts=new Set();
function make(p,tier,special=false) {
  if(count[tier]>=required[tier])return;
  const n=tier==='Hard'?3:2;
  const hits=replay(p,p.solution);
  if(hits.length<n || !hits.slice(0,n).every(h=>h.inFrame))return;
  if(tier==='Medium' && (hits[0].travel!=='out'||hits[1].travel!=='back'))return;
  if(tier==='Easy' && !hits.slice(0,2).every(h=>h.travel==='out'))return;
  if(!special && layouts.has(p.anchors.flat().map(x=>Math.round(x/8)).join(',')))return;
  if(hits[n-1].tick-hits[0].tick<40 || hits[n-1].tick>900)return;
  p.goal=hits.slice(0,n).map(h=>({note:h.note,travel:tier==='Medium'?h.travel:'either'}));
  if(!variants(p).every(([r,v])=>solves(p,replay(p,r,v))))return;
  // Require a genuinely different full attempt on the same board to miss this goal.
  const sign=Math.sign(p.solution.endPct-p.startPct);
  const alternatives=[[35,750],[60,450],[75,1400],[100,550],[100,1150]];
  const miss=alternatives.map(([distance,ms])=>({endPct:Math.min(100,Math.max(0,p.startPct+sign*distance)),ms})).
    find(r=>!solves(p,replay(p,r)));
  if(!miss)return;
  p.tier=tier;p.id=tier[0]+String(++count[tier]).padStart(3,'0');
  p.title=special?(tier==='Easy'?'First chime':'The return swing'):
    ({Easy:'Double strike',Medium:'Return swing',Hard:'Three-note sweep'}[tier]+' · '+p.goal.map(g=>g.note).join('–'));
  p.solution.trace=trace(p);p.exampleMiss=miss;
  layouts.add(p.anchors.flat().map(x=>Math.round(x/8)).join(','));
  puzzles.push(p);
}
for(const [tier,ms] of [['Easy',500],['Medium',1100]]){
  make({anchors:[[44,181],[183,160],[320,169]],startPct:0,solution:{endPct:100,ms}},tier,true);
  if(count[tier]!==1)throw Error('Original tower regression: '+tier);
}
for(let k=0;Object.keys(count).some(t=>count[t]<required[t]);k++){
  if(k>3000000)throw Error('Insufficient solutions '+JSON.stringify(count));
  const left=random()<.47,startPct=left?100:0;
  const endPct=left?choose([0,5,10,15,20,25,30,35]):choose([65,70,75,80,85,90,95,100]);
  const sx=86+1.5*startPct, ex=86+1.5*endPct;
  const lo=Math.max(29,Math.floor(Math.min(sx,ex)-(left?82:30)));
  const hi=Math.min(371,Math.ceil(Math.max(sx,ex)+(left?30:82)));
  const anchors=Array.from({length:3},()=>[integer(lo,hi),integer(135,205)]).sort((a,b)=>a[0]-b[0]);
  if(anchors.some(([x,y],i)=>Math.hypot(x-sx,y+31-226)<33 || (i && x-anchors[i-1][0]<40)))continue;
  const solution={endPct,ms:choose([400,500,600,700,800,900,1000,1100,1200,1300])};
  const tier=count.Hard<required.Hard && k%3===0?'Hard':count.Medium<required.Medium && (k%2||count.Easy===required.Easy)?'Medium':'Easy';
  make({anchors,startPct,solution},tier);
}
puzzles.sort((a,b)=>Object.keys(count).indexOf(a.tier)-Object.keys(count).indexOf(b.tier)||a.id.localeCompare(b.id));
writeFileSync(new URL('../puzzles/towers.json',import.meta.url),JSON.stringify({version:1,physicsHz:180,puzzles},null,2)+'\n');
console.log(count);
