import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { Page } from '../App.tsx';
import { GameTable } from '../components/GameTable.tsx';
import { HomeScreenTip } from '../components/Fullscreen.tsx';
import { enterFullscreen, exitFullscreen } from '../fullscreen.ts';
import { DeckPicker, ModifierToggles, RoundsPicker, Seg } from '../components/Settings.tsx';
import { createGame, standings, TRAINING_ROUNDS, type BotLevel, type GameState, type Modifiers } from '../../../shared/game.ts';
import { GameRunner, type GameEvent } from '../../../shared/runner.ts';
import { BOT_NAMES, defaultPaceMs } from '../../../shared/bots.ts';
import { COACH_READY_ROUNDS } from '../../../shared/coach.ts';
import { SYMBOL_LABELS } from '../../../shared/symbols.ts';
import { toGameView } from '../../../shared/view.ts';
import { randomSeed } from '../../../shared/rng.ts';
import type { DeckId } from '../../../shared/deck.ts';
import type { GameView } from '../../../shared/protocol.ts';
import { api, ApiError, useSession, type Coach, type Daily } from '../api.ts';
import { HatTrickGame } from './HatTrick.tsx';
import { OddOneGame } from './OddOne.tsx';
import { ShrinkGame } from './Shrink.tsx';
import type { SideMode } from '../components/SideGame.tsx';
import { DEFAULT_MODIFIERS } from '../../../shared/game.ts';
import { sfx } from '../sound.ts';
import { ms } from '../ui.ts';

type SoloMode = 'sprint' | 'gauntlet' | 'training' | SideMode | 'daily';
const SIDE_MODES: SideMode[] = ['hattrick', 'oddone', 'shrink'];
const SOLO_MODES: SoloMode[] = ['sprint', 'gauntlet', 'training', ...SIDE_MODES, 'daily'];
const isSide = (m: SoloMode): m is SideMode => (SIDE_MODES as SoloMode[]).includes(m);

interface SoloSettings {
  mode: SoloMode;
  deck: DeckId;
  modifiers: Modifiers;
  bots: number;
  level: BotLevel;
  rounds: number;
}

const KEY = 'glint.solo';
const DEFAULTS: SoloSettings = { mode: 'sprint', deck: 'mega', modifiers: { mono: false, spin: false }, bots: 2, level: 'adaptive', rounds: 30 };

function loadSettings(): SoloSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

/** Open straight into a mode, e.g. /solo?mode=training from the coach. */
function modeFromUrl(): SoloMode | null {
  const m = new URLSearchParams(location.search).get('mode');
  return SOLO_MODES.includes(m as SoloMode) ? (m as SoloMode) : null;
}

