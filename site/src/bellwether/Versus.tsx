import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { PACK_VERSION, TIERS, seconds, type Strike } from '../../../shared/bellwether.ts';
import { PHYSICS_VERSION } from '../../../shared/bellwether-physics.ts';
import { CODE_LENGTH, normalizeCode, type RoomView } from '../../../shared/bellwether-proto.ts';
import { PuzzleScreen } from './PuzzleScreen.tsx';
import { findPuzzle, usePack } from './pack.ts';
import type { PuzzleRunner } from './runner.ts';
import { oppChimeOn, onSoundChange, ringOpp, setOppChime, wake } from './sound.ts';
import type { Tower } from './tower.ts';
import { Ghost, NAME_KEY, VersusClient, savedSeat } from './versus.ts';
import { Loading } from './Loading.tsx';
import { reportPlay } from '../activity.ts';
import { GameHubLink } from '../GameHubLink.tsx';

/** Rounds already reported (room code + round; a rematch is a new round), so a re-render never reports twice. */
const reported = new Set<string>();

const storedName = () => localStorage.getItem(NAME_KEY) ?? '';

/** Create a room or join one by code. */
export function VersusHome() {
  const [name, setName] = useState(storedName);
  const [code, setCode] = useState('');
  const [, go] = useLocation();
  const keepName = () => localStorage.setItem(NAME_KEY, name.trim());
  return (
    <div className="bw-page bw-versus">
      <header className="bw-home-top">
        <Link href="/towers" className="bw-site">‹ Bellwether</Link>
        <GameHubLink />
      </header>
      <h1>Versus</h1>
      <p className="bw-lede">Two phones, one tower. The same puzzle and the same countdown; the first correct phrase wins. Wrong tries can retry.</p>
      <label className="bw-field">
        Your name
        <input value={name} maxLength={20} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="Player" />
      </label>
      <button type="button" className="bw-btn bw-primary bw-wide" onClick={() => { keepName(); wake(); go('/versus/new'); }}>
        Create a room
      </button>
      <form
        className="bw-join"
        onSubmit={(e) => {
          e.preventDefault();
          const c = normalizeCode(code);
          if (c.length !== CODE_LENGTH) return;
          keepName();
          wake();
          go(`/versus/${c}`);
        }}
      >
        <label className="bw-field">
          Room code
          <input value={code} onChange={(e) => setCode(normalizeCode(e.target.value))} placeholder="ABCDE" autoCapitalize="characters" inputMode="text" />
        </label>
        <button type="submit" className="bw-btn" disabled={normalizeCode(code).length !== CODE_LENGTH}>Join</button>
      </form>
    </div>
  );
}

function useClient(code: string) {
  const [client] = useState(() => {
    const token = code !== 'new' ? savedSeat(code) : null;
    const name = storedName() || 'Player';
    return new VersusClient(code === 'new' ? { t: 'create', name } : token ? { t: 'resume', code, token } : { t: 'join', code, name });
  });
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    client.listeners.add(redraw);
    return () => { client.listeners.delete(redraw); client.close(); };
  }, [client]);
  return client;
}

export function VersusRoom({ code }: { code: string }) {
  const client = useClient(code);
  const pack = usePack();
  const [, go] = useLocation();
  const { view, error, status } = client.state;

  // Replace /versus/new with the real code once seated, so the link can be shared and reloaded.
  useEffect(() => {
    if (client.code && code !== client.code) go(`/versus/${client.code}`, { replace: true });
  }, [client.code, code, go]);

  if (error && !view) {
    return (
      <div className="bw-page bw-versus">
        <GameHubLink />
        <h1>Versus</h1>
        <p role="alert">{error}</p>
        <Link href="/versus" className="bw-btn">Back</Link>
      </div>
    );
  }
  if (!view || !pack) return <div className="bw-page"><GameHubLink /><p className="bw-muted">{status === 'connecting' ? 'Connecting…' : 'Waiting for the room…'}</p></div>;
  if (view.physicsVersion !== PHYSICS_VERSION || view.packVersion !== PACK_VERSION) {
    return (
      <div className="bw-page bw-versus">
        <GameHubLink onClick={() => client.leave()} />
        <h1>Versus</h1>
        <p role="alert">This room runs a different version of the game. Reload the page to update.</p>
      </div>
    );
  }
  if (view.phase === 'lobby') return <Lobby client={client} view={view} />;
  const puzzle = view.puzzleId ? findPuzzle(pack, view.puzzleId) : null;
  if (!puzzle) return <Loading />;
  return <Duel client={client} view={view} puzzle={puzzle} />;
}

