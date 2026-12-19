import { bob, geometry, type State } from '../../../shared/bellwether-physics.ts';
import { STORM_NOTES } from '../../../shared/bellwether.ts';

/**
 * The tower scene, drawn as in the reference demo (bellwether-kit/reference): dark teal clock
 * housing, brass bells and ball, green trolley, a short trail, bell recoil and a halo on each ring.
 * It is imperative on purpose: the loop updates attributes every frame without React.
 */

const NS = 'http://www.w3.org/2000/svg';
function el<K extends keyof SVGElementTagNameMap>(tag: K, parent: Element, attrs: Record<string, string | number> = {}) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.append(e);
  return e;
}

export const SCENE = `
<defs>
<radialGradient id="bw-sky"><stop stop-color="#305354"/><stop offset="1" stop-color="#13292e"/></radialGradient>
<linearGradient id="bw-metal"><stop stop-color="#8a693c"/><stop offset=".2" stop-color="#d8af73"/><stop offset=".45" stop-color="#ffdb95"/><stop offset=".7" stop-color="#cca568"/><stop offset="1" stop-color="#845d38"/></linearGradient>
<radialGradient id="bw-brass" cx="34%" cy="27%" r="80%"><stop stop-color="#fff2c4"/><stop offset=".38" stop-color="#efc782"/><stop offset=".8" stop-color="#b7864c"/><stop offset="1" stop-color="#765330"/></radialGradient>
<pattern id="bw-ticks" width="8" height="5" patternUnits="userSpaceOnUse"><path d="M0 0v4" stroke="#d9c091" opacity=".5"/></pattern>
</defs>
<rect width="400" height="278" fill="url(#bw-sky)"/>
<g fill="none" stroke="#6a8476" opacity=".33"><path d="M12 243V92Q13 17 93 17H307Q387 17 388 92V243M18 242V94Q20 23 94 23H306Q380 23 382 93v149"/><circle cx="203" cy="126" r="87" stroke-dasharray="1 7"/><circle cx="203" cy="126" r="95" opacity=".4"/><path d="M203 25v20M203 208v15M98 126h20m177 0h12"/></g>
<g fill="#a2aaa0"><circle cx="14" cy="13" r="2"/><circle cx="386" cy="13" r="2"/></g>
<g data-k="hangers"></g>
<path d="M75 83h172" stroke="#061b20" stroke-width="9"/><path d="M75 80h172" stroke="url(#bw-metal)" stroke-width="5"/><rect x="75" y="77" width="172" height="4" fill="url(#bw-ticks)"/><path d="M75 75v12m172-12v12" stroke="#bda078" stroke-width="3"/>
<g data-k="mark"></g>
<g data-k="bells"></g>
<g data-k="ghost" opacity=".55"></g>
<path data-k="trail" fill="none" stroke="#c6ad76" stroke-opacity=".3" stroke-width="2" stroke-dasharray="2 4"/>
<line data-k="wire" y1="95" stroke="#f3dbac" stroke-width="1.8"/><g data-k="trolley"><rect x="-13" y="78" width="26" height="15" rx="5" fill="#85cbb0" stroke="#b7eed2"/><circle cy="93" r="4" fill="#325b56" stroke="#8fbca2"/></g><circle data-k="ball" r="10" fill="url(#bw-brass)" stroke="#f5d093"/>
<g data-k="labels" fill="#c2bba5" font-family="Georgia, serif" text-anchor="middle" font-size="13"></g>`;

interface BellView { g: SVGGElement; halo: SVGCircleElement; ring: SVGCircleElement; label: SVGTextElement }

export class Tower {
  private readonly part: (k: string) => SVGElement;
  private bells: BellView[] = [];
  private trail: { x: number; y: number }[] = [];
  private lastTrail = -1;
  private ghost: { wire: SVGLineElement; trolley: SVGGElement; ball: SVGCircleElement } | null = null;
  /** when each bell was last struck by the opponent (performance.now ms) */
  private oppRung: number[] = [];
  reducedMotion = false;

  readonly svg: SVGSVGElement;
  constructor(svg: SVGSVGElement) {
    this.svg = svg;
    svg.setAttribute('viewBox', `0 0 ${geometry.width} ${geometry.height}`);
    svg.innerHTML = SCENE;
    this.part = (k) => svg.querySelector(`[data-k="${k}"]`) as SVGElement;
  }

