import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {notes,replay,solves,trace,variants} from './replay.mjs';
const {version,physicsHz,puzzles}=JSON.parse(readFileSync(new URL('../puzzles/towers.json',import.meta.url)));
assert.equal(version,1);assert.equal(physicsHz,180);assert.equal(puzzles.length,600);
const ids=new Set(), tasks=new Set(), count={Easy:0,Medium:0,Hard:0};
let successes=0, negatives=0;
for(const p of puzzles){
  try{
    assert(Object.hasOwn(count,p.tier));count[p.tier]++;
    assert(!ids.has(p.id));ids.add(p.id);
    const signature=JSON.stringify([p.anchors,p.startPct,p.goal]);
    assert(!tasks.has(signature));tasks.add(signature);
    assert.equal(p.anchors.length,3);assert([0,100].includes(p.startPct));
    const sx=86+1.5*p.startPct;
    p.anchors.forEach(([x,y],i)=>{
      assert(x>=20 && x<=380 && y>=100 && y<=210 && Number.isInteger(x) && Number.isInteger(y));
      assert(Math.hypot(x-sx,y+31-226)>25);
      if(i)assert(x-p.anchors[i-1][0]>=40);
    });
    assert(p.solution.ms>0 && p.solution.endPct!==p.startPct && p.solution.endPct>=0 && p.solution.endPct<=100);
    assert.equal(p.goal.length,p.tier==='Hard'?3:2);
    assert.equal(new Set(p.goal.map(g=>g.note)).size,p.goal.length);
    for(const g of p.goal)assert(notes.includes(g.note) && ['out','back','either'].includes(g.travel));
    if(p.tier==='Medium')assert.deepEqual(p.goal.map(g=>g.travel),['out','back']);
    const hits=replay(p,p.solution);
    assert(solves(p,hits));assert.deepEqual(trace(p),p.solution.trace);
    assert(p.solution.trace.at(-1).tick<=900);
    successes++;
    for(const [recipe,options] of variants(p)){
      assert(solves(p,replay(p,recipe,options)),JSON.stringify([recipe,options]));successes++;
    }
    assert(!solves(p,replay(p,p.exampleMiss)));negatives++;
  }catch(error){console.error('Failed puzzle',p.id);throw error;}
}
assert.deepEqual(count,{Easy:250,Medium:250,Hard:100});
console.log(JSON.stringify({puzzles:puzzles.length,uniqueTowers:new Set(puzzles.map(p=>JSON.stringify(p.anchors))).size,count,successfulReplays:successes,expectedMisses:negatives},null,2));
