import { useState } from 'react';
import type {
  AccuseResult,
  AccuseStep,
  AskStep,
  ChooseStep,
  ConnectStep,
  EndStep,
  HighlightStep,
  InterviewStep,
  ReportStep,
  SceneStep,
  Step,
  StoryStep,
  TimelineStep,
  TitleStep,
} from '../../../shared/case.ts';
import type { Ctx } from './Player.tsx';
import { Text } from './Text.tsx';
import { CardView } from './CardView.tsx';
import { Scene } from './scenes/index.tsx';
import { caseApi } from './api.ts';

export function StepView({ step, ctx }: { step: Step; ctx: Ctx }) {
  switch (step.kind) {
    case 'title': return <TitleView step={step} ctx={ctx} />;
    case 'report': return <ReportView step={step} ctx={ctx} />;
    case 'story': return <StoryView step={step} ctx={ctx} />;
    case 'scene': return <SceneView step={step} ctx={ctx} />;
    case 'ask': return <AskView step={step} ctx={ctx} />;
    case 'connect': return <ConnectView step={step} ctx={ctx} />;
    case 'interview': return <InterviewView step={step} ctx={ctx} />;
    case 'highlight': return <HighlightView step={step} ctx={ctx} />;
    case 'timeline': return <TimelineView step={step} ctx={ctx} />;
    case 'choose': return <ChooseView step={step} ctx={ctx} />;
    case 'accuse': return <AccuseView step={step} ctx={ctx} />;
    case 'end': return <EndView step={step} ctx={ctx} />;
  }
}

// ---------- shared bits ----------

function Next({ label = 'Continue', onClick, disabled }: { label?: string; onClick(): void; disabled?: boolean }) {
  return (
    <div className="cc-next">
      <button className="btn btn-primary" onClick={onClick} disabled={disabled}>
        {label}
      </button>
    </div>
  );
}

/** Up to three hints, then "Skip and show me". Hints cost a little of the chapter's rating. */
function HintBar({ id, hints, ctx, onSkip, solved }: { id: string; hints: [string, string, string]; ctx: Ctx; onSkip(): void; solved: boolean }) {
  const used = ctx.seen(`hint:${id}`).length;
  if (solved) return null;
  return (
    <div className="cc-hints">
      {hints.slice(0, used).map((h, i) => (
        <p key={i} className="cc-hint">
          <span>Hint {i + 1}</span> <Text text={h} />
        </p>
      ))}
      <div className="row">
        {used < 3 && (
          <button
            className="btn btn-ghost btn-small"
            onClick={() => {
              ctx.mark(`hint:${id}`, String(used + 1));
              ctx.penalize(1);
            }}
          >
            {used === 0 ? 'Hint' : 'Another hint'}
          </button>
        )}
        <button
          className="btn-link"
          onClick={() => {
            ctx.penalize(2);
            onSkip();
          }}
        >
          Skip and show me
        </button>
      </div>
    </div>
  );
}

function Reply({ text, tone = 'neutral' }: { text: string; tone?: 'ok' | 'no' | 'neutral' }) {
  return (
    <p className={`cc-reply ${tone}`} role="status">
      <Text text={text} />
    </p>
  );
}

const pairKey = (a: string, b: string) => [a, b].sort().join('+');

// ---------- steps ----------

function TitleView({ step, ctx }: { step: TitleStep; ctx: Ctx }) {
  return (
    <section className="cc-title">
      <p className="cc-kicker">{ctx.episode.title}</p>
      <h1>{step.title}</h1>
      <p className="cc-subtitle">{step.subtitle}</p>
      <Next label={step.action} onClick={() => ctx.done()} />
    </section>
  );
}

