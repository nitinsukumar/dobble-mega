import { HZ, type Vec } from '../../../shared/loveall/physics.ts';
import { LAG, TOSS_TOP, landing, windowOf, yours, type Match } from '../../../shared/loveall/match.ts';

export interface Pop {
  at: Vec;
  text: string;
  age: number;
  color: string;
  big?: boolean;
}
export interface Mark {
  at: Vec;
  age: number;
}
export interface Extras {
  pops: Pop[];
  marks: Mark[];
  /** draw the help: timing ring, landing spot, service box */
  help: boolean;
  /** where you are aiming, and the path there */
  aim: { to: { x: number; y: number }; path: Vec[]; held: boolean } | null;
  /** seconds of match time since the last frame */
  dt: number;
}

/** The timing ring and the words, drawn flat over either view of the court. */
export function overlay(g: CanvasRenderingContext2D, width: number, m: Match, e: Extras, project: (p: Vec) => { x: number; y: number }) {
  // A circle painted on the court, as it looks from here.
  const spot = (x: number, y: number, r: number, k = 0) => {
    g.beginPath();
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2 + k;
      const p = project({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: 0.02 });
      if (i) g.lineTo(p.x, p.y);
      else g.moveTo(p.x, p.y);
    }
  };
  if (e.help && e.aim) {
    const { to, path, held } = e.aim;
    g.globalAlpha = held ? 1 : 0.7;
    // dots along the flight, a little apart whatever the pace
    g.fillStyle = '#fff';
    let last = path[0] && project(path[0]);
    for (const q of path) {
      const p = project(q);
      if (Math.hypot(p.x - last.x, p.y - last.y) < 9) continue;
      last = p;
      g.beginPath();
      g.arc(p.x, p.y, held ? 2.3 : 1.8, 0, 7);
      g.fill();
    }
    spot(to.x, to.y, 0.85);
    g.fillStyle = 'rgb(230 242 60 / 0.35)';
    g.fill();
    g.strokeStyle = 'rgb(10 24 36 / 0.6)';
    g.lineWidth = 5;
    g.stroke();
    g.strokeStyle = '#e6f23c';
    g.lineWidth = 2.5;
    g.stroke();
    spot(to.x, to.y, 0.16);
    g.fillStyle = '#e6f23c';
    g.fill();
    g.globalAlpha = 1;
  }
  const land = e.help ? landing(m) : null;
  if (land) {
    // Where it is really going: red when that is out.
    spot(land.at.x, land.at.y, 0.45 + (land.left / HZ) * 0.8);
    g.strokeStyle = 'rgb(10 24 36 / 0.6)';
    g.lineWidth = 5;
    g.stroke();
    g.strokeStyle = land.out ? '#ff5a46' : '#fff';
    g.lineWidth = 2.5;
    g.stroke();
    spot(land.at.x, land.at.y, 0.18);
    g.fillStyle = land.out ? '#ff5a46' : '#fff';
    g.fill();
  }
  // The ring closes on the spot where you meet the ball: swipe as it closes.
  if (e.help && yours(m) && m.contact === null) {
    let at: Vec | null = null;
    let left = 0;
    let w = 1;
    if (m.phase === 'rally' && m.plan) {
      at = m.plan.ball;
      left = m.plan.i - LAG - m.i;
      w = windowOf(m);
    } else if (m.phase === 'toss' && m.server === 0) {
      at = { x: m.ball.x, y: m.ball.y, z: 2.8 };
      left = TOSS_TOP - LAG - m.t;
      w = windowOf(m);
    }
    if (at && left > -w && left < HZ * 0.75) {
      const p = project(at);
      const on = left <= 12 && left >= -8;
      g.strokeStyle = on ? '#e6f23c' : 'rgb(255 255 255 / 0.8)';
      g.lineWidth = on ? 4.5 : 2.5;
      g.beginPath();
      g.arc(p.x, p.y, 15 + Math.max(0, left) * 0.7, 0, 7);
      g.stroke();
    }
  }
  for (const o of e.pops) {
    const p = project(o.at);
    g.globalAlpha = Math.max(0, Math.min(1, (1.1 - o.age) * 3));
    g.font = `800 ${o.big ? 22 : 16}px 'Figtree Variable', system-ui, sans-serif`;
    g.textAlign = 'center';
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.strokeStyle = 'rgb(10 24 36 / 0.75)';
    const x = Math.max(80, Math.min(width - 80, p.x));
    const y = p.y - 30 - o.age * 26;
    g.strokeText(o.text, x, y);
    g.fillStyle = o.color;
    g.fillText(o.text, x, y);
    g.globalAlpha = 1;
  }
}
