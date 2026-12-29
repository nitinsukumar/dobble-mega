import { DEEP, hue, isDone, type Cols, type Move } from '../../../shared/stack/game.ts';
import { FIRST, HALF, PAINT, POST, STEP, TILT, arrange, hoop, postTop, stand, type Layout } from './hoops.ts';

/** One straight piece of a hoop's journey, in ms and CSS pixels. */
interface Leg { from: number; ms: number; x0: number; y0: number; x1: number; y1: number; ease: 'out' | 'both' | 'in' }
interface Ring { id: number; lane: number; level: number; up: boolean; x: number; y: number; legs: Leg[]; landed: number }
interface Bit { x: number; y: number; vx: number; vy: number; spin: number; turn: number; size: number; colour: string; born: number }

const RISE = 135;
const DROP = 165;
/** between one hoop and the next when several follow each other */
const FOLLOW = 150;

const EASE = {
  out: (t: number) => 1 - (1 - t) ** 2,
  both: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2),
  in: (t: number) => t * t,
};

/** One mark per colour, on a 40-wide square, for telling hoops apart without seeing colour. */
const MARKS = [
  'M20 30C11 23 9 18 11.5 14S18 12 20 16C22 12 26 10 28.5 14S29 23 20 30Z', // heart
  'M20 9.5 23 16.7 30.5 17.2 24.7 22 26.6 29.5 20 25.3 13.4 29.5 15.3 22 9.5 17.2 17 16.700Z', // star
  'M11 29C10 16 16 10 30 10C30 24 24 30 11 29Z', // leaf
  'M20 8.500C25 15.5 28 19.5 28 23.500A8 8 0 0 1 12 23.500C12 19.5 15 15.5 20 8.500Z', // drop
  'M20 9 30 20 20 31 10 20Z', // diamond
  'M20 10 31 29H9Z', // triangle
  'M25 10.500A10.5 10.5 0 1 0 30 25 9 9 0 0 1 25 10.500Z', // moon
  'M12 12H28V28H12Z', // square
];
let paths: Path2D[] | null = null;

export interface StageEvents {
  /** print each colour's mark on its hoops */
  shapes?: boolean;
  /** a hoop reached the hoops below it */
  land?(level: number): void;
  /** the last hoop of a colour came down */
  done?(): void;
}

/**
 * Draws one board and moves its hoops. `set` says where everything should be; the hoops get there by
 * sliding up their post, across, and down the next one, each following the one before.
 */
export class Stage {
  private g: CanvasRenderingContext2D;
  private rings = new Map<number, Ring>();
  private cols: Cols = [];
  private lay: Layout = { r: 0, spots: [] };
  private w = 0;
  private h = 0;
  private dpr = 1;
  private frame = 0;
  private caps = new Map<number, number>();
  private bits: Bit[] = [];
  private held: number | null = null;
  private hint: Move | null = null;
  private drag: { x: number; y: number } | null = null;
  private shake = { lane: -1, at: -1e9 };
  private calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private timers = new Set<ReturnType<typeof setTimeout>>();

  private el: HTMLCanvasElement;
  private on: StageEvents;

  constructor(el: HTMLCanvasElement, on: StageEvents) {
    this.el = el;
    this.on = on;
    this.g = el.getContext('2d')!;
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.timers.forEach(clearTimeout);
  }

  resize(w: number, h: number, lanes: number): Layout {
    this.w = w;
    this.h = h;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.el.width = Math.round(w * this.dpr);
    this.el.height = Math.round(h * this.dpr);
    this.el.style.width = `${w}px`;
    this.el.style.height = `${h}px`;
    this.lay = arrange(lanes, DEEP, w, h);
    // Everything goes straight to its place at the new size.
    for (const r of this.rings.values()) {
      if (r.lane >= lanes) continue;
      r.legs = [];
      [r.x, r.y] = this.rest(r.lane, r.level, r.up);
    }
    this.wake();
    return this.lay;
  }

