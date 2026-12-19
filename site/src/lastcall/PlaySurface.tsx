import { useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { BEAT_MS, GRACE_MS, allocate, boardAt, normalize } from '../../../shared/lastcall.ts';
import type { Ack } from '../../../shared/lastcall-match.ts';
import { Rail } from './Rail.tsx';
import { GameHubLink } from '../GameHubLink.tsx';
import { shouldSubmitKey } from './input.ts';

export interface SurfaceProps {
  stream: string;
  /** the beat on the rail */
  beat: number;
  /** the clock is running (after the countdown, before the end) */
  playing: boolean;
  /** 3, 2, 1 during the countdown */
  countdown: number | null;
  /** ms into the beat when it first rendered; keeps the fuse in step */
  inBeat: number;
  /** may this draft still finish the old beat after its bell? */
  canGrace(oldBeat: number, draft: string): boolean;
  /** Solo is ready to start when the player first types into the real field. */
  ready?: boolean;
  session?: string | number;
  onDraft(text: string, beat: number): void;
  onSubmit(text: string, beat: number): Promise<Ack> | Ack;
  inputRef: RefObject<HTMLInputElement | null>;
  top: ReactNode;
  onHubLeave?(): void;
  /** a compact row under the rail, e.g. the last beat's reveal */
  below?: ReactNode;
  /** A lobby or results card over the stage. */
  overlay?: ReactNode;
  /** a short line that replaces the status line (connection trouble and the like) */
  notice?: ReactNode;
  /** the rehearsal: no fuse */
  untimed?: boolean;
}

const upper = (s: string) => {
  const n = normalize(s);
  return 'word' in n ? n.word : s.trim().toUpperCase();
};

export function reasonText(ack: Extract<Ack, { ok: false }>, sent: string, board: string): string {
  const w = upper(sent);
  switch (ack.error) {
    case 'characters':
      return 'Letters only.';
    case 'length':
      return w ? 'Words are 3 to 5 letters.' : 'Type a word first.';
    case 'tiles': {
      const miss = [...new Set(allocate(board, w).missing)];
      return miss.map((c) => (board.includes(c) ? `No spare ${c} on the rail.` : `No ${c} on the rail.`)).join(' ');
    }
    case 'dictionary':
      return `${w} isn’t in the word list. Edit it and try again.`;
    case 'used':
      return `You’ve played ${w} already.`;
    case 'late':
      return 'Too late for that letter.';
    default:
      return 'Not now.';
  }
}

export function PlaySurface(p: SurfaceProps) {
  const [text, setText] = useState('');
  /** the old beat this draft is still finishing */
  const [finishing, setFinishing] = useState<number | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string; n: number } | null>(null);
  const live = useRef({ text, finishing, session: p.session });
  live.current = { text, finishing, session: p.session };
  const revision = useRef(0);
  const pending = useRef(new Set<number>());
  const prevBeat = useRef(p.beat);
  const graceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashN = useRef(0);

  const clear = () => {
    revision.current++;
    setText('');
  };

  useLayoutEffect(() => {
    if (graceTimer.current) clearTimeout(graceTimer.current);
    prevBeat.current = p.beat;
    setFinishing(null);
    setFlash(null);
    clear();
  }, [p.session]); // eslint-disable-line react-hooks/exhaustive-deps

  // At the bell, keep an eligible draft only while its original board is still in grace.
  useLayoutEffect(() => {
    const old = prevBeat.current;
    prevBeat.current = p.beat;
    if (old === p.beat) return;
    if (graceTimer.current) clearTimeout(graceTimer.current);
    setFlash(null);
    const draft = upper(live.current.text);
    if (p.playing && p.beat === old + 1 && live.current.finishing === null && draft && p.canGrace(old, draft)) {
      setFinishing(old);
      graceTimer.current = setTimeout(() => {
        if (live.current.finishing !== old) return;
        setFinishing(null);
        clear();
      }, Math.max(0, GRACE_MS - p.inBeat));
      return;
    }
    setFinishing(null);
    clear();
  }, [p.beat, p.playing]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => () => { if (graceTimer.current) clearTimeout(graceTimer.current); }, []);

  const say = (ok: boolean, t: string) => setFlash({ ok, text: t, n: ++flashN.current });

  function change(v: string) {
    revision.current++;
    setText(v);
    const f = live.current.finishing;
    if (f !== null) {
      if (v.trim() === '') {
        // An explicit clear gives the old beat up.
        setFinishing(null);
        p.onDraft('', f);
        return;
      }
      p.onDraft(v, f);
      return;
    }
    p.onDraft(v, p.beat);
  }

  async function submit() {
    const draftRevision = revision.current;
    if (!p.playing || pending.current.has(draftRevision)) return;
    const sent = live.current.text;
    const beat = live.current.finishing ?? p.beat;
    p.inputRef.current?.focus({ preventScroll: true });
    pending.current.add(draftRevision);
    const ack = await p.onSubmit(sent, beat);
    pending.current.delete(draftRevision);
    if (live.current.session !== p.session) return;
    if (ack.ok) {
      say(true, `${ack.word} +${ack.points}`);
      if (revision.current === draftRevision) clear();
      if (live.current.finishing === ack.beat) setFinishing(null);
    } else if (revision.current === draftRevision) {
      say(false, reasonText(ack, sent, boardAt(p.stream, beat)));
    }
  }

  const board = boardAt(p.stream, p.beat);
  const draft = upper(text);
  const alloc = finishing === null && draft ? allocate(board, draft) : null;
  const fuseDelay = useMemo(() => p.inBeat, [p.beat]); // eslint-disable-line react-hooks/exhaustive-deps

  let status: ReactNode = null;
  let tone = '';
  if (p.notice) status = p.notice;
  else if (finishing !== null) {
    status = 'Finishing previous word…';
    tone = 'lc-st-grace';
  } else if (alloc && alloc.missing.length) {
    status = [...new Set(alloc.missing)].map((c) => (board.includes(c) ? `No spare ${c}` : `No ${c}`)).join(' · ') + ' on the rail';
    tone = 'lc-st-no';
  } else if (flash) {
    status = flash.text;
    tone = flash.ok ? 'lc-st-ok' : 'lc-st-no';
  }

  const showTimer = p.playing && !p.untimed;
  return (
    <div className="lc-frame">
      <div className="lc-top">
        {p.top}
        <GameHubLink compact onClick={p.onHubLeave} />
      </div>
      <div className="lc-stage">
        {p.below && <div className="lc-below">{p.below}</div>}
        <div className="lc-railbox">
          <Rail stream={p.stream} beat={p.beat} used={alloc?.tiles ?? null} dim={finishing !== null} />
          {p.countdown !== null && (
            <div className="lc-count" aria-live="assertive">
              {p.countdown}
            </div>
          )}
        </div>
        {showTimer && (
          <div className="lc-timer">
            <div className="lc-fuse" aria-hidden="true">
              <i key={p.beat} style={{ animationDuration: `${BEAT_MS}ms`, animationDelay: `-${fuseDelay}ms` }} />
            </div>
            <span aria-label="Seconds left">{Math.ceil((BEAT_MS - p.inBeat) / 1000)} s</span>
          </div>
        )}
        <p className={`lc-status ${tone}`} role="status" aria-live="polite" key={flash?.n}>
          {status ?? '\u00a0'}
        </p>
        <form className="lc-form" onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void submit();
        }}>
          <input
            ref={p.inputRef}
            className="lc-input"
            value={text}
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (shouldSubmitKey({ key: e.key, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) void submit();
            }}
            aria-label="Your word"
            placeholder={p.ready ? 'Type your first word' : p.playing ? 'Type a word' : ''}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="enter"
            maxLength={12}
          />
          <button type="submit" className="lc-go" onMouseDown={(e) => e.preventDefault()} disabled={!p.playing || !text.trim()}>
            Add word
          </button>
        </form>
      </div>
      {p.overlay}
    </div>
  );
}
