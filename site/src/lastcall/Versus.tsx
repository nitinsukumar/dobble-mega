import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { BEATS, BEAT_MS, GRACE_MS, TIERS, boardAt, feasiblePrefix, normalize, type Tier } from '../../../shared/lastcall.ts';
import type { Seat } from '../../../shared/lastcall-match.ts';
import { normalizeCode, type ClientMsg, type RoomView } from '../../../shared/lastcall-proto.ts';
import { reportPlay } from '../activity.ts';
import { PageNav, Pips, TIER_NAME } from './bits.tsx';
import { copyText } from './input.ts';
import { PlaySurface } from './PlaySurface.tsx';
import { savedName, savedSeat, saveName, useVersus, type Net } from './useVersus.ts';
import { useViewport } from './useViewport.ts';

const CREATE_KEY = 'lastcall.create';

// ---------- /versus: make a room or type a code ----------

export function VersusPage() {
  const [, go] = useLocation();
  const [name, setName] = useState(savedName);
  const [tier, setTier] = useState<Tier>('easy');
  const [code, setCode] = useState('');
  const [bad, setBad] = useState('');

  function create(e: FormEvent) {
    e.preventDefault();
    saveName(name.trim());
    try {
      sessionStorage.setItem(CREATE_KEY, JSON.stringify({ name: name.trim(), tier }));
    } catch {
      /* the room page falls back to Easy */
    }
    go('/r/new');
  }
  function join(e: FormEvent) {
    e.preventDefault();
    const c = normalizeCode(code);
    if (!c) return setBad('Room codes are five letters, like KTRMB.');
    saveName(name.trim());
    go(`/r/${c}`);
  }

  return (
    <div className="lc-page">
      <PageNav />
      <h1>Live Versus</h1>
      <p>Two phones, one rail. You both get the same letters at the same moment. Highest total after 15 letters wins.</p>
      <label className="lc-field">
        <span>Your name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} placeholder="Guest" autoComplete="nickname" />
      </label>
      <form className="lc-box" onSubmit={create}>
        <h2>Make a room</h2>
        <fieldset className="lc-tierpick">
          <legend>Tier</legend>
          {TIERS.map((t) => (
            <label key={t}>
              <input type="radio" name="tier" value={t} checked={tier === t} onChange={() => setTier(t)} /> {TIER_NAME[t]}
            </label>
          ))}
        </fieldset>
        <button type="submit" className="lc-btn lc-btn-main">
          Make a room
        </button>
      </form>
      <form className="lc-box" onSubmit={join}>
        <h2>Join a room</h2>
        <label className="lc-field">
          <span>Room code</span>
          <input
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setBad('');
            }}
            className="lc-code-input"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="ABCDE"
            aria-invalid={!!bad}
            aria-describedby="lc-code-err"
          />
        </label>
        <p id="lc-code-err" className="lc-err" role="alert">
          {bad}
        </p>
        <button type="submit" className="lc-btn">
          Join
        </button>
      </form>
    </div>
  );
}

// ---------- /r/:code ----------

export function RoomPage({ code: raw }: { code: string }) {
  const [start, setStart] = useState<ClientMsg | null>(() => {
    if (raw === 'new') {
      try {
        const c = JSON.parse(sessionStorage.getItem(CREATE_KEY) ?? 'null') as { name: string; tier: Tier } | null;
        if (c) return { t: 'create', name: c.name, tier: c.tier };
      } catch {
        /* fall through */
      }
      return { t: 'create', name: savedName(), tier: 'easy' };
    }
    const code = normalizeCode(raw);
    const token = code && savedSeat(code);
    return code && token ? { t: 'resume', code, token } : null;
  });
  const code = normalizeCode(raw);
  const [name, setName] = useState(savedName);

  if (start) return <RoomSession start={start} />;
  if (!code) return <Problem title="That isn’t a room code" text="Room codes are five letters, like KTRMB." />;
  return (
    <div className="lc-page">
      <PageNav />
      <h1>Join room {code}</h1>
      <form
        className="lc-box"
        onSubmit={(e) => {
          e.preventDefault();
          saveName(name.trim());
          setStart({ t: 'join', code, name: name.trim() });
        }}
      >
        <label className="lc-field">
          <span>Your name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} placeholder="Guest" autoComplete="nickname" />
        </label>
        <button type="submit" className="lc-btn lc-btn-main">
          Join
        </button>
      </form>
    </div>
  );
}