export function Solo() {
  const session = useSession();
  const [, navigate] = useLocation();
  const [settings, setSettings] = useState<SoloSettings>(() => {
    const s = loadSettings();
    const m = modeFromUrl();
    return m ? { ...s, mode: m } : s;
  });
  const [coach, setCoach] = useState<Coach | null>(null);
  const [view, setView] = useState<GameView | null>(null);
  const [event, setEvent] = useState<{ ev: GameEvent; seq: number } | null>(null);
  const [saved, setSaved] = useState<'idle' | 'saved' | 'failed'>('idle');
  const [focusLabels, setFocusLabels] = useState<string[]>([]);
  const [side, setSide] = useState<SideMode | null>(null);
  const [daily, setDaily] = useState<Daily | null>(null);
  const [dailyError, setDailyError] = useState('');
  const [startingDaily, setStartingDaily] = useState(false);
  const mounted = useRef(false);
  const runner = useRef<GameRunner | null>(null);
  const seq = useRef(0);

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(settings)), [settings]);
  useEffect(() => {
    if (settings.mode === 'daily' && !view) api.daily().then(setDaily).catch(() => {});
  }, [settings.mode, view]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      runner.current?.stop();
      exitFullscreen();
    };
  }, []);
  useEffect(() => {
    api.coach().then(setCoach).catch(() => {});
  }, [view === null]);

  const update = (patch: Partial<SoloSettings>) => setSettings((s) => ({ ...s, ...patch }));
  const pace = coach?.pace[settings.deck];

  const start = async () => {
    if (startingDaily) return;
    enterFullscreen();
    sfx.unlock();
    runner.current?.stop();
    const mode = settings.mode;
    if (isSide(mode)) return setSide(mode);
    let today: { day: string; seed: number; ms: number } | null = null;
    if (mode === 'daily') {
      setStartingDaily(true);
      setDailyError('');
      try {
        today = await api.dailyStart();
      } catch (e) {
        if (mounted.current) {
          exitFullscreen();
          setDailyError(e instanceof ApiError ? e.message : 'Couldn’t reach the server. Check your connection.');
        }
        return;
      } finally {
        if (mounted.current) setStartingDaily(false);
      }
      if (!mounted.current) return;
    }
    const withBots = mode === 'gauntlet';
    const players = [
      { id: 'you', name: session?.user.name ?? 'You' },
      ...(withBots ? Array.from({ length: settings.bots }, (_, i) => ({ id: `b${i}`, name: BOT_NAMES[i], bot: settings.level })) : []),
    ];
    const focus = mode === 'training' ? (coach?.focus ?? []) : undefined;
    setFocusLabels((focus ?? []).slice(0, 4).map((s) => SYMBOL_LABELS[s]));
    const state = createGame(
      {
        mode: mode === 'gauntlet' ? 'rush' : mode === 'daily' ? 'sprint' : mode,
        deck: today ? 'mega' : settings.deck,
        modifiers: today ? DEFAULT_MODIFIERS : settings.modifiers,
        rounds: mode === 'training' ? TRAINING_ROUNDS : settings.rounds,
        sprintMs: today?.ms ?? 60_000,
        seed: today?.seed ?? randomSeed(),
        daily: today?.day,
        focus,
        // "Matches you" starts a touch slower than your usual pace and adapts from there.
        adaptiveBaseMs: withBots && settings.level === 'adaptive' ? Math.round((pace ?? defaultPaceMs(settings.deck)) * 1.05) : undefined,
      },
      players,
      Date.now(),
    );
    setSaved('idle');
    const r = new GameRunner(state, {
      onEvent: (ev, s) => {
        setView(toGameView(s));
        setEvent({ ev, seq: ++seq.current });
        if (ev.t === 'phase' && s.phase === 'over') save(s);
      },
    });
    runner.current = r;
    setView(toGameView(state));
    setEvent(null);
    r.start();
  };

  const save = (s: GameState) => {
    api
      .saveGame({
        mode: s.config.daily ? 'daily' : s.config.mode,
        day: s.config.daily,
        deck: s.config.deck,
        modifiers: s.config.modifiers,
        rounds: s.totalRounds,
        startedAt: s.startedAt,
        standings: standings(s),
        seed: s.config.seed,
        log: s.log.filter((e) => e.playerId === 'you'),
      })
      .then(() => setSaved('saved'))
      .catch(() => setSaved('failed'));
  };

  const exit = () => {
    runner.current?.stop();
    runner.current = null;
    setView(null);
  };

  if (side) {
    const Game = { hattrick: HatTrickGame, oddone: OddOneGame, shrink: ShrinkGame }[side];
    return <Game deck={settings.deck} mono={settings.modifiers.mono} onExit={() => setSide(null)} />;
  }

  if (view) {
    const isDaily = !!view.config.daily;
    const colors: Record<string, number> = Object.fromEntries(view.players.map((p, i) => [p.id, i]));
    const training = view.config.mode === 'training';
    return (
      <GameTable
        view={view}
        you="you"
        now={Date.now}
        event={event}
        colors={colors}
        onClaim={(symbol, round, rt) => runner.current?.claim('you', symbol, round, rt)}
        onFreeze={() => runner.current?.freeze('you')}
        onExit={exit}
        resultsNote={
          saved === 'failed' ? (
            <p className="error-text">Couldn’t save this game. Check your connection.</p>
          ) : training && focusLabels.length ? (
            <p className="muted">This drill leaned on {focusLabels.join(', ')}. Your coach updates after every game.</p>
          ) : null
        }
        resultsActions={
          isDaily ? (
            <>
              <button className="btn btn-primary" onClick={() => navigate('/')} autoFocus>
                See today’s scores
              </button>
              <button className="btn btn-ghost" onClick={exit}>
                Play something else
              </button>
            </>
          ) : (
          <>
            <button className="btn btn-primary" onClick={start} autoFocus>
              {training ? 'Drill again' : 'Play again'}
            </button>
            <button className="btn btn-ghost" onClick={() => navigate('/me?tab=coach')}>
              See my coach
            </button>
            <button className="btn btn-ghost" onClick={exit}>
              Change settings
            </button>
          </>
          )
        }
      />
    );
  }

  const coachNeeds = coach ? Math.max(0, COACH_READY_ROUNDS - coach.currentSpeedRounds) : null;

  return (
    <Page>
      <HomeScreenTip />
      <div className="setup">
        <div>
          <h1>Play solo</h1>
          <section style={{ marginTop: 22 }}>
            <h3>Mode</h3>
            <Seg
              tiles
              value={settings.mode}
              onChange={(mode) => update({ mode })}
              options={[
                { value: 'sprint', title: 'Sprint', desc: 'As many matches as you can in 60 seconds' },
                { value: 'gauntlet', title: 'Versus bots', desc: 'Race bots for every centre card' },
                { value: 'training', title: 'Training', desc: `${TRAINING_ROUNDS} matches aimed at your weak symbols` },
                { value: 'hattrick', title: 'Hat-trick', desc: 'Three cards at once: find all three matches' },
                { value: 'oddone', title: 'Odd one out', desc: 'Three of four cards share a symbol. Spot the one that doesn’t.' },
                { value: 'shrink', title: 'Shrink', desc: 'Every match makes the symbols smaller. Three lives.' },
                { value: 'daily', title: 'Daily Glint', desc: 'Today’s deck, the same for everyone. One go.' },
              ]}
            />
          </section>
          {settings.mode === 'daily' ? (
            <DailyPanel daily={daily} />
          ) : (
          <section>
            <h3>Deck</h3>
            <DeckPicker value={settings.deck} onChange={(deck) => update({ deck })} />
          </section>
          )}
          {settings.mode === 'training' && (
            <section className="panel stack" style={{ gap: 8 }}>
              {coach && coach.focus.length > 0 ? (
                <>
                  <h3 style={{ margin: 0 }}>Your drill</h3>
                  <p className="muted" style={{ margin: 0 }}>
                    Most matches will be one of the symbols you’re slowest on:{' '}
                    <strong style={{ color: '#fff' }}>{coach.focus.slice(0, 5).map((s) => SYMBOL_LABELS[s]).join(', ')}</strong>.
                  </p>
                </>
              ) : (
                <>
                  <h3 style={{ margin: 0 }}>Warming up</h3>
                  <p className="muted" style={{ margin: 0 }}>
                    Your coach needs about {coachNeeds ?? COACH_READY_ROUNDS} more matches from Sprint or Training to spot your weak symbols.
                    Until then this drill uses a mix of everything.
                  </p>
                </>
              )}
            </section>
          )}
          {settings.mode === 'gauntlet' && (
            <>
              <section>
                <h3>Bot speed</h3>
                <Seg
                  tiles
                  value={settings.level}
                  onChange={(level) => update({ level })}
                  options={[
                    {
                      value: 'adaptive',
                      title: 'Matches you',
                      desc: pace ? `starts near your ${ms(pace)}, then adapts` : 'learns your pace as you play',
                    },
                    { value: 'easy', title: 'Easy', desc: 'about 5 s a match' },
                    { value: 'normal', title: 'Normal', desc: 'about 3.5 s' },
                    { value: 'hard', title: 'Hard', desc: 'about 2.3 s' },
                    { value: 'insane', title: 'Insane', desc: 'under 1.5 s' },
                  ]}
                />
              </section>
              <section>
                <h3>Bots</h3>
                <Seg
                  value={settings.bots}
                  onChange={(bots) => update({ bots })}
                  options={[1, 2, 3, 4, 5, 7, 9].map((n) => ({ value: n, title: String(n) }))}
                />
              </section>
              <section>
                <h3>Length</h3>
                <RoundsPicker value={settings.rounds} onChange={(rounds) => update({ rounds })} />
              </section>
            </>
          )}
        </div>
        <aside className="panel stack" style={{ position: 'sticky', top: 16 }}>
          {settings.mode === 'daily' ? (
            <p className="muted" style={{ margin: 0 }}>60 seconds on the Mega deck, no twists. Your first go is the one that counts.</p>
          ) : (
            <>
              <h3>Twists</h3>
              <ModifierToggles
                value={settings.modifiers}
                onChange={(modifiers) => update({ modifiers })}
                only={isSide(settings.mode) ? ['mono'] : undefined}
              />
            </>
          )}
          {dailyError && <p className="error-text">{dailyError}</p>}
          <button className="btn btn-primary" onClick={start} style={{ marginTop: 8 }} disabled={startingDaily || (settings.mode === 'daily' && !!daily?.played)}>
            {startingDaily ? 'Starting…' : settings.mode === 'training' ? 'Start drill' : settings.mode === 'daily' ? (daily?.played ? 'Played today' : 'Play today’s Glint') : 'Start'}
          </button>
        </aside>
      </div>
    </Page>
  );
}

