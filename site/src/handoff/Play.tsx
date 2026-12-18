import { useEffect, useRef, useState } from 'react';
import { HandoffError, newSubId, wh, type CheckResult, type RunView } from './api.ts';
import { fmtClock } from './format.ts';
import { handoffMusic } from './music.ts';

type Tone = 'fit' | 'miss' | 'info' | 'warn';

const INTRO = ['Make two phrases with one word.', 'Your word starts the next row.', 'If you get stuck, go back and change a word.'];

export function Intro() {
  return (
    <ol className="wh-intro">
      {INTRO.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ol>
  );
}

/** Ticks once a second from the server's start time, corrected for this device's clock. */
function useElapsed(run: RunView) {
  const offset = useRef(run.serverNow - Date.now());
  useEffect(() => {
    offset.current = run.serverNow - Date.now();
  }, [run.serverNow]);
  const [, tick] = useState(0);
  useEffect(() => {
    if (run.status !== 'playing') return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [run.status]);
  if (run.finishedAt) return run.finishedAt - run.startedAt;
  return Math.max(0, Date.now() + offset.current - run.startedAt);
}

const U = (w: string) => w.toUpperCase();

/**
 * The puzzle screen. The current row gets the space; earlier rows stay
 * tappable for a rewind; upcoming clues stay visible for planning ahead.
 */
export function Play({ initial, onDone, onRun }: { initial: RunView; onDone(run: RunView): void; onRun?(run: RunView): void }) {
  const [run, setRunState] = useState(initial);
  const [edit, setEdit] = useState<number | null>(null);
  const [word, setWord] = useState('');
  const [msg, setMsg] = useState<{ tone: Tone; text: string; phrases?: [string, string] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<{ row: number; letter: string; offRoute: boolean } | null>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [confirmBank, setConfirmBank] = useState(false);
  /** the row whose left word just arrived from the row above (plays the handoff once) */
  const [arrived, setArrived] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** true when the box holds something typed (not a tapped bank word), so a pause checks it */
  const typed = useRef(false);
  const elapsed = useElapsed(run);

  const setRun = (r: RunView) => {
    setRunState(r);
    onRun?.(r);
  };

  const row = edit ?? run.path.length;
  const left = row === 0 ? run.startWord : run.path[row - 1];
  const right = run.rightClues[row];
  const playing = run.status === 'playing';

  // The clock ticks while a board is being played, and stops at the result or on leaving.
  useEffect(() => {
    if (!playing) return;
    handoffMusic.start();
    return () => handoffMusic.stop();
  }, [playing]);
  // After a minute the ticks brighten, over about half a minute.
  const seconds = elapsed / 1000;
  useEffect(() => handoffMusic.setIntensity(playing ? Math.min(1, Math.max(0, (seconds - 60) / 30)) : 0), [playing, Math.floor(seconds)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Finished or given up: hand back to the page (results, or the duel's verdict).
  useEffect(() => {
    if (run.status !== 'playing') onDone(run);
  }, [run.status]); // eslint-disable-line react-hooks/exhaustive-deps


  const focusInput = () => requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: false }));

  function openEdit(i: number) {
    if (!playing || busy) return;
    setEdit(i);
    setArrived(null);
    setWord('');
    setHint(null);
    setMsg(null);
    focusInput();
  }
  function cancelEdit() {
    setEdit(null);
    setWord('');
    setMsg(null);
  }

  async function sendCheck(w: string) {
    typed.current = false; // checked now: the pause timer mustn't check it again
    if (busy || !playing) return;
    if (!w.trim()) {
      setMsg({ tone: 'warn', text: run.wordBank ? 'Type a word first, or tap one from the bank.' : 'Type a word first.' });
      focusInput();
      return;
    }
    setBusy(true);
    const subId = newSubId();
    const body = { subId, rev: run.revision, row, word: w };
    let res: CheckResult | null = null;
    // A dropped connection retries the same submission id, so it can't count twice.
    for (let tryN = 0; tryN < 3 && !res; tryN++) {
      try {
        res = await wh.check(run.id, body);
      } catch (e) {
        if (e instanceof HandoffError) {
          const r = e.body.run as RunView | undefined;
          if (r) {
            setRun(r);
            setEdit(null);
          }
          setMsg({ tone: 'warn', text: e.message });
          setBusy(false);
          return;
        }
        if (tryN === 2) {
          setMsg({ tone: 'warn', text: 'No connection. Check again when you’re back online; it won’t count twice.' });
          setBusy(false);
          return;
        }
        await new Promise((ok) => setTimeout(ok, 600 * (tryN + 1)));
      }
    }
    setBusy(false);
    if (!res) return;
    setRun(res.run);
    const roll = res.notice === 'rolled-over' ? ' Midnight passed, so this one no longer counts for the leaderboard. Keep going for practice.' : '';
    if (res.result === 'fit') {
      setEdit(null);
      setWord('');
      setHint(null);
      setMsg({ tone: 'fit', text: `Both phrases fit.${roll}`, phrases: res.phrases });
      setArrived(res.run.path.length);
      handoffMusic.stinger('correct');
      if (res.run.status === 'playing') focusInput();
    } else if (res.result === 'miss') {
      let side = '';
      if (res.leftFits !== undefined) {
        const l = left ? U(left) : '';
        side = res.leftFits && !res.rightFits ? ` ${U(res.word)} works after ${l}, but not before ${U(right)}.` : !res.leftFits && res.rightFits ? ` ${U(res.word)} works before ${U(right)}, but not after ${l}.` : ' Neither side works.';
      }
      handoffMusic.stinger('wrong');
      setMsg({ tone: 'miss', text: `That word needs to fit on both sides.${side}${roll}` });
      focusInput();
    } else {
      const text =
        res.reason === 'unchanged' ? 'That’s already the answer on this row. Pick a different word, or cancel.'
        : res.reason === 'not-in-bank' ? `“${res.word.toUpperCase()}” isn’t one of this puzzle’s words. That didn’t count.`
        : res.reason === 'empty' ? run.wordBank ? 'Type a word first, or tap one from the bank.' : 'Type a word first.'
        : 'That row isn’t open.';
      if (res.reason === 'not-in-bank') handoffMusic.stinger('wrong');
      setMsg({ tone: 'warn', text: text + roll });
      focusInput();
    }
  }

  // Stop typing for a moment and the word is checked: no button needed. A tapped bank word
  // waits for Enter or Check, so a stray tap never costs an attempt.
  useEffect(() => {
    if (!typed.current || busy || !playing || word.trim().length < 2) return;
    const t = setTimeout(() => {
      typed.current = false;
      void sendCheck(word);
    }, AUTO_CHECK_MS);
    return () => clearTimeout(t);
  }, [word, busy, playing]); // eslint-disable-line react-hooks/exhaustive-deps

  async function askHint() {
    try {
      const h = await wh.hint(run.id);
      setRun(h.run);
      setHint(h);
      if (h.offRoute) setMsg({ tone: 'info', text: `Row ${h.row + 1} needs a different word. It starts with ${h.letter}.` });
      else setMsg({ tone: 'info', text: `This row’s word starts with ${h.letter}.` });
    } catch (e) {
      setMsg({ tone: 'warn', text: (e as Error).message });
    }
  }

  async function quit() {
    const r = await wh.abandon(run.id).catch(() => null);
    if (r) setRun(r);
    setConfirmQuit(false);
  }

  async function showBank() {
    try {
      setRun(await wh.showBank(run.id));
      focusInput();
    } catch (e) {
      setMsg({ tone: 'warn', text: (e as Error).message });
    }
  }

  const rowLabel = run.status === 'done' ? 'Solved' : `Row ${row + 1} of ${run.links}`;
  const penalised = run.ranked || run.kind === 'duel';
  const sizeClass = (l: string, r: string) => {
    const n = Math.max(l.length, r.length);
    return n >= 8 ? ' len-l' : n >= 6 ? ' len-m' : '';
  };

  const feedback = (
    <div id="wh-feedback" className={`wh-feedback tone-${msg?.tone ?? 'none'}`} aria-live="polite">
      {run.deadEnd && edit === null ? (
        <strong>Dead end. Change an earlier word.</strong>
      ) : msg ? (
        <>
          <span>{msg.text}</span>
          {msg.phrases && (
            <span className="wh-made">
              {msg.phrases[0]} <span aria-hidden="true">+</span> {msg.phrases[1]}
            </span>
          )}
        </>
      ) : (
        <span className="muted">Type a word that finishes both phrases. It’s checked as soon as you stop typing.</span>
      )}
    </div>
  );

  return (
    <div className="wh-play">
      <div className="wh-status" role="status">
        <span>{rowLabel}</span>
        <span aria-label="Time">{fmtClock(elapsed)}</span>
        <span>{run.attempts} {run.attempts === 1 ? 'attempt' : 'attempts'}</span>
        {run.ranked ? <span className="wh-tag">Ranked</span> : run.kind === 'duel' ? <span className="wh-tag">Duel</span> : <span className="wh-tag wh-tag-soft">Practice</span>}
      </div>

      {/* The whole chain on one board. Each answer becomes the next row's left word. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendCheck(word);
        }}
      >
        <ol className="wh-board" aria-label="The chain, row by row">
          {run.rightClues.map((clue, i) => {
            const filled = i < run.path.length;
            const active = playing && i === row;
            const reached = i <= run.path.length;
            const l = i === 0 ? run.startWord : run.path[i - 1] ?? '';
            const cls = [
              active ? 'active' : filled ? 'filled' : 'future',
              edit === i ? 'editing' : '',
              edit !== null && i > edit ? 'later' : '',
              active && run.deadEnd && edit === null ? 'dead' : '',
            ].filter(Boolean).join(' ');
            return (
              <li key={i} className={cls} aria-current={active ? 'step' : undefined}>
                <div className={`wh-row${sizeClass(reached ? l : '', clue)}`}>
                  <span className={`wh-word wh-left${arrived === i && active ? ' arrive' : ''}`} key={`${i}-${l}`}>
                    {reached ? U(l) : '?'}
                  </span>
                  {active ? (
                    <>
                      <label className="sr-only" htmlFor="wh-guess">
                        Row {i + 1}: word between {l} and {clue}
                      </label>
                      <input
                        id="wh-guess"
                        ref={inputRef}
                        className="wh-input"
                        value={word}
                        onChange={(e) => {
                          typed.current = true;
                          setWord(e.target.value);
                        }}
                        // Keep the whole row and its message in view, not just the box (phones with the keyboard up).
                        onFocus={(e) => {
                          const li = e.currentTarget.closest('li');
                          setTimeout(() => li?.scrollIntoView({ block: 'nearest' }), 50);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape' && edit !== null) cancelEdit();
                        }}
                        placeholder={hint && hint.row === row ? `${hint.letter}…` : edit === i ? U(run.path[i]) : '?'}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        enterKeyHint="go"
                        maxLength={24}
                        aria-describedby="wh-feedback"
                      />
                    </>
                  ) : filled ? (
                    <button type="button" className="wh-box wh-box-filled" onClick={() => openEdit(i)} disabled={!playing}
                      aria-label={`Row ${i + 1}: ${run.path[i]}. ${playing ? 'Tap to change.' : ''}`}>
                      {U(run.path[i])}
                    </button>
                  ) : (
                    <span className="wh-box wh-box-empty" aria-label={`Row ${i + 1}, not reached yet`} />
                  )}
                  <span className="wh-word wh-clue">{U(clue)}</span>
                </div>
                {filled && !active && <p className="wh-row-phrases">{run.rows[i].phrases[0]} · {run.rows[i].phrases[1]}</p>}
                {active && edit !== null && (
                  <p className="wh-editbar">
                    <span>Changing row {edit + 1}. The rows below stay until a different word fits.</span>
                    <button type="button" className="btn-link" onClick={cancelEdit}>
                      Cancel
                    </button>
                  </p>
                )}
                {active && feedback}
              </li>
            );
          })}
        </ol>

        {playing && (
          <>
            <div className="wh-actions">
              <button type="submit" className="btn btn-primary wh-check" disabled={busy}>
                {busy ? 'Checking…' : 'Check'}
              </button>
              {!run.bankShown && (
                <button type="button" className="btn btn-ghost btn-small" onClick={() => (penalised ? setConfirmBank(true) : void showBank())}>
                  {penalised ? 'Show words (+15s)' : 'Show words'}
                </button>
              )}
              {run.practice && (
                <>
                  <button type="button" className="btn btn-ghost btn-small" onClick={askHint}>
                    First letter
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => wh.reveal(run.id).then((r) => onDone({ ...r.run, revealed: true })).catch((e: Error) => setMsg({ tone: 'warn', text: e.message }))}>
                    Show solution
                  </button>
                </>
              )}
              {(run.ranked || run.kind === 'duel') && (
                <button type="button" className="btn-link wh-quit" onClick={() => setConfirmQuit(true)}>
                  Give up
                </button>
              )}
            </div>
            {run.wordBank ? (
              <div className="wh-bank" role="group" aria-label="Word bank">
                {run.wordBank.map((w) => (
                  <button type="button" key={w} className={`wh-tile${norm(word) === w ? ' picked' : ''}`} onClick={() => {
                    typed.current = false;
                    setWord(w);
                    setMsg({ tone: 'info', text: `Press Enter or Check to try ${U(w)}.` });
                    inputRef.current?.focus({ preventScroll: true });
                  }}>
                    {U(w)}
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted small wh-banknote">
                The answers come from a hidden bank of {run.bankSize} words, and each word can be used more than once.{' '}
                {penalised ? 'Showing them adds 15 seconds.' : 'Showing them is free in practice.'}
              </p>
            )}
            {confirmBank && !run.bankShown && (
              <div className="wh-confirm" role="alertdialog" aria-label="Show the word bank?">
                <p>Show all {run.bankSize} words for the rest of this go? Adds 15 seconds to your time.</p>
                <div className="row">
                  <button type="button" className="btn btn-primary btn-small" onClick={() => { setConfirmBank(false); void showBank(); }}>
                    Show the words
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmBank(false)}>
                    Keep them hidden
                  </button>
                </div>
              </div>
            )}
            {confirmQuit && (
              <div className="wh-confirm" role="alertdialog" aria-label="Give up this run?">
                <p>
                  {run.kind === 'duel'
                    ? 'Give up this duel? It counts as not finished.'
                    : 'Give up today’s ranked go? You won’t get another, but the puzzle joins the Catalog tomorrow with hints.'}
                </p>
                <div className="row">
                  <button type="button" className="btn btn-primary btn-small" onClick={quit}>
                    Give up
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmQuit(false)}>
                    Keep playing
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </form>
      {run.status === 'abandoned' && <p className="wh-note">You gave up this run. {run.kind === 'daily' ? 'It joins the Catalog after midnight.' : ''}</p>}
    </div>
  );
}

const AUTO_CHECK_MS = 1200;
const norm = (w: string) => w.trim().toLowerCase();
