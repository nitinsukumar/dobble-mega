import { HALF_L, HALF_W, HZ, SERVICE, netHeight, type SurfaceName, type Vec } from '../../../shared/loveall/physics.ts';
import { TOSS_TOP, serveBox, windowOf, yours, type Match, type Player } from '../../../shared/loveall/match.ts';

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

export const COURT: Record<SurfaceName, { court: string; round: string; wall: string }> = {
  hard: { court: '#2c63b8', round: '#3f8a63', wall: '#173a4f' },
  clay: { court: '#c4613a', round: '#a94c2b', wall: '#1f4a3d' },
  grass: { court: '#4f9a45', round: '#3c7f3a', wall: '#1c3f5e' },
};
const BALL = '#e6f23c';

/** Behind and above the near baseline. Tilted so the far court still has room to read. */
const EYE = { y: -22.5, z: 17 };
const TILT = Math.atan2(EYE.z, -EYE.y - 1.5);
const COS = Math.cos(TILT);
const SIN = Math.sin(TILT);

export interface View {
  w: number;
  h: number;
  f: number;
  cx: number;
  cy: number;
}

const depthOf = (y: number, z: number) => (y - EYE.y) * COS + (EYE.z - z) * SIN;
const riseOf = (y: number, z: number) => (z - EYE.z) * COS + (y - EYE.y) * SIN;

/** Fit the court: the near baseline to the width, or the whole length to the height. */
export function viewOf(w: number, h: number, top: number, bottom: number): View {
  const near = -HALF_L - 2.6;
  const far = HALF_L + 1;
  const wide = (w / 2 / (HALF_W + 1.25)) * depthOf(-HALF_L, 0);
  const span = riseOf(far, 2) / depthOf(far, 2) - riseOf(near, 0) / depthOf(near, 0);
  const f = Math.min(wide, (h - top - bottom) / span);
  const mid = (riseOf(far, 2) / depthOf(far, 2) + riseOf(near, 0) / depthOf(near, 0)) / 2;
  return { w, h, f, cx: w / 2, cy: top + (h - top - bottom) / 2 + f * mid };
}

export const project = (v: View, x: number, y: number, z: number) => {
  const d = depthOf(y, z);
  return { x: v.cx + (v.f * x) / d, y: v.cy - (v.f * riseOf(y, z)) / d, k: v.f / d };
};

type G = CanvasRenderingContext2D;

function quad(g: G, v: View, x1: number, y1: number, x2: number, y2: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  for (const [x, y] of [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]) {
    const p = project(v, x, y, 0);
    g.lineTo(p.x, p.y);
  }
  g.fill();
}

function court(g: G, v: View, surface: SurfaceName) {
  const c = COURT[surface];
  g.fillStyle = c.round;
  g.fillRect(0, 0, v.w, v.h);
  // the wall behind the far baseline
  const foot = project(v, 0, HALF_L + 6.5, 0).y;
  const head = project(v, 0, HALF_L + 6.5, 3).y;
  g.fillStyle = c.wall;
  g.fillRect(0, 0, v.w, foot);
  g.fillStyle = 'rgb(255 255 255 / 0.1)';
  g.fillRect(0, head, v.w, Math.max(1, (foot - head) * 0.06));
  if (surface === 'grass') {
    for (let i = 0; i < 12; i++) {
      const y = -HALF_L - 6 + i * 2.4;
      quad(g, v, -14, y, 14, y + 1.2, 'rgb(255 255 255 / 0.05)');
    }
    quad(g, v, -HALF_W, -HALF_L, HALF_W, HALF_L, 'rgb(255 255 255 / 0.07)');
    quad(g, v, -1.6, -HALF_L - 1, 1.6, -HALF_L + 1.4, 'rgb(190 160 90 / 0.4)');
  } else quad(g, v, -HALF_W, -HALF_L, HALF_W, HALF_L, c.court);
  const line = '#fff';
  const w = 0.09;
  for (const x of [-HALF_W, HALF_W]) quad(g, v, x - w / 2, -HALF_L, x + w / 2, HALF_L, line);
  for (const y of [-SERVICE, SERVICE]) quad(g, v, -HALF_W, y - w / 2, HALF_W, y + w / 2, line);
  for (const y of [-HALF_L, HALF_L]) quad(g, v, -HALF_W, y - 0.08, HALF_W, y + 0.08, line);
  quad(g, v, -w / 2, -SERVICE, w / 2, SERVICE, line);
  quad(g, v, -w / 2, HALF_L - 0.3, w / 2, HALF_L, line);
  quad(g, v, -w / 2, -HALF_L, w / 2, -HALF_L + 0.3, line);
}