function ReportView({ step, ctx }: { step: ReportStep; ctx: Ctx }) {
  const tapped = ctx.seen(step.id);
  const [last, setLast] = useState<string | null>(null);
  const [acted, setActed] = useState(false);
  const ready = (step.requireTaps ?? []).every((t) => tapped.includes(t));
  const tap = step.taps[last ?? ''];
  return (
    <section className="cc-report-wrap">
      <article className="cc-doc cc-report">
        <header>
          <h2>{step.heading}</h2>
          {step.meta && <p className="cc-doc-meta">{step.meta}</p>}
        </header>
        <div className="cc-doc-body">
          <Text
            text={step.body}
            block
            tapped={tapped}
            onTap={(id) => {
              ctx.mark(step.id, id);
              setLast(id);
              const note = step.taps[id]?.note;
              if (note) ctx.note(note);
            }}
          />
        </div>
        {step.stamp && <div className="cc-stamp">{step.stamp}</div>}
      </article>
      {tap && <Reply text={tap.reply} />}
      {tap?.note && (
        <p className="cc-note">
          <span>Noted</span> <Text text={tap.note} />
        </p>
      )}
      {acted && step.action.reply ? (
        <>
          <Reply text={step.action.reply} />
          <Next label={step.action.then ?? 'Continue'} onClick={() => ctx.done()} />
        </>
      ) : (
        ready && (
          <div className="cc-next">
            {step.badge && <span className="cc-badge">{step.badge}</span>}
            <button className="btn btn-primary cc-action" onClick={() => (step.action.reply ? setActed(true) : ctx.done())}>
              {step.action.label}
            </button>
          </div>
        )
      )}
    </section>
  );
}

function StoryView({ step, ctx }: { step: StoryStep; ctx: Ctx }) {
  return (
    <section className="cc-story">
      {step.title && <h2>{step.title}</h2>}
      {step.body && (
        <div className="cc-prose">
          <Text text={step.body} block />
        </div>
      )}
      {step.card && <CardView card={step.card} />}
      <Next
        label={step.action}
        onClick={() => {
          if (step.give) ctx.give(step.give);
          ctx.done();
        }}
      />
    </section>
  );
}

function SceneView({ step, ctx }: { step: SceneStep; ctx: Ctx }) {
  const links = ctx.seen(step.id); // link mode: "record:hotspot"; tap mode: "ok"
  const [pick, setPick] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'no' | 'neutral' } | null>(null);
  const linkedRecords = new Set(links.map((l) => l.split(':')[0]));
  const solved = step.mode === 'link' ? (step.records ?? []).every((r) => linkedRecords.has(r.id)) : links.includes('ok');

  const tapHot = (h: string) => {
    if (solved && step.mode === 'tap') return;
    if (step.mode === 'tap') {
      if (step.answer?.includes(h)) {
        ctx.mark(step.id, 'ok');
        setMsg({ text: step.success, tone: 'ok' });
      } else setMsg({ text: step.wrong?.[h] ?? step.wrongDefault, tone: 'no' });
      setPick(h);
      return;
    }
    setPick(h);
    setMsg({ text: step.hotspots[h]!.text, tone: 'neutral' });
  };

  const tapRecord = (r: string) => {
    if (!pick) return setMsg({ text: 'Tap a detail in the picture first, then the record it agrees with.', tone: 'neutral' });
    const a = step.agrees?.[pick];
    if (a && a.record === r) {
      ctx.mark(step.id, `${r}:${pick}`);
      setMsg({ text: a.reply, tone: 'ok' });
    } else if (!a && step.wrong?.[pick]) {
      setMsg({ text: step.wrong[pick]!, tone: 'neutral' });
    } else setMsg({ text: step.wrongDefault, tone: 'no' });
    setPick(null);
  };

  const skip = () => {
    if (step.mode === 'tap') {
      ctx.mark(step.id, 'ok');
      setPick(step.answer?.[0] ?? null);
    } else {
      for (const rec of step.records ?? []) {
        const h = Object.entries(step.agrees ?? {}).find(([, a]) => a.record === rec.id)?.[0];
        if (h) ctx.mark(step.id, `${rec.id}:${h}`);
      }
    }
    setMsg({ text: step.success, tone: 'ok' });
  };

  const goodHots = step.mode === 'link' ? links.map((l) => l.split(':')[1]!) : solved ? (step.answer ?? []) : [];
  return (
    <section className="cc-scene">
      <div className="cc-prose">
        <Text text={step.prompt} block />
      </div>
      <p className="cc-instruction">{step.instruction}</p>
      {step.sceneMeta && <p className="cc-scene-meta">{step.sceneMeta}</p>}
      <Scene id={step.scene} interactive hot={Object.keys(step.hotspots)} picked={pick} good={goodHots} onHot={tapHot} labels={step.hotspots} />
      {step.mode === 'link' && (
        <div className="cc-records">
          {(step.records ?? []).map((r) => (
            <button key={r.id} className={`cc-record ${linkedRecords.has(r.id) ? 'done' : ''} ${pick ? 'armed' : ''}`} onClick={() => tapRecord(r.id)}>
              <span className="cc-record-title">{r.title}</span>
              <span className="cc-record-text">
                <Text text={r.text} />
              </span>
            </button>
          ))}
        </div>
      )}
      {msg && <Reply text={msg.text} tone={msg.tone} />}
      {solved && step.mode === 'link' && <Reply text={step.success} tone="ok" />}
      <HintBar id={step.id} hints={step.hints} ctx={ctx} onSkip={skip} solved={solved} />
      {solved && <Next onClick={() => ctx.done()} />}
    </section>
  );
}

