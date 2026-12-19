import {readFileSync,writeFileSync} from 'node:fs';
const base=new URL('../puzzles/',import.meta.url);
const {puzzles}=JSON.parse(readFileSync(new URL('towers.json',base)));
const rows=[['ID','Tier','Goal','Swipe from','Swipe to','Lift at (seconds)','First strikes (seconds from start)']];
for(const p of puzzles){
  const marks=p.solution.trace.map(h=>h.note+' '+h.travel+' '+(h.tick/180).toFixed(2)+'s');
  const goal=p.goal.map(g=>g.note+(g.travel==='either'?'':' '+g.travel)).join(' then ');
  rows.push([p.id,p.tier,goal,p.startPct+'%',p.solution.endPct+'%',(p.solution.ms/1000).toFixed(2),marks.join(' / ')]);
}
writeFileSync(new URL('field-guide.csv',base),rows.map(row=>row.join(',')).join('\n')+'\n');
