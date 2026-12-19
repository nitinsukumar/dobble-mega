import { useEffect, useReducer, useRef } from 'react';
import { Link } from 'wouter';
import { GameHubLink } from '../GameHubLink.tsx';
import { NOTES } from '../../../shared/bellwether.ts';
import { FreeRunner } from './runner.ts';
import { attachSlider, placeKnob } from './slider.ts';
import { Tower } from './tower.ts';
import { SoundButton } from './SoundButton.tsx';

const TITLES = ['Two bells, one move', 'One bell ringing', 'Two bells in one move!', 'All three in one move!'];

/** The original tower as the reference demo plays it: it carries on from wherever it is. */
export function FreePage() {
  const svg = useRef<SVGSVGElement>(null);
  const pad = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const runner = useRef<FreeRunner | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const tower = new Tower(svg.current!);
    tower.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const r = new FreeRunner(tower, redraw);
    r.onFrame = () => pad.current && knob.current && placeKnob(pad.current, knob.current, r.target());
    runner.current = r;
    r.start();
    const detach = attachSlider(pad.current!, () => runner.current);
    return () => { detach(); r.stop(); runner.current = null; };
  }, []);

  const played = runner.current ? [...runner.current.played] : [];
  const n = played.length;
  const hint = [
    'Slide right, lift your thumb, and watch the ball swing.',
    'Let the ball coast. A different bell makes a pair.',
    `You rang ${played.map((i) => NOTES[i]).join(' and ')}. Reset to try that swing again.`,
    'You rang C, E and G with a single slide.',
  ][n];

  return (
    <div className="bw-play">
      <header className="bw-bar">
        <Link href="/towers" className="bw-back" aria-label="Back">‹</Link>
        <div className="bw-heading"><b>Free play</b><span>The original tower</span></div>
        <GameHubLink compact />
        <SoundButton />
        <button type="button" className="bw-btn" onClick={() => runner.current?.reset()}>Reset</button>
      </header>
      <section className="bw-stage" aria-label="Bell tower">
        <svg ref={svg} role="img" />
      </section>
      <div className="bw-info" aria-live="polite" aria-atomic="true">
        <h2>{TITLES[n]}</h2>
        <p>{hint}</p>
      </div>
      <section className="bw-dock">
        <div className="bw-foot">
          <label id="bw-padlabel">Trolley control</label>
          <span className="bw-score">{n} bell{n === 1 ? '' : 's'} this move</span>
        </div>
        <div ref={pad} className="bw-pad" tabIndex={0} role="slider" aria-labelledby="bw-padlabel" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}>
          <div className="bw-line">
            <span ref={knob} className="bw-knob" aria-hidden="true">↔</span>
          </div>
        </div>
      </section>
    </div>
  );
}