function AskView({ step, ctx }: { step: AskStep; ctx: Ctx }) {
  const opened = ctx.seen(step.id);
  const [open, setOpen] = useState<string | null>(null);
  const need = step.min ?? step.options.length;
  return (
    <section className="cc-ask">
      <div className="cc-prose">
        <Text text={step.prompt} block />
      </div>
      <div className="cc-options">
        {step.options.map((o) => (
          <div key={o.card} className="cc-option">
            <button
              className={`cc-q ${opened.includes(o.card) ? 'asked' : ''}`}
              aria-expanded={open === o.card}
              onClick={() => {
                ctx.mark(step.id, o.card);
                ctx.give([o.card]);
                setOpen(open === o.card ? null : o.card);
              }}
            >
              {o.label}
            </button>
            {open === o.card && <CardView card={ctx.card(o.card)} />}
          </div>
        ))}
      </div>
      {opened.length >= need && <Next label={step.action} onClick={() => ctx.done()} />}
    </section>
  );
}

function ConnectView({ step, ctx }: { step: ConnectStep; ctx: Ctx }) {
  const round = ctx.seen(step.id).length;
  const [sel, setSel] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'no' } | null>(null);
  const [peek, setPeek] = useState<string | null>(null);
  const finished = round >= step.rounds.length;
  const cur = step.rounds[Math.min(round, step.rounds.length - 1)]!;

  const choose = (id: string) => {
    if (finished) return;
    const next = sel.includes(id) ? sel.filter((s) => s !== id) : [...sel, id].slice(-2);
    setSel(next);
    if (next.length === 2) {
      const k = pairKey(next[0]!, next[1]!);
      if (cur.answers.some(([a, b]) => pairKey(a, b) === k)) {
        ctx.mark(step.id, String(round));
        setMsg({ text: cur.reply, tone: 'ok' });
      } else {
        const w = step.wrong?.find((x) => pairKey(x.pair[0], x.pair[1]) === k);
        setMsg({ text: w?.reply ?? step.wrongDefault, tone: 'no' });
      }
      setSel([]);
    }
  };

  return (
    <section className="cc-connect">
      {!finished && (
        <div className="cc-prose">
          <Text text={cur.prompt} block />
        </div>
      )}
      <div className="cc-evgrid">
        {step.cards.map((id) => {
          const c = ctx.card(id);
          return (
            <div key={id} className={`cc-ev ${sel.includes(id) ? 'sel' : ''}`}>
              <button className="cc-ev-pick" onClick={() => choose(id)} aria-pressed={sel.includes(id)} disabled={finished}>
                <span className="cc-ev-kind">{c.kind}</span>
                <span className="cc-ev-title">{c.title}</span>
              </button>
              <button className="btn-link cc-ev-look" onClick={() => setPeek(peek === id ? null : id)}>
                {peek === id ? 'Hide' : 'Look'}
              </button>
            </div>
          );
        })}
      </div>
      {peek && <CardView card={ctx.card(peek)} />}
      {msg && <Reply text={msg.text} tone={msg.tone} />}
      {!finished && (
        <HintBar
          id={step.id}
          hints={step.hints}
          ctx={ctx}
          solved={false}
          onSkip={() => {
            ctx.mark(step.id, String(round));
            setMsg({ text: cur.reply, tone: 'ok' });
          }}
        />
      )}
      {finished && <Next onClick={() => ctx.done()} />}
    </section>
  );
}