function net(g: G, v: View) {
  const xs = [-5.03, -2.5, 0, 2.5, 5.03];
  const top = xs.map((x) => project(v, x, 0, netHeight(x)));
  const foot = xs.map((x) => project(v, x, 0, 0));
  g.fillStyle = 'rgb(12 24 36 / 0.42)';
  g.beginPath();
  for (const p of top) g.lineTo(p.x, p.y);
  for (const p of [...foot].reverse()) g.lineTo(p.x, p.y);
  g.fill();
  g.strokeStyle = 'rgb(255 255 255 / 0.16)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = -5; x <= 5; x += 0.33) {
    const a = project(v, x, 0, 0);
    const b = project(v, x, 0, netHeight(x));
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
  }
  g.stroke();
  g.strokeStyle = '#fff';
  g.lineWidth = Math.max(2, 0.08 * top[2].k);
  g.lineJoin = 'round';
  g.beginPath();
  for (const p of top) g.lineTo(p.x, p.y);
  g.stroke();
  g.strokeStyle = '#1a2530';
  g.lineWidth = Math.max(2, 0.1 * top[2].k);
  for (const i of [0, 4]) {
    g.beginPath();
    g.moveTo(foot[i].x, foot[i].y);
    g.lineTo(top[i].x, top[i].y);
    g.stroke();
  }
}

function shadow(g: G, v: View, x: number, y: number, r: number, a: number) {
  const p = project(v, x, y, 0);
  g.fillStyle = `rgb(8 18 28 / ${a})`;
  g.beginPath();
  g.ellipse(p.x, p.y, r * p.k, r * p.k * SIN, 0, 0, 7);
  g.fill();
}

