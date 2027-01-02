import { useMemo, useRef, useState } from 'react';
import { couldGrow, player, trouble, type Career, type Skill } from '../../../shared/innings/career.ts';
import { illegal, menAt, planField, type Spot } from '../../../shared/innings/field.ts';
import { strike } from '../../../shared/innings/flight.ts';
import type { Level } from '../../../shared/innings/nets.ts';
import { GAMES, MARKS, MEDAL, ROUNDS, STANDARD, asks, mark, roundOf, medalFor, newBat, newBowl, newPuzzle, nextBall, playBall, scoreBat, scoreBowl, send, tally, isDuel, type BatGame, type BowlGame, type Tally, type Trial } from '../../../shared/innings/training.ts';
import { EVERY } from '../../../shared/innings/batting.ts';
import { Bat, usualPower, type Facing } from './bat.tsx';
import { newWork, WEAK_SAYS, type Way } from '../../../shared/innings/plans.ts';
import { TAG_SAYS, type Tag } from '../../../shared/innings/notebook.ts';
import { DOES } from '../../../shared/innings/skills.ts';
import { facingId, weakIn } from '../../../shared/innings/spell.ts';
import { Bowl, plansOf, usualPace, type Attack } from './bowl.tsx';
import { count, Pick } from './bits.tsx';
import { FieldMap } from './captain.tsx';
import { Drill } from './drills.tsx';
import { colorsOf, kit } from './kits.ts';
import type { FaceId } from './people.ts';
import { unlock } from './sound.ts';
import type { View } from './view.ts';

export function Medal({ n, title }: { n: number; title?: string }) {
  return <span className={`in-medal in-medal-${n}`} role="img" aria-label={title ?? MEDAL[n]} />;
}

/** How that one went and, at the start of a round, what it asks for. */
const opening = (skill: Trial, go: number, said: string) => [said, go % (GAMES[skill].goes / 3) === 0 && go < GAMES[skill].goes ? `Round ${roundOf(skill, go) + 1}: ${ROUNDS[skill][roundOf(skill, go)]}` : ''].filter(Boolean).join(go ? '. ' : '');
const left = (skill: Trial, go: number) => `Round ${roundOf(skill, Math.min(go, GAMES[skill].goes - 1)) + 1} of 3, ${GAMES[skill].goes - go} to go`;
function facing(g: BatGame, view: View): Facing {
  const game = GAMES[g.skill];
  let men = g.men;
  return {
    level: g.tier, side: g.side, spin: g.bowler.spin, can: EVERY, calls: ['running', 'finish', 'twos', 'long', 'tick'].includes(g.skill) ? 'me' : 'auto', men: () => g.men,
    next: () => { const d = nextBall(g); view.marks(g.marks); if (g.men !== men) { men = g.men; view.place(men); } return d; }, face: (d, s) => playBall(g, d, s), book: (r) => scoreBat(g, r), more: () => g.go < game.goes, gate: () => g.gate,
    hint: () => opening(g.skill, g.go, g.said), now: () => asks(g),
    score: () => ({ big: g.points, small: left(g.skill, g.go), about: next(g.skill, g.tier, g.points), last: g.log.slice(-6) }),
  };
}
const next = (skill: Trial, tier: Level, points: number) => { const m = MARKS[skill][tier].find((x) => x > points); return m === undefined ? 'That’s gold' : `${MEDAL[MARKS[skill][tier].indexOf(m) + 1]} at ${m}`; };
function attack(g: BowlGame, view: View): Attack {
  const game = GAMES[g.skill];
  const side = () => (g.skill === 'change' ? `Bowl this one ${g.pace === 1 ? 'with extra pace' : g.pace ? 'with pace off' : 'at your normal pace'}.` : g.skill === 'swing' || g.skill === 'both' ? `Take it past the cone on the ${g.way === 1 ? 'right' : 'left'} as you look.` : g.skill === 'yorker' ? `Go for the ${Math.abs(g.stump) < 0.05 ? 'middle' : g.stump > 0 ? 'right' : 'left'} stump.` : '');
  const show = () => { if (g.left) return; view.marks(g.marks); if (g.brief) setTimeout(() => !g.left && view.marks(g.marks.filter((m) => m.kind === 'cone')), 2200); };
  const plans = isDuel(g.skill) ? plansOf(newWork(), g.bowler, g.side, { who: () => facingId(g.spell), weak: () => weakIn(g.spell) }) : undefined;
  return {
    plans, pace: g.skill === 'change' || !!plans, level: g.tier, bowler: g.bowler, side: g.side, men: () => g.men, deliver: (a) => send(g, a, plans?.target()), mine: () => false,
    book: (b) => { scoreBowl(g, b); if (!plans) setTimeout(show, 900); }, more: () => g.go < game.goes,
    hint: () => [opening(g.skill, g.go, g.said), side()].filter(Boolean).join(' '),
    score: () => ({ big: g.points, small: left(g.skill, g.go), about: next(g.skill, g.tier, g.points), last: g.log.slice(-6) }),
  };
}