function InterviewView({ step, ctx }: { step: InterviewStep; ctx: Ctx }) {
  const asked = ctx.seen(step.id);
  const [open, setOpen] = useState<string | null>(null);
  const ready = step.questions.filter((q) => q.required).every((q) => asked.includes(q.id));
  const visible = step.questions.filter((q) => !q.after || asked.includes(q.after));
  const optionalAsked = step.questions.filter((q) => !q.required && asked.includes(q.id)).length;
  const showNudge = step.nudge && !ready && optionalAsked >= step.nudge.after;
  return (
    <section className="cc-interview">
      <div className="cc-person">
        <span className="avatar cc-avatar" aria-hidden="true">
          {step.person.name
            .split(/\s+/)
            .map((w) => w[0])
            .join('')
            .slice(0, 2)}
        </span>
        <div>
          <strong>{step.person.name}</strong>
          <span className="muted small">{step.person.role}</span>
        </div>
      </div>
      <div className="cc-prose">
        <Text text={step.intro} block />
      </div>
      {step.opener && (
        <blockquote className="cc-said-big">
          <Text text={step.opener} />
        </blockquote>
      )}
      <div className="cc-options">
        {visible.map((q) => (
          <div key={q.id} className="cc-option">
            <button
              className={`cc-q ${asked.includes(q.id) ? 'asked' : ''}`}
              aria-expanded={open === q.id}
              onClick={() => {
                ctx.mark(step.id, q.id);
                if (q.give) ctx.give(q.give);
                setOpen(open === q.id ? null : q.id);
              }}
            >
              {q.who && <span className="cc-qwho">{q.who}</span>}
              {q.q.startsWith('[') ? q.q.slice(1, -1) : `“${q.q}”`}
              {q.required && !asked.includes(q.id) && <span className="cc-req" aria-label="needed"> •</span>}
            </button>
            {open === q.id && (
              <div className="cc-answer">
                <Text text={q.a} block />
                {q.give?.map((id) => <CardView key={id} card={ctx.card(id)} compact />)}
              </div>
            )}
          </div>
        ))}
      </div>
      {showNudge && (
        <p className="cc-coach-inline">
          <Text text={step.nudge!.text} />
        </p>
      )}
      {ready ? <Next label={step.action} onClick={() => ctx.done()} /> : <p className="cc-instruction">The questions with a dot need answers before you go.</p>}
    </section>
  );
}

function HighlightView({ step, ctx }: { step: HighlightStep; ctx: Ctx }) {
  const solved = ctx.seen(step.id).includes('ok');
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'no' } | null>(solved ? { text: step.success, tone: 'ok' } : null);
  const split = (t: string) => t.split(/(?<=[.!?])\s+/).filter(Boolean);
  return (
    <section className="cc-highlight">
      <div className="cc-prose">
        <Text text={step.prompt} block />
      </div>
      <div className="cc-statements">
        {step.statements.map((s) => (
          <article key={s.who} className="cc-doc cc-statement">
            <h4>{s.who}</h4>
            <p>
              {split(s.text).map((sentence, i) => (
                <button
                  key={i}
                  className={`cc-sentence ${solved && sentence === step.answer ? 'hit' : ''}`}
                  onClick={() => {
                    if (solved) return;
                    if (sentence === step.answer) {
                      ctx.mark(step.id, 'ok');
                      setMsg({ text: step.success, tone: 'ok' });
                    } else {
                      const w = step.wrong?.find((x) => sentence.includes(x.match));
                      setMsg({ text: (w?.reply ?? step.wrongDefault).replaceAll('{who}', s.who), tone: 'no' });
                    }
                  }}
                >
                  {sentence}
                </button>
              ))}
            </p>
          </article>
        ))}
      </div>
      {msg && <Reply text={msg.text} tone={msg.tone} />}
      <HintBar
        id={step.id}
        hints={step.hints}
        ctx={ctx}
        solved={solved}
        onSkip={() => {
          ctx.mark(step.id, 'ok');
          setMsg({ text: step.success, tone: 'ok' });
        }}
      />
      {solved && <Next onClick={() => ctx.done()} />}
    </section>
  );
}

