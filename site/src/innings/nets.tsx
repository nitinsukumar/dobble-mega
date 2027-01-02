import { useCallback, useRef, useState } from 'react';
import { PITCHES, type PitchName } from '../../../shared/innings/flight.ts';
import { BOWLERS, type Style } from '../../../shared/innings/bowling.ts';
import { EVERY, type Side } from '../../../shared/innings/batting.ts';
import { FIELDS, setField, type FieldName } from '../../../shared/innings/field.ts';
import { LEVELS, book, face, newNets, next, type Level, type Nets as Net } from '../../../shared/innings/nets.ts';
import { TASKS, type Task } from '../../../shared/innings/catching.ts';
import { newWork } from '../../../shared/innings/plans.ts';
import { count as record, deliverTo, facingId, weakIn, newSpell, overs, type Spell, type SpellSetup } from '../../../shared/innings/spell.ts';
import { count, How, Pick, Radar, type Line } from './bits.tsx';
import { CHASE, DEFEND } from '../../../shared/innings/targets.ts';
import { Bat, BAT_HOW, usualPower, type Facing } from './bat.tsx';
import { usualPace, Bowl, BOWL_HOW, plansOf, type Attack } from './bowl.tsx';
import { Drill, DRILL_HOW, GOES } from './drills.tsx';
import { FACES, type FaceId, type Kit } from './people.ts';
import { unlock } from './sound.ts';
import type { Look, View } from './view.ts';

const KITS = {
  blue: { name: 'Blue', shirt: '#1f6fd0', trousers: '#1f5fb8', trim: '#ff9a2e', cap: '#16305f' },
  gold: { name: 'Gold', shirt: '#f2c21c', trousers: '#e9b90f', trim: '#0b5b36', cap: '#0b5b36' },
  green: { name: 'Green', shirt: '#17703f', trousers: '#13633a', trim: '#f2e8b0', cap: '#0f4a2b' },
  maroon: { name: 'Maroon', shirt: '#7c1733', trousers: '#6d142d', trim: '#f0c64a', cap: '#54102a' },
  sky: { name: 'Sky', shirt: '#4fa3dc', trousers: '#3f93cf', trim: '#14264a', cap: '#14264a' },
  white: { name: 'Whites', shirt: '#f2f1ea', trousers: '#efeee6', trim: '#20304f', cap: '#20304f' },
} as const;
type KitId = keyof typeof KITS;
type Part = 'bat' | 'bowl' | 'field';
interface Prefs { part: Part; bowls: Style; task: Task; calls: 'me' | 'auto'; style: Style; level: Level; pitch: PitchName; field: FieldName; side: Side; face: FaceId; kit: KitId; name: string; number: string }
const FIRST: Prefs = { part: 'bat', bowls: 'fast', task: 'slip', calls: 'me', style: 'fast', level: 0, pitch: 'true', field: 'balanced', side: 1, face: 'arjun', kit: 'blue', name: '', number: '7' };
const KEY = 'innings.nets';
function readPrefs(): Prefs {
  try {
    const p = { ...FIRST, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) };
    const good = p.style in BOWLERS && p.bowls in BOWLERS && p.task in TASKS && ['bat', 'bowl', 'field'].includes(p.part) && ['me', 'auto'].includes(p.calls) && LEVELS[p.level] && p.pitch in PITCHES && p.field in FIELDS && p.face in FACES && p.kit in KITS && (p.side === 1 || p.side === -1);
    return good ? p : FIRST;
  } catch {
    return FIRST;
  }
}
const savePrefs = (p: Prefs) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
};
const cloth = (id: KitId, more: Partial<Kit> = {}): Kit => {
  const k = KITS[id];
  return { shirt: k.shirt, sleeve: k.shirt, trousers: k.trousers, trim: k.trim, shoe: '#f2f2f2', ...more };
};
type Mode = 'free' | 'chase';

interface Game { nets: Net; mode: Mode; lines: Line[]; on: Facing }

