import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { Page } from '../App.tsx';
import { GameTable } from '../components/GameTable.tsx';
import { HomeScreenTip } from '../components/Fullscreen.tsx';
import { enterFullscreen, exitFullscreen } from '../fullscreen.ts';
import { DeckPicker, ModifierToggles, RoundsPicker } from '../components/Settings.tsx';
import { net, serverNow, useNet, type NetState } from '../net.ts';
import { BASE, useSession } from '../api.ts';
import { initials, playerColor } from '../ui.ts';
import { MAX_PLAYERS, type RoomSettings, type RoomView } from '../../../shared/protocol.ts';
import { BOT_LEVELS, type BotLevel } from '../../../shared/game.ts';
import { BOT_LABELS } from '../../../shared/bots.ts';
import { sfx } from '../sound.ts';

const LAST_SETTINGS = 'glint.room';

function savedSettings(): RoomSettings {
  try {
    const s = JSON.parse(localStorage.getItem(LAST_SETTINGS) ?? 'null');
    if (s) return s;
  } catch {
    /* fall through */
  }
  return { deck: 'mega', modifiers: { mono: false, spin: false }, rounds: 30 };
}

export function RoomPage() {
  const { code } = useParams<{ code: string }>();
  const session = useSession();
  const n = useNet();
  const [, navigate] = useLocation();
  const asked = useRef(false);
  useEffect(() => exitFullscreen, []);

  useEffect(() => {
    if (!session) return;
    if (code === 'new') {
      if (!asked.current) {
        asked.current = true;
        net.create(savedSettings());
      }
    } else {
      net.join(code);
    }
  }, [code, session]);

  // Once a new room exists, put its code in the address bar.
  useEffect(() => {
    if (code === 'new' && n.room) navigate(`/r/${n.room.code}`, { replace: true });
  }, [code, n.room, navigate]);


  const room = n.room && (code === 'new' || n.room.code === code.toUpperCase()) ? n.room : null;

  if (!room) {
    const failed = n.error && (n.error.code === 'no-room' || n.error.code === 'cannot-join' || n.error.code === 'auth');
    return (
      <Page>
        {failed ? (
          <div className="stack" style={{ maxWidth: 520 }}>
            <h1>Can’t join {code !== 'new' ? code.toUpperCase() : 'that room'}</h1>
            <p className="lede">{n.error!.message}</p>
            <div className="row">
              <Link href="/" className="btn btn-primary" onClick={() => net.clearError()}>
                Back to start
              </Link>
            </div>
          </div>
        ) : (
          <p className="lede">{n.status === 'closed' ? 'Reconnecting…' : code === 'new' ? 'Making your room…' : `Joining ${code.toUpperCase()}…`}</p>
        )}
      </Page>
    );
  }

  const colors: Record<string, number> = Object.fromEntries(room.players.map((p) => [p.id, p.color]));
  const isHost = room.hostId === room.you;

  if (room.status === 'playing' && n.game) {
    return (
      <>
        <GameTable
          view={n.game}
          you={room.you}
          now={serverNow}
          event={n.event}
          colors={colors}
          onClaim={(symbol, round, rt) => net.send({ t: 'claim', symbol, round, rt })}
          notices={n.notices}
          onFreeze={() => net.send({ t: 'freeze' })}
          onExit={() => {
            if (n.game?.phase === 'over' || confirm('Leave this game? You can rejoin with the same link.')) {
              net.leave();
              navigate('/');
            }
          }}
          onHubClick={(event) => {
            if (n.game?.phase === 'over' || confirm('Leave this game and return to the Game Hub?')) net.leave();
            else event.preventDefault();
          }}
          resultsActions={
            <>
              {isHost ? (
                <button className="btn btn-primary" onClick={() => net.send({ t: 'lobby' })} autoFocus>
                  Back to the room
                </button>
              ) : (
                <span className="muted">Waiting for the host to start the next game.</span>
              )}
              <button
                className="btn btn-ghost"
                onClick={() => {
                  net.leave();
                  navigate('/');
                }}
              >
                Leave
              </button>
            </>
          }
        />
        {n.status !== 'open' && <div className="banner" style={{ position: 'fixed', left: 16, right: 16, bottom: 16, zIndex: 30 }}>Connection lost. Reconnecting…</div>}
      </>
    );
  }

  return <Lobby room={room} isHost={isHost} status={n.status} error={n.error?.message} notices={n.notices} />;
}

