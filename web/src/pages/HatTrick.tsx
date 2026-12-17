import { useEffect, useRef, useState } from 'react';
import { Card } from '../components/Card.tsx';
import { CHAOS, cardSeed } from '../../../shared/layout.ts';
import { deckCards, DECKS, type DeckId } from '../../../shared/deck.ts';
import { createHatTrick, tapHatTrick, tickHatTrick, HATTRICK_BONUS_MS, type HatTrickState } from '../../../shared/hattrick.ts';
import { randomSeed } from '../../../shared/rng.ts';
import { api, useSession } from '../api.ts';
import { sfx } from '../sound.ts';
import { ms } from '../ui.ts';

/** Hat-trick: three cards, three matches to find, against the clock. */
export function HatTrickGame({ deck, mono, onExit }: { deck: DeckId; mono: boolean; onExit(): void }) {
  const session = useSession();
  const game = useRef<HatTrickState>(createHatTrick(deck, randomSeed(), Date.now()));
  const [, setTick] = useState(0);
  const [bad, setBad] = useState<number | null>(null);
  const [saved, setSaved] = useState<'idle' | 'saved' | 'failed'>('idle');
  const [best, setBest] = useState<number | null>(null);
  const lastCount = useRef<number | null>(null);
  const done = useRef(false);
  const g = game.current;
  const cards = deckCards(deck);
  const now = Date.now();

  useEffect(() => {
    api.me().then((r) => setBest(r.stats.hattrickBest)).catch(() => {});
  }, []);

  useEffect(() => {
    if (g.phase === 'over') return;
    const id = setInterval(() => {
      tickHatTrick(game.current, Date.now());
      setTick((x) => x + 1);
    }, 100);
    return () => clearInterval(id);
  }, [g.phase, g.seed]);

  const count = g.phase === 'countdown' ? Math.max(1, Math.ceil((g.startedAt - now) / 1000)) : null;
  useEffect(() => {
    if (count !== null && count !== lastCount.current) sfx.count(false);
    if (count === null && lastCount.current !== null) sfx.count(true);
    lastCount.current = count;
  }, [count]);

  // Save once the clock runs out.
  useEffect(() => {
    if (g.phase !== 'over' || done.current) return;
    done.current = true;
    const times = g.dealTimes;
    api
      .saveGame({
        mode: 'hattrick',
        deck,
        modifiers: { mono, spin: false },
        rounds: g.deals,
        startedAt: g.startedAt,
        seed: g.seed,
        log: [],
        standings: [
          {
            id: 'you', name: session?.user.name ?? 'You', rank: 1, score: g.score, bestStreak: g.deals,
            avgReactionMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0,
            fastestMs: times.length ? Math.min(...times) : 0, wrong: g.wrong,
          },
        ],
      })
      .then(() => setSaved('saved'))
      .catch(() => setSaved('failed'));
  }, [g.phase, g, deck, mono, session]);

  const tap = (symbol: number) => {
    sfx.unlock();
    const r = tapHatTrick(g, symbol, Date.now());
    if (r === 'found') sfx.win();
    else if (r === 'cleared') sfx.streak();
    else if (r === 'wrong') {
      sfx.wrong();
      setBad(symbol);
      setTimeout(() => setBad(null), 700);
    }
    setTick((x) => x + 1);
  };

  const again = () => {
    game.current = createHatTrick(deck, randomSeed(), Date.now());
    done.current = false;
    setSaved('idle');
    if (g.score > (best ?? 0)) setBest(g.score);
    setTick((x) => x + 1);
  };

  const left = Math.max(0, g.endsAt - (g.phase === 'countdown' ? g.startedAt : now));
  const found = g.pairs.filter((p) => p.found).map((p) => p.symbol);
  const locked = g.lockedUntil > now;
  const avgDeal = g.dealTimes.length ? g.dealTimes.reduce((a, b) => a + b, 0) / g.dealTimes.length : 0;
  const newBest = best !== null && g.phase === 'over' && g.score > best && best > 0;

  return (
    <div className="game">
      <div className="game-top">
        <button className="iconbtn" onClick={onExit} aria-label="Leave game" title="Leave game">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="players">
          <div className="pchip me" style={{ ['--pc' as string]: 'var(--glint)' }}>
            <span>Matches</span>
            <span className="sc">{g.score}</span>
          </div>
          <div className="pchip">
            <span>Hat-tricks</span>
            <span className="sc">{g.deals}</span>
          </div>
        </div>
        <div className={`roundinfo clock ${left < 10000 && g.phase === 'playing' ? 'low' : ''}`} aria-label="Time left">
          {Math.ceil(left / 1000)}s
        </div>
      </div>

      <div className="table hat">
        {g.cards.map((c, i) => (
          <div className="slot" key={`${g.draw}-${i}`}>
            <Card
              className={g.clearedAt ? 'cleared' : 'card-enter'}
              slot={`hat${i}`}
              label={`Card ${i + 1}`}
              symbols={cards[c]}
              seed={cardSeed(g.seed, c)}
              chaos={CHAOS[deck]}
              mono={mono}
              hits={found}
              bad={bad}
              overlay={locked && i === 1 ? <div className="overlay lock">Not a match</div> : null}
              onPick={tap}
            />
          </div>
        ))}
      </div>

      <div className="game-bottom">
        <div className="streak" aria-label={`${found.length} of 3 found`}>
          {[0, 1, 2].map((i) => (
            <i key={i} className={i < found.length ? 'on' : ''} />
          ))}
        </div>
        <span className="muted small">Every two cards share one symbol. Find all three: +{HATTRICK_BONUS_MS / 1000}s.</span>
      </div>

      {count !== null && (
        <div className="countdown" aria-live="assertive">
          <span key={count}>{count}</span>
        </div>
      )}

      {g.phase === 'over' && (
        <div className="results" role="dialog" aria-label="Results">
          <div className="results-inner">
            <p className="muted" style={{ margin: 0 }}>Hat-trick, {DECKS[deck].name} deck{mono ? ', greyscale' : ''}</p>
            <h1 style={{ marginTop: 6 }}>{newBest ? 'A new best' : 'Time’s up'}</h1>
            <div style={{ margin: '22px 0' }}>
              <div className="bigscore">{g.score}</div>
              <p className="lede" style={{ marginTop: 6 }}>
                matches, {g.deals} {g.deals === 1 ? 'hat-trick' : 'hat-tricks'}
                {g.deals ? `, ${ms(avgDeal)} a hat-trick on average` : ''}
                {g.wrong ? `, ${g.wrong} wrong ${g.wrong === 1 ? 'tap' : 'taps'}` : ''}.
                {best !== null && !newBest && best > 0 ? ` Your best is ${best}.` : ''}
              </p>
            </div>
            {saved === 'failed' && <p className="error-text">Couldn’t save this game. Check your connection.</p>}
            <div className="row" style={{ marginTop: 18 }}>
              <button className="btn btn-primary" onClick={again} autoFocus>
                Play again
              </button>
              <button className="btn btn-ghost" onClick={onExit}>
                Change settings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
