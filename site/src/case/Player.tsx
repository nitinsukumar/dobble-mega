import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Card, Chapter, StepState } from '../../../shared/case.ts';
import { starsFor } from '../../../shared/case.ts';
import { caseApi, type EpisodeSummary } from './api.ts';
import { Text } from './Text.tsx';
import { StepView } from './steps.tsx';
import { Popup, type Pop } from './Popup.tsx';
import { Guide, GUIDE_KEY } from './Guide.tsx';
import { caseMusic } from './music.ts';
import { MusicToggle } from '../MusicToggle.tsx';
import { GameHubLink } from '../GameHubLink.tsx';

export interface Ctx {
  chapter: Chapter;
  state: StepState;
  card(id: string): Card;
  give(ids: string[]): void;
  /** a small fact for the notebook */
  note(text: string): void;
  /** hints cost 1, skips 2 */
  penalize(n: number): void;
  seen(key: string): string[];
  mark(key: string, value: string): void;
  done(finding?: string): void;
  episode: EpisodeSummary;
  /** finish the chapter (from the end step) */
  finish(): void;
  /** show a reply over the page */
  pop(p: Pop): void;
}

const fresh = (): StepState => ({ findings: [], cards: [], penalty: 0, seen: {} });

export function Player({ episode, n, resume, onChapterDone, onExit }: {
  episode: EpisodeSummary;
  n: number;
  resume?: { step: number; state: StepState };
  onChapterDone(n: number, stars: number): void;
  onExit(): void;
}) {
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [error, setError] = useState('');
  const [idx, setIdx] = useState(resume?.step ?? 0);
  const [state, setState] = useState<StepState>(resume?.state ?? fresh());
  const [book, setBook] = useState(false);
  const [pop, setPop] = useState<Pop | null>(null);
  const [guide, setGuide] = useState(() => {
    try {
      return localStorage.getItem(GUIDE_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const count = state.findings.length + state.cards.length;
  const [pulse, setPulse] = useState(false);
  const lastCount = useRef(count);
  // Pulse once the reply is closed, when the header can be seen again.
  useEffect(() => {
    if (pop) return;
    if (count > lastCount.current) {
      setPulse(true);
      const t = window.setTimeout(() => setPulse(false), 1200);
      lastCount.current = count;
      return () => window.clearTimeout(t);
    }
    lastCount.current = count;
  }, [count, pop]);
  // After a reply closes, bring the way forward into view, but only when that tap is what revealed it.
  const hadNext = useRef(false);
  const bookOpen = useRef(false);
  bookOpen.current = book;
  const closePop = useCallback(() => {
    setPop(null);
    if (hadNext.current || bookOpen.current) return;
    requestAnimationFrame(() => document.querySelector('.cc-main .cc-next')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }, []);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let gone = false;
    caseApi
      .chapter(episode.id, n)
      .then((c) => !gone && setChapter(c))
      .catch((e: Error) => !gone && setError(e.message));
    return () => {
      gone = true;
    };
  }, [episode.id, n]);

  // Save where we are after every change, quietly.
  const saveTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!chapter) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void caseApi.save(episode.id, { done: n - 1, current: { chapter: n, step: idx, state } }).catch(() => {});
    }, 400);
  }, [chapter, idx, state, episode.id, episode.progress.stars, n]);

  useEffect(() => {
    top.current?.scrollIntoView({ block: 'start' });
  }, [idx]);

  const step = chapter?.steps[Math.min(idx, (chapter?.steps.length ?? 1) - 1)];

  // medium tension while reading; high on the accusation
  const accusing = step?.kind === 'accuse';
  useEffect(() => caseMusic.setIntensity(accusing ? 0.95 : 0.5), [accusing]);

  const ctx: Ctx | null = useMemo(() => {
    if (!chapter || !step) return null;
    return {
      chapter,
      state,
      episode,
      card: (id) => chapter.cards[id] ?? { id, kind: 'note', title: id },
      give: (ids) => setState((s) => ({ ...s, cards: [...s.cards, ...ids.filter((i) => !s.cards.includes(i))] })),
      note: (t) => setState((s) => (s.findings.includes(t) ? s : { ...s, findings: [...s.findings, t] })),
      penalize: (k) => setState((s) => ({ ...s, penalty: s.penalty + k })),
      seen: (key) => state.seen[key] ?? [],
      mark: (key, value) =>
        setState((s) => (s.seen[key]?.includes(value) ? s : { ...s, seen: { ...s.seen, [key]: [...(s.seen[key] ?? []), value] } })),
      done: (finding) => {
        const f = finding ?? step.finding;
        setState((s) => ({ ...s, findings: f && !s.findings.includes(f) ? [...s.findings, f] : s.findings }));
        setIdx((i) => i + 1);
      },
      finish: () => {
        // the last chapter's own stinger plays when the accusation lands
        if (n < episode.chapters.length) caseMusic.stinger('solved');
        onChapterDone(n, starsFor(state.penalty));
      },
      pop: (p) => {
        if (p.tone === 'ok') caseMusic.stinger('right');
        else if (p.tone === 'no') caseMusic.stinger('wrong');
        hadNext.current = !!document.querySelector('.cc-main .cc-next');
        setPop(p);
      },
    };
  }, [chapter, step, state, episode, n, onChapterDone]);

  const exit = useCallback(() => onExit(), [onExit]);

  if (error) {
    return (
      <div className="cc-page">
        <GameHubLink />
        <p className="cc-error">{error}</p>
        <button className="btn btn-ghost" onClick={exit}>
          Back to the case files
        </button>
      </div>
    );
  }
  if (!chapter || !step || !ctx) return <div className="cc-page cc-loading"><GameHubLink /><p>Opening the file…</p></div>;

  const pinned = step.pinned;
  return (
    <div className="cc-play" ref={top}>
      <header className="cc-bar">
        <button className="cc-back" onClick={exit} aria-label="Back to the case files">
          ‹
        </button>
        <div className="cc-where">
          <span className="cc-ep">{episode.title}</span>
          <span className="cc-ch">
            Chapter {n} · {chapter.title}
          </span>
        </div>
        <MusicToggle music={caseMusic} label="Background music" className="cc-music" />
        <button className="cc-help" onClick={() => setGuide(true)} aria-label="How to play">
          ?
        </button>
        <button className={`cc-nb-btn ${pulse ? 'pulse' : ''}`} onClick={() => setBook(true)} disabled={!count} aria-label={`Notebook, ${count} ${count === 1 ? 'entry' : 'entries'}`}>
          <span className="cc-nb-label">Notebook</span>
          <span className="cc-nb-count">{count}</span>
        </button>
        <GameHubLink compact />
        <div className="cc-progress" aria-label={`Step ${idx + 1} of ${chapter.steps.length}`}>
          <i style={{ width: `${Math.round(((idx + 1) / chapter.steps.length) * 100)}%` }} />
        </div>
      </header>

      {pinned && (
        <div className="cc-pinned">
          <Text text={pinned} />
        </div>
      )}

      <main className="cc-main" key={step.id}>
        {step.coach && !ctx.seen('coach').includes(step.id) && <p className="cc-coach">{step.coach}</p>}
        <StepView step={step} ctx={ctx} />
      </main>


      {book && <Notebook ctx={ctx} onClose={() => setBook(false)} />}
      {pop && <Popup pop={pop} card={ctx.card} onClose={closePop} />}
      {guide && <Guide onClose={() => setGuide(false)} />}
    </div>
  );
}

function Notebook({ ctx, onClose }: { ctx: Ctx; onClose(): void }) {
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal cc-book" role="dialog" aria-modal="true" aria-labelledby="nb-title">
        <div className="row">
          <h2 id="nb-title">Notebook</h2>
          <span className="spacer" />
          <button className="btn btn-ghost btn-small" onClick={onClose}>
            Close
          </button>
        </div>
        {ctx.state.findings.length > 0 && (
          <ol className="cc-findings">
            {ctx.state.findings.map((f, i) => (
              <li key={i}>
                <Text text={f} />
              </li>
            ))}
          </ol>
        )}
        {ctx.state.cards.length > 0 && (
          <>
            <h3 className="cc-sub">Evidence</h3>
            <div className="cc-evlist">
              {ctx.state.cards.map((id) => (
                <button key={id} className="cc-evchip" onClick={() => ctx.pop({ cards: [id] })}>
                  {ctx.card(id).title}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
