import { BOT, GATE_HALF, H, LIVES, R, SEAT_COLORS, TOP, W, type Prop, type Run, type Walker } from '../../../shared/excuse.ts';

export interface Pop {
  x: number;
  y: number;
  text: string;
  age: number;
  big?: boolean;
  /** a red ring where two people met */
  bump?: boolean;
}

const INK = '#17404c';
const FONT = "'Figtree Variable', system-ui, sans-serif";

function prop(g: CanvasRenderingContext2D, p: Prop) {
  if (p === 'chai') {
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(8, -8, 3.6, 0, 7); g.fill();
    g.fillStyle = '#b4641c';
    g.beginPath(); g.arc(8, -8, 2.2, 0, 7); g.fill();
  } else if (p === 'phone') {
    g.fillStyle = '#1b2224';
    g.fillRect(3, -14, 8, 5);
    g.fillStyle = '#9fe3ff';
    g.fillRect(4, -13, 6, 3);
  } else if (p === 'suitcase') {
    g.fillStyle = '#7d2f2a';
    g.fillRect(8, 3, 9, 13);
    g.fillStyle = '#e6b98f';
    g.fillRect(8, 8, 9, 2);
  } else if (p === 'bat') {
    g.fillStyle = '#e2bd7f';
    g.fillRect(9, -15, 4, 14);
    g.fillStyle = '#23313a';
    g.fillRect(10, -1, 2, 5);
  } else if (p === 'call') {
    g.fillStyle = '#1b2224';
    g.fillRect(5, -5, 4, 9);
  } else if (p === 'map') {
    g.fillStyle = '#fff';
    g.fillRect(-8, -15, 16, 9);
    g.fillStyle = '#7fb069';
    g.fillRect(-6, -13, 5, 5);
    g.fillStyle = '#6cb4dc';
    g.fillRect(1, -12, 5, 4);
  } else if (p === 'bags') {
    // Carried on the head, so drawn over it.
    g.fillStyle = '#6d4a2f';
    g.fillRect(-10, -5, 20, 10);
    g.fillStyle = '#d9a441';
    g.fillRect(-7, -3, 11, 6);
  } else {
    g.fillStyle = '#e0a526';
    g.beginPath(); g.roundRect(-6, 3, 12, 8, 3); g.fill();
  }
}

