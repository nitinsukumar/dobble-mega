/** How far the thumb pushes for full speed, and how little is ignored, in CSS pixels. */
export const REACH = 40;
const DEAD = 7;
/** Slide further than this and the centre trails behind, so turning back never takes a long trip. */
const SLACK = 80;

/**
 * A thumb stick measured from wherever the thumb lands, so nobody has to look for it.
 * The one drawn on screen stays put: only its knob moves.
 */
export class Stick {
  id: number | null = null;
  baseX = 0;
  baseY = 0;
  /** -1 to 1 each way; 1 long is full walking speed */
  vx = 0;
  vy = 0;

  press(id: number, x: number, y: number) {
    this.id = id;
    this.center(x, y);
  }

  center(x: number, y: number) {
    this.baseX = x;
    this.baseY = y;
    this.vx = this.vy = 0;
  }

  move(x: number, y: number) {
    const dx = x - this.baseX;
    const dy = y - this.baseY;
    const d = Math.hypot(dx, dy);
    if (d < DEAD) {
      this.vx = this.vy = 0;
      return;
    }
    if (d > SLACK) {
      this.baseX = x - (dx / d) * SLACK;
      this.baseY = y - (dy / d) * SLACK;
    }
    const push = Math.min(1, (d - DEAD) / (REACH - DEAD));
    this.vx = (dx / d) * push;
    this.vy = (dy / d) * push;
  }

  release() {
    this.id = null;
    this.vx = this.vy = 0;
  }
}