/** Net practice, seen by the batting screen. */
function facing(nets: Net, mode: Mode, calls: 'me' | 'auto', lines: Line[]): Facing {
  const { style, level, side } = nets.setup;
  const target = CHASE.runs[style][level];
  return {
    level, side, spin: BOWLERS[style].spin, can: EVERY, calls, men: () => nets.men, next: () => next(nets), face: (d, s) => face(nets, d, s),
    book: (r, line) => { book(nets, r); if (line) lines.push(line); },
    more: () => mode !== 'chase' || !(nets.runs >= target || nets.balls >= CHASE.balls || nets.outs >= CHASE.wickets),
    hint: () => ['Flick where you want to hit it.', LEVELS[level].ring ? 'Go when the ring turns green.' : 'Watch it off the pitch.', 'Tap to block. Do nothing to leave it.', 'Hold, then flick, to hit it in the air.', calls === 'me' ? 'Swipe down to send them back.' : ''][nets.balls] ?? '',
    score: () => ({
      big: nets.runs, small: mode === 'chase' ? `of ${target}, ${CHASE.balls - nets.balls} balls left` : `${count(nets.balls, 'ball')}, ${nets.outs} out`,
      about: `${BOWLERS[style].name}, ${LEVELS[level].name.toLowerCase()} level`, last: nets.log,
    }),
  };
}
function attack(spell: Spell, defend: boolean, you: string, lines: Line[]): Attack {
  const { style, level } = spell.setup;
  const target = DEFEND.runs[style][level];
  const plans = plansOf(newWork(), BOWLERS[style], spell.setup.side, { who: () => facingId(spell), weak: () => weakIn(spell) });
  return {
    level, bowler: BOWLERS[style], side: spell.setup.side, men: () => spell.men, plans, pace: true, deliver: (a) => deliverTo(spell, a, plans.target()),
    book: (b, line) => { record(spell, b); if (line) lines.push(line); },
    more: () => !defend || !(spell.balls >= DEFEND.balls || spell.wickets >= DEFEND.wickets || spell.runs >= target),
    hint: () => ['Hold, then let go as the ring closes.', 'Two balls to set them up, then the wicket ball.', `${plans.weak()!.say}.`, 'Hold to bowl the next one.', 'Hold to bowl the next one.'][spell.balls + spell.extras] ?? '',
    score: () => ({
      big: `${spell.runs}/${spell.wickets}`, small: defend ? `${count(Math.max(0, target - spell.runs), 'run')} to win, ${count(DEFEND.balls - spell.balls, 'ball')} left` : `${overs(spell.balls)} overs`,
      about: `${you}, ${BOWLERS[style].name.toLowerCase()}`, last: spell.log,
    }),
  };
}