/** Seen from above: feet, shoulders, head. */
function person(g: CanvasRenderingContext2D, x: number, y: number, angle: number, color: string, stride: number, me: boolean, p?: Prop) {
  g.save();
  g.translate(x, y);
  g.rotate(angle + Math.PI / 2);
  const s = Math.sin(stride * 0.25) * 3;
  g.fillStyle = '#23313a';
  g.beginPath(); g.ellipse(-4, s - 1, 3, 5, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(4, -s - 1, 3, 5, 0, 0, 7); g.fill();
  g.fillStyle = color;
  g.beginPath(); g.ellipse(0, 0, R + 1, R * 0.68, 0, 0, 7); g.fill();
  if (me) {
    g.lineWidth = 2.5;
    g.strokeStyle = '#fff';
    g.stroke();
  }
  if (p && p !== 'bags') prop(g, p);
  g.fillStyle = '#33231c';
  g.beginPath(); g.arc(0, 0, 5.4, 0, 7); g.fill();
  if (p === 'bags') prop(g, p);
  g.restore();
}

function label(g: CanvasRenderingContext2D, w: Walker) {
  const name = w.name.length > 18 ? `${w.name.slice(0, 17)}…` : w.name;
  g.font = `700 11px ${FONT}`;
  const half = g.measureText(name).width / 2;
  const x = Math.max(half + 3, Math.min(W - half - 3, w.x));
  g.lineWidth = 3;
  g.strokeStyle = '#d5ddd6';
  g.strokeText(name, x, w.y - 19);
  g.fillStyle = '#23313a';
  g.fillText(name, x, w.y - 19);
}

function heart(g: CanvasRenderingContext2D, x: number, y: number, full: boolean) {
  g.beginPath();
  g.moveTo(x, y + 5);
  g.bezierCurveTo(x - 8, y - 1, x - 5, y - 7, x, y - 2.5);
  g.bezierCurveTo(x + 5, y - 7, x + 8, y - 1, x, y + 5);
  g.fillStyle = full ? '#ff6b5e' : 'rgb(255 255 255 / 0.22)';
  g.fill();
}

/** hud false: the station behind the menu, without the player. */
export function draw(g: CanvasRenderingContext2D, scale: number, run: Run, pops: Pop[], overAge: number, time: number, hud: boolean) {
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.fillStyle = '#d5ddd6';
  g.fillRect(0, 0, W, H + 2);
  g.strokeStyle = '#c3cec6';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 0; x <= W; x += 40) { g.moveTo(x, TOP); g.lineTo(x, BOT); }
  for (let y = TOP; y <= BOT; y += 40) { g.moveTo(0, y); g.lineTo(W, y); }
  g.stroke();
  g.fillStyle = INK;
  g.fillRect(0, 0, W, TOP);
  g.fillRect(0, BOT, W, H - BOT + 2);
  g.fillStyle = '#ffc93c';
  g.fillRect(0, TOP - 6, W, 6);
  g.fillRect(0, BOT, W, 6);
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  if (hud) {
    const dir = run.up ? -1 : 1;
    const ay = (run.up ? TOP - 30 : BOT + 30) + dir * (2 + Math.sin(time * 6) * 2);
    g.fillStyle = '#2f9e60';
    g.fillRect(run.gateX - GATE_HALF, run.up ? 0 : BOT, GATE_HALF * 2, TOP);
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(run.gateX - 11, ay - dir * 7);
    g.lineTo(run.gateX + 11, ay - dir * 7);
    g.lineTo(run.gateX, ay + dir * 9);
    g.fill();
  }

  for (const w of run.crowd) {
    g.globalAlpha = w.kind === 'you' ? 0.72 : 1;
    person(g, w.x, w.y, w.angle, w.color, w.t, false, w.prop);
    g.globalAlpha = 1;
  }
  for (const w of run.crowd) if (w.kind !== 'you') label(g, w);
  if (!hud) return;

  // A ring, so you can always find yourself in the crowd.
  g.lineWidth = 3;
  g.strokeStyle = run.y > TOP && run.y < BOT ? INK : '#ffc93c';
  g.beginPath();
  g.arc(run.x, run.y, 18, 0, Math.PI * 2);
  g.stroke();
  const moving = Math.hypot(run.tx - run.x, run.ty - run.y) > 1;
  person(g, run.x, run.y, run.angle, SEAT_COLORS[run.seat], moving ? time * 60 : 0, true);

  for (const p of pops) {
    g.globalAlpha = Math.max(0, 1 - p.age / 0.9);
    if (p.bump) {
      g.strokeStyle = '#e4352b';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(p.x, p.y, 24 + p.age * 14, 0, 7);
      g.stroke();
    }
    g.fillStyle = INK;
    g.font = `800 ${p.big ? 40 : 15}px ${FONT}`;
    g.fillText(p.text, Math.max(30, Math.min(W - 30, p.x)), p.y - (p.bump ? 34 : 0) - p.age * 22);
  }
  g.globalAlpha = 1;
  g.fillStyle = '#fff';
  g.font = `800 26px ${FONT}`;
  const sx = run.x < W / 2 ? W - 34 : 34;
  const sy = run.up ? H - 42 : 36;
  g.fillText(String(run.score), sx, sy);
  for (let i = 0; i < LIVES; i++) heart(g, sx + (i - 1) * 16, sy + 22, i < run.lives[run.seat]);
  if (!run.going && !run.over) {
    const hint = run.two ? `Player ${run.seat + 1}, slide your thumb to walk` : run.score ? '' : 'Slide your thumb to walk';
    g.font = `700 14px ${FONT}`;
    g.fillText(hint, W / 2, run.up ? H - 13 : 14);
  }
  if (run.over) {
    g.strokeStyle = '#e4352b';
    g.lineWidth = 4;
    g.beginPath();
    g.arc((run.x + run.over.by.x) / 2, (run.y + run.over.by.y) / 2, 24 + overAge * 14, 0, 7);
    g.stroke();
  }
}
