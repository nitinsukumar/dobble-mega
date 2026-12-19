import { useEffect, useLayoutEffect, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import { GameHubLink } from '../../../site/src/GameHubLink.tsx';
import { Card } from './Card.tsx';
import { CHAOS, cardSeed } from '../../../shared/layout.ts';
import { deckCards, sharedSymbol } from '../../../shared/deck.ts';
import { FLASH_CYCLE_MS, FLASH_SHOW_MS, STREAK_FOR_REWARD } from '../../../shared/game.ts';
import { SYMBOL_LABELS } from '../../../shared/symbols.ts';
import type { GameView, Notice } from '../../../shared/protocol.ts';
import type { GameEvent } from '../../../shared/runner.ts';
import { sfx, isMuted, setMuted } from '../sound.ts';
import { playerColor, initials } from '../ui.ts';
import { Results } from './Results.tsx';
import { FullscreenButton } from './Fullscreen.tsx';
import { PenaltyPop, penaltyPoint, usePenalty, type PenaltyPoint } from './Penalty.tsx';
import { exitFullscreen } from '../fullscreen.ts';

interface Props {
  view: GameView;
  you: string;
  now: () => number;
  event: { ev: GameEvent; seq: number } | null;
  colors: Record<string, number>;
  /** rt: how long the player took, measured on this device from when the card appeared */
  onClaim(symbol: number, round: number, rt: number): void;
  onFreeze(): void;
  onExit(): void;
  onHubClick?: MouseEventHandler<HTMLAnchorElement>;
  resultsActions: ReactNode;
  resultsNote?: ReactNode;
  /** room pop-ups from the server (joins, leaves, host changes) */
  notices?: (Notice & { seq: number })[];
}

interface FeedItem {
  key: string;
  text: string;
  color: string;
}

const FEED_MS = 2600;

interface Link {
  d: string;
  a: { x: number; y: number; r: number };
  b: { x: number; y: number; r: number };
  key: number;
}


export function GameTable({ view, you, now, event, colors, onClaim, onFreeze, onExit, onHubClick, resultsActions, resultsNote, notices }: Props) {
  const tableRef = useRef<HTMLDivElement>(null);
  const [, setTick] = useState(0);
  const [pending, setPending] = useState<number | null>(null);
  const [bad, setBad] = useState<number | null>(null);
  const [shake, setShake] = useState(0);
  const [localLock, setLocalLock] = useState(0);
  const wrongTap = useRef<{ symbol: number; point: PenaltyPoint } | null>(null);
  const { penalty, showPenalty } = usePenalty();
  useEffect(() => exitFullscreen, []);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const shownAt = useRef(performance.now());
  const seenNotice = useRef(notices?.at(-1)?.seq ?? 0);
  const push = (text: string, color: string, key: string | number) => {
    const k = String(key);
    setFeed((f) => [...f.filter((x) => x.key !== k).slice(-2), { text, color, key: k }]);
    setTimeout(() => setFeed((f) => f.filter((x) => x.key !== k)), FEED_MS);
  };
  const [flash, setFlash] = useState<string | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  const [rivalHit, setRivalHit] = useState<{ symbol: number; color: string } | null>(null);
  const [muted, setMutedState] = useState(isMuted());

  const lastCount = useRef<number | null>(null);
  /** the "YOUR CARD" tag shows on the first deal only, and fades after 3 s of play */
  const [tagOn, setTagOn] = useState(true);
  useEffect(() => {
    if (view.phase !== 'playing' || view.round > 1) return;
    const id = setTimeout(() => setTagOn(false), 3000);
    return () => clearTimeout(id);
  }, [view.phase, view.round]);

  const cards = deckCards(view.config.deck);
  const chaos = CHAOS[view.config.deck];
  const me = view.players.find((p) => p.id === you)!;
  const t = now();
  const solo = view.players.length === 1;
  /** with a crowd, chips shrink to initials and score so they fit a phone */
  const compact = view.players.length > 4;

  // During the reveal the winner still sees the card they matched with.
  const myCardIdx = view.phase === 'reveal' && view.lastWin?.playerId === you ? view.lastWin.heldCard : me.card;
  const centerIdx = view.phase === 'reveal' && view.lastWin ? view.lastWin.centerCard : view.center;
  const locked = Math.max(me.lockedUntil, localLock) > t;
  const frozen = me.frozenUntil > t;
  /** Flash: the centre card is face down, except for a second every few seconds */
  const hidden = !!view.config.modifiers.flash && view.phase === 'playing' && (performance.now() - shownAt.current) % FLASH_CYCLE_MS >= FLASH_SHOW_MS;

  // Keep the clock-driven bits fresh.
  useEffect(() => {
    if (view.phase === 'over') return;
    const id = setInterval(() => setTick((x) => x + 1), 100);
    return () => clearInterval(id);
  }, [view.phase]);

  // Countdown beeps.
  const count = view.phase === 'countdown' ? Math.max(1, Math.ceil((view.phaseEndsAt - t) / 1000)) : null;
  useEffect(() => {
    if (count !== null && count !== lastCount.current) sfx.count(false);
    if (count === null && lastCount.current !== null) sfx.count(true);
    lastCount.current = count;
  }, [count]);

  // Each new round clears the round's marks, and starts this device's stopwatch.
  useEffect(() => {
    if (view.phase === 'playing') shownAt.current = performance.now();
    setPending(null);
    setBad(null);
    setLink(null);
    setRivalHit(null);
  }, [view.round, view.phase === 'playing']);

  useEffect(() => {
    if (!event) return;
    const ev = event.ev;
    const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? '';
    const colorOf = (id: string) => playerColor(colors[id] ?? 0);
    if (ev.t === 'win') {
      setFlash(ev.playerId);
      setTimeout(() => setFlash(null), 700);
      if (ev.playerId === you) {
        if (ev.earnedFreeze || ev.bonusMs) sfx.streak();
        else sfx.win();
        setLink({ d: '', a: { x: 0, y: 0, r: 0 }, b: { x: 0, y: 0, r: 0 }, key: event.seq });
        if (ev.earnedFreeze) push('Freeze ready: tap ❄ to use it', 'var(--frost)', event.seq);
        else if (ev.bonusMs) push(`Streak! +${ev.bonusMs / 1000}s on the clock`, 'var(--glint)', event.seq);
        else if (!solo) push(`You got it in ${(ev.reactionMs / 1000).toFixed(2)}s`, playerColor(colors[you] ?? 0), event.seq);
      } else {
        sfx.lose();
        setPending(null);
        setRivalHit({ symbol: ev.symbol, color: colorOf(ev.playerId) });
        const winner = view.players.find((p) => p.id === ev.playerId);
        const streak = winner?.streak ?? 0;
        push(
          streak >= 3
            ? `${nameOf(ev.playerId)} is on a ${streak}-streak`
            : `${nameOf(ev.playerId)} got the ${SYMBOL_LABELS[ev.symbol].toLowerCase()}`,
          colorOf(ev.playerId),
          event.seq,
        );
      }
    } else if (ev.t === 'wrong' && ev.playerId === you) {
      setBad(ev.symbol);
      setShake((s) => s + 1);
      const tap = wrongTap.current;
      wrongTap.current = null;
      const target = tableRef.current?.querySelector(`[data-slot="mine"] [data-sym="${ev.symbol}"] .sym-hit`);
      const point = tap?.symbol === ev.symbol ? tap.point : target ? penaltyPoint(target) : null;
      if (point) showPenalty(point, ev.penaltyMs > 0);
    } else if (ev.t === 'freeze') {
      if (ev.by === you) push('Everyone else is frozen', 'var(--frost)', event.seq);
      else {
        sfx.freeze();
        push(`${nameOf(ev.by)} froze everyone`, 'var(--frost)', event.seq);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event?.seq]);

  // Room pop-ups: who joined, left, or took over as host.
  useEffect(() => {
    for (const n of notices ?? []) {
      if (n.seq <= seenNotice.current) continue;
      seenNotice.current = n.seq;
      const text = n.kind === 'joined' ? `${n.name} joined` : n.kind === 'left' ? `${n.name} left` : `${n.name} is the host now`;
      push(text, playerColor(n.color), `n${n.seq}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notices?.at(-1)?.seq]);

  // Draw the glint between the two matching symbols once both are on screen.
  useLayoutEffect(() => {
    if (!link || link.d || !view.lastWin || view.lastWin.playerId !== you) return;
    const root = tableRef.current;
    if (!root) return;
    const s = view.lastWin.symbol;
    const a = root.querySelector(`[data-slot="mine"] [data-sym="${s}"] .sym-hit`);
    const b = root.querySelector(`[data-slot="center"] [data-sym="${s}"] .sym-hit`);
    if (!a || !b) return;
    const base = root.getBoundingClientRect();
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2 - base.left, y: r.top + r.height / 2 - base.top, r: r.width / 2 + 6 };
    };
    const A = box(a);
    const B = box(b);
    const mx = (A.x + B.x) / 2;
    const my = (A.y + B.y) / 2;
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const bend = 0.25;
    const d = `M${A.x},${A.y} Q${mx - dy * bend},${my + dx * bend} ${B.x},${B.y}`;
    setLink({ ...link, d, a: A, b: B });
  }, [link, view.lastWin, you]);

  const pick = (symbol: number, element: SVGElement) => {
    sfx.unlock();
    if (view.phase !== 'playing' || locked || frozen || pending !== null) return;
    const target = sharedSymbol(cards[me.card], cards[view.center]);
    if (symbol === target) {
      setPending(symbol);
    } else {
      wrongTap.current = { symbol, point: penaltyPoint(element.querySelector('.sym-hit') ?? element) };
      sfx.wrong();
      setBad(symbol);
      setShake((s) => s + 1);
      setLocalLock(now() + 1000);
    }
    onClaim(symbol, view.round, Math.round(performance.now() - shownAt.current));
  };

  const sprintLeft = view.config.mode === 'sprint' ? Math.max(0, view.endsAt - t) : 0;
  const mono = view.config.modifiers.mono;
  const spin = view.config.modifiers.spin;
  const myHit = view.phase === 'reveal' && view.lastWin?.playerId === you ? view.lastWin.symbol : pending;
  const streakPips = me.streak % STREAK_FOR_REWARD === 0 && me.streak > 0 ? STREAK_FOR_REWARD : me.streak % STREAK_FOR_REWARD;

  const overlay = frozen ? (
    <div className="overlay frost">Frozen</div>
  ) : locked ? (
    <div className="overlay lock">Wrong one</div>
  ) : null;

  return (
    <div className="game">
      <div className="game-top">
        <button className="iconbtn" onClick={onExit} aria-label="Leave game" title="Leave game">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="players" aria-label="Scores">
          {(compact ? [me, ...view.players.filter((p) => p.id !== you)] : view.players).map((p) => (
            <div
              key={p.id}
              className={`pchip ${p.id === you ? 'me' : ''} ${flash === p.id ? 'flash' : ''} ${p.connected ? '' : 'off'}`}
              style={{ ['--pc' as string]: playerColor(colors[p.id] ?? 0) }}
            >
              <span className="dot">{initials(p.name)}</span>
              {(!compact || p.id === you) && <span>{p.id === you ? 'You' : p.name}</span>}
              <span className="sc">{p.score}</span>
              {p.freezes > 0 && <span className="ice" title={`${p.freezes} freeze ready`}>❄{p.freezes > 1 ? p.freezes : ''}</span>}
            </div>
          ))}
        </div>
        {view.config.mode === 'sprint' ? (
          <div className={`roundinfo clock ${sprintLeft < 10000 && view.phase !== 'countdown' ? 'low' : ''} ${penalty?.clock ? 'hit' : ''}`} aria-label="Time left">
            {Math.ceil(sprintLeft / 1000)}s
          </div>
        ) : (
          <div className="roundinfo">
            {Math.min(view.round, view.totalRounds)}/{view.totalRounds}
          </div>
        )}
        <div className="bar-extra">
          <div className="streak" aria-label={`Streak ${me.streak}`} title="Three in a row earns a reward">
            {Array.from({ length: STREAK_FOR_REWARD }, (_, i) => (
              <i key={i} className={i < streakPips ? 'on' : ''} />
            ))}
          </div>
          {!solo && (
            <button className="freeze-btn" disabled={me.freezes === 0 || view.phase === 'over'} onClick={onFreeze} aria-label={`Freeze everyone else${me.freezes > 1 ? `, ${me.freezes} ready` : ''}`}>
              <span aria-hidden="true">❄</span>
              <span className="freeze-text">Freeze{me.freezes > 1 ? ` ×${me.freezes}` : ''}</span>
              {me.freezes > 1 && <span className="freeze-n" aria-hidden="true">{me.freezes}</span>}
            </button>
          )}
        </div>
        <button
          className="iconbtn"
          onClick={() => {
            setMuted(!muted);
            setMutedState(!muted);
          }}
          aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
          title={muted ? 'Sound off' : 'Sound on'}
        >
          {muted ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M4 9v6h4l5 5V4L8 9H4z" /><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M4 9v6h4l5 5V4L8 9H4z" /><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          )}
        </button>
        {count === null && <FullscreenButton />}
        {view.phase !== 'over' && <GameHubLink compact onClick={onHubClick} />}
      </div>

      <div className="feed" aria-live="polite">
        {feed.map((f) => (
          <div key={f.key} className="feed-item" style={{ ['--tc' as string]: f.color }}>
            {f.text}
          </div>
        ))}
      </div>

      <div className="table" ref={tableRef}>
        <div className="slot">
          {hidden && view.phase === 'playing' ? (
            <div className="card card-back" aria-label="Centre card, face down">
              <svg viewBox="-100 -100 200 200" aria-hidden="true">
                <circle className="ring" r="96" />
                <path d="M-6 -4 0 -26 6 -4 28 0 6 4 0 26 -6 4 -28 0Z" fill="var(--glint)" />
              </svg>
              <span className="back-hint">Find its match on your card</span>
            </div>
          ) : (
          <Card
            key={`c${centerIdx}`}
            className="card-enter"
            slot="center"
            label="Centre card"
            symbols={cards[centerIdx]}
            seed={cardSeed(view.config.seed, centerIdx)}
            chaos={chaos}
            mono={mono}
            spin={spin}
            frozen={frozen}
            hit={rivalHit?.symbol ?? myHit}
            hitColor={rivalHit?.color}
            onPick={pick}
          />
          )}
        </div>
        <div className="slot mine">
          <Card
            key={`m${myCardIdx}-${shake}`}
            className={`mine ${shake ? '' : 'card-enter'}`}
            slot="mine"
            label="Your card"
            symbols={cards[myCardIdx]}
            seed={cardSeed(view.config.seed, myCardIdx)}
            chaos={chaos}
            mono={mono}
            spin={spin}
            reverse
            frozen={frozen}
            shake={shake > 0 && bad !== null}
            hit={myHit}
            bad={bad}
            overlay={overlay}
            onPick={pick}
          />
          {view.phase === 'playing' && view.round <= 1 && (
            <span className={`mine-tag ${tagOn ? '' : 'gone'}`} aria-hidden="true">YOUR CARD</span>
          )}
        </div>
        <svg className="links" aria-hidden="true">
          {link?.d ? (
            <g key={link.key}>
              <path className="draw" d={link.d} pathLength={1} />
              <circle cx={link.a.x} cy={link.a.y} r={link.a.r} />
              <circle cx={link.b.x} cy={link.b.y} r={link.b.r} />
            </g>
          ) : null}
        </svg>
      </div>

      {count !== null && (
        <div className="countdown">
          <div aria-live="assertive"><span key={count}>{count}</span></div>
          <FullscreenButton inCountdown />
        </div>
      )}
      {view.phase === 'over' && view.standings && (
        <Results view={view} you={you} colors={colors} actions={<>{resultsActions}<GameHubLink onClick={onHubClick} /></>} note={resultsNote} />
      )}
      <PenaltyPop point={penalty} />
    </div>
  );
}