/** The nets: bat, bowl or field for as long as you like. */
export function Nets({ stage, onLeave }: { stage: () => Promise<View>; onLeave: () => void }) {
  const [prefs, setPrefs] = useState(readPrefs);
  const [screen, setScreen] = useState<'menu' | 'loading' | 'play' | 'bowl' | 'drill' | 'done' | 'bowled' | 'drilled' | 'broken'>('menu');
  const [spell, setSpell] = useState<{ setup: SpellSetup; defend: boolean; now: Spell; lines: Line[]; on: Attack } | null>(null);
  const [drill, setDrill] = useState({ seed: 1, good: 0, goes: 0 });
  const view = useRef<View | null>(null);
  const game = useRef<Game | null>(null);
  const set = (p: Partial<Prefs>) => setPrefs((old) => {
    const now = { ...old, ...p };
    savePrefs(now);
    return now;
  });

  const start = useCallback(async (mode: Mode, p: Prefs) => {
    const { part } = p;
    unlock();
    setScreen('loading');
    try {
      const style = part === 'bowl' ? p.bowls : p.style;
      const seed = (Math.random() * 2 ** 31) | 0;
      const nets = newNets({ style, level: p.level, pitch: p.pitch, field: p.field, side: part === 'field' ? 1 : p.side, seed });
      view.current = await stage();
      const spin = BOWLERS[style].spin && part !== 'field';
      // For fielding everyone stands back, so there is always a slip and a mid-off.
      if (part === 'field') nets.men = setField('balanced', 1, false);
      const other: KitId = p.kit === 'gold' ? 'maroon' : 'gold';
      const mine = { face: p.face, kit: cloth(p.kit, { name: p.name.trim() || undefined, number: p.number || undefined }) };
      if (part !== 'bat') {
        await view.current.cast({ batter: { face: 'will', kit: cloth(other, { number: '18', mirror: part === 'bowl' && p.side === -1 }), cap: KITS[other].cap }, bowler: mine, side: nets.setup.side, spin, pitch: p.pitch }, nets.men);
        if (part === 'bowl') {
          const setup: SpellSetup = { style, level: p.level, pitch: p.pitch, field: p.field, side: p.side, mood: mode === 'chase' ? 0.62 : 0.45, seed };
          const [now, lines] = [newSpell(setup), [] as Line[]];
          setSpell({ defend: mode === 'chase', setup, now, lines, on: attack(now, mode === 'chase', p.name.trim() || 'You', lines) });
          setScreen('bowl');
        } else {
          setDrill({ seed, good: 0, goes: 0 });
          setScreen('drill');
        }
        return;
      }
      const look: Look = {
        batter: { face: p.face, kit: cloth(p.kit, { name: p.name.trim() || undefined, number: p.number || undefined, mirror: p.side === -1 }), cap: KITS[p.kit].cap },
        bowler: { face: spin ? 'dev' : 'marlon', kit: cloth(p.kit === 'gold' ? 'maroon' : 'gold', { number: spin ? '21' : '30' }) }, side: p.side, spin, pitch: p.pitch,
      };
      await view.current.cast(look, nets.men);
      const lines: Line[] = [];
      usualPower();
      usualPace();
      game.current = { nets, mode, lines, on: facing(nets, mode, p.calls, lines) };
      setScreen('play');
    } catch (e) {
      console.error(e);
      view.current = null;
      setScreen('broken');
    }
  }, []);

  const g = game.current;
  const target = CHASE.runs[prefs.style][prefs.level];
  const chasing = g?.mode === 'chase';
  return (
    <>
      {screen === 'play' && g && view.current && <Bat view={view.current} on={g.on} finish="Finish this net" onDone={() => setScreen('done')} onFinish={() => setScreen('done')} />}
      {screen === 'loading' && <div className="in-card in-mid"><p className="in-lede" role="status">Rolling the pitch…</p></div>}
      {screen === 'broken' && (
        <div className="in-card in-mid">
          <p className="in-lede">The nets couldn’t open. They need 3D graphics and a connection the first time.</p>
          <button type="button" className="in-go" onClick={() => setScreen('menu')}>Back</button>
        </div>
      )}
      {screen === 'bowl' && spell && view.current && (
        <Bowl key={spell.setup.seed} view={view.current} on={spell.on} finish="Finish this spell" onDone={() => setScreen('bowled')} onFinish={() => setScreen('bowled')} />
      )}
      {screen === 'drill' && view.current && (
        <Drill key={drill.seed} view={view.current} task={prefs.task} level={prefs.level} seed={drill.seed} onDone={(good, goes) => { setDrill((d) => ({ ...d, good, goes })); setScreen('drilled'); }} />
      )}
      {screen === 'bowled' && spell && (
        <div className="in-card" role="dialog" aria-label="How it went">
          <h2 className="in-title">{!spell.defend ? 'End of the spell' : spell.now.runs >= DEFEND.runs[spell.setup.style][spell.setup.level] ? 'They got them' : spell.now.balls >= DEFEND.balls || spell.now.wickets >= DEFEND.wickets ? 'You defended it' : 'Stopped early'}</h2>
          <p className="in-lede">{count(spell.now.wickets, 'wicket')} for {count(spell.now.runs, 'run')} in {overs(spell.now.balls)} overs. {count(spell.now.dots, 'dot ball')}, {count(spell.now.extras, 'extra')}.</p>
          <Radar men={[]} lines={spell.lines} big flip />
          <p className="in-note">Each line is a ball they hit. Red was out, yellow went for four and orange for six.</p>
          <button type="button" className="in-go" onClick={() => void start(spell.defend ? 'chase' : 'free', prefs)}>Again</button>
          <button type="button" className="in-second" onClick={() => setScreen('menu')}>Change something</button>
        </div>
      )}
      {screen === 'drilled' && (
        <div className="in-card" role="dialog" aria-label="How it went">
          <h2 className="in-title">{drill.good} out of {drill.goes}</h2>
          <p className="in-lede">{drill.goes < GOES ? 'You stopped early.' : drill.good >= 9 ? 'Safest hands in the side.' : drill.good >= 6 ? 'Good work. The captain noticed.' : drill.good >= 3 ? 'Getting there. A few more of these.' : 'A hard day. Try Club level first.'}</p>
          <button type="button" className="in-go" onClick={() => void start('free', prefs)}>Again</button>
          <button type="button" className="in-second" onClick={() => setScreen('menu')}>Change something</button>
        </div>
      )}
      {screen === 'done' && g && (
        <div className="in-card" role="dialog" aria-label="How it went">
          <h2 className="in-title">{chasing ? (g.nets.runs >= target ? 'You got them' : g.nets.balls >= CHASE.balls || g.nets.outs >= CHASE.wickets ? `${target - g.nets.runs} short` : 'Stopped early') : 'End of the net'}</h2>
          <p className="in-lede">{g.nets.runs} {g.nets.runs === 1 ? 'run' : 'runs'} from {g.nets.balls} {g.nets.balls === 1 ? 'ball' : 'balls'}, {g.nets.outs === 0 ? 'not out' : g.nets.outs === 1 ? 'out once' : g.nets.outs === 2 ? 'out twice' : `out ${g.nets.outs} times`}. {g.nets.fours} {g.nets.fours === 1 ? 'four' : 'fours'}, {g.nets.sixes} {g.nets.sixes === 1 ? 'six' : 'sixes'}.</p>
          <Radar men={[]} lines={g.lines} big />
          <p className="in-note">Each line is a ball you hit. Yellow went for four, orange for six, and red was caught.</p>
          <button type="button" className="in-go" onClick={() => void start(g.mode, prefs)}>Again</button>
          <button type="button" className="in-second" onClick={() => setScreen('menu')}>Change bowler or player</button>
        </div>
      )}
      {screen === 'menu' && (
        <div className="in-card in-menu">
          <button type="button" className="in-quiet in-back" onClick={onLeave}>Back</button>
          <h1>The nets</h1>
          <div className="in-tabs" role="radiogroup" aria-label="Practise">
            {([['bat', 'Bat'], ['bowl', 'Bowl'], ['field', 'Field']] as const).map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={prefs.part === id} onClick={() => set({ part: id })}>{name}</button>)}
          </div>
          <p className="in-lede">{{ bat: 'Flick where you want the ball to go, just before it reaches you. Then call your runs.', bowl: 'Slide to pick your spot, and let go as the ring closes on it.', field: 'Ten goes at a time. Slide your hands to the ball and let go as it arrives.' }[prefs.part]}</p>
          {prefs.part === 'bat' && <button type="button" className="in-go" onClick={() => void start('free', prefs)}>Bat in the nets</button>}
          {prefs.part === 'bat' && <button type="button" className="in-second" onClick={() => void start('chase', prefs)}>Chase {target} in {CHASE.balls} balls</button>}
          {prefs.part === 'bowl' && <button type="button" className="in-go" onClick={() => void start('free', prefs)}>Bowl in the nets</button>}
          {prefs.part === 'bowl' && <button type="button" className="in-second" onClick={() => void start('chase', prefs)}>Defend {DEFEND.runs[prefs.bowls][prefs.level] - 1} in {DEFEND.balls / 6} overs</button>}
          {prefs.part === 'field' && <button type="button" className="in-go" onClick={() => void start('free', prefs)}>Start the drill</button>}
          {prefs.part === 'bat' && <Pick label="Bowler" value={prefs.style} onPick={(style) => set({ style })} options={Object.values(BOWLERS).map((b) => ({ id: b.id, name: b.name, about: b.about }))} />}
          {prefs.part === 'bowl' && <Pick label="You bowl" value={prefs.bowls} onPick={(bowls) => set({ bowls })} options={Object.values(BOWLERS).map((b) => ({ id: b.id, name: b.name }))} />}
          {prefs.part === 'field' && <Pick label="Drill" value={prefs.task} onPick={(task) => set({ task })} options={(Object.keys(TASKS) as Task[]).map((id) => ({ id, name: TASKS[id].name, about: TASKS[id].how }))} />}
          <Pick label="Level" value={prefs.level} onPick={(level) => set({ level })} options={LEVELS.map((l, i) => ({ id: i as Level, name: l.name, about: prefs.part === 'bat' ? l.about : prefs.part === 'bowl' ? ['Batters make plenty of mistakes.', 'Better batters, who punish loose balls.', 'They wait for the bad ball.'][i] : ['Slower, and easier to hold.', 'Quicker, and wider of you.', 'Very quick, with little margin.'][i] }))} />
          {prefs.part === 'bat' && <Pick label="Running" value={prefs.calls} onPick={(calls) => set({ calls })} options={[{ id: 'me', name: 'I call the runs' }, { id: 'auto', name: 'Automatic' }]} />}
          {prefs.part !== 'field' && <Pick label="Pitch" value={prefs.pitch} onPick={(pitch) => set({ pitch })} options={(Object.keys(PITCHES) as PitchName[]).map((id) => ({ id, name: { true: 'Flat', lively: 'Green', turning: 'Dusty' }[id], about: { true: 'Even bounce, good for batting.', lively: 'Extra bounce and movement for quick bowlers.', turning: 'Dry and cracked. The ball grips and turns.' }[id] }))} />}
          {prefs.part !== 'field' && <Pick label="Field" value={prefs.field} onPick={(field) => set({ field })} options={(Object.keys(FIELDS) as FieldName[]).map((id) => ({ id, name: FIELDS[id].name, about: FIELDS[id].about }))} />}
          {prefs.part !== 'field' && <Pick label={prefs.part === 'bat' ? 'You bat' : 'They bat'} value={prefs.side} onPick={(side) => set({ side })} options={[{ id: 1 as Side, name: 'Right-handed' }, { id: -1 as Side, name: 'Left-handed' }]} />}
          <Pick label="Kit" value={prefs.kit} onPick={(kit) => set({ kit })} options={(Object.keys(KITS) as KitId[]).map((id) => ({ id, name: KITS[id].name }))} />
          <Pick label="Face" value={prefs.face} onPick={(face) => set({ face })} options={(Object.keys(FACES) as FaceId[]).map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) }))} />
          <div className="in-shirt">
            <label>Name on your shirt<input value={prefs.name} maxLength={12} autoComplete="off" onChange={(e) => set({ name: e.target.value })} /></label>
            <label>Number<input value={prefs.number} maxLength={3} inputMode="numeric" onChange={(e) => set({ number: e.target.value.replace(/\D/g, '') })} /></label>
          </div>
          <How rows={prefs.part === 'bat' ? BAT_HOW : prefs.part === 'bowl' ? BOWL_HOW : DRILL_HOW[prefs.task]} />
        </div>
      )}
    </>
  );
}