  private hover(lane: number) {
    return this.lay.spots[lane].foot - (postTop(DEEP) + HALF - 0.16) * this.lay.r;
  }
  private rest(lane: number, level: number, up: boolean): [number, number] {
    const s = this.lay.spots[lane];
    return [s.x, up ? this.hover(lane) : s.foot - (FIRST + STEP * level) * this.lay.r];
  }

  set(cols: Cols, held: number | null, hint: Move | null) {
    const now = performance.now();
    const fresh = this.rings.size === 0;
    const before = this.cols;
    this.cols = cols;
    this.held = held;
    this.hint = hint;
    if (!this.lay.spots.length) return;
    const moving: { ring: Ring; lane: number; level: number; up: boolean }[] = [];
    cols.forEach((col, lane) => col.forEach((id, level) => {
      const up = lane === held && level === col.length - 1;
      const ring = this.rings.get(id);
      if (!ring) {
        const [x, y] = this.rest(lane, level, up);
        const r: Ring = { id, lane, level, up, x, y, legs: [], landed: -1e9 };
        this.rings.set(id, r);
        // A new board drops in from above.
        if (!this.calm) {
          r.y = -60 - level * 24;
          r.legs = [{ from: now + 60 + lane * 28 + level * 70, ms: 330, x0: x, y0: r.y, x1: x, y1: y, ease: 'in' }];
        }
      } else if (ring.lane !== lane || ring.level !== level || ring.up !== up) moving.push({ ring, lane, level, up });
    }));
    // The top hoop leads.
    moving.sort((a, b) => b.ring.level - a.ring.level);
    let last = now;
    moving.forEach(({ ring, lane, level, up }, i) => {
      const wait = i * (moving.length > DEEP ? 22 : FOLLOW);
      const end = this.send(ring, lane, level, up, now + wait);
      if (!up && ring.legs.length) {
        const far = level;
        this.later(end - now, () => {
          ring.landed = performance.now();
          if (moving.length <= DEEP) this.on.land?.(far);
        });
      }
      last = Math.max(last, end);
    });
    cols.forEach((_, lane) => {
      if (!isDone(cols, lane)) this.caps.delete(lane);
      else if (!this.caps.has(lane)) {
        const at = fresh ? now : last + 40;
        this.caps.set(lane, at);
        if (!fresh && before.length) this.later(at - now, () => {
          this.burst(lane);
          this.on.done?.();
        });
      }
    });
    this.wake();
  }

