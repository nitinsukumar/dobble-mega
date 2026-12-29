import { useEffect, useMemo, useState } from 'react';
import { LEVEL, homes, isStuck, move, replay, type Move } from '../../../shared/stack/game.ts';
import type { ClientMsg, RoomView } from '../../../shared/stack/proto.ts';
import { reportPlay } from '../activity.ts';
import { Board } from './Board.tsx';
import { Levels, useCountdown } from './bits.tsx';
import { sounds } from './sound.ts';
import { useRoom } from './useRoom.ts';

/** Races already reported, so a re-render or a reconnect never counts one twice. */
const reported = new Set<string>();

function Race({ view, at, seat, online, send, onQuit }: { view: RoomView; at: number; seat: number; online: boolean; send(m: ClientMsg): void; onQuit(): void }) {
  // Your own coins move at once; the server checks each move and follows.
  const [log, setLog] = useState<Move[]>(view.log);
  // Only the first message of a race, or after a reconnect, sets your board or the clock.
  const from = useMemo(() => at + view.startsIn, [view.gameId, seat]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setLog(view.log), [seat]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = useCountdown(from);
  const cols = useMemo(() => replay(view.start, log), [view.start.flat().join(), log]); // eslint-disable-line react-hooks/exhaustive-deps
  const { colours } = LEVEL[view.level];
  const rival = view.players.find((p) => p.id !== view.you);

  const play = (a: number, b: number) => {
    const after = move(cols, a, b);
    send({ t: 'move', g: view.gameId, k: log.length, from: a, to: b });
    setLog([...log, [a, b]]);
    if (homes(after) > homes(cols)) sounds.home();
  };
  const undo = () => {
    send({ t: 'undo', g: view.gameId, k: log.length });
    setLog(log.slice(0, -1));
  };
  return (
    <main className="cs-play cs-race">
      <div className="cs-bar">
        <button className="cs-quiet" onClick={onQuit}>Leave</button>
        <h1>{LEVEL[view.level].name} race</h1>
        <span />
      </div>
      {rival && (
        <section className="cs-rival" aria-label={rival.name}>
          <p><strong>{rival.name}</strong> {rival.connected ? `${homes(rival.cols)} of ${colours} home` : 'lost connection'}</p>
          <Board cols={rival.cols} colours={colours} label={`${rival.name}’s board`} disabled />
        </section>
      )}
      <div className="cs-middle">
        <Board cols={cols} colours={colours} label="Your board" onMove={play} disabled={count > 0 || !online} />
        {count > 0 && <p className="cs-count" role="status">{count}</p>}
        <p className="cs-say" role="status">{!online ? 'Reconnecting…' : isStuck(cols) ? 'No moves left. Undo.' : count > 0 ? 'Same board for both. First to sort it wins.' : `You: ${homes(cols)} of ${colours} home`}</p>
      </div>
      <div className="cs-tools">
        <button className="cs-second" disabled={!log.length || !online} onClick={undo}>Undo</button>
      </div>
    </main>
  );
}

export function Room({ hello, onLeave }: { hello: ClientMsg; onLeave(): void }) {
  const { room, online, error, send, leave } = useRoom(hello);
  const view = room?.view;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (view) history.replaceState(null, '', `/stack/r/${view.code}`);
  }, [view?.code]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view?.phase !== 'finished') return;
    const key = `${view.code}-${view.gameId}`;
    const me = view.players.find((p) => p.id === view.you);
    const rival = view.players.find((p) => p.id !== view.you);
    if (!me || !rival || reported.has(key)) return;
    reported.add(key);
    const won = view.winner === view.you;
    if (won) sounds.win();
    else sounds.lose();
    reportPlay({ game: 'stack', mode: 'room', label: `vs ${rival.name}`.slice(0, 60), score: me.moves, result: won ? 'won' : 'lost' });
  }, [view]);

  const quit = () => {
    leave();
    onLeave();
  };

  if (error) {
    return (
      <main className="cs-card">
        <h1>Can’t join</h1>
        <p className="cs-lede" role="alert">{error}</p>
        <button className="cs-go" onClick={onLeave}>Back</button>
      </main>
    );
  }
  if (!room || !view) {
    return (
      <main className="cs-card">
        <p className="cs-lede" role="status">Opening the room…</p>
        <button className="cs-second" onClick={onLeave}>Cancel</button>
      </main>
    );
  }
  if (view.phase === 'playing') return <Race key={view.gameId} view={view} at={room.at} seat={room.seat} online={online} send={send} onQuit={quit} />;

  const me = view.players.find((p) => p.id === view.you)!;
  const rival = view.players.find((p) => p.id !== view.you);
  const over = view.phase === 'finished';
  const won = view.winner === view.you;
  const { colours } = LEVEL[view.level];
  const ready = !!rival?.connected && online;
  const link = `${location.origin}/stack/r/${view.code}`;
  const invite = async () => {
    try {
      if (navigator.share) return await navigator.share({ title: 'Color Stack', url: link });
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      /* closed the share sheet, or no clipboard: the code is on screen */
    }
  };
  return (
    <main className="cs-card">
      {over ? (
        <div role="status" className="cs-end">
          <h1>{won ? 'You win!' : `${rival?.name ?? 'They'} won`}</h1>
          <p className="cs-lede">{won ? `Sorted in ${me.moves} moves.` : `You had ${homes(me.cols)} of ${colours} colours home.`}</p>
        </div>
      ) : (
        <>
          <h1 className="cs-code">Room {view.code}</h1>
          <p className="cs-lede">You both get the same board. The first to sort it wins.</p>
        </>
      )}
      <ul className="cs-list" aria-label="Races won">
        {[me, ...(rival ? [rival] : [])].map((p) => (
          <li key={p.id} className={p.connected ? undefined : 'cs-away'}>
            <span>{p === me ? `${p.name} (you)` : p.name}</span>
            <strong>{p.wins}</strong>
          </li>
        ))}
      </ul>
      {!rival && <button className="cs-go" onClick={() => void invite()}>{copied ? 'Link copied' : 'Send the invite link'}</button>}
      <Levels value={view.level} onChange={(level) => send({ t: 'level', level })} />
      <button className={rival ? 'cs-go' : 'cs-second'} disabled={!ready} onClick={() => send({ t: 'start' })}>
        {!ready ? 'Waiting for the other player' : over ? 'Race again' : 'Start the race'}
      </button>
      <button className="cs-link" onClick={quit}>Leave the room</button>
    </main>
  );
}
