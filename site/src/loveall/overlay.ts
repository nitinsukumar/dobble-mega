import { HALF_L, HALF_W, HZ, SERVICE, type Vec } from '../../../shared/loveall/physics.ts';
import { landing, serveBox, type Match } from '../../../shared/loveall/match.ts';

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
  aim: { to: { x: number; y: number }; path: Vec[]; held: boolean; r: number; hard: number; left: number } | null;
  /** the target of the shot now in the air */
  sent: { to: { x: number; y: number }; r: number } | null;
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
  const court = () => {
    const serve = m.server === 0 && (m.phase !== 'rally' || m.serving);
    const side = Math.sign(serveBox(m).x);
    const [x0, x1, y1] = serve ? [0, side * HALF_W, SERVICE] : [-HALF_W, HALF_W, HALF_L];
    g.beginPath();
    for (const [x, y] of [[x0, 0], [x1, 0], [x1, y1], [x0, y1]]) {
      const p = project({ x, y, z: 0.02 });
      g.lineTo(p.x, p.y);
    }
    g.closePath();
  };
  // Everywhere the shot may land: yellow is in, red is out.
  const zone = (to: { x: number; y: number }, r: number, strong: number) => {
    const paint = (fill: string, line: string) => {
      spot(to.x, to.y, r);
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = line;
      g.lineWidth = 2.5;
      g.stroke();
    };
    g.globalAlpha = strong;
    paint('rgb(255 70 46 / 0.6)', '#ff5a46');
    g.save();
    court();
    g.clip();
    // Rub out the red underneath, or the two mix to orange.
    g.globalCompositeOperation = 'destination-out';
    paint('#000', '#000');
    g.globalCompositeOperation = 'source-over';
    paint('rgb(230 242 60 / 0.35)', '#e6f23c');
    g.restore();
    spot(to.x, to.y, 0.16);
    g.fillStyle = '#e6f23c';
    g.fill();
    g.globalAlpha = 1;
  };
  if (e.help && e.sent && landing(m)) zone(e.sent.to, e.sent.r, 0.45);
  if (e.help && e.aim) {
    const { to, path, held, r, hard, left } = e.aim;
    zone(to, r, held ? 1 : 0.8);
    // The faint line is how far a power flick could stray.
    if (hard > r) {
      spot(to.x, to.y, hard);
      g.strokeStyle = 'rgb(255 255 255 / 0.45)';
      g.lineWidth = 1.5;
      g.setLineDash([5, 5]);
      g.stroke();
      g.setLineDash([]);
    }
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
    // The timing ring closes onto the circle you are aiming, so there is one place to look.
    if (left < HZ * 0.75 && left > -40) {
      const on = left <= 10 && left >= -7;
      spot(to.x, to.y, r + Math.max(0, left) * 0.05);
      g.strokeStyle = 'rgb(10 24 36 / 0.55)';
      g.lineWidth = on ? 8 : 5;
      g.stroke();
      g.strokeStyle = on ? '#fff' : 'rgb(255 255 255 / 0.85)';
      g.lineWidth = on ? 5 : 2.5;
      g.stroke();
    }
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
