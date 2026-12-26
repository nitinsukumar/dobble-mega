import { LANGS, LANG_NAME, type Lang } from '../../../shared/badly/films.ts';

/** At least one language always stays on. */
export function Languages({ value, onChange }: { value: Lang[]; onChange(l: Lang[]): void }) {
  return (
    <fieldset className="bp-langs">
      <legend>Films in</legend>
      {LANGS.map((l) => {
        const on = value.includes(l);
        return (
          <label key={l}>
            <input
              type="checkbox"
              checked={on}
              disabled={on && value.length === 1}
              onChange={() => onChange(LANGS.filter((x) => (x === l ? !on : value.includes(x))))}
            />
            <span>{LANG_NAME[l]}</span>
          </label>
        );
      })}
    </fieldset>
  );
}
