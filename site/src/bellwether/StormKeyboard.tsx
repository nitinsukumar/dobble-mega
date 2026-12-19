import { useRef, type FormEvent } from 'react';
import { chooseSlideDirection, outSign, type Puzzle, type Recipe } from '../../../shared/bellwether.ts';
import { wake } from './sound.ts';

export function StormKeyboard({ puzzle, launch }: { puzzle: Puzzle; launch: (recipe: Recipe) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const chooseDirection = chooseSlideDirection(puzzle);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const direction = chooseDirection ? Number(values.get('direction')) : outSign(puzzle);
    wake();
    launch({
      waitMs: Number(values.get('wait')),
      endPct: puzzle.startPct + direction * Number(values.get('distance')),
      ms: Number(values.get('duration')),
    });
    dialog.current?.close();
  };

  return (
    <>
      <button type="button" className="bw-link" onClick={() => dialog.current?.showModal()}>Keyboard controls</button>
      <dialog ref={dialog} className="bw-keyboard" aria-labelledby="bw-keyboard-title">
        <form onSubmit={submit}>
          <h2 id="bw-keyboard-title">Set a slide</h2>
          <label className="bw-field">Hold before sliding (ms)
            <input name="wait" type="number" min="0" max="4000" defaultValue="500" required />
          </label>
          {chooseDirection && (
            <label className="bw-field">Slide direction
              <select name="direction" defaultValue="-1">
                <option value="-1">Left</option>
                <option value="1">Right</option>
              </select>
            </label>
          )}
          <label className="bw-field">Distance along the rail (%)
            <input name="distance" type="number" min="1" max={chooseDirection ? 50 : 100} defaultValue={chooseDirection ? 30 : 50} required />
          </label>
          <label className="bw-field">Time to slide (ms)
            <input name="duration" type="number" min="50" max="2500" defaultValue="700" required />
          </label>
          <div className="bw-row">
            <button type="button" className="bw-btn" onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className="bw-btn bw-primary">Start swing</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
