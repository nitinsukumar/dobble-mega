import { Link } from 'wouter';
import { BEAT_MS, TIERS, utcDateKey } from '../../../shared/lastcall.ts';
import { TIER_NAME, Wordmark } from './bits.tsx';
import { loadStore } from './store.ts';
import { HighScoresLink } from '../HighScoresLink.tsx';
import { GameHubLink } from '../GameHubLink.tsx';

const TIER_HINT = { easy: 'Plenty of words on every board', medium: 'Fewer common words', hard: 'Two to four common words a board' } as const;

export function HomePage() {
  const store = loadStore();
  const today = utcDateKey(Date.now());
  const done = store.daily[today];
  const fresh = Object.keys(store.daily).length === 0 && Object.keys(store.best).length === 0;
  return (
    <div className="lc-page lc-home">
      <div className="lc-home-top">
        <GameHubLink />
        <HighScoresLink game="lastcall" />
      </div>
      <h1 className="lc-hero">
        <Wordmark />
      </h1>
      <p className="lc-lede">Five letters. {BEAT_MS / 1000} seconds to make as many words as you can.</p>

      <Link href="/daily" className="lc-daily">
        <span className="lc-daily-label">{done ? 'Replay today’s Daily' : 'Play the Daily'}</span>
        <span className="lc-daily-sub">{done ? `You scored ${done.score} on ${today}` : `${today}, the same rail for everyone`}</span>
      </Link>

      <section className="lc-section" aria-labelledby="lc-practice">
        <h2 id="lc-practice">Practice</h2>
        <div className="lc-tiers">
          {TIERS.map((t) => (
            <Link key={t} href={`/practice/${t}`} className="lc-tier">
              <span className="lc-tier-name">{TIER_NAME[t]}</span>
              <span className="lc-tier-hint">{TIER_HINT[t]}</span>
              {store.best[t] !== undefined && <span className="lc-tier-best">Best {store.best[t]}</span>}
            </Link>
          ))}
        </div>
      </section>

      <Link href="/versus" className="lc-versus">
        <span className="lc-daily-label">Live Versus</span>
        <span className="lc-daily-sub">Same rail, two phones. Make a room and send the code.</span>
      </Link>

      <nav className="lc-foot" aria-label="More">
        <Link href="/learn">{fresh ? 'New here? Try the rehearsal' : 'Rehearsal'}</Link>
        <Link href="/help">How it works</Link>
      </nav>
    </div>
  );
}