/** One player, drawn from simple shapes. `d` is which way they face: 1 up the court. */
function figure(g: G, v: View, p: Player, d: 1 | -1, shirt: string, back: number, up: boolean, stride: number) {
  const at = project(v, p.x, p.y, 0);
  const k = at.k * 1.12;
  const skin = '#8d5a3a';
  shadow(g, v, p.x, p.y, 0.42, 0.3);
  g.save();
  g.translate(at.x, at.y);
  g.scale(k, k);
  g.lineCap = 'round';
  const speed = Math.hypot(p.vx, p.vy);
  const swing = Math.sin(stride) * Math.min(1, speed / 3) * 0.24;
  const lean = Math.max(-0.16, Math.min(0.16, p.vx * 0.03));
  // legs
  g.strokeStyle = skin;
  g.lineWidth = 0.14;
  for (const s of [-1, 1]) {
    const foot = s * 0.17 + (Math.abs(p.vx) > Math.abs(p.vy) ? s * swing : 0);
    const lift = Math.max(0, s * swing) * 0.6;
    g.beginPath();
    g.moveTo(s * 0.1, -0.72);
    g.lineTo(s * 0.16, -0.38 - lift);
    g.lineTo(foot, -0.05 - lift);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.ellipse(foot, -0.03 - lift, 0.12, 0.07, 0, 0, 7);
    g.fill();
  }
  g.rotate(lean);
  g.fillStyle = '#f4f6f8';
  g.beginPath();
  g.roundRect(-0.22, -0.88, 0.44, 0.3, 0.08);
  g.fill();
  // racket arm: back on the hitting side, then through and across
  const side = p.side * d;
  const t = p.swung / HZ;
  let reach: number;
  let high: number;
  if (up) [reach, high] = [side * 0.28, -2.15];
  else if (t < 0.32) {
    const s = Math.min(1, t / 0.16);
    [reach, high] = [side * (0.75 - 1.15 * s), -0.95 - 0.75 * s];
  } else [reach, high] = [side * (0.42 + 0.38 * back), -0.95 - 0.12 * back];
  const hand = { x: reach * 0.72, y: -1.28 + (high + 1.28) * 0.6 };
  const tip = { x: reach * 1.5, y: high - 0.12 };
  const racket = () => {
    g.strokeStyle = skin;
    g.lineWidth = 0.11;
    g.beginPath();
    g.moveTo(side * 0.2, -1.34);
    g.lineTo(hand.x, hand.y);
    g.stroke();
    g.strokeStyle = '#1a2530';
    g.lineWidth = 0.05;
    g.beginPath();
    g.moveTo(hand.x, hand.y);
    g.lineTo(tip.x, tip.y);
    g.stroke();
    g.fillStyle = 'rgb(255 255 255 / 0.35)';
    g.lineWidth = 0.045;
    g.beginPath();
    g.ellipse(tip.x, tip.y - 0.1, 0.17, 0.22, Math.atan2(tip.x - hand.x, hand.y - tip.y), 0, 7);
    g.fill();
    g.stroke();
  };
  if (d === 1) racket();
  g.strokeStyle = skin;
  g.lineWidth = 0.11;
  g.beginPath();
  g.moveTo(-side * 0.2, -1.34);
  g.lineTo(-side * 0.36, -1.02);
  g.stroke();
  g.fillStyle = shirt;
  g.beginPath();
  g.roundRect(-0.27, -1.46, 0.54, 0.66, 0.14);
  g.fill();
  g.fillStyle = skin;
  g.beginPath();
  g.arc(0, -1.63, 0.16, 0, 7);
  g.fill();
  g.fillStyle = '#20160f';
  g.beginPath();
  if (d === 1) g.arc(0, -1.65, 0.165, 0, 7);
  else g.arc(0, -1.67, 0.165, Math.PI, 0);
  g.fill();
  if (d === -1) racket();
  g.restore();
}

const strides = [0, 0];

export interface Extras {
  pops: Pop[];
  marks: Mark[];
  /** draw the help: timing ring, landing spot, service box */
  help: boolean;
  dt: number;
  shirt: string;
}

