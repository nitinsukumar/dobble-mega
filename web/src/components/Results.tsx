import type { ReactNode } from 'react';
import type { GameView } from '../../../shared/protocol.ts';
import { DECKS } from '../../../shared/deck.ts';
import { ms, ordinal, playerColor, initials } from '../ui.ts';

interface Props {
  view: GameView;
  you: string;
  colors: Record<string, number>;
  actions: ReactNode;
  note?: ReactNode;
}

export function Results({ view, you, colors, actions, note }: Props) {
  const st = view.standings!;
  const mine = st.find((s) => s.id === you)!;
  const deck = DECKS[view.config.deck];
  const sprint = view.config.mode === 'sprint';
  const training = view.config.mode === 'training';
  const winner = st[0];
  const headline = training
    ? 'Drill done'
    : sprint
    ? 'Time’s up'
    : st.length === 1
      ? 'Deck cleared'
      : mine.rank === 1
        ? st.filter((s) => s.rank === 1).length > 1
          ? 'A tie for first'
          : 'You won'
        : `${winner.name} won`;

  return (
    <div className="results" role="dialog" aria-label="Results">
      <div className="results-inner">
        <p className="muted" style={{ margin: 0 }}>
          {view.config.daily ? 'Daily Glint' : training ? 'Training' : sprint ? 'Sprint' : st.length === 1 ? 'Solo' : 'Rush'}, {deck.name} deck
          {view.config.modifiers.mono ? ', greyscale' : ''}
          {view.config.modifiers.spin ? ', spinning' : ''}
          {view.config.modifiers.flash ? ', flash' : ''}
        </p>
        <h1 style={{ marginTop: 6 }}>{headline}</h1>
        {training ? (
          <div style={{ margin: '22px 0' }}>
            <div className="bigscore">{(mine.avgReactionMs / 1000).toFixed(2)}s</div>
            <p className="lede" style={{ marginTop: 6 }}>
              average per match over {mine.score} matches. Fastest {ms(mine.fastestMs)}
              {mine.wrong ? `, ${mine.wrong} wrong ${mine.wrong === 1 ? 'tap' : 'taps'}` : ', no wrong taps'}.
            </p>
          </div>
        ) : sprint ? (
          <div style={{ margin: '22px 0' }}>
            <div className="bigscore">{mine.score}</div>
            <p className="lede" style={{ marginTop: 6 }}>
              matches. Average {ms(mine.avgReactionMs)}, fastest {ms(mine.fastestMs)}, best streak {mine.bestStreak}
              {mine.wrong ? `, ${mine.wrong} wrong ${mine.wrong === 1 ? 'tap' : 'taps'}` : ''}.
            </p>
          </div>
        ) : (
          <ol className="podium">
            {st.map((s) => (
              <li key={s.id} className={s.id === you ? 'me' : ''}>
                <span className="rk">{s.rank}</span>
                <div>
                  <div className="nm" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      className="avatar"
                      style={{ background: playerColor(colors[s.id] ?? 0), width: 22, height: 22, fontSize: 10 }}
                    >
                      {initials(s.name)}
                    </span>
                    {s.id === you ? 'You' : s.name}
                    {s.bot && <span className="muted small">bot, {s.bot}</span>}
                    {s.ratingDelta !== undefined && (
                      <span className={`delta ${s.ratingDelta >= 0 ? 'up' : 'down'}`} title={`Rating now ${s.rating}`}>
                        {s.ratingDelta >= 0 ? '+' : '−'}
                        {Math.abs(s.ratingDelta)}
                      </span>
                    )}
                  </div>
                  <div className="meta">
                    avg {ms(s.avgReactionMs)} · best streak {s.bestStreak}
                    {s.wrong ? ` · ${s.wrong} wrong` : ''}
                  </div>
                </div>
                <span className="pts">{s.score}</span>
              </li>
            ))}
          </ol>
        )}
        {!sprint && st.length > 1 && (
          <p className="muted" style={{ marginTop: -6 }}>
            You came {ordinal(mine.rank)} with {mine.score} {mine.score === 1 ? 'card' : 'cards'}.
            {mine.rating !== undefined ? ` Your rating is now ${mine.rating}.` : ''}
          </p>
        )}
        {note}
        <div className="row" style={{ marginTop: 18 }}>
          {actions}
        </div>
      </div>
    </div>
  );
}
