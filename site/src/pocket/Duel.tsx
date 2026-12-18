import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { NAME_RE } from '../../../shared/pocket-duel.ts';
import { useSession } from '../../../web/src/api.ts';
import { sfx } from '../../../web/src/sound.ts';
import { pl } from './api.ts';
import { DuelRoom } from './DuelRoom.tsx';
import { forgetSeat, readName, readSeat, saveName, saveSeat } from './duelStore.ts';

const cleanName = (s: string) => s.replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 16);

/** The name to play under: the one used last, else the signed-in site name, else blank. */
function useName() {
  const session = useSession();
  const [name, setName] = useState(() => cleanName(readName() || session?.user.name || ''));
  return [name, (v: string) => setName(cleanName(v))] as const;
}

function NameField({ name, onChange }: { name: string; onChange(v: string): void }) {
  return (
    <label className="pl-field">
      Your name
      <input className="pl-input" value={name} maxLength={16} autoComplete="nickname" placeholder="Pick a name" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

const nameOk = (n: string) => NAME_RE.test(n.trim());

/** /duel: make a duel or join one with its code. */
export function DuelHome() {
  const [, go] = useLocation();
  const [name, setName] = useName();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'' | 'create' | 'join'>('');
  const [error, setError] = useState('');

  const create = async () => {
    sfx.unlock();
    setBusy('create');
    setError('');
    try {
      const r = await pl.createDuel(name.trim());
      saveName(name.trim());
      saveSeat(r.code, r.seatToken);
      go(`/duel/${r.code}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy('');
    }
  };
  const join = async (e: FormEvent) => {
    e.preventDefault();
    sfx.unlock();
    const c = code.trim().toLowerCase();
    setBusy('join');
    setError('');
    try {
      const r = await pl.joinDuel(c, name.trim(), readSeat(c) ?? undefined);
      saveName(name.trim());
      saveSeat(c, r.seatToken);
      go(`/duel/${c}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy('');
    }
  };
  return (
    <div className="pl-page pl-duelhome">
      <h1 className="pl-h1">Duel</h1>
      <p className="pl-muted">Bid how few swaps you need. The lowest bid has to prove it on the clock. Three rounds, best score wins.</p>
      <NameField name={name} onChange={setName} />
      <button type="button" className="pl-btn primary pl-big" disabled={!nameOk(name) || busy !== ''} onClick={create}>
        {busy === 'create' ? 'Creating…' : 'Create a duel'}
      </button>
      <form className="pl-joinform" onSubmit={join}>
        <label className="pl-field">
          Join with a code
          <input
            className="pl-input pl-codein"
            value={code}
            maxLength={5}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="5 letters"
            onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, ''))}
          />
        </label>
        <button type="submit" className="pl-btn" disabled={!nameOk(name) || code.length !== 5 || busy !== ''}>
          {busy === 'join' ? 'Joining…' : 'Join'}
        </button>
      </form>
      {error && (
        <p className="pl-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Someone with an invite link and no seat yet. */
function JoinGate({ code, onJoined }: { code: string; onJoined(token: string): void }) {
  const [name, setName] = useName();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const join = async (e: FormEvent) => {
    e.preventDefault();
    sfx.unlock();
    setBusy(true);
    setError('');
    try {
      const r = await pl.joinDuel(code, name.trim(), readSeat(code) ?? undefined);
      saveName(name.trim());
      saveSeat(code, r.seatToken);
      onJoined(r.seatToken);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="pl-page pl-duelhome" onSubmit={join}>
      <h1 className="pl-h1">Join the duel</h1>
      <p className="pl-muted">
        Code <b className="pl-codechip">{code}</b>
      </p>
      <NameField name={name} onChange={setName} />
      <button type="submit" className="pl-btn primary pl-big" disabled={!nameOk(name) || busy}>
        {busy ? 'Joining…' : 'Join duel'}
      </button>
      {error && (
        <>
          <p className="pl-error" role="alert">
            {error}
          </p>
          <Link href="/duel" className="pl-link">
            Start your own duel
          </Link>
        </>
      )}
    </form>
  );
}

/** /duel/:code: play in a room you have a seat in, or take the free seat first. */
export function DuelPage({ code }: { code: string }) {
  // keyed by the code, so a new room (a rematch, another link) starts from its own stored seat
  return <DuelSeat key={code.toLowerCase()} code={code.toLowerCase()} />;
}

function DuelSeat({ code }: { code: string }) {
  const [, go] = useLocation();
  const [token, setToken] = useState(() => readSeat(code));
  if (!token) return <JoinGate code={code} onJoined={setToken} />;
  return (
    <DuelRoom
      key={code}
      code={code}
      token={token}
      onAuthFail={() => {
        forgetSeat(code);
        setToken(null);
      }}
      onRematch={(next) => {
        // The seat token carries over: the server seats this player in the rematch room with the same token.
        saveSeat(next, token);
        go(`/duel/${next}`);
      }}
    />
  );
}
