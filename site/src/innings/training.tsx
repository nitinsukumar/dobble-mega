import { useMemo, useRef, useState } from 'react';
import { player, type Career, type Skill } from '../../../shared/innings/career.ts';
import { illegal, menAt, planField, type Spot } from '../../../shared/innings/field.ts';
import { strike } from '../../../shared/innings/flight.ts';
import type { Level } from '../../../shared/innings/nets.ts';
import { GAMES, MARKS, MEDAL, STANDARD, mark, medalFor, newBat, newBowl, newPuzzle, nextBall, playBall, scoreBat, scoreBowl, send, tally, type BatGame, type BowlGame, type Tally } from '../../../shared/innings/training.ts';
import { Bat, type Facing } from './bat.tsx';
import { newWork } from '../../../shared/innings/plans.ts';
import { facingId } from '../../../shared/innings/spell.ts';
import { Bowl, plansOf, type Attack } from './bowl.tsx';
import { FieldMap } from './captain.tsx';
import { Drill } from './drills.tsx';
import { colorsOf, kit } from './kits.ts';
import type { FaceId } from './people.ts';
import { unlock } from './sound.ts';
import type { View } from './view.ts';

export function Medal({ n, title }: { n: number; title?: string }) {
  return <span className={`in-medal in-medal-${n}`} role="img" aria-label={title ?? MEDAL[n]} />;
}

function facing(g: BatGame, view: View): Facing {
  const game = GAMES[g.skill];
  return {
    level: g.tier, side: g.side, spin: g.bowler.spin, calls: g.skill === 'running' || g.skill === 'finish' ? 'me' : 'auto', men: () => g.men,
    next: () => { const d = nextBall(g); view.marks(g.marks); return d; }, face: (d, s) => playBall(g, d, s), book: (r) => scoreBat(g, r), more: () => g.go < game.goes, gate: () => g.gate,
    hint: () => (g.go === 0 ? { gaps: 'The ring on the map is where to hit it.', short: 'Ribs: pull it. Over your head: leave it.', power: 'Hold, then flick.', running: 'Tap after the hit to run.', finish: 'Tap after the hit to run.' }[g.skill as string] ?? 'Flick where you want to hit it.' : g.said),
    score: () => ({ big: g.points, small: `${game.goes - g.go} to go`, about: next(g.skill, g.tier, g.points), last: g.log.slice(-6) }),
  };
}
const next = (skill: Skill, tier: Level, points: number) => { const m = MARKS[skill][tier].find((x) => x > points); return m === undefined ? 'That’s gold' : `${MEDAL[MARKS[skill][tier].indexOf(m) + 1]} at ${m}`; };
function attack(g: BowlGame, view: View): Attack {
  const game = GAMES[g.skill];
  const side = () => (g.skill === 'swing' ? `Take it past the cone on the ${g.way === 1 ? 'right' : 'left'} as you look.` : '');
  const plans = g.skill === 'fool' ? plansOf(newWork(), g.bowler, g.side, () => facingId(g.spell)) : undefined;
  return {
    plans, level: g.tier, bowler: g.bowler, side: g.side, men: () => g.men, deliver: (a) => send(g, a, plans?.target()), mine: () => false,
    book: (b) => { scoreBowl(g, b); if (!plans) setTimeout(() => view.marks(g.marks), 900); }, more: () => g.go < game.goes,
    hint: () => [g.go === 0 && g.skill !== 'swing' ? 'Hold, slide the mark, and let go as the ring closes.' : g.said, side()].filter(Boolean).join(' '),
    score: () => ({ big: g.points, small: `${game.goes - g.go} to go`, about: next(g.skill, g.tier, g.points), last: g.log.slice(-6) }),
  };
}

