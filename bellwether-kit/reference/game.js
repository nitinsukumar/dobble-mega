import {dt,rail,newGame,bob,step} from './physics.js';
const byId=id=>document.getElementById(id);
const pad=byId('pad'), knob=byId('knob'),notes=['C','E','G'];
let state=newGame(), played=new Set(), moving=false, pointer=null, startX, startTarget, direction=0, extreme=0, dragStarted=false;
let muted=false, audio=null, history=[], lastTrail=-1, key=null;
const soundButton=byId('audio');
function wake(){
  try { const Context=window.AudioContext||window.webkitAudioContext;
    if(!audio && Context)audio=new Context();
    if(audio?.state==='suspended')audio.resume().catch(()=>{});
  }catch{}
}
function ring(i){
  if(!audio || muted || audio.state!=='running')return;
  const now=audio.currentTime;
  for(const [ratio,vol,duration] of [[1,.14,.84],[2.71,.035,.38],[4.13,.018,.19]]){
    const osc=audio.createOscillator(),gain=audio.createGain();
    osc.frequency.value=[392,493.88,587.33][i]*ratio;
    gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(vol,now+.008);
    gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
    osc.connect(gain).connect(audio.destination);osc.start(now);osc.stop(now+duration+.01);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
  }
}
soundButton.onclick=()=>{muted=!muted;if(!muted)wake();soundButton.textContent=muted?'Sound off':'Sound on';soundButton.setAttribute('aria-label',muted?'Enable bell sounds':'Mute bell sounds');soundButton.setAttribute('aria-pressed',String(muted));};
function score(){
  byId('score').textContent=played.size+' bell'+(played.size===1?'':'s')+' this move';
  const title=['Two bells, one move','One bell ringing','Two bells in one move!','All three in one move!'];
  byId('status').textContent=title[played.size];
  byId('hint').textContent=['Slide right, lift your thumb, and watch the ball swing.',
    'Let the ball coast. A different bell makes a pair.',
    'You rang '+Array.from(played,i=>notes[i]).join(' and ')+'. Reset to try that swing again.',
    'You rang C, E and G with a single slide.'][played.size];
}
function begin(){moving=true;played.clear();direction=0;extreme=state.target;score();}
function aim(v){
  v=Math.max(rail[0],Math.min(rail[1],v));
  if(Math.abs(v-state.target)<.01)return;
  if(direction && (v-extreme)*direction < -4)begin();
  if(!direction)direction=Math.sign(v-state.target);
  extreme=direction>0?Math.max(extreme,v):Math.min(extreme,v);state.target=v;
  const pct=(v-rail[0])/(rail[1]-rail[0])*100;
  knob.style.left=pct+'%';pad.setAttribute('aria-valuenow',String(Math.round(pct)));
}
pad.addEventListener('pointerdown',e=>{
  if(pointer!==null||e.button!==0)return;
  wake();pointer=e.pointerId;startX=e.clientX;startTarget=state.target;dragStarted=false;
  pad.setPointerCapture(pointer);pad.focus({preventScroll:true});
});
function move(e){
  if(pointer!==e.pointerId)return;
  const dx=e.clientX-startX;
  if(!dragStarted){if(Math.abs(dx)<3)return;begin();dragStarted=true;}
  aim(startTarget+dx*(rail[1]-rail[0])/(pad.clientWidth-46));
}
pad.addEventListener('pointermove',move);
pad.addEventListener('pointerup',e=>{move(e);if(e.pointerId===pointer)pointer=null;});
for(const type of ['pointercancel','lostpointercapture'])pad.addEventListener(type,e=>{if(e.pointerId===pointer)pointer=null;});
pad.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();wake();if(key!==e.key){begin();key=e.key;}});
pad.addEventListener('keyup',e=>{if(key===e.key)key=null;});pad.addEventListener('blur',()=>key=null);
byId('reset').onclick=()=>{if(pointer!==null && pad.hasPointerCapture(pointer))pad.releasePointerCapture(pointer);
  state=newGame();pointer=null;key=null;moving=false;played.clear();history=[];lastTrail=-1;knob.style.left='0%';pad.setAttribute('aria-valuenow','0');score();draw();};
const ns='http://www.w3.org/2000/svg';
function item(tag,parent,attrs){const el=document.createElementNS(ns,tag);for(const [name,val] of Object.entries(attrs))el.setAttribute(name,val);parent.append(el);return el;}
const bellViews=state.bells.map(b=>{
  item('path',byId('hangers'),{d:'M'+b.x+' 24V'+b.y,stroke:'#768b7f','stroke-width':1});
  item('circle',byId('hangers'),{cx:b.x,cy:b.y,r:3,fill:'#b69d75'});
  const g=item('g',byId('bells'),{});const halo=item('circle',g,{cy:31,r:22,fill:'none',stroke:'#ffe6a5','stroke-width':1.5});
  item('path',g,{d:'M0 0v15',stroke:'#c3ab81','stroke-width':2});
  item('circle',g,{cy:39,r:3.5,fill:'#b28d58'});
  item('path',g,{d:'M-13 35Q-8 31 -8 24Q-8 16 0 16Q8 16 8 24Q8 31 13 35L13 37Q0 40 -13 37Z',fill:'url(#metal)',stroke:'#e1ba7c','stroke-width':.9});
  item('path',g,{d:'M-10 33Q0 35 10 33',stroke:'#8c6c44',fill:'none'});
  return {g,halo};
});
function hit(i){ring(i);if(moving && !played.has(i)){played.add(i);score();}}
function draw(){
  const p=bob(state);
  byId('trolley').setAttribute('transform','translate('+state.x+' 0)');
  byId('ball').setAttribute('cx',p.x);byId('ball').setAttribute('cy',p.y);
  const wire=byId('wire');wire.setAttribute('x1',state.x);wire.setAttribute('x2',p.x);wire.setAttribute('y2',p.y);
  if(state.time-lastTrail>.027){lastTrail=state.time;history.push(p);if(history.length>11)history.shift();}
  byId('trail').setAttribute('d',history.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' '));
  state.bells.forEach((b,i)=>{const {g,halo}=bellViews[i];g.setAttribute('transform','translate('+b.x+' '+b.y+') rotate('+(-b.a*180/Math.PI)+')');
    const glow=Math.max(0,1-(state.time-b.last)/.65);halo.setAttribute('opacity',glow);halo.setAttribute('r',18+12*(1-glow));});
}
let previous=0,acc=0;
function frame(now){
  if(previous)acc+=Math.min(.07,(now-previous)/1000);
  previous=now;
  while(acc>=dt){if(key)aim(state.target+(key==='ArrowRight'?1:-1)*210*dt);step(state,hit);acc-=dt;}
  draw();requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange',()=>{previous=0;acc=0;key=null;});
draw();requestAnimationFrame(frame);
