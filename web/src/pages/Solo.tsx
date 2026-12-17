import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { Page } from '../App.tsx';
import { GameTable } from '../components/GameTable.tsx';
import { DeckPicker, ModifierToggles, RoundsPicker, Seg } from '../components/Settings.tsx';
import { NameGate } from '../components/NameGate.tsx';
import { createGame, standings, type BotLevel, type GameState, type Modifiers } from '../../../shared/game.ts';
import { GameRunner, type GameEvent } from '../../../shared/runner.ts';
import { BOT_NAMES } from '../../../shared/bots.ts';
import { toGameView } from '../../../shared/view.ts';
import { randomSeed } from '../../../shared/rng.ts';
import type { DeckId } from '../../../shared/deck.ts';
import type { GameView } from '../../../shared/protocol.ts';
import { api, useSession } from '../api.ts';
import { sfx } from '../sound.ts';

type SoloMode = 'sprint' | 'gauntlet';

interface SoloSettings {
  mode: SoloMode;
  deck: DeckId;
  modifiers: Modifiers;
  bots: number;
  level: BotLevel;
  rounds: number;
}

const KEY = 'glint.solo';
const DEFAULTS: SoloSettings = { mode: 'sprint', deck: 'mega', modifiers: { mono: false, spin: false }, bots: 2, level: 'normal', rounds: 30 };

function loadSettings(): SoloSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

const LEVELS: { value: BotLevel; title: string; desc: string }[] = [
  { value: 'easy', title: 'Easy', desc: 'about 5 s a match' },
  { value: 'normal', title: 'Normal', desc: 'about 3.5 s' },
  { value: 'hard', title: 'Hard', desc: 'about 2.3 s' },
  { value: 'insane', title: 'Insane', desc: 'under 1.5 s' },
];

export function Solo() {
  const session = useSession();
  const [, navigate] = useLocation();
  const [settings, setSettings] = useState<SoloSettings>(loadSettings);
  const [view, setView] = useState<GameView | null>(null);
  const [event, setEvent] = useState<{ ev: GameEvent; seq: number } | null>(null);
  const [saved, setSaved] = useState<'idle' | 'saved' | 'failed'>('idle');
  const [gate, setGate] = useState(false);
  const runner = useRef<GameRunner | null>(null);
  const seq = useRef(0);

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(settings)), [settings]);
  useEffect(() => () => runner.current?.stop(), []);

  const update = (patch: Partial<SoloSettings>) => setSettings((s) => ({ ...s, ...patch }));

  const start = () => {
    sfx.unlock();
    runner.current?.stop();
    const isSprint = settings.mode === 'sprint';
    const players = [
      { id: 'you', name: session?.user.name ?? 'You' },
      ...(isSprint ? [] : Array.from({ length: settings.bots }, (_, i) => ({ id: `b${i}`, name: BOT_NAMES[i], bot: settings.level }))),
    ];
    const state = createGame(
      { mode: isSprint ? 'sprint' : 'rush', deck: settings.deck, modifiers: settings.modifiers, rounds: settings.rounds, sprintMs: 60_000, seed: randomSeed() },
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
    if (!session) return;
    api
      .saveGame({
        mode: s.config.mode,
        deck: s.config.deck,
        modifiers: s.config.modifiers,
        rounds: s.totalRounds,
        startedAt: s.startedAt,
        standings: standings(s),
      })
      .then(() => setSaved('saved'))
      .catch(() => setSaved('failed'));
  };

  const exit = () => {
    runner.current?.stop();
    runner.current = null;
    setView(null);
  };

  if (view) {
    const colors: Record<string, number> = Object.fromEntries(view.players.map((p, i) => [p.id, i]));
    return (
      <GameTable
        view={view}
        you="you"
        now={Date.now}
        event={event}
        colors={colors}
        onClaim={(symbol, round) => runner.current?.claim('you', symbol, round)}
        onFreeze={() => runner.current?.freeze('you')}
        onExit={exit}
        resultsNote={
          !session ? (
            <p className="muted">
              This score wasn’t saved.{' '}
              <button className="btn btn-ghost btn-small" onClick={() => setGate(true)}>
                Pick a name to keep scores
              </button>
              {gate && <NameGate onClose={() => setGate(false)} />}
            </p>
          ) : saved === 'failed' ? (
            <p className="error-text">Couldn’t save this game. Check your connection.</p>
          ) : null
        }
        resultsActions={
          <>
            <button className="btn btn-primary" onClick={start} autoFocus>
              Play again
            </button>
            <button className="btn btn-ghost" onClick={exit}>
              Change settings
            </button>
            <button className="btn btn-ghost" onClick={() => navigate('/')}>
              Home
            </button>
          </>
        }
      />
    );
  }

  return (
    <Page>
      <div className="setup">
        <div>
          <h1>Play solo</h1>
          <section style={{ marginTop: 22 }}>
            <h3>Mode</h3>
            <Seg
              value={settings.mode}
              onChange={(mode) => update({ mode })}
              options={[
                { value: 'sprint', title: 'Sprint', desc: 'As many matches as you can in 60 seconds' },
                { value: 'gauntlet', title: 'Versus bots', desc: 'Race bots for every centre card' },
              ]}
            />
          </section>
          <section>
            <h3>Deck</h3>
            <DeckPicker value={settings.deck} onChange={(deck) => update({ deck })} />
          </section>
          {settings.mode === 'gauntlet' && (
            <>
              <section>
                <h3>Bot speed</h3>
                <Seg value={settings.level} onChange={(level) => update({ level })} options={LEVELS} />
              </section>
              <section>
                <h3>Bots</h3>
                <Seg
                  value={settings.bots}
                  onChange={(bots) => update({ bots })}
                  options={[1, 2, 3, 4, 5].map((n) => ({ value: n, title: String(n) }))}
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
          <h3>Twists</h3>
          <ModifierToggles value={settings.modifiers} onChange={(modifiers) => update({ modifiers })} />
          <button className="btn btn-primary" onClick={start} style={{ marginTop: 8 }}>
            Start
          </button>
          {!session && <p className="muted small" style={{ margin: 0 }}>Scores are saved once you pick a name.</p>}
        </aside>
      </div>
    </Page>
  );
}