function Lobby({ room, isHost, status, error, notices }: { room: RoomView; isHost: boolean; status: string; error?: string; notices: NetState['notices'] }) {
  const [, navigate] = useLocation();
  const [copied, setCopied] = useState(false);
  const [botLevel, setBotLevel] = useState<BotLevel>('normal');
  const link = `${location.origin}${BASE}/r/${room.code}`;
  const [pops, setPops] = useState<NetState['notices']>([]);
  const seen = useRef(notices.at(-1)?.seq ?? 0);
  const starting = useRef(false);
  useEffect(() => {
    if (!starting.current || (isHost && status === 'open' && !error)) return;
    starting.current = false;
    exitFullscreen();
  }, [isHost, status, error]);
  useEffect(() => {
    const fresh = notices.filter((x) => x.seq > seen.current);
    if (!fresh.length) return;
    seen.current = fresh.at(-1)!.seq;
    if (fresh.some((x) => x.kind === 'joined')) sfx.count(false);
    setPops((p) => [...p, ...fresh].slice(-3));
    const ids = new Set(fresh.map((x) => x.seq));
    setTimeout(() => setPops((p) => p.filter((x) => !ids.has(x.seq))), 2600);
  }, [notices]);
  const ready = room.players.filter((p) => p.connected).length >= 2;

  const change = (patch: Partial<RoomSettings>) => {
    const settings = { ...room.settings, ...patch };
    localStorage.setItem(LAST_SETTINGS, JSON.stringify(settings));
    net.send({ t: 'settings', settings });
  };

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Glint', text: `Join my Glint room: ${room.code}`, url: link });
        return;
      } catch {
        /* cancelled: fall back to copy */
      }
    }
    await navigator.clipboard?.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Page onHubClick={net.leave}>
      {status !== 'open' && <div className="banner" style={{ marginBottom: 16 }}>Connection lost. Reconnecting…</div>}
      <div className="feed lobby-feed" aria-live="polite">
        {pops.map((x) => (
          <div key={x.seq} className="feed-item" style={{ ['--tc' as string]: playerColor(x.color) }}>
            {x.kind === 'joined' ? `${x.name} joined` : x.kind === 'left' ? `${x.name} left` : `${x.name} is the host now`}
          </div>
        ))}
      </div>
      <div className="setup">
        <div>
          <p className="muted" style={{ margin: 0 }}>Room code</p>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div className="roomcode">{room.code}</div>
            <button className="btn btn-ghost btn-small" onClick={share}>
              {copied ? 'Link copied' : 'Share link'}
            </button>
          </div>
          <p className="muted" style={{ marginTop: 8 }}>Friends can open the link, or enter the code on the start page.</p>

          <section style={{ marginTop: 26 }}>
            <h3>Deck</h3>
            <DeckPicker value={room.settings.deck} onChange={(deck) => change({ deck })} disabled={!isHost} />
          </section>
          <section>
            <h3>Length</h3>
            <RoundsPicker value={room.settings.rounds} onChange={(rounds) => change({ rounds })} disabled={!isHost} />
          </section>
          <section>
            <h3>Twists</h3>
            <ModifierToggles value={room.settings.modifiers} onChange={(modifiers) => change({ modifiers })} disabled={!isHost} />
          </section>
        </div>

        <aside className="panel stack" style={{ position: 'sticky', top: 16 }}>
          <div className="row">
            <h3>Players</h3>
            <span className="spacer" />
            <span className="muted small">
              {room.players.length} of {MAX_PLAYERS}
            </span>
          </div>
          <ul className="plist">
            {room.players.map((p) => (
              <li key={p.id} style={{ ['--pc' as string]: playerColor(p.color), opacity: p.connected ? 1 : 0.5 }}>
                <span className="dot">{initials(p.name)}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>
                    {p.name}
                    {p.id === room.you && ' (you)'}
                  </div>
                  <div className="tag">
                    {p.id === room.hostId ? 'Host' : p.bot ? `Bot, ${BOT_LABELS[p.bot].toLowerCase()}` : p.connected ? 'Ready' : 'Away'}
                  </div>
                </div>
                {isHost && p.id !== room.you && (
                  <button className="btn btn-danger btn-small" onClick={() => net.send({ t: 'kick', id: p.id })} aria-label={`Remove ${p.name}`}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
          {isHost && room.players.length < MAX_PLAYERS && (
            <div className="row">
              <select className="input" style={{ height: 44, flex: 1, fontSize: 15 }} value={botLevel} onChange={(e) => setBotLevel(e.target.value as BotLevel)} aria-label="Bot speed">
                {BOT_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {l === 'adaptive' ? 'Bot that matches us' : `${BOT_LABELS[l]} bot`}
                  </option>
                ))}
              </select>
              <button className="btn btn-ghost btn-small" onClick={() => net.send({ t: 'addBot', level: botLevel })}>
                Add bot
              </button>
            </div>
          )}
          <HomeScreenTip />
          {error && <p className="error-text">{error}</p>}
          {isHost ? (
            <button className="btn btn-primary" disabled={!ready || status !== 'open'} onClick={() => {
              net.clearError();
              starting.current = true;
              enterFullscreen();
              net.send({ t: 'start' });
            }}>
              {ready ? 'Start game' : 'Waiting for players'}
            </button>
          ) : (
            <p className="muted" style={{ margin: 0 }}>The host starts the game.</p>
          )}
          <button
            className="btn btn-ghost btn-small"
            onClick={() => {
              net.leave();
              navigate('/');
            }}
          >
            Leave room
          </button>
        </aside>
      </div>
    </Page>
  );
}