export function draw(g: G, scale: number, v: View, m: Match, e: Extras) {
  g.setTransform(scale, 0, 0, scale, 0, 0);
  court(g, v, m.surface);

  if (e.help && m.server === 0 && m.mode === 'match' && (m.phase === 'ready' || m.phase === 'toss')) {
    const b = serveBox(m);
    quad(g, v, b.x - HALF_W / 2 + 0.1, 0.1, b.x + HALF_W / 2 - 0.1, SERVICE - 0.1, 'rgb(255 255 255 / 0.2)');
  }
  for (const k of e.marks) {
    const p = project(v, k.at.x, k.at.y, 0);
    g.fillStyle = `rgb(255 255 255 / ${0.55 * (1 - k.age / 1.6)})`;
    g.beginPath();
    g.ellipse(p.x, p.y, 0.16 * p.k, 0.1 * p.k, 0, 0, 7);
    g.fill();
  }
  const f = m.flight;
  const first = f?.bounces[0] ?? 0;
  // Where the ball will land on your side.
  if (e.help && f && m.phase === 'rally' && m.hitter === 1 && m.i < first && f.at[first].y < 0) {
    const p = project(v, f.at[first].x, f.at[first].y, 0);
    const wait = 1 + ((first - m.i) / HZ) * 1.6;
    g.strokeStyle = 'rgb(255 255 255 / 0.8)';
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(p.x, p.y, 0.3 * wait * p.k, 0.3 * wait * p.k * SIN, 0, 0, 7);
    g.stroke();
  }

  const ball = m.ball;
  shadow(g, v, ball.x, ball.y, 0.1 + ball.z * 0.012, Math.max(0.18, 0.5 - ball.z * 0.06));

  const drawBall = () => {
    const live = f && (m.phase === 'rally' || m.phase === 'pause');
    if (live) {
      // The tail's colour gives the spin away: warm for topspin, pale blue for slice.
      const color = m.top > 200 ? '255 150 60' : m.top < -60 ? '150 220 255' : '255 255 255';
      for (let n = 9; n > 0; n--) {
        const q = f.at[m.i - n * 2];
        if (!q) continue;
        const p = project(v, q.x, q.y, q.z);
        g.fillStyle = `rgb(${color} / ${0.38 * (1 - n / 10)})`;
        g.beginPath();
        g.arc(p.x, p.y, Math.max(2, 0.1 * p.k * (1 - n / 14)), 0, 7);
        g.fill();
      }
    }
    const p = project(v, ball.x, ball.y, ball.z);
    g.fillStyle = BALL;
    g.strokeStyle = 'rgb(20 40 20 / 0.45)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(p.x, p.y, Math.max(4.2, 0.105 * p.k), 0, 7);
    g.fill();
    g.stroke();
  };
  const person = (seat: 0 | 1) => {
    const p = m.players[seat];
    strides[seat] += Math.hypot(p.vx, p.vy) * e.dt * 4.2;
    const chase = m.phase === 'rally' && m.hitter !== seat && m.plan ? Math.max(0, Math.min(1, 1 - (m.plan.i - m.i) / (HZ * 0.9))) : 0;
    if (chase && m.plan) p.side = m.plan.side;
    figure(g, v, p, seat === 0 ? 1 : -1, seat === 0 ? e.shirt : m.them.shirt, chase, m.phase === 'toss' && m.server === seat && m.mode === 'match' && m.t > TOSS_TOP * 0.5, strides[seat]);
  };
  const far = ball.y > 0;
  if (far && ball.y > m.players[1].y) drawBall();
  person(1);
  if (far && ball.y <= m.players[1].y) drawBall();
  net(g, v);
  if (!far && ball.y >= m.players[0].y) drawBall();
  person(0);
  if (!far && ball.y < m.players[0].y) drawBall();

  // The ring closes on the ball: swipe as they meet.
  if (e.help && yours(m)) {
    let at: Vec | null = null;
    let left = 0;
    let w = 1;
    if (m.phase === 'rally' && m.plan) {
      at = m.plan.ball;
      left = m.plan.i - m.i;
      w = windowOf(m);
    } else if (m.phase === 'toss' && m.server === 0) {
      at = { x: m.ball.x, y: m.ball.y, z: 2.85 };
      left = TOSS_TOP - m.t;
      w = windowOf(m);
    }
    if (at && left > -w && left < HZ * 0.75) {
      const p = project(v, at.x, at.y, at.z);
      const on = Math.abs(left) <= w * 0.65;
      g.strokeStyle = on ? BALL : 'rgb(255 255 255 / 0.75)';
      g.lineWidth = on ? 4 : 2.5;
      g.beginPath();
      g.arc(p.x, p.y, 13 + Math.max(0, left) * 0.62, 0, 7);
      g.stroke();
    }
  }

  for (const o of e.pops) {
    const p = project(v, o.at.x, o.at.y, o.at.z);
    g.globalAlpha = Math.min(1, (1.1 - o.age) * 3);
    g.font = `800 ${o.big ? 22 : 16}px 'Figtree Variable', system-ui, sans-serif`;
    g.textAlign = 'center';
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.strokeStyle = 'rgb(10 24 36 / 0.75)';
    const x = Math.max(60, Math.min(v.w - 60, p.x));
    const y = p.y - 30 - o.age * 26;
    g.strokeText(o.text, x, y);
    g.fillStyle = o.color;
    g.fillText(o.text, x, y);
    g.globalAlpha = 1;
  }
}
