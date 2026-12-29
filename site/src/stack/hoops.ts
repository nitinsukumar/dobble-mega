/**
 * The hoops and posts, drawn by us: each hoop is a real torus, traced once per size and colour into a
 * picture, so play itself is only copying pictures and runs on phones without WebGL.
 *
 * Sizes are in hoop radii. The camera looks down at TILT.
 */
export const TILT = (33 * Math.PI) / 180;
const [SIN, COS] = [Math.sin(TILT), Math.cos(TILT)];
const TUBE = 0.34;
const RING = 1 - TUBE;
/** how far apart stacked hoops sit on screen */
export const STEP = 2 * TUBE * COS;
/** centre of the lowest hoop above the foot of the post */
export const FIRST = TUBE * COS + 0.05;
/** half the height of a hoop on screen */
export const HALF = RING * SIN + TUBE;
export const POST = 0.17;
export const BASE = 1.09;
export const postTop = (deep: number) => FIRST + STEP * (deep - 1) + 0.52;

/** Colours in the order of COLOURS in the rules. */
export const PAINT = ['#f5260f', '#ffc400', '#0ccf3a', '#1f49ff', '#9b35f2', '#ff7a00', '#ff3d9e', '#1fd0ee'];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export interface Sprite {
  /** the whole hoop */
  all: HTMLCanvasElement;
  /** only the half nearer to you, which hides the post */
  front: HTMLCanvasElement;
  w: number;
  h: number;
}

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
};

const norm = (x: number, y: number, z: number) => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
const LIGHT = norm(-0.3, 0.85, 0.55);
const SHINE = norm(LIGHT[0], LIGHT[1] + SIN, LIGHT[2] + COS);

interface Shape { w: number; h: number; cover: Float32Array; diffuse: Float32Array; gloss: Float32Array; near: Uint8Array }

/** Where the hoop is, and how the light falls on it, for one radius in pixels. */
function trace(r: number): Shape {
  const w = Math.ceil(2 * r) + 4;
  const h = Math.ceil(2 * HALF * r) + 4;
  const s: Shape = { w, h, cover: new Float32Array(w * h), diffuse: new Float32Array(w * h), gloss: new Float32Array(w * h), near: new Uint8Array(w * h) };
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = (px + 0.5 - w / 2) / r;
      const up = (h / 2 - py - 0.5) / r;
      let y = up * COS + 2 * SIN;
      let z = -up * SIN + 2 * COS;
      let close = 9;
      let [bx, by, bz] = [x, y, z];
      for (let i = 0; i < 90; i++) {
        const d = Math.hypot(Math.hypot(x, z) - RING, y) - TUBE;
        if (d < close) {
          close = d;
          [bx, by, bz] = [x, y, z];
        }
        if (d < 0.002 || (y < -TUBE && d > 0.1)) break;
        y -= d * SIN;
        z -= d * COS;
      }
      const cover = close < 0.006 ? 1 : Math.max(0, 1 - close * r);
      if (!cover) continue;
      const i = py * w + px;
      const flat = Math.hypot(bx, bz) || 1;
      const [nx, ny, nz] = norm(bx - (bx / flat) * RING, by, bz - (bz / flat) * RING);
      const lit = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
      const facing = Math.max(0, ny * SIN + nz * COS);
      const spot = Math.max(0, nx * SHINE[0] + ny * SHINE[1] + nz * SHINE[2]);
      // The inside of the ring and its underside see less of the sky.
      const inside = Math.max(0, -(nx * bx + nz * bz) / flat);
      s.cover[i] = cover;
      s.diffuse[i] = (0.5 + 0.62 * Math.max(0, lit)) * (1 - 0.42 * inside) * (1 - 0.4 * Math.max(0, -ny)) * (0.82 + 0.18 * facing);
      s.gloss[i] = 0.95 * spot ** 90 + 0.3 * spot ** 14;
      s.near[i] = bz > 0 ? 1 : 0;
    }
  }
  return s;
}

const shapes = new Map<number, Shape>();
const sprites = new Map<string, Sprite>();

/** A hoop of colour `c` at `r` pixels across the radius. */
export function hoop(r: number, c: number): Sprite {
  const k = `${r}:${c}`;
  const had = sprites.get(k);
  if (had) return had;
  // Turning the phone or resizing a window makes new sizes; don't keep them all.
  if (sprites.size > 60) (sprites.clear(), shapes.clear());
  const s = shapes.get(r) ?? trace(r);
  shapes.set(r, s);
  const base = rgb(PAINT[c]);
  const paint = (frontOnly: boolean) => {
    const el = canvas(s.w, s.h);
    const g = el.getContext('2d')!;
    const img = g.createImageData(s.w, s.h);
    for (let i = 0; i < s.cover.length; i++) {
      if (!s.cover[i] || (frontOnly && !s.near[i])) continue;
      for (let j = 0; j < 3; j++) {
        // Shadows keep their colour instead of going grey, like moulded plastic.
        const v = 255 * (base[j] / 255) ** (1 + 0.5 * Math.max(0, 1 - s.diffuse[i])) * s.diffuse[i];
        img.data[i * 4 + j] = Math.min(255, v + (255 - Math.min(255, v)) * Math.min(1, s.gloss[i]));
      }
      img.data[i * 4 + 3] = 255 * s.cover[i];
    }
    g.putImageData(img, 0, 0);
    return el;
  };
  const out = { all: paint(false), front: paint(true), w: s.w, h: s.h };
  sprites.set(k, out);
  return out;
}

