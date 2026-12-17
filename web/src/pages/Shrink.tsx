import { useState } from 'react';
import { Card } from '../components/Card.tsx';
import { Countdown, LeaveButton, SideResults, useSideGame } from '../components/SideGame.tsx';
import { CHAOS, cardSeed } from '../../../shared/layout.ts';
import { deckCards, type DeckId } from '../../../shared/deck.ts';
import { createShrink, shrinkScale, tapShrink, tickShrink, SHRINK_CARD_MS, SHRINK_LIVES } from '../../../shared/shrink.ts';
import { randomSeed } from '../../../shared/rng.ts';
import { sfx } from '../sound.ts';
import { ms } from '../ui.ts';

/** Shrink: every match makes the symbols smaller. Three lives. */
export function ShrinkGame({ deck, mono, onExit }: { deck: DeckId; mono: boolean; onExit(): void }) {
  const { s: g, now, count, saved, best, newBest, again, refresh } = useSideGame({
    mode: 'shrink',
    deck,
    mono,
    create: (t) => createShrink(deck, randomSeed(), t),
    tick: (s, t) => {
      const lives = s.lives;
      tickShrink(s, t);
      if (s.lives < lives) sfx.wrong();
    },
    record: (s) => ({ score: s.score, rounds: s.score, bestStreak: s.score, times: s.matchTimes, wrong: s.wrong }),
  });
  const [bad, setBad] = useState<number | null>(null);
  const cards = deckCards(deck);

  const tap = (symbol: number) => {
    sfx.unlock();
    const r = tapShrink(g, symbol, Date.now());
    if (r === 'match') sfx.win();
    else if (r === 'wrong' || r === 'over') {
      sfx.wrong();
      setBad(symbol);
      setTimeout(() => setBad(null), 600);
    }
    refresh();
  };

  // Shrink once the next pair lands, so the match just made stays readable.
  const scale = shrinkScale(g.cleared === 'match' ? g.score - 1 : g.score);
  const live = g.phase === 'playing' && !g.clearedAt;
  const cardLeft = live ? Math.max(0, g.dealtAt + SHRINK_CARD_MS - now) : SHRINK_CARD_MS;
  const avg = g.matchTimes.length ? g.matchTimes.reduce((a, b) => a + b, 0) / g.matchTimes.length : 0;
  const hit = g.clearedAt ? g.symbol : null;
  const props = (c: number) => ({
    symbols: cards[c], seed: cardSeed(g.seed, c), chaos: CHAOS[deck], mono, scale, hit, bad, onPick: tap,
  });

  return (
    <div className="game">
      <div className="game-top">
        <LeaveButton onExit={onExit} />
        <div className="players">
          <div className="pchip me" style={{ ['--pc' as string]: 'var(--glint)' }}>
            <span>Matches</span>
            <span className="sc">{g.score}</span>
          </div>
          <div className="pchip lives" aria-label={`${g.lives} ${g.lives === 1 ? 'life' : 'lives'} left`}>
            {Array.from({ length: SHRINK_LIVES }, (_, i) => (
              <i key={i} className={i < g.lives ? 'on' : ''} />
            ))}
          </div>
        </div>
        <div className="roundinfo">Size {Math.round(scale * 100)}%</div>
      </div>

      <div className="table">
        <div className="slot" key={`c${g.draw}`}>
          <Card className={g.cleared === 'timeout' ? 'shake' : 'card-enter'} slot="centre" label="Centre card" {...props(g.cards[1])} />
        </div>
        <div className="slot mine" key={`m${g.draw}`}>
          <Card className="card-enter" slot="mine" label="Your card" {...props(g.cards[0])} />
        </div>
      </div>

      <div className="game-bottom">
        <div className="cardtimer" aria-hidden="true">
          <i style={{ transform: `scaleX(${cardLeft / SHRINK_CARD_MS})` }} className={cardLeft < 3000 ? 'low' : ''} />
        </div>
        <span className="muted small">{g.cleared === 'timeout' ? 'Too slow: a life gone.' : 'Every match shrinks the symbols.'}</span>
      </div>

      <Countdown count={count} />

      {g.phase === 'over' && (
        <SideResults
          name="Shrink" deck={deck} mono={mono} heading="Out of lives" score={g.score} best={best} newBest={newBest} saved={saved}
          onAgain={again} onExit={onExit}
          line={
            <>
              {g.score === 1 ? 'match' : 'matches'}, down to {Math.round(shrinkScale(g.score) * 100)}% size
              {g.score ? `, ${ms(avg)} a match on average` : ''}.
            </>
          }
        />
      )}
    </div>
  );
}
