import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Card, Chapter, StepState } from '../../../shared/case.ts';
import { starsFor } from '../../../shared/case.ts';
import { caseApi, type EpisodeSummary } from './api.ts';
import { Text } from './Text.tsx';
import { StepView } from './steps.tsx';
import { CardView } from './CardView.tsx';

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
      void caseApi.save(episode.id, { done: n - 1, stars: episode.progress.stars, current: { chapter: n, step: idx, state } }).catch(() => {});
    }, 400);
  }, [chapter, idx, state, episode.id, episode.progress.stars, n]);

  useEffect(() => {
    top.current?.scrollIntoView({ block: 'start' });
  }, [idx]);

  const step = chapter?.steps[Math.min(idx, (chapter?.steps.length ?? 1) - 1)];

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
      finish: () => onChapterDone(n, starsFor(state.penalty)),
    };
  }, [chapter, step, state, episode, n, onChapterDone]);

  const exit = useCallback(() => onExit(), [onExit]);

  if (error) {
    return (
      <div className="cc-page">
        <p className="cc-error">{error}</p>
        <button className="btn btn-ghost" onClick={exit}>
          Back to the case files
        </button>
      </div>
    );
  }
  if (!chapter || !step || !ctx) return <div className="cc-page cc-loading">Opening the file…</div>;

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

      <footer className="cc-notebook">
        <button className="cc-nb-btn" onClick={() => setBook(true)} disabled={!state.findings.length && !state.cards.length}>
          <span className="cc-nb-label">Notebook</span>
          <span className="cc-nb-last">
            {state.findings.length ? <Text text={state.findings[state.findings.length - 1]!} /> : 'Your findings will collect here.'}
          </span>
        </button>
      </footer>

      {book && <Notebook ctx={ctx} onClose={() => setBook(false)} />}
    </div>
  );
}

function Notebook({ ctx, onClose }: { ctx: Ctx; onClose(): void }) {
  const [open, setOpen] = useState<string | null>(null);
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
                <button key={id} className="cc-evchip" onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id}>
                  {ctx.card(id).title}
                </button>
              ))}
            </div>
            {open && <CardView card={ctx.card(open)} />}
          </>
        )}
      </div>
    </div>
  );
}