/** One session on one skill. `onDone` hears the points; leaving early costs nothing and earns nothing. */
export function Training({ stage, c, skill, tier, onDone, onLeave }: { stage: () => Promise<View>; c: Career; skill: Skill; tier: Level; onDone: (medal: number) => number; onLeave: () => void }) {
  const game = GAMES[skill];
  const [at, setAt] = useState<'intro' | 'loading' | 'play' | 'done' | 'broken'>('intro');
  const [points, setPoints] = useState(0);
  const [grew, setGrew] = useState(0);
  const view = useRef<View | null>(null);
  const on = useRef<Facing | Attack | null>(null);
  const [seed, setSeed] = useState(() => 1 + Math.floor(Math.random() * 2 ** 30));
  const done = (n: number) => {
    view.current?.marks([]);
    setPoints(n);
    setGrew(onDone(medalFor(skill, tier, n)));
    setAt('done');
  };
  const leave = () => { view.current?.marks([]); onLeave(); };
  const start = async () => {
    unlock();
    if (game.kind === 'puzzle') return setAt('play');
    setAt('loading');
    try {
      const v = (view.current = await stage());
      const p = player(c, 'test');
      const colors = colorsOf(c.club);
      const mine = { face: c.me.face as FaceId, kit: kit(colors, p, { number: c.me.number || undefined, mirror: (game.kind === 'bat' ? p.hand : p.arm) === -1 }) };
      const plain = { shirt: '#e8e6dc', trousers: '#d8d5c8', trim: '#20304f', cap: '#20304f' };
      const them = kit(plain);
      const side = p.hand;
      if (game.kind === 'bat') {
        const g = newBat(skill, tier, side, seed);
        await v.cast({ batter: { ...mine, cap: colors.cap }, bowler: { face: g.bowler.spin ? 'dev' : 'marlon', kit: them }, side, spin: g.bowler.spin, pitch: 'true' }, g.men);
        on.current = facing(g, v);
        (on.current as Facing & { game?: BatGame }).game = g;
      } else {
        const g = newBowl(game.kind === 'bowl' ? skill : 'length', tier, p.style ?? 'swing', p.arm, 1, seed);
        const men = game.kind === 'bowl' ? g.men : menAt(planField(0, 4, false), 1, false);
        await v.cast({ batter: { face: 'will', kit: them, cap: plain.cap }, bowler: { ...mine, arm: p.arm }, side: 1, spin: game.kind === 'bowl' && g.bowler.spin, pitch: 'true' }, men);
        if (game.kind === 'bowl') { on.current = attack(g, v); (on.current as Attack & { game?: BowlGame }).game = g; v.marks(g.marks); }
      }
      setAt('play');
    } catch (e) {
      console.error(e);
      view.current = null;
      setAt('broken');
    }
  };
  const over = () => done((on.current as unknown as { game: { points: number } }).game.points);
  if (at === 'play') {
    if (game.kind === 'puzzle') return <Puzzles tier={tier} seed={seed} goes={game.goes} onDone={done} onLeave={leave} />;
    if (game.kind === 'bat') return <Bat key={seed} view={view.current!} on={on.current as Facing} finish="Leave the session" onDone={over} onFinish={leave} />;
    if (game.kind === 'bowl') return <Bowl key={seed} view={view.current!} on={on.current as Attack} finish="Leave the session" onDone={over} onFinish={leave} />;
    return <Drill key={seed} view={view.current!} task={game.kind} level={tier} seed={seed} goes={game.goes} onDone={(good, goes) => (goes < game.goes ? leave() : done(good))} />;
  }
  if (at === 'loading') return <div className="in-card in-mid"><p className="in-lede" role="status">Setting up the nets…</p></div>;
  if (at === 'broken') return <div className="in-card in-mid"><p className="in-lede">The nets couldn’t open. They need 3D graphics and a connection the first time.</p><button type="button" className="in-go" onClick={leave}>Back</button></div>;
  if (at === 'done') {
    const medal = medalFor(skill, tier, points);
    const more = MARKS[skill][tier][medal];
    return (
      <div className="in-card in-menu" role="dialog" aria-label="How it went">
        <h1 className="in-h">{medal ? MEDAL[medal] : 'No medal this time'}</h1>
        <p className="in-lede">{points} {game.unit}{more !== undefined ? `. ${MEDAL[medal + 1]} is ${more}.` : '. You can’t do better than that here.'}</p>
        <p className="in-lede">{grew > 0.002 ? `${game.name} is up ${Math.max(1, Math.round(grew * 100))} to ${Math.round(c.skills[skill].at * 100)}.` : 'You’ve learnt all you can at this standard. Move up to keep improving.'}</p>
        <button type="button" className="in-go" onClick={leave}>Done</button>
        <button type="button" className="in-quiet" onClick={() => setSeed((n) => n + 1)} hidden>Again</button>
      </div>
    );
  }
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={leave}>Back</button>
      <h1 className="in-h">{game.name}</h1>
      <p className="in-lede">{game.how}</p>
      <ul className="in-marks" aria-label="Medals">{MARKS[skill][tier].map((m, i) => <li key={m}><Medal n={i + 1} /><span>{MEDAL[i + 1]}</span><b>{m}</b></li>)}</ul>
      <button type="button" className="in-go" onClick={() => void start()}>Start</button>
      <p className="in-note">{STANDARD[tier]} standard, {game.goes} {game.kind === 'puzzle' ? 'batters' : 'goes'}. It takes a day, and it’ll tire you a little.</p>
    </div>
  );
}