export interface Stand {
  /** shadow, foot and post */
  all: HTMLCanvasElement;
  /** the post alone, to draw again in front of a hoop's far side */
  post: HTMLCanvasElement;
  cap: HTMLCanvasElement;
  /** the foot of the post inside `all` */
  x: number;
  y: number;
}
const stands = new Map<string, Stand>();

export function stand(r: number, deep: number): Stand {
  const k = `${r}:${deep}`;
  const had = stands.get(k);
  if (had) return had;
  if (stands.size > 12) stands.clear();
  const top = postTop(deep) * r;
  const metal = (g: CanvasRenderingContext2D, half: number, stops: [number, string][]) => {
    const m = g.createLinearGradient(-half, 0, half, 0);
    for (const [at, c] of stops) m.addColorStop(at, c);
    return m;
  };
  const steel: [number, string][] = [[0, '#8b8f9c'], [0.3, '#f7f8fb'], [0.6, '#cfd2da'], [1, '#777b88']];

  const pw = Math.ceil(2 * POST * r) + 4;
  const ph = Math.ceil(top + POST * r) + 4;
  const post = canvas(pw, ph);
  let g = post.getContext('2d')!;
  g.translate(pw / 2, POST * SIN * r + 2);
  g.fillStyle = metal(g, POST * r, steel);
  g.fillRect(-POST * r, 0, 2 * POST * r, top);
  g.fillStyle = 'rgba(40,44,60,0.35)';
  for (let j = 1; j < deep; j++) g.fillRect(-POST * r, top - (FIRST + STEP * (j - 0.5)) * r, 2 * POST * r, Math.max(1, r * 0.025));
  g.fillStyle = '#fbfcff';
  g.beginPath();
  g.ellipse(0, 0, POST * r, POST * SIN * r, 0, 0, 7);
  g.fill();

  const x = Math.ceil(BASE * r) + 4;
  const y = Math.ceil(top + POST * r) + 4;
  const all = canvas(Math.ceil(x + BASE * r * 1.5), Math.ceil(y + BASE * r));
  g = all.getContext('2d')!;
  g.translate(x, y);
  const disc = (dx: number, dy: number, size: number, fill: string | CanvasGradient) => {
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(dx, dy, size * r, size * SIN * r, 0, 0, 7);
    g.fill();
  };
  disc(0.2 * r, 0.2 * r, 1.13, 'rgba(3,5,22,0.4)');
  disc(0, 0.12 * r, BASE, metal(g, BASE * r, [[0, '#5c606d'], [0.35, '#b9bcc6'], [1, '#4d515d']]));
  disc(0, 0, BASE, metal(g, BASE * r, [[0, '#c3c6cf'], [0.35, '#f3f4f8'], [1, '#aeb2bd']]));
  g.drawImage(post, -pw / 2, -top - POST * SIN * r - 2);

  const cw = Math.ceil(0.76 * r) + 4;
  const cap = canvas(cw, cw);
  g = cap.getContext('2d')!;
  g.translate(cw / 2, cw / 2);
  const c = 0.36 * r;
  g.fillStyle = metal(g, c, steel);
  g.beginPath();
  g.ellipse(0, 0.16 * r, c, c * SIN, 0, 0, Math.PI);
  g.lineTo(-c, 0);
  g.lineTo(c, 0);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.ellipse(0, 0, c, c * SIN, 0, 0, 7);
  g.fill();

  const out = { all, post, cap, x, y };
  stands.set(k, out);
  return out;
}

export interface Spot { x: number; foot: number; left: number; top: number; w: number; h: number }
export interface Layout { r: number; spots: Spot[] }

/** Arranges the posts in one, two or three rows, whichever makes the biggest hoops. */
export function arrange(n: number, deep: number, width: number, height: number, most = 58): Layout {
  const wide = 2.5;
  const tall = postTop(deep) + BASE * SIN + 0.4;
  /** room above the top row for a hovering hoop */
  const over = 1.15;
  let best = { r: 0, rows: 1 };
  for (let rows = 1; rows <= 3; rows++) {
    const r = Math.min(most, width / (Math.ceil(n / rows) * wide), height / (rows * tall + (rows - 1) * 0.35 + over));
    // Another row has to be worth it: short rows are easier to take in.
    if (r > best.r * 1.12) best = { r, rows };
  }
  const { r, rows } = best;
  const per = Math.ceil(n / rows);
  // Spread out into spare room, but not so far that hoops have a long way to go.
  const dx = Math.min(width / per, r * 3.1);
  const rowH = Math.min((height - over * r) / rows, r * (tall + 0.9));
  const top = (height - rowH * rows - over * r) / 2 + over * r;
  const spots = Array.from({ length: n }, (_, i): Spot => {
    const row = Math.floor(i / per);
    const inRow = Math.min(per, n - row * per);
    const x = width / 2 + ((i % per) - (inRow - 1) / 2) * dx;
    const foot = top + rowH * row + (rowH - r * tall) / 2 + postTop(deep) * r + 0.1 * r;
    const first = row === 0 ? over * r : 0;
    return { x, foot, left: x - dx / 2, top: top + rowH * row - first, w: dx, h: rowH + first };
  });
  return { r, spots };
}
