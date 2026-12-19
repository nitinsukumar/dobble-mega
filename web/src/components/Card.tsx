import { memo, useMemo } from 'react';
import { layoutCard, CHAOS } from '../../../shared/layout.ts';
import { SYMBOL_LABELS } from '../../../shared/symbols.ts';

export { CHAOS };

/** symbols live in a circle of this radius inside the 200-unit card */
const INNER = 92;
/** outline colour and width. The underlay is painted under the glyph, so only the outer half of its stroke shows:
 *  stroke = 2 x the visible band, which is ~1.5 card units on a mid-size (40-unit) glyph, never under 0.8 */
const OUTLINE = '#1b1f3b';
const outlineWidth = (side: number) => 2 * Math.max(0.8, (1.5 * side) / 40) * (32 / side);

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
  onPick?: (symbol: number, target: SVGElement) => void;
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
            const side = p.half * INNER * 2 * (props.scale ?? 1);
            const ow = outlineWidth(side);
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
                        onPick(p.symbol, e.currentTarget);
                      }
                    : undefined
                }
                onKeyDown={
                  onPick
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onPick(p.symbol, e.currentTarget);
                        }
                      }
                    : undefined
                }
              >
                <circle
                  className="halo"
                  r={p.r * INNER * (props.scale ?? 1) + 3}
                  style={state === 'hit' && props.hitColor ? { stroke: props.hitColor, fill: 'transparent' } : undefined}
                />
                <g transform={`rotate(${p.rot})`}>
                  <use
                    className="sym-ol"
                    href={`#g${p.symbol}`}
                    x={-side / 2}
                    y={-side / 2}
                    width={side}
                    height={side}
                    stroke={OUTLINE}
                    strokeWidth={ow}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                  />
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