  /** Rebuild hangers, bells and labels for a tower's anchors (C, E, G in array order). */
  setAnchors(anchors: readonly (readonly [number, number])[], label: (i: number) => string = (i) => STORM_NOTES[i]) {
    const hangers = this.part('hangers'), bells = this.part('bells'), labels = this.part('labels');
    this.oppRung = anchors.map(() => -1e9);
    hangers.replaceChildren();
    bells.replaceChildren();
    labels.replaceChildren();
    this.bells = anchors.map(([x, y], i) => {
      el('path', hangers, { d: `M${x} 24V${y}`, stroke: '#768b7f', 'stroke-width': 1 });
      el('circle', hangers, { cx: x, cy: y, r: 3, fill: '#b69d75' });
      const g = el('g', bells, { transform: `translate(${x} ${y})` });
      const halo = el('circle', g, { cy: 31, r: 22, fill: 'none', stroke: '#ffe6a5', 'stroke-width': 1.5, opacity: 0 });
      const ring = el('circle', g, { cy: 31, r: 16, fill: 'none', stroke: '#ff9a8a', 'stroke-width': 2, 'stroke-dasharray': '3 3', opacity: 0 });
      el('path', g, { d: 'M0 0v15', stroke: '#c3ab81', 'stroke-width': 2 });
      el('circle', g, { cy: 39, r: 3.5, fill: '#b28d58' });
      el('path', g, { d: 'M-13 35Q-8 31 -8 24Q-8 16 0 16Q8 16 8 24Q8 31 13 35L13 37Q0 40 -13 37Z', fill: 'url(#bw-metal)', stroke: '#e1ba7c', 'stroke-width': 0.9 });
      el('path', g, { d: 'M-10 33Q0 35 10 33', stroke: '#8c6c44', fill: 'none' });
      const text = el('text', labels, { x, y: anchors.length > 4 ? 268 : 255 });
      text.textContent = label(i);
      return { g, halo, ring, label: text };
    });
    const leftToRight = anchors.map(([x], i) => ({ x, name: label(i) })).sort((a, b) => a.x - b.x);
    this.svg.setAttribute('aria-label', `A brass pendulum hangs from a green trolley. Bells from left to right: ${leftToRight.map((bell) => bell.name).join(', ')}.`);
    this.clearTrail();
  }

  clearTrail() {
    this.trail = [];
    this.lastTrail = -1;
  }

  /** Highlights the bell labels: the next goal note, and notes already rung in order. */
  setLabelState(state: ('next' | 'done' | 'bad' | 'quiet' | '')[]) {
    this.bells.forEach((b, i) => b.label.setAttribute('class', state[i] ? `bw-label-${state[i]}` : ''));
  }

  /** A mark on the rail at a world x (the hint's endpoint), or none. */
  setMark(x: number | null) {
    const g = this.part('mark');
    g.replaceChildren();
    if (x === null) return;
    el('path', g, { d: `M${x} 66v26`, stroke: '#f2be73', 'stroke-width': 2, 'stroke-dasharray': '3 2' });
    el('path', g, { d: `M${x - 5} 64h10l-5 6z`, fill: '#f2be73' });
  }

  showGhost(on: boolean) {
    const g = this.part('ghost');
    if (!on) {
      g.replaceChildren();
      this.ghost = null;
      return;
    }
    if (this.ghost) return;
    const wire = el('line', g, { y1: 95, stroke: '#ffb3a6', 'stroke-width': 1.4, 'stroke-dasharray': '3 2' });
    const trolley = el('g', g);
    el('rect', trolley, { x: -11, y: 80, width: 22, height: 11, rx: 4, fill: 'none', stroke: '#ffb3a6', 'stroke-width': 1.5 });
    const ball = el('circle', g, { r: 9, fill: '#ff8f7d', 'fill-opacity': 0.35, stroke: '#ffb3a6', 'stroke-width': 1.5 });
    this.ghost = { wire, trolley, ball };
  }

  drawGhost(s: State | null) {
    if (!this.ghost) return;
    const { wire, trolley, ball } = this.ghost;
    const vis = s ? '1' : '0';
    for (const e of [wire, trolley, ball]) e.setAttribute('opacity', vis);
    if (!s) return;
    const p = bob(s);
    trolley.setAttribute('transform', `translate(${s.x} 0)`);
    ball.setAttribute('cx', String(p.x));
    ball.setAttribute('cy', String(p.y));
    wire.setAttribute('x1', String(s.x));
    wire.setAttribute('x2', String(p.x));
    wire.setAttribute('y2', String(p.y));
  }

  oppRing(i: number) {
    this.oppRung[i] = performance.now();
  }

  draw(s: State) {
    const p = bob(s);
    this.part('trolley').setAttribute('transform', `translate(${s.x} 0)`);
    const ball = this.part('ball');
    ball.setAttribute('cx', String(p.x));
    ball.setAttribute('cy', String(p.y));
    const wire = this.part('wire');
    wire.setAttribute('x1', String(s.x));
    wire.setAttribute('x2', String(p.x));
    wire.setAttribute('y2', String(p.y));
    if (this.reducedMotion) this.part('trail').setAttribute('d', '');
    else {
      if (s.time - this.lastTrail > 0.027 || s.time < this.lastTrail) {
        this.lastTrail = s.time;
        this.trail.push(p);
        if (this.trail.length > 11) this.trail.shift();
      }
      this.part('trail').setAttribute('d', this.trail.map((q, i) => `${i ? 'L' : 'M'}${q.x} ${q.y}`).join(' '));
    }
    const now = performance.now();
    s.bells.forEach((b, i) => {
      const v = this.bells[i];
      if (!v) return;
      v.g.setAttribute('transform', `translate(${b.x} ${b.y}) rotate(${(-b.a * 180) / Math.PI})`);
      const glow = Math.max(0, 1 - (s.time - b.last) / 0.65);
      v.halo.setAttribute('opacity', String(glow));
      v.halo.setAttribute('r', String(this.reducedMotion ? 22 : 18 + 12 * (1 - glow)));
      const opp = Math.max(0, 1 - (now - this.oppRung[i]) / 650);
      v.ring.setAttribute('opacity', String(opp));
    });
  }
}
