import { useEffect, useState } from 'react';
import { useSession } from '../../../web/src/api.ts';
import { wh, type Boards, type Difficulty, type PuzzleBoard } from './api.ts';
import { fmtDay, fmtTenths, slotName } from './format.ts';

type Scope = 'everyone' | 'friends';

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange(v: T): void; label: string }) {
  return (
    <div className="wh-seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

function PuzzleTable({ id, date, slot, difficulty, scope }: { id: string; date: string; slot: number; difficulty: Difficulty; scope: Scope }) {
  const [b, setB] = useState<PuzzleBoard | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) wh.puzzleBoard(id, scope).then(setB).catch(() => setB(null));
  }, [open, id, scope]);
  return (
    <details className="wh-details" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        {fmtDay(date, true)}, {slotName(difficulty, slot)}
      </summary>
      {!b ? (
        <p className="muted small">Loading…</p>
      ) : b.rows.length === 0 ? (
        <p className="muted small">No ranked clears yet.</p>
      ) : (
        <table className="wh-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Player</th>
              <th scope="col">Time</th>
              <th scope="col">Extra</th>
              <th scope="col">Adjusted</th>
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r) => (
              <tr key={r.name} className={r.you ? 'you' : ''}>
                <td>{r.rank}</td>
                <td>{r.name}</td>
                <td>{fmtTenths(r.tenths)}</td>
                <td>{r.extra}{r.bank ? ' + words' : ''}</td>
                <td>
                  <strong>{fmtTenths(r.adjusted)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}

function Friends() {
  const [list, setList] = useState<{ id: number; name: string }[]>([]);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => wh.friends().then(setList).catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  return (
    <section className="wh-friends">
      <h2 className="wh-h2">Friends</h2>
      <p className="muted small">Add someone by the name they play under. Accepting a duel adds each other too.</p>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg('');
          try {
            const f = await wh.addFriend(name);
            setName('');
            setMsg(`Added ${f.name}.`);
            void load();
          } catch (err) {
            setMsg((err as Error).message);
          }
        }}
      >
        <label className="sr-only" htmlFor="wh-friend">
          Player name
        </label>
        <input id="wh-friend" className="input wh-friend-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Player name" autoComplete="off" />
        <button type="submit" className="btn btn-primary btn-small" disabled={!name.trim()}>
          Add friend
        </button>
      </form>
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
      {list.length > 0 && (
        <ul className="wh-chips">
          {list.map((f) => (
            <li key={f.id}>
              {f.name}
              <button type="button" className="btn-link" aria-label={`Remove ${f.name}`} onClick={() => wh.removeFriend(f.id).then(load)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function BoardsPage({ onSignIn }: { onSignIn(): void }) {
  const session = useSession();
  const [difficulty, setDifficulty] = useState<Difficulty>('Normal');
  const [period, setPeriod] = useState<'daily' | 'weekly'>('daily');
  const [scope, setScope] = useState<Scope>('everyone');
  const [b, setB] = useState<Boards | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!session) return;
    wh.boards({ difficulty, period, scope }).then(setB).catch((e: Error) => setError(e.message));
  }, [difficulty, period, scope, session?.token]);

  if (!session) {
    return (
      <div className="wh-page">
        <h1 className="wh-h1">Leaderboards</h1>
        <p>Ranked dailies only. Most puzzles cleared first, then the lowest total adjusted time.</p>
        <button type="button" className="btn btn-primary" onClick={onSignIn}>
          Sign in to see the leaderboards
        </button>
      </div>
    );
  }
  return (
    <div className="wh-page">
      <h1 className="wh-h1">Leaderboards</h1>
      <div className="wh-filters">
        <Seg<Difficulty> label="Difficulty" value={difficulty} onChange={setDifficulty} options={[['Normal', 'Normal'], ['Hard', 'Hard']]} />
        <Seg<'daily' | 'weekly'> label="Period" value={period} onChange={setPeriod} options={[['daily', 'Today'], ['weekly', 'This week']]} />
        <Seg<Scope> label="Who" value={scope} onChange={setScope} options={[['everyone', 'Everyone'], ['friends', 'Friends']]} />
      </div>
      {error && <p className="error-text">{error}</p>}
      {b && (
        <>
          <p className="muted small">
            {period === 'daily' ? fmtDay(b.day) : `${fmtDay(b.from, true)} to ${fmtDay(b.to, true)}`}. Ranked by puzzles cleared (up to {b.max}), then lowest total adjusted time. Equal scores share a place.
          </p>
          {b.rows.length === 0 ? (
            <p className="wh-empty-row">No ranked clears {period === 'daily' ? 'today' : 'this week'} yet{scope === 'friends' ? ' among your friends' : ''}.</p>
          ) : (
            <table className="wh-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Player</th>
                  <th scope="col">Cleared</th>
                  <th scope="col">Total adjusted</th>
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r) => (
                  <tr key={r.name} className={r.you ? 'you' : ''}>
                    <td>{r.rank}</td>
                    <td>{r.name}</td>
                    <td>
                      {r.clears}/{b.max}
                    </td>
                    <td>
                      <strong>{fmtTenths(r.total)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {b.puzzles.length > 0 && (
            <>
              <h2 className="wh-h2">Each puzzle</h2>
              {b.puzzles.map((p) => (
                <PuzzleTable key={`${p.id}-${scope}`} id={p.id} date={p.date} slot={p.slot} difficulty={difficulty} scope={scope} />
              ))}
            </>
          )}
        </>
      )}
      <Friends />
    </div>
  );
}