function Problem({ title, text }: { title: string; text: string }) {
  return (
    <div className="lc-page">
      <PageNav />
      <h1>{title}</h1>
      <p>{text}</p>
      <p>
        <Link href="/versus" className="lc-btn lc-btn-main">
          Make or join another room
        </Link>
      </p>
    </div>
  );
}

const ERRORS: Record<string, [string, string]> = {
  invalid: ['No room with that code', 'Check the code with the other player, or make a new room.'],
  expired: ['That room has expired', 'Rooms close after half an hour without play. Make a new one.'],
  full: ['That room is full', 'It already has two players. Make your own room instead.'],
  taken: ['Open in another tab', 'Your seat in this room is open somewhere else. Use that tab, or reload here to take it back.'],
};

interface Clock { phase: 'lobby' | 'countdown' | 'playing' | 'wait' | 'finished'; beat: number; count: number; inBeat: number }

function RoomSession({ start }: { start: ClientMsg }) {
  useViewport();
  const [loc, go] = useLocation();
  const { view, net, error, send, submit, leave, serverNow } = useVersus(start);
  const inputRef = useRef<HTMLInputElement>(null);
  const [clock, setClock] = useState<Clock>({ phase: 'lobby', beat: 0, count: 0, inBeat: 0 });
  const lastDraft = useRef<{ beat: number; text: string; at: number } | null>(null);

  // Once the server gives a new room its code, show that code in the address bar.
  useEffect(() => {
    if (view && loc !== `/r/${view.code}`) go(`/r/${view.code}`, { replace: true });
  }, [view?.code]); // eslint-disable-line react-hooks/exhaustive-deps

  const match = view?.match ?? null;
  const live = !!view && !!match && (view.phase === 'countdown' || view.phase === 'playing');
  useEffect(() => {
    if (!view) return;
    if (!live || !match) {
      setClock({ phase: view.phase === 'finished' ? 'finished' : 'lobby', beat: 0, count: 0, inBeat: 0 });
      return;
    }
    let raf = 0;
    const loop = () => {
      const t = serverNow() - match.startAt;
      let c: Clock;
      if (t < 0) c = { phase: 'countdown', beat: 0, count: Math.ceil(-t / 1000), inBeat: 0 };
      else if (t >= BEATS * BEAT_MS + GRACE_MS) c = { phase: 'wait', beat: BEATS - 1, count: 0, inBeat: BEAT_MS };
      else {
        const beat = Math.min(BEATS - 1, Math.floor(t / BEAT_MS));
        c = { phase: 'playing', beat, count: 0, inBeat: Math.min(BEAT_MS, t - beat * BEAT_MS) };
      }
      setClock((p) => (p.phase === c.phase && p.beat === c.beat && p.count === c.count && Math.floor(p.inBeat / 1000) === Math.floor(c.inBeat / 1000) ? p : c));
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [live, view?.phase, match?.id, match?.startAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const finished = view?.phase === 'finished';
  useEffect(() => {
    if (finished) inputRef.current?.blur();
  }, [finished]);

  if (error) {
    const [title, text] = ERRORS[error.code] ?? ['Something went wrong', error.message];
    return <Problem title={title} text={text} />;
  }
  if (!view) {
    return (
      <div className="lc-page">
        <PageNav />
        <p>{net === 'reconnecting' ? 'Can’t reach the server. Trying again…' : 'Connecting…'}</p>
        <p className="lc-quiet">Solo play works without a connection.</p>
        <Link href="/">Back to Last Call</Link>
      </div>
    );
  }

  const you = view.you;
  const them = (you === 0 ? 1 : 0) as Seat;
  const me = view.seats[you];
  const opp = view.seats[them];
  const stream = match?.stream ?? 'LASTCALLLASTCALLLAS';
  const beat = clock.beat;
  const playing = clock.phase === 'playing';
  const focus = () => inputRef.current?.focus({ preventScroll: true });
  const settled = match ? match.beats.map((b, i) => ({ ...b, i })).filter((b) => b.settled) : [];
  const lastSettled = settled[settled.length - 1];
  const yourWords = match?.beats[beat]?.words[you].length ?? 0;

  const top = (
    <div className="lc-vbar" data-run={match?.runId} data-match={match?.id}>
      <Link href="/" className="lc-back" aria-label="Leave the game (you can come back with the room link)">
        ✕
      </Link>
      <div className="lc-vscores">
        <Score
          name={me?.name ?? 'You'}
          you
          total={match?.totals[you] ?? 0}
          note={playing && yourWords ? `${yourWords} ${yourWords === 1 ? 'word' : 'words'}` : ''}
        />
        <Score
          name={opp?.name ?? 'Waiting…'}
          total={match?.totals[them] ?? 0}
          note={!opp ? '' : !opp.connected ? 'Offline' : match && playing && match.beats[beat]?.scored[them] && !match.beats[beat].settled ? 'Found a word' : ''}
        />
      </div>
      <NetPill net={net} />
      <div className="lc-vpips">{match && <Pips beat={clock.phase === 'lobby' ? -1 : beat} done={settled.length} />}</div>
    </div>
  );

  const below =
    lastSettled && (clock.phase === 'playing' || clock.phase === 'wait') ? (
      <span className="lc-prev lc-reveal">
        <span>
          You {lastSettled.words[you].length ? <b>{lastSettled.words[you].join(', ')}</b> : 'missed'} +{lastSettled.points[you]}
          {lastSettled.speed === you && <span className="lc-speed"> (+1 first)</span>}
        </span>
        <span>
          {opp?.name ?? 'They'} {lastSettled.words[them].length ? <b>{lastSettled.words[them].join(', ')}</b> : 'missed'} +{lastSettled.points[them]}
          {lastSettled.speed === them && <span className="lc-speed"> (+1 first)</span>}
        </span>
      </span>
    ) : null;

  let overlay = null;
  if (view.phase === 'lobby') {
    overlay = (
      <Lobby
        view={view}
        send={send}
        focus={focus}
        onLeave={() => {
          leave();
          go('/versus');
        }}
      />
    );
  } else if (view.phase === 'finished' && match) {
    overlay = (
      <Final
        view={view}
        send={send}
        focus={focus}
        onLeave={() => {
          leave();
          go('/');
        }}
      />
    );
  }

  return (
    <PlaySurface
      stream={stream}
      beat={beat}
      playing={playing}
      countdown={clock.phase === 'countdown' ? clock.count : null}
      inBeat={clock.inBeat}
      inputRef={inputRef}
      canGrace={(old, draft) => {
        // The server decides; this only keeps the field for the grace window the server would accept.
        const d = lastDraft.current;
        const bell = (match?.startAt ?? 0) + (old + 1) * BEAT_MS;
        return !!d && d.beat === old && d.at < bell && feasiblePrefix(boardAt(stream, old), d.text) && draft.startsWith(d.text);
      }}
      session={match?.id}
      onDraft={(text, b) => {
        if (!match) return;
        const n = normalize(text);
        lastDraft.current = { beat: b, text: 'word' in n ? n.word : '', at: serverNow() };
        send({ t: 'draft', matchId: match.id, beat: b, text });
      }}
      onSubmit={(text, b) => submit(match!.id, b, text)}
      top={top}
      onHubLeave={leave}
      below={below}
      overlay={overlay}
      notice={clock.phase === 'wait' ? 'Last call is in. Final scores coming…' : net === 'reconnecting' && playing ? 'Reconnecting… keep typing.' : undefined}
    />
  );
}

function Score({ name, total, you, note }: { name: string; total: number; you?: boolean; note?: string }) {
  return (
    <div className={`lc-vscore${you ? ' lc-vscore-you' : ''}`}>
      <span className="lc-vname">{name}</span>
      <span className="lc-vtotal" aria-label={`${you ? 'Your' : `${name}’s`} score ${total}`}>
        {total}
      </span>
      <span className="lc-vnote">{note || '\u00a0'}</span>
    </div>
  );
}

function NetPill({ net }: { net: Net }) {
  const label = net === 'online' ? 'Online' : net === 'connecting' ? 'Connecting' : 'Reconnecting';
  return (
    <span className={`lc-net lc-net-${net}`} role="status">
      {label}
    </span>
  );
}

function Lobby({ view, send, focus, onLeave }: { view: RoomView; send(m: ClientMsg): void; focus(): void; onLeave(): void }) {
  const [copied, setCopied] = useState('');
  const url = `${location.origin}/lastcall/r/${view.code}`;
  const you = view.you;
  const me = view.seats[you]!;
  const opp = view.seats[you === 0 ? 1 : 0];
  const host = view.host === you;
  return (
    <div className="lc-card lc-lobby">
      <p className="lc-quiet">Room code</p>
      <p className="lc-roomcode" aria-label={`Room code ${view.code.split('').join(' ')}`}>
        {view.code}
      </p>
      <div className="lc-invite">
        <input readOnly value={url} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="lc-btn" onClick={async () => setCopied((await copyText(url)) ? 'Copied' : 'Select the link and copy it')}>
          Copy link
        </button>
      </div>
      {copied && <p className="lc-quiet">{copied}</p>}
      <ul className="lc-seats">
        <li>
          <b>{me.name}</b> (you) {me.ready ? <span className="lc-ready">Ready</span> : <span className="lc-quiet">Not ready</span>}
        </li>
        <li>
          {opp ? (
            <>
              <b>{opp.name}</b>{' '}
              {!opp.connected ? <span className="lc-quiet">Disconnected</span> : opp.ready ? <span className="lc-ready">Ready</span> : <span className="lc-quiet">Joined, not ready</span>}
            </>
          ) : (
            <span className="lc-quiet">{view.left ? 'The other player left. Share the code to invite someone else.' : 'Waiting for a second player…'}</span>
          )}
        </li>
      </ul>
      {host ? (
        <fieldset className="lc-tierpick">
          <legend>Tier (you pick)</legend>
          {TIERS.map((t) => (
            <label key={t}>
              <input type="radio" name="lobby-tier" checked={view.tier === t} onChange={() => send({ t: 'tier', tier: t })} /> {TIER_NAME[t]}
            </label>
          ))}
        </fieldset>
      ) : (
        <p>
          Tier: <b>{TIER_NAME[view.tier]}</b> <span className="lc-quiet">(the host picks)</span>
        </p>
      )}
      <button
        type="button"
        className="lc-btn lc-btn-main"
        disabled={!opp}
        onClick={() => {
          if (!me.ready) focus();
          send({ t: 'ready', ready: !me.ready });
        }}
      >
        {me.ready ? 'Not ready yet' : 'I’m ready'}
      </button>
      <p className="lc-quiet">The countdown starts when you’re both ready. You’ll get {BEAT_MS / 1000} seconds and can play multiple words on each board.</p>
      <button type="button" className="lc-linkbtn" onClick={onLeave}>
        Leave room
      </button>
    </div>
  );
}

/** Matches already reported (a rematch is a new match id), so a re-render or remount never reports twice. */
const reported = new Set<string>();

function Final({ view, send, focus, onLeave }: { view: RoomView; send(m: ClientMsg): void; focus(): void; onLeave(): void }) {
  const m = view.match!;
  const you = view.you;
  const them = (you === 0 ? 1 : 0) as Seat;
  const opp = view.seats[them];
  const oppName = opp?.name ?? 'They';
  useEffect(() => {
    if (m.winner === null || reported.has(m.id)) return;
    reported.add(m.id);
    reportPlay({
      game: 'lastcall',
      mode: 'versus',
      label: `vs ${oppName}`.slice(0, 60),
      score: m.totals[you],
      result: m.winner === 'draw' ? 'draw' : m.winner === you ? 'won' : 'lost',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id]);
  const head =
    m.winner === 'draw' ? `Draw, ${m.totals[you]} all` : m.winner === you ? `You win ${m.totals[you]} to ${m.totals[them]}` : `${oppName} wins ${m.totals[them]} to ${m.totals[you]}`;
  return (
    <div className="lc-card lc-results" role="dialog" aria-label="Final scores">
      <p className="lc-res-title">Live Versus, {TIER_NAME[m.tier]}</p>
      <p className="lc-final">{head}</p>
      <table className="lc-beats">
        <thead>
          <tr>
            <th scope="col">Letters</th>
            <th scope="col">You</th>
            <th scope="col">{oppName}</th>
          </tr>
        </thead>
        <tbody>
          {m.beats.map((b, i) => (
            <tr key={i}>
              <td className="lc-beat-board">{boardAt(m.stream, i)}</td>
              <td>
                {b.words[you].join(', ') || '—'} <small>+{b.points[you]}</small>
              </td>
              <td>
                {b.words[them].join(', ') || '—'} <small>+{b.points[them]}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="lc-quiet">Points include +1 for the first word on a letter, unless both came within a tenth of a second.</p>
      <div className="lc-res-actions">
        {opp ? (
          <button
            type="button"
            className="lc-btn lc-btn-main"
            disabled={view.seats[you]!.rematch}
            onClick={() => {
              focus();
              send({ t: 'rematch' });
            }}
          >
            {view.seats[you]!.rematch ? `Waiting for ${oppName}…` : opp.rematch ? `${oppName} wants a rematch. Play again` : 'Rematch'}
          </button>
        ) : (
          <p>{oppName} left.</p>
        )}
        <button type="button" className="lc-btn" onClick={onLeave}>
          Leave room
        </button>
      </div>
    </div>
  );
}