function Lobby({ client, view }: { client: VersusClient; view: RoomView }) {
  const me = view.players[view.you]!;
  const them = view.players[view.you === 0 ? 1 : 0];
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/bellwether/versus/${view.code}`;
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Bellwether Versus', text: `Ring the bells against me. Room ${view.code}`, url: link });
      else {
        await navigator.clipboard.writeText(link);
        setCopied(true);
      }
    } catch {
      /* dismissed */
    }
  };
  return (
    <div className="bw-page bw-versus">
      <header className="bw-home-top">
        <Link href="/versus" className="bw-site" onClick={() => client.leave()}>‹ Leave</Link>
        {client.state.status !== 'open' && <span className="bw-muted small">Reconnecting…</span>}
        <GameHubLink onClick={() => client.leave()} />
      </header>
      <h1>Room <span className="bw-code" data-testid="room-code">{view.code}</span></h1>
      <p className="bw-lede">Send the link or the code to one friend. You both get the same tower and the same countdown.</p>
      <button type="button" className="bw-btn bw-wide" onClick={share}>{copied ? 'Link copied' : 'Share the invitation'}</button>
      <ul className="bw-players">
        {[me, them].map((p, i) => (
          <li key={i} className={p?.ready ? 'ready' : ''}>
            {p ? (
              <>
                <b>{p.name}{i === 0 ? ' (you)' : ''}</b>
                <span>{!p.connected ? 'offline' : p.ready ? 'ready' : 'not ready'}</span>
              </>
            ) : (
              <span className="bw-muted">Waiting for a friend…</span>
            )}
          </li>
        ))}
      </ul>
      <fieldset className="bw-tiers" disabled={view.you !== view.host}>
        <legend>Tower {view.you !== view.host && <span className="bw-muted small">(the host picks)</span>}</legend>
        {TIERS.map((t) => (
          <label key={t} className={view.tier === t ? 'on' : ''}>
            <input type="radio" name="tier" checked={view.tier === t} onChange={() => client.send({ t: 'tier', tier: t })} />
            {t}
          </label>
        ))}
      </fieldset>
      <button type="button" className="bw-btn bw-primary bw-wide" disabled={me.ready || !them} onClick={() => { wake(); client.send({ t: 'ready' }); }}>
        {me.ready ? (them?.ready ? 'Starting…' : 'Waiting for them…') : them ? 'Ready' : 'Waiting for a friend…'}
      </button>
    </div>
  );
}

function Duel({ client, view, puzzle }: { client: VersusClient; view: RoomView; puzzle: NonNullable<ReturnType<typeof findPuzzle>> }) {
  const runner = useRef<PuzzleRunner | null>(null);
  const tower = useRef<Tower | null>(null);
  const ghost = useMemo(() => new Ghost(puzzle), [puzzle, view.round]);
  const [oppStrikes, setOppStrikes] = useState<Strike[]>([]);
  const [now, setNow] = useState(0);
  const [oppOn, setOppOn] = useState(oppChimeOn());
  const viewRef = useRef(view);
  /** the server's number for the attempt in play */
  const serverN = useRef(0);
  viewRef.current = view;
  const me = view.players[view.you]!;
  const them = view.players[view.you === 0 ? 1 : 0];
  const claim = client.state.claim;
  const solvedMine = me.solvedAt !== null;

  useEffect(() => onSoundChange(() => setOppOn(oppChimeOn())), []);

  // The countdown and the clock face tick on a short interval; the tower itself runs on its own loop.
  useEffect(() => {
    const t = window.setInterval(() => setNow(client.serverNow()), 100);
    return () => clearInterval(t);
  }, [client]);

  useEffect(() => {
    client.onOpp = (m) => {
      if (m.round !== viewRef.current.round) return;
      if (m.at !== undefined) {
        ghost.start(m.n, m.at);
        setOppStrikes([]);
      }
      if (m.k) ghost.add(m.n, m.k);
    };
    client.onReconnect = () => runner.current?.reset();
    tower.current?.showGhost(true);
    return () => { client.onOpp = null; client.onReconnect = null; };
  }, [client, ghost]);

  const open = (v: RoomView) => (v.phase === 'countdown' || v.phase === 'playing' || v.phase === 'judging') && v.players[v.you]!.solvedAt === null;

  const onFrame = () => {
    const v = viewRef.current;
    const r = runner.current;
    if (r) r.locked = !open(v) || client.roundTick() < 0;
    if (!ghost.a) return tower.current?.drawGhost(null);
    ghost.advanceTo(client.roundTick(), (i) => {
      tower.current?.oppRing(i);
      ringOpp(i);
      setOppStrikes(ghost.a ? [...ghost.a.strikes] : []);
    });
    tower.current?.drawGhost(ghost.a.sim);
  };

  const t0 = view.startAt ?? 0;
  const countdown = view.phase === 'countdown' || (now && now < t0) ? Math.max(0, Math.ceil((t0 - (now || client.serverNow())) / 1000)) : 0;
  const left = view.endsAt && view.phase === 'playing' ? Math.max(0, Math.ceil((view.endsAt - (now || client.serverNow())) / 1000)) : null;
  const result = view.result;
  const finalKey = result ? `${view.code}:${view.round}` : null;
  useEffect(() => {
    if (!result || !finalKey || reported.has(finalKey)) return;
    // Nobody rang it (timeout) or the round was abandoned: not a finished play.
    if (result.winner === null && result.reason !== 'tie') return;
    reported.add(finalKey);
    reportPlay({
      game: 'bellwether',
      mode: 'versus',
      label: `vs ${them?.name ?? 'friend'}`.slice(0, 60),
      score: me.solvedAt !== null ? Math.round(seconds(me.solvedAt) * 100) / 100 : null,
      result: result.reason === 'tie' ? 'draw' : result.winner === view.you ? 'won' : 'lost',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finalKey]);
  const verdict = !result
    ? null
    : result.reason === 'tie'
      ? 'A tie, to the tick!'
      : result.winner === null
        ? result.reason === 'timeout' ? 'Time is up. Nobody rang it.' : 'The round was abandoned.'
        : result.winner === view.you
          ? result.reason === 'forfeit' ? `You win: ${them?.name ?? 'they'} left.` : 'You win!'
          : result.reason === 'forfeit' ? 'You left the round.' : `${them?.name ?? 'They'} rang it first.`;
  const solveLine = (p: typeof me | null) => (p?.solvedAt != null ? `${seconds(p.solvedAt).toFixed(2)} s` : '—');

  const overlay = (
    <>
      {countdown > 0 && <div className="bw-count" aria-live="assertive">{countdown}</div>}
      {view.phase === 'judging' && <div className="bw-tag">Checking the other phone…</div>}
      {result && (
        <div className="bw-verdict" role="status">
          <h2>{verdict}</h2>
          <p>
            {me.name}: {solveLine(me)} · {them?.name ?? 'Them'}: {solveLine(them)}
          </p>
          <div className="bw-row">
            <button type="button" className="bw-btn bw-primary" disabled={me.rematch || !them || them.left} onClick={() => client.send({ t: 'rematch' })}>
              {me.rematch ? 'Waiting for them…' : them?.rematch ? 'Accept rematch' : 'Rematch'}
            </button>
            <Link href="/versus" className="bw-btn" onClick={() => client.leave()}>Leave</Link>
          </div>
        </div>
      )}
    </>
  );

  return (
    <PuzzleScreen
      puzzle={puzzle}
      session={`${view.code}:${view.round}`}
      heading={<><b>Versus · {puzzle.id}</b><span>{left !== null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left` : view.tier}</span></>}
      back="/versus"
      onLeave={() => client.leave()}
      hints={false}
      intro={countdown > 0 ? 'Get your thumb on the slider…' : 'Go! Slide, lift, and let it swing.'}
      overlay={overlay}
      aside={
        <span className="bw-opp">
          <button type="button" className="bw-link" aria-pressed={oppOn} onClick={() => setOppChime(!oppOn)} title="Their chime">
            {them?.name ?? 'Them'} {them && !them.connected ? '(offline)' : ''}
          </button>
          <span className="bw-dots" aria-label={`${them?.name ?? 'Opponent'} has rung ${oppStrikes.filter((s) => s.ok).length} of ${puzzle.goal.length}`}>
            {puzzle.goal.map((_, i) => <i key={i} className={oppStrikes[i] ? (oppStrikes[i].ok ? 'ok' : 'bad') : ''} />)}
          </span>
          {' · '}
        </span>
      }
      info={
        solvedMine && !result ? (
          <div className="bw-info" aria-live="polite">
            <h2>Rung at {seconds(me.solvedAt!).toFixed(2)} s on the round clock</h2>
            <p>Checking whether {them?.name ?? 'they'} rang it first…</p>
          </div>
        ) : claim && !claim.ok && !result ? (
          <div className="bw-info" aria-live="polite">
            <h2>That one did not count</h2>
            <p>The room could not confirm that swing. Slide again.</p>
          </div>
        ) : undefined
      }
      events={{
        attempt: () => { serverN.current = client.attempt(view.round, Math.max(0, client.roundTick())); },
        input: (_n, x) => client.input(x),
        solved: (a) => client.claim(view.round, serverN.current, a.solveTick!),
      }}
      onRunner={(r, t) => {
        runner.current = r;
        tower.current = t;
        if (r) r.locked = true;
        t?.showGhost(true);
      }}
      onFrame={onFrame}
    />
  );
}
