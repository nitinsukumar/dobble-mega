import { useMemo, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { STORM_TOWERS } from '../../../shared/bellwether-storm.ts';
import { TIERS, dailyPuzzle, utcDate, type Tier } from '../../../shared/bellwether.ts';
import { usePack } from './pack.ts';
import { allMarks, dailyRecs, markKey, tutorialDone } from './progress.ts';
import { LearnPage } from './Learn.tsx';
import { Loading } from './Loading.tsx';
import { SoundButton } from './SoundButton.tsx';
import { HighScoresLink } from '../HighScoresLink.tsx';
import { GameHubLink } from '../GameHubLink.tsx';

export function HomePage() {
  // First visit: straight into a playable tower.
  const [done, setDone] = useState(tutorialDone);
  const search = useSearch();
  if (!done && !new URLSearchParams(search).has('tier')) return <LearnPage onDone={() => setDone(true)} />;
  return <TowersPage />;
}

export function TowersPage() {
  const pack = usePack();
  const search = useSearch();
  const initial = (new URLSearchParams(search).get('tier') as Tier) || null;
  const marks = useMemo(() => allMarks(), []);
  const today = utcDate(Date.now());
  const firstOpen = pack?.puzzles.find((p) => !marks[markKey(p.id)]);
  const [tier, setTier] = useState<Tier>(initial && TIERS.includes(initial) ? initial : (firstOpen?.tier ?? 'Easy'));
  if (!pack) return <Loading />;
  const daily = dailyPuzzle(pack, today);
  const rec = dailyRecs()[today];
  const list = pack.puzzles.filter((p) => p.tier === tier);
  const stormsSolved = STORM_TOWERS.filter((p) => marks[markKey(p.id)]).length;
  const solvedIn = (t: Tier) => pack.puzzles.filter((p) => p.tier === t && marks[markKey(p.id)]).length;

  return (
    <div className="bw-page bw-home">
      <header className="bw-home-top">
        <GameHubLink />
        <HighScoresLink game="bellwether" />
        <SoundButton />
      </header>
      <h1>Bellwether</h1>
      <p className="bw-lede">A brass ball, three bells, one thumb. Slide, lift, and play the phrase by ear.</p>

      <div className="bw-cards">
        <Link href="/storm" className="bw-card bw-card-storm">
          <b>Storm Towers</b>
          <span>Time your swing around wind and bells you need to keep quiet.</span>
          <span className="bw-storm-progress">{stormsSolved ? `${stormsSolved} of ${STORM_TOWERS.length} solved` : `${STORM_TOWERS.length} timing challenges`}</span>
        </Link>
        <Link href="/daily" className="bw-card bw-card-daily">
          <span className="bw-kicker">Daily · {today}</span>
          <b>{rec?.solved ? `Solved in ${rec.solved.attempts} ${rec.solved.attempts === 1 ? 'attempt' : 'attempts'}` : 'Today’s tower'}</b>
          <span className="bw-muted">{daily.puzzle.tier} · the same tower for everyone today</span>
        </Link>
        {firstOpen && (
          <Link href={`/p/${firstOpen.id}`} className="bw-card">
            <span className="bw-kicker">Continue</span>
            <b>{firstOpen.id}</b>
            <span className="bw-muted">{firstOpen.title}</span>
          </Link>
        )}
      </div>

      <nav className="bw-modes" aria-label="More ways to play">
        <Link href="/versus" className="bw-btn">Versus</Link>
        <Link href="/free" className="bw-btn">Free play</Link>
        <Link href="/learn" className="bw-btn">Lessons</Link>
      </nav>

      <section className="bw-towers" aria-label="All towers">
        <div className="bw-tabs" role="tablist">
          {TIERS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={t === tier} className={`bw-tab${t === tier ? ' on' : ''}`} onClick={() => setTier(t)}>
              {t} <span className="bw-muted">{solvedIn(t)}/{pack.puzzles.filter((p) => p.tier === t).length}</span>
            </button>
          ))}
        </div>
        <p className="bw-muted small">
          {tier === 'Easy' && 'Two notes, either way round the swing.'}
          {tier === 'Medium' && 'Two notes: the first on the way out, the second coming back.'}
          {tier === 'Hard' && 'Three notes in one slide.'}
        </p>
        <ol className="bw-grid">
          {list.map((p) => {
            const m = marks[markKey(p.id)];
            const state = m ? (m.assisted ? 'solved' : 'star') : '';
            return (
              <li key={p.id}>
                <Link href={`/p/${p.id}`} className={`bw-cell ${state}`} aria-label={`${p.id}${m ? (m.assisted ? ', solved with a hint' : ', solved') : ''}`}>
                  {Number(p.id.slice(1))}
                  {m && <i aria-hidden="true">{m.assisted ? '✓' : '★'}</i>}
                </Link>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