/** Where a batter likes to hit it, and nine people to stop them. */
function Puzzles({ tier, seed, goes, onDone, onLeave }: { tier: Level; seed: number; goes: number; onDone: (points: number) => void; onLeave: () => void }) {
  const [n, setN] = useState(0);
  const [got, setGot] = useState<number[]>([]);
  const p = useMemo(() => newPuzzle(tier, seed + n * 101), [tier, seed, n]);
  const usual = () => menAt(planField(0, 4, false), 1, false).slice(1, 10).map((f): Spot => ({ x: f.x, y: f.y }));
  const [spots, setSpots] = useState<Spot[]>(usual);
  const [seen, setSeen] = useState<Tally | null>(null);
  const likes = useMemo(() => p.shots.map((s) => { const h = strike(s.at, s.v); const end = h.at[Math.min(h.at.length - 1, h.rope ?? Infinity, 720)]!; return { x: end.x, y: end.y, kind: h.carry > 12 ? 'air' : 'low' }; }), [p]);
  const wrong = illegal(spots, p.limit, true);
  const score = seen ? mark(p, seen) : 0;
  const go = () => {
    const all = [...got, score];
    if (all.length >= goes) return onDone(Math.round(all.reduce((a, b) => a + b, 0) / all.length));
    setGot(all);
    setN(n + 1);
    setSpots(usual());
    setSeen(null);
  };
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={onLeave}>Leave the session</button>
      <h1 className="in-h">Batter {n + 1} of {goes}</h1>
      <p className="in-lede">{seen ? `${seen.caught} caught and ${seen.runs} runs from ${p.shots.length} balls. That’s ${score} out of 100.` : `${p.name}. Put your fielders where the lines go.`}</p>
      <FieldMap spots={spots} onMove={(s) => !seen && setSpots(s)} onDrop={() => undefined} lines={seen ? seen.lines.map((l) => ({ x: l.x, y: l.y, kind: l.out ? 'out' : l.runs >= 4 ? 'four' : 'low' })) : likes} />
      {!seen && <p className="in-keys"><span className="in-key-low">Along the ground</span><span className="in-key-air">In the air</span></p>}
      {wrong && !seen && <p className="in-note" role="status">{wrong}</p>}
      {seen ? <button type="button" className="in-go" onClick={go}>{got.length + 1 >= goes ? 'Finish' : 'Next batter'}</button> : <button type="button" className="in-go" disabled={!!wrong} onClick={() => setSeen(tally(p, menAt(spots, 1, false)))}>Bowl to them</button>}
      {!seen && <p className="in-note">Up to {p.limit} outside the circle. Drag anyone to move them.</p>}
    </div>
  );
}
