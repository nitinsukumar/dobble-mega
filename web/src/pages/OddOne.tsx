import { Card } from '../components/Card.tsx';
import { Countdown, LeaveButton, SideResults, useSideGame } from '../components/SideGame.tsx';
import { CHAOS, cardSeed } from '../../../shared/layout.ts';
import { deckCards, type DeckId } from '../../../shared/deck.ts';
import { createOddOne, tapOddOne, tickOddOne } from '../../../shared/oddone.ts';
import { randomSeed } from '../../../shared/rng.ts';
import { SYMBOL_LABELS } from '../../../shared/symbols.ts';
import { sfx } from '../sound.ts';
import { ms } from '../ui.ts';

/** Odd one out: four cards, three share a symbol, tap the one that doesn't. */
export function OddOneGame({ deck, mono, onExit }: { deck: DeckId; mono: boolean; onExit(): void }) {
  const { s: g, now, count, saved, best, newBest, again, refresh } = useSideGame({
    mode: 'oddone',
    deck,
    mono,
    create: (t) => createOddOne(deck, randomSeed(), t),
    tick: tickOddOne,
    record: (s) => ({ score: s.score, rounds: s.score, bestStreak: s.score, times: s.solveTimes, wrong: s.wrong }),
  });
  const cards = deckCards(deck);

  const tap = (pos: number) => {
    sfx.unlock();
    const r = tapOddOne(g, pos, Date.now());
    if (r === 'solved') sfx.win();
    else if (r === 'wrong') sfx.wrong();
    refresh();
  };

  const left = Math.max(0, g.endsAt - (g.phase === 'countdown' ? g.startedAt : now));
  const solved = g.solvedAt > 0;
  const locked = g.lockedUntil > now;
  const avg = g.solveTimes.length ? g.solveTimes.reduce((a, b) => a + b, 0) / g.solveTimes.length : 0;

  return (
    <div className="game">
      <div className="game-top">
        <LeaveButton onExit={onExit} />
        <div className="players">
          <div className="pchip me" style={{ ['--pc' as string]: 'var(--glint)' }}>
            <span>Found</span>
            <span className="sc">{g.score}</span>
          </div>
        </div>
        <div className={`roundinfo clock ${left < 10000 && g.phase === 'playing' ? 'low' : ''}`} aria-label="Time left">
          {Math.ceil(left / 1000)}s
        </div>
      </div>

      <div className="table odd">
        {g.cards.map((c, i) => {
          const isOdd = i === g.odd;
          const cls = solved ? (isOdd ? 'odd-pick' : 'odd-rest') : locked && g.wrongAt === i ? '' : 'card-enter';
          return (
            <button
              type="button"
              className="slot odd-slot"
              key={`${g.draw}-${i}`}
              aria-label={`Card ${i + 1}`}
              onPointerDown={(e) => {
                e.preventDefault();
                tap(i);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  tap(i);
                }
              }}
            >
              <Card
                className={cls}
                slot={`odd${i}`}
                symbols={cards[c]}
                seed={cardSeed(g.seed, c)}
                chaos={CHAOS[deck]}
                mono={mono}
                hits={solved && !isOdd ? [g.shared] : undefined}
                shake={locked && g.wrongAt === i}
                overlay={locked && g.wrongAt === i ? <div className="overlay lock">Not this one</div> : null}
              />
            </button>
          );
        })}
      </div>

      <div className="game-bottom">
        <span className="muted small" aria-live="polite">
          {solved ? `They all had the ${SYMBOL_LABELS[g.shared].toLowerCase()}.` : 'Three cards share a symbol. Tap the one that doesn’t.'}
        </span>
      </div>

      <Countdown count={count} />

      {g.phase === 'over' && (
        <SideResults
          name="Odd one out" deck={deck} mono={mono} heading="Time’s up" score={g.score} best={best} newBest={newBest} saved={saved}
          onAgain={again} onExit={onExit}
          line={
            <>
              found{g.score ? `, ${ms(avg)} each on average` : ''}
              {g.wrong ? `, ${g.wrong} wrong ${g.wrong === 1 ? 'tap' : 'taps'}` : ''}.
            </>
          }
        />
      )}
    </div>
  );
}
