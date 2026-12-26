import { useEffect, useState } from 'react';
import { CLUES } from '../../../shared/badly/game.ts';
import { ROUNDS, type ClientMsg, type RoomView } from '../../../shared/badly/proto.ts';
import { places } from '../../../shared/scores.ts';
import { reportPlay } from '../activity.ts';
import { Languages } from './Languages.tsx';
import { Screen } from './Screen.tsx';
import { sounds } from './sound.ts';
import { useRoom } from './useRoom.ts';

/** Games already reported, so a re-render or a reconnect never counts one twice. */
const reported = new Set<string>();

const ranked = (v: RoomView) => [...v.players].sort((a, b) => b.score - a.score);

export function Room({ hello, onLeave }: { hello: ClientMsg; onLeave(): void }) {
  const { room, online, error, send, leave } = useRoom(hello);
  const view = room?.view;
  const round = view?.round;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (view) history.replaceState(null, '', `/badly/r/${view.code}`);
  }, [view?.code]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (round && round.clues.length > 1 && !round.answer) sounds.clue();
  }, [round?.n, round?.clues.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!round?.answer || !view) return;
    if (round.answer.winner === view.you) sounds.right(round.answer.points);
    else sounds.wrong();
  }, [round?.n, !!round?.answer]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view?.phase !== 'finished') return;
    const key = `${view.code}-${view.gameId}`;
    const me = view.players.find((p) => p.id === view.you);
    const others = view.players.filter((p) => p !== me);
    if (!me || !others.length || reported.has(key)) return;
    reported.add(key);
    const best = Math.max(...others.map((p) => p.score));
    reportPlay({
      game: 'badly',
      mode: 'room',
      label: `vs ${others.map((p) => p.name).join(', ')}`.slice(0, 60),
      score: me.score,
      result: me.score > best ? 'won' : me.score === best ? 'draw' : 'lost',
    });
  }, [view]);

  const quit = () => {
    leave();
    onLeave();
  };

  if (error) {
    return (
      <main className="bp-card">
        <h1>Can’t join</h1>
        <p className="bp-lede" role="alert">{error}</p>
        <button className="bp-go" onClick={onLeave}>Back</button>
      </main>
    );
  }
  if (!view) {
    return (
      <main className="bp-card">
        <p className="bp-lede" role="status">Opening the room…</p>
        <button className="bp-second" onClick={onLeave}>Cancel</button>
      </main>
    );
  }

  const host = view.you === view.host;
  const nameOf = (id: number | null) => (id === view.you ? 'You' : view.players.find((p) => p.id === id)?.name ?? 'Someone');

  if (view.phase === 'playing' && round) {
    const a = round.answer;
    return (
      <main className="bp-play bp-together">
        <div className="bp-bar">
          <button className="bp-quiet" onClick={quit}>Leave</button>
          <p className="bp-round">{online ? `Film ${round.n} of ${ROUNDS}` : 'Reconnecting…'}</p>
        </div>
        <ul className="bp-players" aria-label="Scores">
          {ranked(view).map((p) => (
            <li key={p.id} className={`${p.id === view.you ? 'bp-you' : ''}${p.connected ? '' : ' bp-away'}`}>
              <span>{p.id === view.you ? 'You' : p.name}</span>
              <strong>{p.score}</strong>
              {p.guessed && !a && <em>guessed</em>}
            </li>
          ))}
        </ul>
        <Screen
          id={`${view.gameId}-${round.n}`}
          clues={round.clues}
          count={CLUES + 1 - round.clues.length}
          countLabel={`Worth ${CLUES + 1 - round.clues.length} now`}
          options={round.options}
          answer={a}
          picked={round.yourGuess}
          disabled={!!a || round.yourGuess !== null || !online}
          onPick={(title) => send({ t: 'guess', n: round.n, title })}
          verdict={a && (a.winner === null ? 'Nobody got it' : `${nameOf(a.winner)} +${a.points}`)}
        />
        {host && !a && round.clues.length === CLUES && (
          <button className="bp-quiet" onClick={() => send({ t: 'skip', n: round.n })}>Nobody knows? Show the answer</button>
        )}
      </main>
    );
  }

  const link = `${location.origin}/badly/r/${view.code}`;
  const invite = async () => {
    try {
      if (navigator.share) return await navigator.share({ title: 'Badly Put', url: link });
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      /* closed the share sheet, or no clipboard: the code is on screen */
    }
  };
  const over = view.phase === 'finished';
  const table = ranked(view);
  const place = places(table.map((p) => ({ userId: p.id, name: p.name, score: p.score })));
  const top = table.filter((p) => p.score === table[0].score);
  const here = view.players.filter((p) => p.connected).length;
  return (
    <main className="bp-card">
      {over ? (
        <h1 role="status">{top.length > 1 ? 'It’s a tie' : top[0].id === view.you ? 'You win' : `${top[0].name} wins`}</h1>
      ) : (
        <>
          <h1 className="bp-code">Room {view.code}</h1>
          <p className="bp-lede">No timer. A new clue comes every 10 seconds, you get one guess, and the first to get it wins the film.</p>
        </>
      )}
      <ol className="bp-list" aria-label={over ? 'Final scores' : 'Players'}>
        {table.map((p, i) => (
          <li key={p.id} className={p.connected ? undefined : 'bp-away'}>
            {over && <span className="bp-place">{place[i]}</span>}
            <span>{p.id === view.you ? `${p.name} (you)` : p.name}</span>
            {over ? <strong>{p.score}</strong> : p.id === view.host && <small>picks the films</small>}
          </li>
        ))}
      </ol>
      {!over && <button className="bp-second" onClick={() => void invite()}>{copied ? 'Link copied' : 'Send the invite link'}</button>}
      {host ? (
        <>
          <Languages value={view.langs} onChange={(langs) => send({ t: 'langs', langs })} />
          <button className="bp-go" disabled={here < 2 || !online} onClick={() => send({ t: 'start' })}>
            {here < 2 ? 'Waiting for a friend' : over ? 'Play again' : 'Start'}
          </button>
        </>
      ) : (
        <p className="bp-note">Waiting for {view.players.find((p) => p.id === view.host)?.name} to start.</p>
      )}
      <button className="bp-link" onClick={quit}>Leave the room</button>
    </main>
  );
}