function TimelineView({ step, ctx }: { step: TimelineStep; ctx: Ctx }) {
  const solved = ctx.seen(step.id).includes('ok');
  const full = () => Object.fromEntries(step.people.map((p) => [p.name, p.answer]));
  const fullSrc = () => Object.fromEntries(step.people.map((p) => [p.name, p.ok ?? []]));
  const [place, setPlace] = useState<Record<string, string>>(() =>
    solved ? full() : Object.fromEntries(step.people.filter((p) => p.fixed).map((p) => [p.name, p.answer])),
  );
  const [src, setSrc] = useState<Record<string, string[]>>(() =>
    solved ? fullSrc() : Object.fromEntries(step.people.filter((p) => p.fixed).map((p) => [p.name, p.ok ?? []])),
  );
  const [wrong, setWrong] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'no' } | null>(solved ? { text: step.success, tone: 'ok' } : null);
  const [peek, setPeek] = useState<string | null>(null);
  // A row asks "seen by" once a place is picked, unless the place is "nobody saw them" (id 'unseen').
  const asksSource = (name: string) => !!step.sources && !!place[name] && place[name] !== 'unseen';
  const needsSource = (p: TimelineStep['people'][number]) => !!step.sources && !!p.ok?.length;
  const all = step.people.every((p) => place[p.name] && (!asksSource(p.name) || (src[p.name]?.length ?? 0) > 0));
  const label = (id: string) => step.sources?.find((x) => x.id === id)?.label ?? id;

  const check = () => {
    let first: string | null = null;
    const bad: string[] = [];
    for (const p of step.people) {
      if (place[p.name] !== p.answer) {
        bad.push(p.name);
        first ??= p.wrong ?? step.wrongDefault;
      } else if (needsSource(p) && !(src[p.name] ?? []).some((x) => p.ok!.includes(x))) {
        bad.push(p.name);
        const picked = (src[p.name] ?? []).map(label);
        first ??= picked.length
          ? `${picked.join(' and ')} ${picked.length > 1 ? 'have' : 'has'} lied to you once already. Who else saw ${p.name}?`
          : step.wrongDefault;
      }
    }
    setWrong(bad);
    if (!bad.length) {
      ctx.mark(step.id, 'ok');
      setMsg({ text: step.success, tone: 'ok' });
    } else {
      const head = bad.length === 1 ? `${bad[0]} isn’t right yet.` : `${bad.length} rows aren’t right yet. First, ${bad[0]}:`;
      setMsg({ text: `${head} ${first}`, tone: 'no' });
    }
  };

  return (
    <section className="cc-timeline">
      <div className="cc-prose">
        <Text text={step.prompt} block />
      </div>
      <p className="cc-window">{step.window}</p>
      {step.cards && (
        <div className="cc-evlist">
          {step.cards.map((id) => (
            <button key={id} className="cc-evchip" onClick={() => setPeek(peek === id ? null : id)} aria-expanded={peek === id}>
              {ctx.card(id).title}
            </button>
          ))}
        </div>
      )}
      {peek && <CardView card={ctx.card(peek)} />}
      <div className="cc-people">
        {step.people.map((p) => {
          const locked = solved || p.fixed;
          return (
            <div key={p.name} className={`cc-person-row ${wrong.includes(p.name) ? 'wrong' : ''} ${solved || p.fixed ? 'ok' : ''}`}>
              <strong>{p.name}</strong>
              {p.fixed && !solved ? null : (
              <div className="cc-chips" role="radiogroup" aria-label={`${p.name}: where?`}>
                {step.places.map((pl) => (
                  <button
                    key={pl.id}
                    role="radio"
                    aria-checked={place[p.name] === pl.id}
                    className={`cc-chip ${place[p.name] === pl.id ? 'on' : ''}`}
                    disabled={locked}
                    onClick={() => {
                      setPlace({ ...place, [p.name]: pl.id });
                      setWrong(wrong.filter((w) => w !== p.name));
                    }}
                  >
                    {pl.label}
                  </button>
                ))}
              </div>
              )}
              {!p.fixed && asksSource(p.name) && (
                <div className="cc-chips cc-src" role="group" aria-label={`${p.name}: who saw them?`}>
                  <span className="cc-src-label">Seen by</span>
                  {step.sources!.map((so) => {
                    const on = (src[p.name] ?? []).includes(so.id);
                    return (
                      <button
                        key={so.id}
                        aria-pressed={on}
                        className={`cc-chip small ${on ? 'on' : ''}`}
                        disabled={locked}
                        onClick={() => {
                          const cur = src[p.name] ?? [];
                          setSrc({ ...src, [p.name]: on ? cur.filter((x) => x !== so.id) : [...cur, so.id] });
                          setWrong(wrong.filter((w) => w !== p.name));
                        }}
                      >
                        {so.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {(solved || p.fixed) && (
                <p className="cc-source">
                  <Text text={p.source} />
                </p>
              )}
            </div>
          );
        })}
      </div>
      {!solved && (
        <div className="cc-next">
          <button className="btn btn-primary" disabled={!all} onClick={check}>
            Check the board
          </button>
        </div>
      )}
      {msg && <Reply text={msg.text} tone={msg.tone} />}
      <HintBar
        id={step.id}
        hints={step.hints}
        ctx={ctx}
        solved={solved}
        onSkip={() => {
          setPlace(full());
          setSrc(fullSrc());
          ctx.mark(step.id, 'ok');
          setMsg({ text: step.success, tone: 'ok' });
        }}
      />
      {solved && <Next onClick={() => ctx.done()} />}
    </section>
  );
}

function ChooseView({ step, ctx }: { step: ChooseStep; ctx: Ctx }) {
  const solved = ctx.seen(step.id).includes('ok');
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'no' } | null>(null);
  const [peek, setPeek] = useState<string | null>(null);
  return (
    <section className="cc-choose">
      <div className="cc-prose">
        <Text text={step.prompt} block />
      </div>
      {step.cards && (
        <div className="cc-evlist">
          {step.cards.map((id) => (
            <button key={id} className="cc-evchip" onClick={() => setPeek(peek === id ? null : id)} aria-expanded={peek === id}>
              {ctx.card(id).title}
            </button>
          ))}
        </div>
      )}
      {peek && <CardView card={ctx.card(peek)} />}
      <div className="cc-options">
        {step.options.map((o, i) => (
          <button
            key={i}
            className={`cc-q ${solved && o.correct ? 'right' : ''}`}
            disabled={solved}
            onClick={() => {
              if (o.correct) {
                ctx.mark(step.id, 'ok');
                setMsg({ text: `${o.reply}${step.success ? `\n\n${step.success}` : ''}`, tone: 'ok' });
              } else setMsg({ text: o.reply, tone: 'no' });
            }}
          >
            {o.label}
          </button>
        ))}
      </div>
      {msg && <Reply text={msg.text} tone={msg.tone} />}
      <HintBar
        id={step.id}
        hints={step.hints}
        ctx={ctx}
        solved={solved}
        onSkip={() => {
          const o = step.options.find((x) => x.correct);
          ctx.mark(step.id, 'ok');
          setMsg({ text: `${o?.reply ?? ''}\n\n${step.success}`, tone: 'ok' });
        }}
      />
      {solved && <Next onClick={() => ctx.done()} />}
    </section>
  );
}

function AccuseView({ step, ctx }: { step: AccuseStep; ctx: Ctx }) {
  const [suspect, setSuspect] = useState('');
  const [opp, setOpp] = useState('');
  const [proof, setProof] = useState('');
  const [motive, setMotive] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<(AccuseResult & { tries: number }) | null>(null);
  const [err, setErr] = useState('');
  const ready = suspect && opp && proof;
  const pro = step.pronouns?.[suspect] ?? 'she';
  const fill = (t: string) =>
    t.replace(/\{(she|he|her|his|hers)\}/gi, (_m, w: string) => {
      const map = pro === 'he' ? { she: 'he', he: 'he', her: 'his', his: 'his', hers: 'his' } : { she: 'she', he: 'she', her: 'her', his: 'her', hers: 'hers' };
      const r = map[w.toLowerCase() as keyof typeof map];
      return w[0] === w[0]!.toUpperCase() ? r[0]!.toUpperCase() + r.slice(1) : r;
    });
  const label = (list: { id: string; label: string }[], id: string) => fill(list.find((x) => x.id === id)?.label ?? '…');

  if (res?.correct) {
    return (
      <section className="cc-accuse">
        <Reply text={res.feedback} tone="ok" />
        {res.motiveBonus && <p className="cc-note"><span>Bonus</span> You named the motive too.</p>}
        {res.verdicts && (
          <article className="cc-doc cc-verdicts">
            <h3>Signed</h3>
            <ol>
              {res.verdicts.map((v, i) => (
                <li key={i}>
                  <Text text={v} />
                </li>
              ))}
            </ol>
          </article>
        )}
        {res.epilogue?.map((e, i) => (
          <article key={i} className="cc-epilogue">
            <h3>{e.title}</h3>
            <div className="cc-prose">
              <Text text={e.body} block />
            </div>
          </article>
        ))}
        <Next onClick={() => ctx.done()} />
      </section>
    );
  }

  return (
    <section className="cc-accuse">
      <div className="cc-prose">
        <Text text={step.prompt} block />
      </div>
      <p className="cc-sentence-build">
        I’m reopening this case against <b className={suspect ? '' : 'blank'}>{suspect || '…'}</b> because{' '}
        <b className={opp ? '' : 'blank'}>{label(step.opportunity, opp)}</b> and <b className={proof ? '' : 'blank'}>{label(step.proof, proof)}</b>
        {motive && (
          <>
            . And <b>{label(step.motive, motive)}</b>
          </>
        )}
        .
      </p>
      <fieldset className="cc-field">
        <legend>Who</legend>
        <div className="cc-chips">
          {step.suspects.map((s) => (
            <button key={s} className={`cc-chip ${suspect === s ? 'on' : ''}`} aria-pressed={suspect === s} onClick={() => setSuspect(s)}>
              {s}
            </button>
          ))}
        </div>
      </fieldset>
      {(
        [
          ['Because (when and how they could)', step.opportunity, opp, setOpp],
          ['And (the proof)', step.proof, proof, setProof],
          ['Motive (optional)', step.motive, motive, setMotive],
        ] as const
      ).map(([legend, list, val, set]) => (
        <fieldset key={legend} className="cc-field">
          <legend>{legend}</legend>
          <div className="cc-options">
            {list.map((o) => (
              <button key={o.id} className={`cc-q ${val === o.id ? 'on' : ''}`} aria-pressed={val === o.id} onClick={() => set(val === o.id && legend.startsWith('Motive') ? '' : o.id)}>
                {fill(o.label)}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      {res && !res.correct && <Reply text={res.feedback} tone="no" />}
      {err && <p className="cc-error">{err}</p>}
      <div className="cc-next">
        <button
          className="btn btn-primary cc-action"
          disabled={!ready || busy}
          onClick={async () => {
            setBusy(true);
            setErr('');
            try {
              setRes(await caseApi.accuse(ctx.episode.id, { suspect, opportunity: opp, proof, motive: motive || undefined }));
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Reopen the case
        </button>
      </div>
    </section>
  );
}

function EndView({ step, ctx }: { step: EndStep; ctx: Ctx }) {
  const [found, setFound] = useState(!step.search);
  return (
    <section className="cc-end">
      {step.correction && (
        <article className="cc-doc cc-report corrected">
          <p>
            <s>{step.correction.strike}</s> <span className="cc-hand">
              <Text text={step.correction.write} />
            </span>
          </p>
        </article>
      )}
      {ctx.state.findings.length > 0 && (
        <ol className="cc-findings">
          {ctx.state.findings.map((f, i) => (
            <li key={i}>
              <Text text={f} />
            </li>
          ))}
        </ol>
      )}
      {step.replay && (
        <figure className="cc-replay">
          <Scene id={step.replay.scene} />
          <figcaption>
            <Text text={step.replay.caption} block />
          </figcaption>
        </figure>
      )}
      {step.search &&
        (found ? (
          <article className="cc-doc cc-result">
            <Text text={step.search.result} block />
          </article>
        ) : (
          <div className="cc-next">
            <button className="btn btn-ghost" onClick={() => setFound(true)}>
              {step.search.label}
            </button>
          </div>
        ))}
      {found && step.closing && (
        <div className="cc-prose cc-closing">
          <Text text={step.closing} block />
        </div>
      )}
      {found && (
        <div className="cc-next">
          <p className="cc-stars" aria-label={`${starsLabel(ctx.state.penalty)} stars`}>
            {'★'.repeat(starsLabel(ctx.state.penalty))}
            <span>{'★'.repeat(3 - starsLabel(ctx.state.penalty))}</span>
          </p>
          <button className="btn btn-primary" onClick={() => ctx.finish()}>
            {step.next ?? 'Close this chapter'}
          </button>
        </div>
      )}
    </section>
  );
}

const starsLabel = (p: number) => (p === 0 ? 3 : p <= 2 ? 2 : 1);
