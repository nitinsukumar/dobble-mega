import { DECKS, DECK_IDS, type DeckId } from '../../../shared/deck.ts';
import type { Modifiers } from '../../../shared/game.ts';
import { ROUND_OPTIONS } from '../../../shared/protocol.ts';

export function Seg<T extends string | number>({
  value, onChange, options, disabled, tiles,
}: {
  value: T;
  onChange?(v: T): void;
  options: { value: T; title: string; desc?: string }[];
  disabled?: boolean;
  /** Roomy tile grid for options with descriptions: two columns on a phone. */
  tiles?: boolean;
}) {
  return (
    <div className={tiles ? 'seg tiles' : 'seg'}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled && o.value !== value}
          onClick={() => onChange?.(o.value)}
        >
          <span className="t">{o.title}</span>
          {o.desc && <span className="d">{o.desc}</span>}
        </button>
      ))}
    </div>
  );
}

export function DeckPicker({ value, onChange, disabled }: { value: DeckId; onChange?(d: DeckId): void; disabled?: boolean }) {
  return (
    <Seg
      tiles
      value={value}
      onChange={onChange}
      disabled={disabled}
      options={DECK_IDS.map((id) => ({
        value: id,
        title: DECKS[id].name,
        desc: `${DECKS[id].cards} cards, ${DECKS[id].symbolsPerCard} a card`,
      }))}
    />
  );
}

export function RoundsPicker({ value, onChange, disabled }: { value: number; onChange?(r: number): void; disabled?: boolean }) {
  return (
    <Seg
      value={value}
      onChange={onChange}
      disabled={disabled}
      options={ROUND_OPTIONS.map((r) => ({ value: r, title: r === 0 ? 'Whole deck' : `${r} cards` }))}
    />
  );
}

export function ModifierToggles({
  value, onChange, disabled, only,
}: { value: Modifiers; onChange?(m: Modifiers): void; disabled?: boolean; only?: (keyof Modifiers)[] }) {
  const toggle = (key: keyof Modifiers, title: string, desc: string) => (only && !only.includes(key) ? null : (
    <button
      type="button"
      className="toggle"
      aria-pressed={!!value[key]}
      disabled={disabled}
      onClick={() => onChange?.({ ...value, [key]: !value[key] })}
    >
      <span className="knob" />
      <span>
        <span style={{ display: 'block', fontWeight: 700 }}>{title}</span>
        <span className="muted small">{desc}</span>
      </span>
    </button>
  ));
  return (
    <div className="stack" style={{ gap: 8 }}>
      {toggle('mono', 'Greyscale', 'No colour to go on: match by shape alone.')}
      {toggle('spin', 'Spin', 'Both cards keep slowly turning.')}
      {toggle('flash', 'Flash', 'The top card shows for one second, then turns over. Find the match from memory.')}
    </div>
  );
}
