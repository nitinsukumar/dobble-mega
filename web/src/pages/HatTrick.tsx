import { useEffect, useState } from 'react';
import { GameHubLink } from '../../../site/src/GameHubLink.tsx';
import { FullscreenButton } from '../components/Fullscreen.tsx';
import { PenaltyPop, penaltyPoint, usePenalty } from '../components/Penalty.tsx';
import { exitFullscreen } from '../fullscreen.ts';
import { Card } from '../components/Card.tsx';
import { Countdown, LeaveButton, SideResults, useSideGame } from '../components/SideGame.tsx';
import { CHAOS, cardSeed } from '../../../shared/layout.ts';
import { deckCards, type DeckId } from '../../../shared/deck.ts';
import { createHatTrick, tapHatTrick, tickHatTrick, HATTRICK_BONUS_MS } from '../../../shared/hattrick.ts';
import { randomSeed } from '../../../shared/rng.ts';
import { sfx } from '../sound.ts';
import { ms } from '../ui.ts';

/** Hat-trick: three cards, three matches to find, against the clock. */
export function HatTrickGame({ deck, mono, onExit }: { deck: DeckId; mono: boolean; onExit(): void }) {
  const { s: g, now, count, saved, best, newBest, again, refresh } = useSideGame({
    mode: 'hattrick',
    deck,
    mono,
    create: (t) => createHatTrick(deck, randomSeed(), t),
    tick: tickHatTrick,
    record: (s) => ({ score: s.score, rounds: s.deals, bestStreak: s.deals, times: s.dealTimes, wrong: s.wrong }),
  });
  const [bad, setBad] = useState<number | null>(null);
  const { penalty, showPenalty } = usePenalty();
  useEffect(() => exitFullscreen, []);
  const cards = deckCards(deck);

  const tap = (symbol: number, element: SVGElement) => {
    sfx.unlock();
    const before = g.endsAt;
    const r = tapHatTrick(g, symbol, Date.now());
    if (r === 'found') sfx.win();
    else if (r === 'cleared') sfx.streak();
    else if (r === 'wrong') {
      sfx.wrong();
      showPenalty(penaltyPoint(element.querySelector('.sym-hit') ?? element), g.endsAt < before);
      setBad(symbol);
      setTimeout(() => setBad(null), 700);
    }
    refresh();
  };

  const left = Math.max(0, g.endsAt - (g.phase === 'countdown' ? g.startedAt : now));
  const found = g.pairs.filter((p) => p.found).map((p) => p.symbol);
  const locked = g.lockedUntil > now;
  const avgDeal = g.dealTimes.length ? g.dealTimes.reduce((a, b) => a + b, 0) / g.dealTimes.length : 0;

  return (
    <div className="game">
      <div className="game-top">
        <LeaveButton onExit={onExit} />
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
        <div className={`roundinfo clock ${left < 10000 && g.phase === 'playing' ? 'low' : ''} ${penalty?.clock ? 'hit' : ''}`} aria-label="Time left">
          {Math.ceil(left / 1000)}s
        </div>
        <div className="bar-extra" title={`Every two cards share one symbol. Find all three: +${HATTRICK_BONUS_MS / 1000}s.`}>
          <div className="streak" aria-label={`${found.length} of 3 found`}>
            {[0, 1, 2].map((i) => (
              <i key={i} className={i < found.length ? 'on' : ''} />
            ))}
          </div>
        </div>
        <FullscreenButton />
        {g.phase !== 'over' && <GameHubLink compact />}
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

      <Countdown count={count} />
      <PenaltyPop point={penalty} />

      {g.phase === 'over' && (
        <SideResults
          name="Hat-trick" deck={deck} mono={mono} heading="Time’s up" score={g.score} best={best} newBest={newBest} saved={saved}
          onAgain={again} onExit={onExit}
          line={
            <>
              matches, {g.deals} {g.deals === 1 ? 'hat-trick' : 'hat-tricks'}
              {g.deals ? `, ${ms(avgDeal)} a hat-trick on average` : ''}
              {g.wrong ? `, ${g.wrong} wrong ${g.wrong === 1 ? 'tap' : 'taps'}` : ''}.
            </>
          }
        />
      )}
    </div>
  );
}
