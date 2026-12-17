import { memo, useMemo } from 'react';
import { layoutCard, CHAOS } from '../../../shared/layout.ts';
import { SYMBOL_LABELS } from '../../../shared/symbols.ts';

export { CHAOS };

/** symbols live in a circle of this radius inside the 200-unit card */
const INNER = 92;
/** a glyph's square side relative to its bounding-circle diameter */
const GLYPH = 1.0;

export interface CardProps {
  symbols: readonly number[];
  /** stable per card, so the same card always looks the same within a game */
  seed: number;
  chaos: number;
  slot?: string;
  mono?: boolean;
  /** shrinks every symbol in place (Shrink mode); 1 is full size */
  scale?: number;
  spin?: boolean;
  reverse?: boolean;
  frozen?: boolean;
  shake?: boolean;
  hit?: number | null;
  /** several lit symbols at once (Hat-trick) */
  hits?: readonly number[];
  bad?: number | null;
  /** colour for an opponent's winning symbol */
  hitColor?: string;
  overlay?: React.ReactNode;
  className?: string;
  label?: string;
  onPick?: (symbol: number) => void;
}

export const Card = memo(function Card(props: CardProps) {
  const { symbols, seed, chaos, onPick } = props;
  const placed = useMemo(() => layoutCard(symbols, seed, chaos), [symbols, seed, chaos]);
  const cls = ['card', props.mono && 'mono', props.spin && 'spin', props.reverse && 'rev', props.frozen && 'frozen', props.shake && 'shake', props.className]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={cls} data-slot={props.slot} role="group" aria-label={props.label}>
      <svg viewBox="-100 -100 200 200">
        <circle className="ring" r="96" />
        <g className="face">
          {placed.map((p) => {
            const full = p.r * INNER;
            const r = full * (props.scale ?? 1);
            const side = r * 2 * GLYPH;
            const x = p.x * INNER;
            const y = p.y * INNER;
            const state = props.hit === p.symbol || props.hits?.includes(p.symbol) ? 'hit' : props.bad === p.symbol ? 'bad' : '';
            return (
              <g
                key={p.symbol}
                className={`sym ${state}`}
                data-sym={p.symbol}
                transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}
                role={onPick ? 'button' : undefined}
                tabIndex={onPick ? 0 : undefined}
                aria-label={SYMBOL_LABELS[p.symbol]}
                onPointerDown={
                  onPick
                    ? (e) => {
                        e.preventDefault();
                        onPick(p.symbol);
                      }
                    : undefined
                }
                onKeyDown={
                  onPick
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onPick(p.symbol);
                        }
                      }
                    : undefined
                }
              >
                <circle
                  className="halo"
                  r={r + 3}
                  style={state === 'hit' && props.hitColor ? { stroke: props.hitColor, fill: 'transparent' } : undefined}
                />
                <g transform={`rotate(${p.rot})`}>
                  <use href={`#g${p.symbol}`} x={-side / 2} y={-side / 2} width={side} height={side} />
                </g>
                {/* never smaller than half the full size, so a tiny symbol is still easy to tap */}
                <circle className="sym-hit" r={Math.max(r, full * 0.5)} />
              </g>
            );
          })}
        </g>
      </svg>
      {props.overlay}
    </div>
  );
});