/** One session on one skill. `onDone` hears the points; leaving early costs nothing and earns nothing. Nor does free practice, which you can do whenever you like. `stop` says why a session can't count. */
export function Training({ stage, c, trial, tier, against, stop, onDone, onLeave }: { stage: () => Promise<View>; c: Career; trial: Trial; tier: Level; against?: Tag; stop: string | null; onDone: (medal: number) => number; onLeave: () => void }) {
  const game = GAMES[trial];
  const { skill } = game;
  const [at, setAt] = useState<'intro' | 'loading' | 'play' | 'done' | 'broken'>('intro');
  const [points, setPoints] = useState(0);
  const [grew, setGrew] = useState(0);
  const view = useRef<View | null>(null);
  const on = useRef<Facing | Attack | null>(null);
  const [seed, setSeed] = useState(1);
  const free = useRef(false);
  const mine = trouble(c).filter((t) => t.skill === skill);
  const [tag, setTag] = useState<Tag | ''>(against ?? '');
  const [weak, setWeak] = useState<Way | ''>('');
  /** Nothing may turn up on the pitch once you've gone. */
  const pack = () => { const g = (on.current as { game?: BowlGame } | null)?.game; if (g) g.left = true; view.current?.marks([]); };
  const done = (n: number) => {
    pack();
    setPoints(n);
    setGrew(free.current ? 0 : onDone(medalFor(trial, tier, n)));
    setAt('done');
  };
  const leave = () => { pack(); onLeave(); };
  const start = async (practice: boolean) => {
    unlock();
    free.current = practice;
    usualPower();
    usualPace();
    const seed = 1 + Math.floor(Math.random() * 2 ** 30);
    setSeed(seed);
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
        const g = newBat(trial, tier, side, seed, tag || undefined);
        await v.cast({ batter: { ...mine, cap: colors.cap }, bowler: { face: g.bowler.spin ? 'dev' : 'marlon', kit: them }, side, spin: g.bowler.spin, pitch: 'true' }, g.men);
        on.current = facing(g, v);
        (on.current as Facing & { game?: BatGame }).game = g;
      } else {
        const g = newBowl(game.kind === 'bowl' ? trial : 'length', tier, p.style ?? 'swing', p.arm, 1, seed, weak || undefined);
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
    if (game.kind === 'puzzle') return <Puzzles trial={trial} tier={tier} seed={seed} goes={game.goes} onDone={done} onLeave={leave} />;
    if (game.kind === 'bat') return <Bat key={seed} view={view.current!} on={on.current as Facing} finish="Leave the session" onDone={over} onFinish={leave} />;
    if (game.kind === 'bowl') return <Bowl key={seed} view={view.current!} on={on.current as Attack} finish="Leave the session" onDone={over} onFinish={leave} />;
    return <Drill key={seed} view={view.current!} task={game.kind} level={tier} seed={seed} goes={game.goes} deep={trial === 'deep'} rounds={ROUNDS[trial]} onDone={(good, goes) => (goes < game.goes ? leave() : done(good))} />;
  }
  if (at === 'loading') return <div className="in-card in-mid"><p className="in-lede" role="status">Setting up the nets…</p></div>;
  if (at === 'broken') return <div className="in-card in-mid"><p className="in-lede">The nets couldn’t open. They need 3D graphics and a connection the first time.</p><button type="button" className="in-go" onClick={leave}>Back</button></div>;
  if (at === 'done') {
    const medal = medalFor(trial, tier, points);
    const more = MARKS[trial][tier][medal];
    return (
      <div className="in-card in-menu" role="dialog" aria-label="How it went">
        <h1 className="in-h">{medal ? MEDAL[medal] : 'No medal this time'}</h1>
        <p className="in-lede">{points} {game.unit}{more !== undefined ? `. ${MEDAL[medal + 1]} is ${more}.` : '. You can’t do better than that here.'}</p>
        <p className="in-lede">{free.current ? 'That was free practice, so it cost no time and earned nothing.' : grew > 0.002 ? `${GAMES[skill].name} is up ${Math.max(1, Math.round(grew * 100))} to ${Math.round(c.skills[skill].at * 100)}.` : 'You’ve learnt all you can at this standard. Move up to keep improving.'}</p>
        <button type="button" className="in-go" onClick={leave}>Done</button>
        <button type="button" className="in-second" onClick={() => void start(true)}>Again, as free practice</button>
      </div>
    );
  }
  return (
    <div className="in-card in-menu">
      <button type="button" className="in-quiet in-back" onClick={leave}>Back</button>
      <h1 className="in-h">{game.name}</h1>
      <p className="in-lede">{game.how}</p>
      <section className="in-does">
        <h2>{DOES[skill].what}</h2>{trial !== skill && <p className="in-note">Works on {GAMES[skill].name}.</p>}
        <dl><div><dt>Now</dt><dd>{pct(skill, c.skills[skill].at)}</dd></div><div><dt>After a gold</dt><dd>{pct(skill, c.skills[skill].at + couldGrow(c, trial, tier))}</dd></div><div><dt>At 100</dt><dd>{pct(skill, 1)}</dd></div></dl>
      </section>
      {mine.length > 0 && trial === skill && skill !== 'short' && <Pick label="Bowl me" value={tag} onPick={setTag} options={[{ id: '' as const, name: 'A mix' }, ...mine.map((t) => ({ id: t.tag, name: cap(TAG_SAYS[t.tag]), about: `It’s got you out ${count(t.times, 'time')} lately.` }))]} />}
      {isDuel(trial) && <Pick label="Bowl to someone who gets out" value={weak} onPick={setWeak} options={[{ id: '' as const, name: 'Any way' }, { id: 'nick' as const, name: 'Edging behind', about: `${WEAK_SAYS.nick}.` }, { id: 'gate' as const, name: 'Through the gate', about: `${WEAK_SAYS.gate}.` }, { id: 'skied' as const, name: 'In the air', about: `${WEAK_SAYS.skied}.` }]} />}
      <ul className="in-marks" aria-label="Medals">{MARKS[trial][tier].map((m, i) => <li key={m}><Medal n={i + 1} /><span>{MEDAL[i + 1]}</span><b>{m}</b></li>)}</ul>
      {stop ? <p className="in-note">{stop}</p> : <button type="button" className="in-go" onClick={() => void start(false)}>Start</button>}
      <button type="button" className={stop ? 'in-go' : 'in-second'} onClick={() => void start(true)}>Free practice</button>
      <p className="in-note">{STANDARD[tier]} standard, {game.goes} {game.kind === 'puzzle' ? 'batters' : 'goes'} in three rounds. A session takes a day and tires you a little. Free practice costs nothing and earns nothing.</p>
    </div>
  );
}

