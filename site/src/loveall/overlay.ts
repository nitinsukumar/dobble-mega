import { HZ, type Vec } from '../../../shared/loveall/physics.ts';
import { LAG, TOSS_TOP, windowOf, yours, type Match } from '../../../shared/loveall/match.ts';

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
  /** seconds of match time since the last frame */
  dt: number;
}

/** The timing ring and the words, drawn flat over either view of the court. */
export function overlay(g: CanvasRenderingContext2D, width: number, m: Match, e: Extras, project: (p: Vec) => { x: number; y: number }) {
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
