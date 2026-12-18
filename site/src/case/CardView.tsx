import type { Card } from '../../../shared/case.ts';
import { Text } from './Text.tsx';
import { Scene } from './scenes/index.tsx';

/** A piece of evidence, drawn the way it would look on a desk. */
export function CardView({ card, compact }: { card: Card; compact?: boolean }) {
  return (
    <article className={`cc-card cc-card-${card.kind} ${compact ? 'compact' : ''}`}>
      <header>
        <h4>{card.title}</h4>
        {card.meta && <p className="cc-card-meta">{card.meta}</p>}
      </header>
      {card.scene && <Scene id={card.scene} />}
      {card.body && (
        <div className="cc-card-body">
          <Text text={card.body} block />
        </div>
      )}
      {card.lines && (
        <ul className={`cc-lines ${card.kind === 'message' ? 'chat' : ''}`}>
          {card.lines.map((l, i) => (
            <li key={i}>
              {l.time && <span className="cc-time">{l.time}</span>}
              {l.who && <strong className="cc-who">{l.who}</strong>}
              <span className="cc-said">
                <Text text={l.text} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