const cap = (t: string) => t[0]!.toUpperCase() + t.slice(1);
const pct = (skill: Skill, at: number) => { const n = DOES[skill].most * at * 100; return `+${n >= 10 || n === 0 ? Math.round(n) : n.toFixed(1)}%`; };

/** Where a batter likes to hit it, and nine people to stop them. */
function Puzzles({ trial, tier, seed, goes, onDone, onLeave }: { trial: Trial; tier: Level; seed: number; goes: number; onDone: (points: number) => void; onLeave: () => void }) {
  const [n, setN] = useState(0);
  const [got, setGot] = useState<number[]>([]);
  const p = useMemo(() => newPuzzle(tier, seed + n * 101, n, trial === 'death'), [trial, tier, seed, n]);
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
      <p className="in-lede">{seen ? `${seen.caught} caught and ${seen.runs} runs from ${p.shots.length} balls. That’s ${score} out of 100.` : `${ROUNDS[trial][n]} ${p.name}. Put your fielders where the lines go.`}</p>
      <FieldMap spots={spots} onMove={(s) => !seen && setSpots(s)} onDrop={() => undefined} lines={seen ? seen.lines.map((l) => ({ x: l.x, y: l.y, kind: l.out ? 'out' : l.runs >= 4 ? 'four' : 'low' })) : likes} />
      {!seen && <p className="in-keys"><span className="in-key-low">Along the ground</span><span className="in-key-air">In the air</span></p>}
      {wrong && !seen && <p className="in-note" role="status">{wrong}</p>}
      {seen ? <button type="button" className="in-go" onClick={go}>{got.length + 1 >= goes ? 'Finish' : 'Next batter'}</button> : <button type="button" className="in-go" disabled={!!wrong} onClick={() => setSeen(tally(p, menAt(spots, 1, false)))}>Bowl to them</button>}
      {!seen && <p className="in-note">Up to {p.limit} outside the circle. Drag anyone to move them.</p>}
    </div>
  );
}