/** Today's deck: how you did, and the circle's scores. */
export function DailyPanel({ daily, compact }: { daily: Daily | null; compact?: boolean }) {
  if (!daily) return <p className="muted">Loading today’s Glint…</p>;
  const date = new Date(`${daily.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const done = daily.board.filter((r) => r.score !== null);
  return (
    <section className="panel stack" style={{ gap: 10 }}>
      <div className="row">
        <h3 style={{ margin: 0 }}>{compact ? 'Daily Glint' : 'Today’s scores'}</h3>
        <span className="spacer" />
        <span className="muted small">{date}</span>
      </div>
      {daily.played ? (
        <p style={{ margin: 0 }}>
          {daily.score === null ? 'You started today’s Glint but didn’t finish it.' : `You found ${daily.score} today.`}
          {daily.streak > 1 ? ` ${daily.streak} days in a row.` : ''} A new deck opens at midnight.
        </p>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          Everyone gets the same 60 seconds of cards today. One go each.{daily.streak > 0 ? ` You’re on a ${daily.streak}-day run: keep it going.` : ''}
        </p>
      )}
      {done.length > 0 ? (
        <ol className="board">
          {done.map((r, i) => (
            <li key={r.name}>
              <span className="rk">{i + 1}</span>
              <span className="nm">{r.name}</span>
              <span className="muted small">{r.avgMs ? ms(r.avgMs) : ''}</span>
              <span className="pts">{r.score}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>Nobody has played today’s yet.</p>
      )}
    </section>
  );
}