  private later(ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
      this.wake();
    }, Math.max(0, ms));
    this.timers.add(t);
  }

  /** Plans a hoop's way to its new place; returns when it gets there. */
  private send(ring: Ring, lane: number, level: number, up: boolean, at: number): number {
    this.step(ring, performance.now());
    const [x1, y1] = this.rest(lane, level, up);
    const legs: Leg[] = [];
    let [x, y, t] = [ring.x, ring.y, at];
    const go = (nx: number, ny: number, ms: number, ease: Leg['ease']) => {
      if (Math.hypot(nx - x, ny - y) < 0.5) return;
      legs.push({ from: t, ms, x0: x, y0: y, x1: nx, y1: ny, ease });
      [x, y, t] = [nx, ny, t + ms];
    };
    if (ring.lane !== lane) {
      const lift = this.hover(ring.lane);
      // Slide clear of the old post first, unless it is off it already.
      if (y > lift && Math.abs(x - this.lay.spots[ring.lane].x) < 1) go(x, lift, RISE, 'out');
      const over = this.hover(lane);
      go(x1, over, 130 + Math.min(170, Math.hypot(x1 - x, over - y) * 0.75), 'both');
    } else if (Math.abs(x - x1) > 1) go(x1, this.hover(lane), 120, 'both');
    go(x1, y1, up ? RISE : DROP * (0.6 + 0.4 * Math.min(1, Math.abs(y1 - y) / (4 * STEP * this.lay.r))), up ? 'out' : 'in');
    Object.assign(ring, { lane, level, up, legs });
    if (this.calm) {
      ring.legs = [];
      [ring.x, ring.y] = [x1, y1];
      return at;
    }
    return t;
  }

  /** The held hoop follows a finger; null lets it go. */
  pull(to: { x: number; y: number } | null) {
    if (!to && this.drag && this.held !== null) {
      const col = this.cols[this.held] ?? [];
      const id = col.length ? col[col.length - 1] : undefined;
      const ring = id === undefined ? undefined : this.rings.get(id);
      if (ring) {
        [ring.x, ring.y] = [this.drag.x, this.drag.y];
        ring.legs = [];
        ring.up = false; // so the next `set` sends it on from here
        ring.level = -1;
      }
    }
    this.drag = to;
    this.wake();
  }
  /** Lifted hoop says no. */
  refuse(lane: number) {
    this.shake = { lane, at: performance.now() };
    this.wake();
  }

  private burst(lane: number) {
    if (this.calm) return;
    const { x, foot } = this.lay.spots[lane];
    const r = this.lay.r;
    const born = performance.now();
    for (let i = 0; i < 34; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.15;
      const v = r * (0.006 + Math.random() * 0.0085);
      this.bits.push({
        x, y: foot - postTop(DEEP) * r, vx: Math.cos(a) * v, vy: Math.sin(a) * v, spin: Math.random() * 6, turn: (Math.random() - 0.5) * 0.02,
        size: r * (0.09 + Math.random() * 0.13), colour: PAINT[i % PAINT.length], born: born + Math.random() * 130,
      });
    }
  }

  /** Moves a hoop along its way. True while it still has somewhere to go. */
  private step(ring: Ring, now: number): boolean {
    while (ring.legs.length) {
      const l = ring.legs[0];
      const t = (now - l.from) / l.ms;
      if (t < 1) {
        if (t > 0) {
          const k = EASE[l.ease](t);
          ring.x = l.x0 + (l.x1 - l.x0) * k;
          ring.y = l.y0 + (l.y1 - l.y0) * k;
        }
        return true;
      }
      [ring.x, ring.y] = [l.x1, l.y1];
      ring.legs.shift();
    }
    return false;
  }

  private wake() {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.draw());
  }

  private draw() {
    this.frame = 0;
    const { g, lay, dpr } = this;
    if (!lay.spots.length || !lay.r) return;
    const now = performance.now();
    let busy = false;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    // Pictures are made for whole device pixels, so they stay sharp.
    const pr = Math.max(6, Math.round(lay.r * dpr));
    const st = stand(pr, DEEP);
    const put = (img: HTMLCanvasElement, x: number, y: number, sx = 1, sy = 1) => g.drawImage(img, x, y, (img.width / dpr) * sx, (img.height / dpr) * sy);

    const onPost: Ring[][] = lay.spots.map(() => []);
    const flying: Ring[] = [];
    for (const ring of this.rings.values()) {
      if (this.step(ring, now)) busy = true;
      if (ring.lane >= lay.spots.length) continue;
      // Travelling between posts: in front of everything.
      const across = ring.legs.length > 0 && ring.legs[0].ease === 'both' && now >= ring.legs[0].from;
      const lane = across ? -1 : lay.spots.findIndex((s) => Math.abs(s.x - ring.x) < 1 && ring.y < s.foot + 1 && ring.y >= s.foot - (postTop(DEEP) + HALF) * lay.r);
      if (lane < 0 || ring.up || this.isDragged(ring)) flying.push(ring);
      else onPost[lane].push(ring);
    }

    const ringAt = (ring: Ring, x: number, y: number, post: { x: number; foot: number } | null) => {
      const s = hoop(pr, hue(ring.id));
      // A soft squash as it lands.
      const since = (now - ring.landed) / 190;
      let sq = 0;
      if (since >= 0 && since < 1) {
        sq = Math.sin(since * Math.PI) * 0.09 * (1 - since * 0.4);
        busy = true;
      }
      const [w, h] = [s.w / dpr, s.h / dpr];
      const [sx, sy] = [1 + sq * 0.5, 1 - sq];
      const [left, top] = [x - (w * sx) / 2, y - (h * sy) / 2 + h * sq * 0.5];
      put(s.all, left, top, sx, sy);
      const tip = post ? post.foot - postTop(DEEP) * lay.r : 0;
      if (post && y > tip) {
        const crop = Math.min(st.post.height, Math.round((y - tip + POST * Math.sin(TILT) * lay.r) * dpr) + 2);
        g.drawImage(st.post, 0, 0, st.post.width, crop, post.x - st.post.width / dpr / 2, tip - POST * Math.sin(TILT) * lay.r - 2 / dpr, st.post.width / dpr, crop / dpr);
        put(s.front, left, top, sx, sy);
      }
      if (this.on.shapes) {
        paths ??= MARKS.map((d) => new Path2D(d));
        const k = (lay.r * 0.5) / 20;
        g.save();
        g.translate(x, y + lay.r * 0.44);
        g.scale(k, k * 0.92);
        g.translate(-20, -20);
        g.fillStyle = '#fff';
        g.strokeStyle = 'rgba(20,10,40,0.55)';
        g.lineWidth = 2.5;
        const mark = paths[hue(ring.id)];
        g.stroke(mark);
        g.fill(mark);
        g.restore();
      }
    };

    lay.spots.forEach((s, i) => {
      if (this.hint && (this.hint[0] === i || this.hint[1] === i)) {
        busy = true;
        const k = 0.5 + 0.5 * Math.sin(now / 170 + (this.hint[1] === i ? Math.PI : 0));
        g.save();
        g.translate(s.x, s.foot + lay.r * 0.05);
        g.scale(1, Math.sin(TILT));
        g.strokeStyle = `rgba(255,255,255,${0.45 + 0.5 * k})`;
        g.lineWidth = lay.r * (0.1 + 0.08 * k);
        g.beginPath();
        g.arc(0, 0, lay.r * 1.24, 0, 7);
        g.stroke();
        g.restore();
      }
      put(st.all, s.x - st.x / dpr, s.foot - st.y / dpr);
      for (const ring of onPost[i].sort((a, b) => b.y - a.y)) ringAt(ring, ring.x, ring.y, s);
      const cap = this.caps.get(i);
      if (cap !== undefined) {
        const t = (now - cap) / 220;
        if (t < 1) busy = true;
        if (t > 0) {
          const k = t >= 1 ? 1 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
          const size = (st.cap.width / dpr) * k;
          g.drawImage(st.cap, s.x - size / 2, s.foot - postTop(DEEP) * lay.r - size / 2, size, size);
        }
      }
    });

    for (const ring of flying.sort((a, b) => b.y - a.y)) {
      let { x, y } = ring;
      if (this.isDragged(ring) && this.drag) ({ x, y } = this.drag);
      else if (ring.up && !ring.legs.length && !this.calm) {
        y += Math.sin(now / 260) * lay.r * 0.045;
        busy = true;
      }
      const s = (now - this.shake.at) / 260;
      if (s < 1 && ring.lane === this.shake.lane) {
        x += Math.sin(s * Math.PI * 5) * lay.r * 0.2 * (1 - s);
        busy = true;
      }
      const post = lay.spots[ring.lane];
      const across = ring.legs.length > 0 && ring.legs[0].ease === 'both';
      ringAt(ring, x, y, !across && !this.isDragged(ring) && Math.abs(post.x - x) < 1 ? post : null);
    }

    this.bits = this.bits.filter((b) => now - b.born < 1300);
    for (const b of this.bits) {
      const t = now - b.born;
      if (t < 0) continue;
      const a = b.spin + b.turn * t;
      g.save();
      g.globalAlpha = Math.min(1, (1300 - t) / 350);
      g.translate(b.x + b.vx * t, b.y + b.vy * t + lay.r * 0.0000085 * t * t);
      g.rotate(a);
      g.scale(1, Math.cos(a * 1.7));
      g.fillStyle = b.colour;
      g.fillRect(-b.size, -b.size * 0.7, b.size * 2, b.size * 1.4);
      g.restore();
    }
    if (busy || this.bits.length) this.wake();
  }

  private isDragged(ring: Ring) {
    if (!this.drag || this.held === null) return false;
    const col = this.cols[this.held];
    return !!col && col[col.length - 1] === ring.id;
  }
}
