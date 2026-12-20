import { useMemo, useState } from 'react';
import { dailyPuzzle, seconds, utcDate } from '../../../shared/bellwether.ts';
import { PuzzleScreen } from './PuzzleScreen.tsx';
import { usePack } from './pack.ts';
import { dailyRecs, recordSolve, saveDaily, type DailyRec } from './progress.ts';
import { Loading } from './Loading.tsx';
import { reportPlay } from '../activity.ts';

/** One tower per UTC date for everyone. Retries are free; the result counts attempts and simulated swing time. */
export function DailyPage() {
  const pack = usePack();
  const date = useMemo(() => utcDate(Date.now()), []);
  const [copied, setCopied] = useState(false);
  const start = useMemo(() => dailyRecs()[date], [date]);
  const [rec, setRec] = useState<DailyRec | null>(start ?? null);
  if (!pack) return <Loading />;
  const { day, puzzle } = dailyPuzzle(pack, date);
  const base = start?.solved ? 0 : (start?.attempts ?? 0);
  const keep = (r: DailyRec) => { saveDaily(date, r); setRec(r); };

  const shareText = (r: DailyRec) =>
    `Bellwether daily ${date} · ${puzzle.id} · ${r.solved!.attempts} ${r.solved!.attempts === 1 ? 'attempt' : 'attempts'} · ${seconds(r.solved!.ticks).toFixed(2)} s${r.solved!.assisted ? ' · with hints' : ''}\nhttps://nitinsugu.io/bellwether/daily`;
  const share = async (r: DailyRec) => {
    const text = shareText(r);
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setCopied(true);
      }
    } catch {
      /* dismissed */
    }
  };

  return (
    <PuzzleScreen
      puzzle={puzzle}
      heading={<><b>Daily #{day + 1}</b><span>{date} · {puzzle.id}</span></>}
      attemptOffset={base}
      intro={start?.solved ? `Solved today in ${start.solved.attempts} ${start.solved.attempts === 1 ? 'attempt' : 'attempts'} · ${seconds(start.solved.ticks).toFixed(2)} s. Practice as much as you like.` : 'Slide, lift, and let it swing. Retries are free.'}
      events={{
        attempt: (n) => {
          const cur = dailyRecs()[date];
          if (!cur?.solved) keep({ id: puzzle.id, attempts: base + n, solved: null, assisted: cur?.assisted ?? false });
        },
      }}
      onSolved={(s) => {
        recordSolve(puzzle.id, s);
        reportPlay({ game: 'bellwether', mode: 'daily', label: `Daily ${date}`, score: s.attempts, result: 'solved' });
        const cur = dailyRecs()[date];
        if (!cur?.solved) keep({ id: puzzle.id, attempts: s.attempts, solved: { ...s, at: Date.now() }, assisted: s.assisted });
      }}
      solvedActions={(_s, replay) => {
        const r = dailyRecs()[date] ?? rec;
        return (
          <>
            {r?.solved && (
              <button type="button" className="bw-btn bw-primary" onClick={() => share(r)}>
                {copied ? 'Copied' : 'Share result'}
              </button>
            )}
            <button type="button" className="bw-btn" onClick={replay}>Practice again</button>
            {r?.solved && <span className="bw-muted small">Result: {r.solved.attempts} {r.solved.attempts === 1 ? 'attempt' : 'attempts'} · {seconds(r.solved.ticks).toFixed(2)} s</span>}
          </>
        );
      }}
    />
  );
}
